/**
 * Turn a DSH session event log into a readable conversation model.
 *
 * The durable log is append-only: it contains system prompts, injected context,
 * intermediate assistant steps, tool chatter and sometimes rewound history.
 * Only human questions and the final answer belong in a clean reading edition.
 * Everything else is kept as structured extras and rendered only when asked for.
 */

const HUMAN_SOURCE_KINDS = new Set(['user', 'goal'])
const SURFACE_TYPES = new Set(['user/message', 'assistant/message', 'tool/result'])
const UNSAFE_TITLE_CHARACTER = /[\u0000-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/u

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** The latest value of these keys wins when a provider emits repeated fragments. */
function collectRewindRanges(events) {
  const ranges = []
  for (const event of events) {
    const operation = event?.surfaceOp
    if (
      event?.type !== 'user/message'
      || !isRecord(operation)
      || operation.op !== 'replace'
      || event.data?.source?.kind !== 'dsh-rewind'
    ) continue
    const start = operation.startSeq
    const end = operation.endSeq
    if (Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= end) {
      ranges.push({ start, end })
    }
  }
  return ranges
}

function isRewound(seq, ranges) {
  return Number.isSafeInteger(seq) && ranges.some((range) => seq >= range.start && seq <= range.end)
}

function codePointLength(value) {
  let count = 0
  for (const _character of value) count++
  return count
}

export function truncateCodePoints(value, max) {
  const source = typeof value === 'string' ? value : ''
  const originalLength = codePointLength(source)
  if (originalLength <= max) {
    return { text: source, truncated: false, originalLength }
  }
  let count = 0
  let head = ''
  for (const character of source) {
    if (count >= max) break
    head += character
    count++
  }
  return { text: head, truncated: true, originalLength }
}

function attachmentOf(value) {
  if (!isRecord(value)) return null
  return isRecord(value.attachment) ? value.attachment : value
}

function imageRef(block) {
  const attachment = attachmentOf(block?.attachment)
  if (attachment === null || typeof attachment.attachmentId !== 'string') return null
  return {
    attachmentId: attachment.attachmentId,
    name: typeof attachment.name === 'string' && attachment.name.trim() !== '' ? attachment.name.trim() : 'image',
    mediaType: typeof attachment.mediaType === 'string' ? attachment.mediaType : '',
    bytes: finiteNumber(attachment.bytes),
    width: finiteNumber(attachment.width),
    height: finiteNumber(attachment.height),
  }
}

function fileRef(block) {
  const attachment = attachmentOf(block?.attachment)
  if (attachment === null) return null
  return {
    name: typeof attachment.name === 'string' && attachment.name.trim() !== '' ? attachment.name.trim() : 'file',
    mediaType: typeof attachment.mediaType === 'string' ? attachment.mediaType : '',
    bytes: finiteNumber(attachment.bytes),
  }
}

/** Preserve the order of text, inline images and file chips inside a message. */
function analyzeContent(content, stats) {
  const items = []
  const textParts = []
  if (!Array.isArray(content)) return { items, textParts }
  for (const block of content) {
    if (!isRecord(block) || typeof block.type !== 'string') {
      stats.unknownBlocks++
      continue
    }
    if (block.type === 'text') {
      if (typeof block.text === 'string' && block.text.trim() !== '') {
        items.push({ type: 'text', text: block.text })
        textParts.push(block.text)
      }
    } else if (block.type === 'image') {
      const ref = imageRef(block)
      stats.imageBlocks++
      if (ref !== null) items.push({ type: 'image', ref })
      else stats.unknownBlocks++
    } else if (block.type === 'file') {
      const ref = fileRef(block)
      stats.fileBlocks++
      if (ref !== null) items.push({ type: 'file', ref })
      else stats.unknownBlocks++
    } else if (block.type === 'reasoning' || block.type === 'tool-call' || block.type === 'tool-result') {
      // Handled by the assistant-message branch.
    } else {
      stats.unknownBlocks++
    }
  }
  return { items, textParts }
}

function resultText(blocks) {
  if (!Array.isArray(blocks)) return ''
  const parts = []
  for (const block of blocks) {
    if (!isRecord(block) || typeof block.type !== 'string') continue
    if (block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text)
    } else if (block.type === 'image') {
      const attachment = attachmentOf(block.attachment)
      if (attachment !== null) {
        const name = typeof attachment.name === 'string' ? attachment.name.trim() : ''
        parts.push(`[Image${name === '' ? '' : `: ${name}`}]`)
      }
    } else if (block.type === 'file') {
      const attachment = attachmentOf(block.attachment)
      if (attachment !== null) {
        const name = typeof attachment.name === 'string' ? attachment.name.trim() : ''
        parts.push(`[File${name === '' ? '' : `: ${name}`}]`)
      }
    }
  }
  return parts.join('\n\n')
}

