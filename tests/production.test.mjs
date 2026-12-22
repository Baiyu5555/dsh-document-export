import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import {
  BUILD_PATH,
  MAX_REQUEST_BYTES,
  MIME,
  SUMMARY_PATH,
  createBuildHandler,
  createSummaryHandler,
  isTrustedRequest,
  readJsonBody,
} from '../src/production.js'
import { DAY_ONE, EXPORTED_AT, FakeResponse, makeRequest, sampleEvents } from './helpers.mjs'

const SESSION_ID = 'session-demo'
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')

function makeDeps(overrides = {}) {
  const snapshot = { session: { id: SESSION_ID, createdAt: DAY_ONE, origin: 'user' }, events: sampleEvents({ image: true }) }
  let readCount = 0
  let attachmentReads = 0
  const deps = {
    trustedHosts: ['127.0.0.1:62648', 'localhost:62648'],
    admitRequest: async () => undefined,
    readSession: async (id) => {
      readCount++
      if (id !== SESSION_ID) throw new Error('wrong id')
      return snapshot
    },
    listSessions: async () => [
      { header: { id: SESSION_ID, origin: 'user' } },
      { header: { id: 'session-subagent', origin: 'subagent' } },
    ],
    getAttachments: () => ({
      readImage: async () => {
        attachmentReads++
        return { data: PNG_1X1 }
      },
    }),
    now: () => EXPORTED_AT,
    onError: () => {},
    ...overrides,
  }
  return { deps, snapshot, getReadCount: () => readCount, getAttachmentReads: () => attachmentReads }
}

async function call(handler, body, options = {}) {
  const request = options.request || makeRequest(body, options)
  const response = new FakeResponse()
  await handler(request, response)
  return response
}

test('summary route returns counts, capability flags and small previews without full message bodies', async () => {
  const { deps } = makeDeps()
  const response = await call(createSummaryHandler(deps), { sessionId: SESSION_ID })
  assert.equal(response.statusCode, 200)
  assert.equal(response.ended, true)
  assert.equal(response.headers['cache-control'], 'no-store')
  assert.equal(response.headers['x-content-type-options'], 'nosniff')
  const value = response.json()
  assert.equal(value.title, '把一天写成一首诗')
  assert.equal(value.stats.turns, 2)
  assert.equal(value.stats.messages, 4)
  assert.equal(value.capabilities.reasoning, true)
  assert.equal(value.capabilities.tools, true)
  assert.equal(value.capabilities.intermediate, true)
  assert.equal(value.counts.reasoningBlocks, 3)
  assert.equal(value.counts.toolCalls, 2)
  assert.equal(value.counts.intermediateReplies, 1)
  assert.equal(value.counts.images, 1)
  const wire = JSON.stringify(value)
  assert.equal(wire.includes('当然可以'), false)
  assert.equal(wire.includes('先想一下'), false)
})

test('build route returns a real downloadable DOCX with an embedded image', async () => {
  const { deps, getAttachmentReads } = makeDeps()
  const response = await call(createBuildHandler(deps), {
    sessionId: SESSION_ID, format: 'docx', lang: 'zh',
    includeReasoning: false, includeTools: false, includeIntermediate: false, redact: true,
  })
  assert.equal(response.statusCode, 200)
  const value = response.json()
  assert.equal(value.format, 'docx')
  assert.equal(value.mime, MIME.docx)
  assert.match(value.filename, /^对话记录_把一天写成一首诗_2026-12-21\.docx$/u)
  assert.equal(value.base64.length > 1000, true)
  const bytes = Buffer.from(value.base64, 'base64')
  assert.equal(bytes.length, value.size)
  assert.equal(bytes.subarray(0, 2).toString('latin1'), 'PK')
  const zip = await JSZip.loadAsync(bytes)
  assert.ok(Object.keys(zip.files).includes('word/media/image1.png'))
  const xml = await zip.file('word/document.xml').async('string')
  assert.match(xml, /把一天写成一首诗/u)
  assert.equal(xml.includes('sk-test-1234567890abcdefghijklmnop'), false)
  assert.equal(value.stats.imagesEmbedded, 1)
  assert.ok(value.stats.redactions >= 3)
  assert.equal(getAttachmentReads(), 1)
})

