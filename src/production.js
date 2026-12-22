/**
 * Host boundary for the document exporter.
 *
 * Two authenticated same-origin POST routes read the current durable Session
 * through sessionQuery and return either a small summary or a finished Word/PDF
 * file encoded for direct download. Nothing leaves the local machine.
 */

import { extractConversation, questionTitle } from './extract.js'
import { redactConversation } from './redact.js'
import { collectAttachmentImages, collectImageRefs } from './images.js'
import { buildDocx } from './docx.js'
import { buildPdf } from './pdf.js'
import { buildMarkdown } from './markdown-export.js'
import { exportFilename, normalizeLang } from './utils.js'

export const SUMMARY_PATH = '/api/document-export.summary'
export const BUILD_PATH = '/api/document-export.build'
export const MAX_REQUEST_BYTES = 65536

export const MIME = Object.freeze({
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  md: 'text/markdown; charset=utf-8',
})

export class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'RequestError'
    this.status = status
  }
}

function header(headers, name) {
  const value = headers?.[name]
  return Array.isArray(value) ? value[0] : typeof value === 'string' ? value : undefined
}

function parseAuthority(authority) {
  try {
    return new URL(`http://${authority}`)
  } catch {
    return undefined
  }
}

function isLoopbackHostname(hostname) {
  if (hostname === 'localhost' || hostname === '::1' || hostname === '[::1]') return true
  const parts = hostname.split('.')
  return parts.length === 4 && parts[0] === '127'
    && parts.every((part) => /^\d{1,3}$/u.test(part) && Number(part) <= 255)
}

function isTrustedAuthority(hostUrl, trustedHosts) {
  return trustedHosts.some((entry) => {
    const entryUrl = parseAuthority(entry)
    if (entryUrl === undefined) return false
    if (entryUrl.port !== '') return entryUrl.host === hostUrl.host
    return entryUrl.hostname === hostUrl.hostname
  })
}

/** Defense in depth for plugin-owned routes: same Host/Origin, no cross-site browser requests. */
export function isTrustedRequest(request, trustedHosts = []) {
  const host = header(request.headers, 'host')
  if (host === undefined) return false
  const hostUrl = parseAuthority(host)
  if (hostUrl === undefined) return false
  if (!isLoopbackHostname(hostUrl.hostname) && !isTrustedAuthority(hostUrl, trustedHosts)) return false
  if (header(request.headers, 'sec-fetch-site') === 'cross-site') return false
  const origin = header(request.headers, 'origin')
  if (origin !== undefined) {
    try {
      const originUrl = new URL(origin)
      if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return false
      if (originUrl.host !== hostUrl.host) return false
    } catch {
      return false
    }
  }
  return true
}

export async function readJsonBody(request, timeoutMs = 15000) {
  const declared = Number(header(request.headers, 'content-length'))
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) throw new RequestError(413, 'request is too large')
  const body = (async () => {
    const chunks = []
    let bytes = 0
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      bytes += buffer.byteLength
      if (bytes > MAX_REQUEST_BYTES) throw new RequestError(413, 'request is too large')
      chunks.push(buffer)
    }
    let value
    try {
      value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      throw new RequestError(400, 'request must be valid JSON')
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new RequestError(400, 'request must be a JSON object')
    return value
  })()
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return body
  let timer
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => {
      try {
        request.destroy?.()
      } catch {
        // Ignore teardown failures.
      }
      reject(new RequestError(408, 'request timed out'))
    }, timeoutMs)
  })
  try {
    return await Promise.race([body, timeout])
  } finally {
    clearTimeout(timer)
  }
}

function sessionIdOf(value) {
  if (
    typeof value.sessionId !== 'string'
    || value.sessionId.length === 0
    || value.sessionId.length > 256
    || !/^[A-Za-z0-9._:-]+$/u.test(value.sessionId)
  ) throw new RequestError(400, 'request requires a valid sessionId')
  return value.sessionId
}

function writeJson(response, status, value) {
  const body = Buffer.from(JSON.stringify(value), 'utf8')
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.byteLength),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  })
  response.end(body)
}

function writeText(response, status, text, extraHeaders = {}) {
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extraHeaders,
  })
  response.end(text)
}

async function assertVisible(listSessions, sessionId) {
  if (typeof listSessions !== 'function') throw new RequestError(500, 'session index is unavailable')
  const records = await listSessions()
  if (!Array.isArray(records) || !records.some((record) => (
    record?.header
    && String(record.header.id) === sessionId
    && record.header.origin !== 'subagent'
  ))) throw new RequestError(404, 'session not found')
}

function canonicalSnapshot(requestedSessionId, snapshot) {
  if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot)) throw new TypeError('readSession returned no snapshot object')
  if (snapshot.session === null || typeof snapshot.session !== 'object') throw new TypeError('readSession returned no session header')
  if (String(snapshot.session.id) !== requestedSessionId) throw new TypeError('readSession returned a different session')
  if (!Array.isArray(snapshot.events)) throw new TypeError('readSession returned no event array')
  return snapshot
}

function logFailure(deps, error) {
  try {
    if (typeof deps.onError === 'function') deps.onError(error)
  } catch {
    // Logging must never take down the request.
  }
}