function emptyStats() {
  return {
    humanTurns: 0,
    humanMessages: 0,
    finalReplies: 0,
    reasoningBlocks: 0,
    toolCalls: 0,
    intermediateReplies: 0,
    inProgressTurns: 0,
    imageBlocks: 0,
    fileBlocks: 0,
    unknownBlocks: 0,
  }
}

function createTurn(event, fallbackNumber) {
  return {
    turn: Number.isSafeInteger(event?.data?.turn) ? event.data.turn : fallbackNumber,
    index: fallbackNumber,
    startedAt: finiteNumber(event?.time),
    endedAt: null,
    inProgress: true,
    questions: [],
    assistantSteps: [],
    reasoning: [],
    toolCalls: [],
    toolCallMap: new Map(),
    answerCandidate: null,
    sawReasoning: false,
    sawTools: false,
  }
}

function finalizeTurn(turn, stats) {
  if (turn.questions.length === 0) return null
  const answer = turn.answerCandidate !== null && turn.answerCandidate.toolCalls === 0
    ? { ...turn.answerCandidate }
    : null
  const intermediate = turn.assistantSteps
    .filter((step) => step.seq !== answer?.seq && step.text.trim() !== '')
    .map((step) => ({ seq: step.seq, time: step.time, step: step.step, text: step.text }))
  const result = {
    turn: turn.turn,
    index: turn.index,
    startedAt: turn.startedAt,
    endedAt: turn.endedAt,
    inProgress: turn.inProgress,
    questions: turn.questions,
    answer,
    intermediate,
    reasoning: turn.reasoning,
    toolCalls: turn.toolCalls.map(({ toolCallMap: _map, ...call }) => call),
    hasReasoning: turn.reasoning.length > 0,
    hasTools: turn.toolCalls.length > 0,
    hasIntermediate: intermediate.length > 0,
  }
  stats.humanTurns++
  stats.humanMessages += turn.questions.length
  if (answer !== null) stats.finalReplies++
  else if (turn.inProgress) stats.inProgressTurns++
  stats.reasoningBlocks += turn.reasoning.length
  stats.toolCalls += turn.toolCalls.length
  stats.intermediateReplies += intermediate.length
  return result
}