test('build route returns a real direct-download PDF and respects options', async () => {
  const { deps } = makeDeps()
  const response = await call(createBuildHandler(deps), {
    sessionId: SESSION_ID, format: 'pdf', lang: 'en', includeReasoning: true, includeTools: true,
    includeIntermediate: true, redact: true,
  })
  assert.equal(response.statusCode, 200)
  const value = response.json()
  assert.equal(value.format, 'pdf')
  assert.equal(value.mime, MIME.pdf)
  assert.match(value.filename, /^Conversation_把一天写成一首诗_2026-12-21\.pdf$/u)
  const bytes = Buffer.from(value.base64, 'base64')
  assert.equal(bytes.length, value.size)
  assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-')
  const raw = bytes.toString('latin1')
  assert.ok(raw.includes('/Creator '))
  assert.ok(raw.includes('/FontFile2'))
  assert.ok(raw.includes('/Subtype /Image'))
  assert.ok(value.stats.redactions >= 3)
  assert.equal(value.stats.imagesEmbedded, 1)
})

test('build route returns Markdown and applies the selected turn range before generating', async () => {
  const { deps } = makeDeps()
  const response = await call(createBuildHandler(deps), {
    sessionId: SESSION_ID, format: 'md', lang: 'zh', redact: true,
    selection: { mode: 'last', count: 1 },
  })
  assert.equal(response.statusCode, 200)
  const value = response.json()
  assert.equal(value.format, 'md')
  assert.equal(value.mime, MIME.md)
  assert.equal(value.mime, 'text/markdown; charset=utf-8')
  assert.match(value.filename, /^对话记录_把一天写成一首诗_后1轮_2026-12-21\.md$/u)
  const bytes = Buffer.from(value.base64, 'base64')
  assert.equal(bytes.length, value.size)
  const text = bytes.toString('utf8')
  assert.ok(text.startsWith('# 把一天写成一首诗\n\n'))
  assert.ok(text.includes('> 导出时间：2026年12月21日 10:30 · 1 轮对话 · 2 条消息'))
  assert.ok(text.includes('## 第 2 轮'))
  assert.ok(text.includes('它让人想到傍晚的风，安静，却一直在往前走。'))
  assert.equal(text.includes('## 第 1 轮'), false)
  assert.equal(text.includes('当然可以。把这段对话装订成册'), false)
  assert.equal(text.includes('思考过程'), false)
  assert.equal(value.stats.turns, 1)
  assert.equal(value.stats.messages, 2)
  assert.equal(value.stats.redactions, 0)
  assert.equal(value.stats.imagesEmbedded, 0, 'Markdown uses text placeholders, not embedded attachment data')
})

test('invalid turn selections return 400 and never fall back to exporting everything', async () => {
  const { deps } = makeDeps()
  const cases = [
    [{ mode: 'first', count: 0 }, 'invalid turn selection'],
    [{ mode: 'last', count: '1' }, 'invalid turn selection'],
    [{ mode: 'indices', indices: [] }, 'select at least one turn'],
    [{ mode: 'indices', indices: [99] }, 'select at least one turn'],
    [{ mode: 'middle' }, 'invalid turn selection'],
  ]
  for (const [selection, body] of cases) {
    const response = await call(createBuildHandler(deps), { sessionId: SESSION_ID, format: 'md', selection })
    assert.equal(response.statusCode, 400, JSON.stringify(selection))
    assert.equal(response.body, body)
  }
})

test('build route refuses an empty or invisible conversation with explicit status codes', async () => {
  const empty = makeDeps({ readSession: async () => ({ session: { id: SESSION_ID }, events: [] }) })
  const emptyRes = await call(createBuildHandler(empty.deps), { sessionId: SESSION_ID, format: 'docx' })
  assert.equal(emptyRes.statusCode, 422)
  assert.equal(emptyRes.body, 'nothing to export yet')
  const missing = makeDeps({ listSessions: async () => [{ header: { id: 'session-other', origin: 'user' } }] })
  const missingRes = await call(createBuildHandler(missing.deps), { sessionId: SESSION_ID })
  assert.equal(missingRes.statusCode, 404)
  assert.equal(missingRes.body, 'session not found')
  assert.equal(missing.getReadCount(), 0)
  const hidden = makeDeps({ listSessions: async () => [{ header: { id: SESSION_ID, origin: 'subagent' } }] })
  const hiddenRes = await call(createSummaryHandler(hidden.deps), { sessionId: SESSION_ID })
  assert.equal(hiddenRes.statusCode, 404)
})