function handle(deps, run) {
  return (request, response) => {
    const execute = async () => {
      if (request.method !== 'POST') {
        writeText(response, 405, 'method not allowed', { Allow: 'POST' })
        return
      }
      if (!isTrustedRequest(request, deps.trustedHosts ?? [])) {
        writeText(response, 403, 'forbidden')
        return
      }
      if (typeof deps.admitRequest === 'function') {
        let rejection
        try {
          rejection = await deps.admitRequest(request)
        } catch (error) {
          logFailure(deps, error)
          writeText(response, 500, 'document export failed')
          return
        }
        if (typeof rejection === 'number' && rejection >= 400 && rejection <= 599) {
          writeText(response, rejection, rejection === 401 ? 'unauthorized' : rejection === 403 ? 'forbidden' : 'request rejected')
          return
        }
      }
      const mediaType = header(request.headers, 'content-type')?.split(';', 1)[0]?.trim().toLowerCase()
      if (mediaType !== 'application/json') {
        writeText(response, 415, 'content type must be application/json')
        return
      }
      try {
        await run(request, response)
      } catch (error) {
        if (error instanceof RequestError) {
          writeText(response, error.status, error.message)
          return
        }
        logFailure(deps, error)
        if (!response.headersSent) writeText(response, 500, error instanceof Error && error.message === 'pdf-font-missing' ? 'pdf font unavailable' : 'document export failed')
        else response.end()
      }
    }
    return execute().catch((error) => {
      logFailure(deps, error)
      try {
        if (!response.headersSent) writeText(response, 500, 'document export failed')
        else response.end()
      } catch {
        // The connection may already be gone.
      }
    })
  }
}

export function summaryOf(conversation) {
  return {
    title: conversation.title ?? null,
    startedAt: conversation.startedAt ?? null,
    stats: {
      turns: conversation.stats.humanTurns,
      messages: conversation.stats.humanMessages + conversation.stats.finalReplies,
      humanMessages: conversation.stats.humanMessages,
      finalReplies: conversation.stats.finalReplies,
      inProgressTurns: conversation.stats.inProgressTurns,
    },
    capabilities: conversation.capabilities,
    counts: {
      reasoningBlocks: conversation.stats.reasoningBlocks,
      toolCalls: conversation.stats.toolCalls,
      intermediateReplies: conversation.stats.intermediateReplies,
      images: conversation.stats.imageBlocks,
      files: conversation.stats.fileBlocks,
    },
    turns: conversation.turns.map((turn) => ({
      index: turn.index,
      startedAt: turn.startedAt,
      question: turn.questions[0] === undefined ? null : questionTitle(turn.questions[0], 64),
      hasReasoning: turn.hasReasoning,
      hasTools: turn.hasTools,
      hasIntermediate: turn.hasIntermediate,
      inProgress: turn.inProgress,
    })),
  }
}

export function buildSummary(conversation) {
  return summaryOf(conversation)
}

function conversationForExport(conversation, visible) {
  return {
    ...conversation,
    turns: conversation.turns.map((turn) => ({
      ...turn,
      reasoning: visible.includeReasoning ? turn.reasoning : [],
      intermediate: visible.includeIntermediate ? turn.intermediate : [],
      toolCalls: visible.includeTools ? turn.toolCalls : [],
    })),
  }
}

function statsForTurns(conversation, turns) {
  return {
    ...conversation.stats,
    humanTurns: turns.length,
    humanMessages: turns.reduce((total, turn) => total + turn.questions.length, 0),
    finalReplies: turns.filter((turn) => turn.answer !== null).length,
    reasoningBlocks: turns.reduce((total, turn) => total + turn.reasoning.length, 0),
    toolCalls: turns.reduce((total, turn) => total + turn.toolCalls.length, 0),
    intermediateReplies: turns.reduce((total, turn) => total + turn.intermediate.length, 0),
    inProgressTurns: turns.filter((turn) => turn.answer === null && turn.inProgress).length,
  }
}

/**
 * Resolve a user-facing range choice against the conversation's current turns.
 * Selected turns always keep their original chronological order and original index.
 */
export function selectConversationTurns(conversation, selection) {
  const all = conversation.turns
  const total = all.length
  if (selection !== undefined && selection !== null && (typeof selection !== 'object' || Array.isArray(selection))) {
    throw new RequestError(400, 'invalid turn selection')
  }
  const mode = selection === undefined || selection === null ? 'all' : (selection.mode ?? 'all')
  if (!['all', 'first', 'last', 'indices'].includes(mode)) throw new RequestError(400, 'invalid turn selection')
  let chosen
  if (mode === 'all') {
    chosen = all
  } else if (mode === 'first' || mode === 'last') {
    const count = selection.count
    if (!Number.isSafeInteger(count) || count < 1) throw new RequestError(400, 'invalid turn selection')
    const n = Math.min(count, total)
    chosen = mode === 'first' ? all.slice(0, n) : all.slice(total - n)
  } else {
    if (!Array.isArray(selection.indices)) throw new RequestError(400, 'invalid turn selection')
    const wanted = new Set()
    for (const index of selection.indices) {
      if (!Number.isSafeInteger(index) || index < 1) throw new RequestError(400, 'invalid turn selection')
      wanted.add(index)
    }
    chosen = all.filter((turn) => wanted.has(turn.index))
  }
  if (chosen.length === 0) throw new RequestError(400, 'select at least one turn')
  return {
    conversation: { ...conversation, turns: chosen, stats: statsForTurns(conversation, chosen) },
    info: { mode, count: chosen.length, total, indices: chosen.map((turn) => turn.index) },
  }
}