/** A compact plain-text fallback for the document title and TOC rows. */
export function plainExcerpt(markdown, max = 36) {
  if (typeof markdown !== 'string') return ''
  const withoutFences = markdown.replace(/^ {0,3}(`{3,}|~{3,}).*$/gmu, ' ')
  const flat = withoutFences
    .replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
    .replace(/^[ \t]{0,3}(?:#{1,6}|>|[-+*]|\d+[.)])[ \t]+/gmu, '')
    .replace(/[`*_~|]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
  if (flat === '') return ''
  const { text, truncated } = truncateCodePoints(flat, max)
  return truncated ? `${text}…` : text
}

function questionText(question) {
  const parts = []
  for (const item of question.items) {
    if (item.type === 'text') parts.push(item.text)
    else if (item.type === 'image') parts.push(`[Image: ${item.ref.name}]`)
    else if (item.type === 'file') parts.push(`[File: ${item.ref.name}]`)
  }
  return parts.join('\n\n')
}

export function toolPreviewName(name) {
  return typeof name === 'string' && name.trim() !== '' ? name.trim() : 'tool'
}

/**
 * @param {readonly object[]} rawEvents
 * @param {{maxToolResultChars?: number, maxToolArgumentChars?: number}} [options]
 */
export function extractConversation(rawEvents, options = {}) {
  const events = Array.isArray(rawEvents) ? rawEvents : []
  const maxToolResultChars = Number.isSafeInteger(options.maxToolResultChars)
    ? Math.max(200, options.maxToolResultChars)
    : 5000
  const maxToolArgumentChars = Number.isSafeInteger(options.maxToolArgumentChars)
    ? Math.max(200, options.maxToolArgumentChars)
    : 4000
  const stats = emptyStats()
  const rewound = collectRewindRanges(events)
  const turns = []
  let current = null
  let title = null
  let firstEventAt = null
  let lastEventAt = null
  let implicitIndex = 0

  function finishCurrent() {
    if (current === null) return
    current.inProgress = current.endedAt === null
    const finished = finalizeTurn(current, stats)
    if (finished !== null) turns.push(finished)
    current = null
  }

  function ensureCurrent(event) {
    if (current !== null) return current
    implicitIndex++
    current = createTurn(event, implicitIndex)
    return current
  }

  for (const event of events) {
    if (!isRecord(event)) continue
    const type = event.type
    const time = finiteNumber(event.time)
    if (time !== null) {
      if (firstEventAt === null || time < firstEventAt) firstEventAt = time
      if (lastEventAt === null || time > lastEventAt) lastEventAt = time
    }
    if (type === 'session/title') {
      const candidate = event.data?.title
      if (typeof candidate === 'string' && candidate.trim() !== '' && !UNSAFE_TITLE_CHARACTER.test(candidate)) {
        title = candidate.trim()
      }
      continue
    }
    if (type === 'turn/start') {
      finishCurrent()
      const index = turns.length + 1
      current = createTurn(event, Number.isSafeInteger(event.data?.turn) ? event.data.turn : index)
      current.index = index
      continue
    }
    if (type === 'turn/end') {
      if (current !== null) {
        current.endedAt = time
        current.inProgress = false
        const finished = finalizeTurn(current, stats)
        if (finished !== null) turns.push(finished)
        current = null
      }
      continue
    }
    if (SURFACE_TYPES.has(type)) {
      if (isRewound(event.seq, rewound)) continue
      if (event.surfaceOp !== undefined && event.surfaceOp !== 'append') continue
      if (type === 'user/message') {
        const data = event.data
        const sourceKind = data?.source?.kind
        if (!HUMAN_SOURCE_KINDS.has(sourceKind)) continue
        const turn = ensureCurrent(event)
        const analyzed = analyzeContent(data?.content, stats)
        const items = analyzed.items.length > 0
          ? analyzed.items
          : [{ type: 'text', text: '' }]
        turn.questions.push({ seq: event.seq ?? null, time, items })
      } else if (type === 'assistant/message') {
        const turn = ensureCurrent(event)
        const content = event.data?.message?.content
        const step = Number.isSafeInteger(event.data?.step) ? event.data.step : null
        const textParts = []
        let hasToolCallBlock = false
        if (Array.isArray(content)) {
          for (const block of content) {
            if (!isRecord(block) || typeof block.type !== 'string') {
              stats.unknownBlocks++
              continue
            }
            if (block.type === 'text') {
              if (typeof block.text === 'string' && block.text.trim() !== '') textParts.push(block.text)
            } else if (block.type === 'reasoning') {
              if (typeof block.text === 'string' && block.text.trim() !== '') {
                turn.reasoning.push({ seq: event.seq ?? null, time, step, text: block.text })
                turn.sawReasoning = true
              }
            } else if (block.type === 'tool-call') {
              hasToolCallBlock = true
              turn.sawTools = true
              const id = typeof block.id === 'string' && block.id !== '' ? block.id : `call-${event.seq ?? turn.toolCalls.length}`
              if (!turn.toolCallMap.has(id)) {
                const rawArguments = typeof block.arguments === 'string' ? block.arguments : ''
                const clipped = truncateCodePoints(rawArguments, maxToolArgumentChars)
                const call = {
                  id,
                  name: toolPreviewName(block.name),
                  arguments: clipped.text,
                  argumentsTruncated: clipped.truncated,
                  argumentsOriginalLength: clipped.originalLength,
                  seq: event.seq ?? null,
                  time,
                  step,
                  result: null,
                }
                turn.toolCallMap.set(id, call)
                turn.toolCalls.push(call)
              }
            } else if (block.type !== 'tool-result') {
              stats.unknownBlocks++
            }
          }
        }
        const text = textParts.join('\n\n')
        if (text.trim() !== '') {
          turn.assistantSteps.push({ seq: event.seq ?? null, time, step, text, hasToolCallBlock })
        }
        if (hasToolCallBlock) turn.answerCandidate = null
        else if (text.trim() !== '') {
          turn.answerCandidate = { seq: event.seq ?? null, time, step, text, toolCalls: 0 }
        }
      } else if (type === 'tool/result') {
        const turn = ensureCurrent(event)
        const message = event.data?.message
        const callId = typeof message?.toolCallId === 'string'
          ? message.toolCallId
          : typeof event.data?.callId === 'string' ? event.data.callId : ''
        let call = turn.toolCallMap.get(callId)
        if (call === undefined) {
          call = {
            id: callId,
            name: 'tool',
            arguments: '',
            argumentsTruncated: false,
            argumentsOriginalLength: 0,
            seq: null,
            time: null,
            step: null,
            result: null,
          }
          turn.toolCallMap.set(callId, call)
          turn.toolCalls.push(call)
        }
        const clipped = truncateCodePoints(resultText(message?.content), maxToolResultChars)
        call.result = {
          text: clipped.text,
          truncated: clipped.truncated,
          originalLength: clipped.originalLength,
          isError: message?.isError === true || isRecord(event.data?.error),
          seq: event.seq ?? null,
          time,
        }
        turn.sawTools = true
        turn.answerCandidate = null
      }
      continue
    }
    if (type === 'tool/call') {
      const turn = ensureCurrent(event)
      const id = typeof event.data?.callId === 'string' && event.data.callId !== ''
        ? event.data.callId
        : `call-${event.seq ?? turn.toolCalls.length}`
      if (!turn.toolCallMap.has(id)) {
        const rawArguments = typeof event.data?.arguments === 'string' ? event.data.arguments : ''
        const clipped = truncateCodePoints(rawArguments, maxToolArgumentChars)
        const call = {
          id,
          name: toolPreviewName(event.data?.name),
          arguments: clipped.text,
          argumentsTruncated: clipped.truncated,
          argumentsOriginalLength: clipped.originalLength,
          seq: event.seq ?? null,
          time,
          step: Number.isSafeInteger(event.data?.step) ? event.data.step : null,
          result: null,
        }
        turn.toolCallMap.set(id, call)
        turn.toolCalls.push(call)
      }
      turn.sawTools = true
      turn.answerCandidate = null
    }
  }
  finishCurrent()

  if (title === null) {
    const first = turns[0]?.questions[0]
    const excerpt = first === undefined ? '' : plainExcerpt(questionText(first), 28)
    title = excerpt === '' ? null : excerpt
  }

  return {
    title,
    startedAt: turns[0]?.startedAt ?? firstEventAt,
    lastEventAt,
    turns,
    stats,
    capabilities: {
      reasoning: stats.reasoningBlocks > 0,
      tools: stats.toolCalls > 0,
      intermediate: stats.intermediateReplies > 0,
    },
  }
}

export function questionPlainText(question) {
  return plainExcerpt(questionText(question), 200)
}

export function questionTitle(question, max = 38) {
  const excerpt = plainExcerpt(questionText(question), max)
  return excerpt === '' ? null : excerpt
}