test('routes enforce method, content type, origin and connection authentication', async () => {
  const handler = createBuildHandler(makeDeps().deps)
  const wrongMethod = await call(handler, {}, { method: 'GET' })
  assert.equal(wrongMethod.statusCode, 405)
  assert.equal(wrongMethod.headers.allow, 'POST')
  const wrongType = await call(handler, {}, { headers: { 'content-type': 'text/plain' } })
  assert.equal(wrongType.statusCode, 415)
  const crossOrigin = await call(handler, { sessionId: SESSION_ID }, { headers: { origin: 'http://evil.example' } })
  assert.equal(crossOrigin.statusCode, 403)
  assert.equal(crossOrigin.body, 'forbidden')
  const crossSite = await call(handler, { sessionId: SESSION_ID }, { headers: { 'sec-fetch-site': 'cross-site' } })
  assert.equal(crossSite.statusCode, 403)
  const deniedDeps = makeDeps({ admitRequest: async () => 401 })
  const denied = await call(createBuildHandler(deniedDeps.deps), { sessionId: SESSION_ID })
  assert.equal(denied.statusCode, 401)
  assert.equal(denied.body, 'unauthorized')
  assert.equal(deniedDeps.getReadCount(), 0)
  const forbiddenDeps = makeDeps({ admitRequest: async () => 403 })
  const forbidden = await call(createSummaryHandler(forbiddenDeps.deps), { sessionId: SESSION_ID })
  assert.equal(forbidden.statusCode, 403)
})

test('malformed input and oversized requests are rejected before touching a conversation', async () => {
  const { deps, getReadCount } = makeDeps()
  const handler = createSummaryHandler(deps)
  assert.equal((await call(handler, '{oops')).statusCode, 400)
  assert.equal((await call(handler, '[]')).body, 'request must be a JSON object')
  assert.equal((await call(handler, {})).statusCode, 400)
  assert.equal((await call(handler, { sessionId: '../session-demo' })).statusCode, 400)
  const oversized = await call(handler, {}, { headers: { 'content-length': String(MAX_REQUEST_BYTES + 1) } })
  assert.equal(oversized.statusCode, 413)
  assert.equal(getReadCount(), 0)
  assert.equal(isTrustedRequest({ headers: { host: 'evil.example:80' } }, []), false)
  assert.equal(isTrustedRequest({ headers: { host: '127.0.0.1:62648', origin: 'http://127.0.0.1:62648' } }, []), true)
})

test('unexpected host failures return a generic error and do not leak internals', async () => {
  const logged = []
  const deps = makeDeps({
    readSession: async () => { throw new Error('TOPSECRET internal stack') },
    onError: (error) => logged.push(error.message),
  }).deps
  const response = await call(createSummaryHandler(deps), { sessionId: SESSION_ID })
  assert.equal(response.statusCode, 500)
  assert.equal(response.body, 'document export failed')
  assert.equal(logged.length, 1)
  assert.match(logged[0], /TOPSECRET/u)
  assert.equal(response.body.includes('TOPSECRET'), false)
})

test('a failing attachment store degrades to textual placeholders without failing the document', async () => {
  const { deps } = makeDeps({ getAttachments: () => { throw new Error('no attachment service') } })
  const response = await call(createBuildHandler(deps), { sessionId: SESSION_ID, format: 'docx', redact: false })
  assert.equal(response.statusCode, 200)
  const value = response.json()
  assert.equal(value.stats.imagesEmbedded, 0)
  const zip = await JSZip.loadAsync(Buffer.from(value.base64, 'base64'))
  const xml = await zip.file('word/document.xml').async('string')
  assert.match(xml, /painted-sky\.png/u)
  assert.equal(Object.keys(zip.files).some((name) => name.startsWith('word/media/')), false)
  const { deps: deps2 } = makeDeps({ getAttachments: () => ({ readImage: async () => { throw new Error('corrupt') } }) })
  const response2 = await call(createBuildHandler(deps2), { sessionId: SESSION_ID, format: 'pdf' })
  assert.equal(response2.statusCode, 200)
  assert.equal(response2.json().stats.imagesEmbedded, 0)
})

test('raw request body reader enforces the JSON size cap while streaming', async () => {
  const request = makeRequest('x'.repeat(MAX_REQUEST_BYTES + 5))
  await assert.rejects(() => readJsonBody(request, 5000), /request is too large|request must be valid JSON/u)
})

test('bad PDF format options cannot coerce another format; defaults to docx', async () => {
  const { deps } = makeDeps({ getAttachments: () => undefined })
  const response = await call(createBuildHandler(deps), { sessionId: SESSION_ID, format: 'exe' })
  assert.equal(response.statusCode, 200)
  const value = response.json()
  assert.equal(value.format, 'docx')
  assert.equal(value.mime, MIME.docx)
})

test('route path constants are namespaced under /api/document-export', () => {
  assert.equal(SUMMARY_PATH, '/api/document-export.summary')
  assert.equal(BUILD_PATH, '/api/document-export.build')
  assert.notEqual(SUMMARY_PATH, BUILD_PATH)
})