function rangeFilenameSuffix(info, lang) {
  if (info.mode === 'all' || info.count === info.total) return ''
  const zh = normalizeLang(lang) === 'zh'
  if (info.mode === 'first') return zh ? `前${info.count}轮` : `first-${info.count}-turn${info.count === 1 ? '' : 's'}`
  if (info.mode === 'last') return zh ? `后${info.count}轮` : `last-${info.count}-turn${info.count === 1 ? '' : 's'}`
  return zh ? `自选${info.count}轮` : `selected-${info.count}-turn${info.count === 1 ? '' : 's'}`
}

/**
 * Pure file builder used by the route and tests.
 * @param {object} conversation extracted conversation (before masking)
 * @param {{format?: 'docx'|'pdf'|'md', lang?: string, includeReasoning?: boolean, includeTools?: boolean, includeIntermediate?: boolean, redact?: boolean, selection?: object}} input
 * @param {{imageData?: Map<string,string>, exportedAt?: number}} context
 */
export async function buildDocument(conversation, input = {}, context = {}) {
  const format = input.format === 'pdf' || input.format === 'md' ? input.format : 'docx'
  const lang = normalizeLang(input.lang)
  const exportedAt = Number.isFinite(context.exportedAt) ? context.exportedAt : Date.now()
  const selected = selectConversationTurns(conversation, input.selection)
  const visible = {
    includeReasoning: input.includeReasoning === true,
    includeTools: input.includeTools === true,
    includeIntermediate: input.includeIntermediate === true,
  }
  // Only text that is part of this edition is masked. Hidden reasoning/tool
  // logs must not leak into the file or inflate the "masked N" count.
  const visibleConversation = conversationForExport(selected.conversation, visible)
  const redacted = redactConversation(visibleConversation, input.redact !== false)
  const imageData = context.imageData instanceof Map ? context.imageData : new Map()
  const builderOptions = { ...visible, lang, exportedAt, imageData, compress: input.compress !== false }
  let buffer
  if (format === 'pdf') buffer = await buildPdf(redacted.conversation, builderOptions)
  else if (format === 'md') buffer = Buffer.from(buildMarkdown(redacted.conversation, { ...visible, lang, exportedAt }), 'utf8')
  else buffer = await buildDocx(redacted.conversation, builderOptions)
  const title = redacted.conversation.title ?? ''
  const suffix = rangeFilenameSuffix(selected.info, lang)
  return {
    format,
    filename: exportFilename(title, exportedAt, lang, format, suffix),
    mime: MIME[format],
    base64: buffer.toString('base64'),
    size: buffer.byteLength,
    title: redacted.conversation.title ?? null,
    stats: {
      turns: redacted.conversation.stats.humanTurns,
      answers: redacted.conversation.stats.finalReplies,
      messages: redacted.conversation.stats.humanMessages + redacted.conversation.stats.finalReplies,
      redactions: redacted.report.total,
      redactionCategories: redacted.report.categories,
      imagesEmbedded: format === 'md' ? 0 : imageData.size,
    },
    warnings: [],
  }
}

export function createSummaryHandler(deps) {
  return handle(deps, async (request, response) => {
    const value = await readJsonBody(request, deps.requestTimeoutMs)
    const sessionId = sessionIdOf(value)
    await assertVisible(deps.listSessions, sessionId)
    const snapshot = canonicalSnapshot(sessionId, await deps.readSession(sessionId))
    const conversation = extractConversation(snapshot.events)
    writeJson(response, 200, buildSummary(conversation))
  })
}

export function createBuildHandler(deps) {
  return handle(deps, async (request, response) => {
    const value = await readJsonBody(request, deps.requestTimeoutMs)
    const sessionId = sessionIdOf(value)
    await assertVisible(deps.listSessions, sessionId)
    const snapshot = canonicalSnapshot(sessionId, await deps.readSession(sessionId))
    const conversation = extractConversation(snapshot.events)
    if (conversation.turns.length === 0) throw new RequestError(422, 'nothing to export yet')
    const exportedAt = typeof deps.now === 'function' ? deps.now() : Date.now()
    const refs = collectImageRefs(conversation)
    let store
    try {
      store = typeof deps.getAttachments === 'function' ? deps.getAttachments() : undefined
    } catch {
      store = undefined
    }
    const imageData = await collectAttachmentImages(store, refs, {
      maxImageBytes: deps.maxImageBytes,
      maxTotalBytes: deps.maxTotalBytes,
    })
    const payload = await buildDocument(conversation, value, { imageData, exportedAt })
    writeJson(response, 200, payload)
  })
}
