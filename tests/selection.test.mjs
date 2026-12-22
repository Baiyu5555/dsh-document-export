import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { extractConversation } from '../src/extract.js'
import { RequestError, buildDocument, selectConversationTurns } from '../src/production.js'
import { EXPORTED_AT, sampleEvents } from './helpers.mjs'

function multiTurnEvents(count, title = '范围选择测试') {
  const start = Date.UTC(2026, 11, 20, 12, 10, 0)
  const events = [
    { type: 'session', version: 4, id: 'session-range', createdAt: start },
    { type: 'session/title', seq: 1, time: start, data: { title } },
  ]
  let seq = 2
  for (let index = 1; index <= count; index++) {
    const time = start + index * 1000
    events.push({ type: 'turn/start', seq: seq++, time, data: { turn: index } })
    events.push({ type: 'user/message', seq: seq++, time, surfaceOp: 'append', data: { source: { kind: 'user' }, content: [{ type: 'text', text: `问题${index}` }] } })
    events.push({ type: 'assistant/message', seq: seq++, time, data: { turn: index, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: `回答${index} **加粗**` }] } } })
    events.push({ type: 'turn/end', seq: seq++, time, data: { turn: index } })
  }
  return events
}

test('turn selection resolves all, first, last and arbitrary middle turns without renumbering', () => {
  const conversation = extractConversation(multiTurnEvents(5))
  assert.deepEqual(conversation.turns.map((turn) => turn.index), [1, 2, 3, 4, 5])
  const all = selectConversationTurns(conversation)
  assert.deepEqual(all.info, { mode: 'all', count: 5, total: 5, indices: [1, 2, 3, 4, 5] })
  assert.equal(all.conversation.turns.length, 5)

  const first = selectConversationTurns(conversation, { mode: 'first', count: 2 })
  assert.deepEqual(first.info.indices, [1, 2])
  assert.equal(first.conversation.stats.humanTurns, 2)
  assert.equal(first.conversation.stats.humanMessages, 2)
  assert.equal(first.conversation.stats.finalReplies, 2)
  assert.equal(first.conversation.turns[0], conversation.turns[0], 'turns keep their original identity/index')

  const last = selectConversationTurns(conversation, { mode: 'last', count: 2 })
  assert.deepEqual(last.info.indices, [4, 5])
  assert.deepEqual(last.conversation.turns.map((turn) => turn.index), [4, 5])

  const picked = selectConversationTurns(conversation, { mode: 'indices', indices: [5, 2, 4, 2] })
  assert.deepEqual(picked.info.indices, [2, 4, 5], 'duplicates are removed and chronological order is restored')
  assert.deepEqual(picked.info, { mode: 'indices', count: 3, total: 5, indices: [2, 4, 5] })
  assert.equal(picked.conversation.stats.humanTurns, 3)
  assert.equal(conversation.stats.humanTurns, 5, 'the source conversation is not mutated')

  const clamped = selectConversationTurns(conversation, { mode: 'first', count: 99 })
  assert.equal(clamped.info.count, 5)
  assert.deepEqual(clamped.info.indices, [1, 2, 3, 4, 5])
})

test('invalid or empty turn selections are rejected as request errors', () => {
  const conversation = extractConversation(multiTurnEvents(5))
  const invalid = [
    ['bad mode', { mode: 'middle' }],
    ['zero first count', { mode: 'first', count: 0 }],
    ['negative last count', { mode: 'last', count: -2 }],
    ['string count', { mode: 'first', count: '2' }],
    ['indices not array', { mode: 'indices', indices: '2' }],
    ['indices non-integer', { mode: 'indices', indices: [1, '2'] }],
    ['indices below one', { mode: 'indices', indices: [0] }],
    ['empty selection', { mode: 'indices', indices: [] }],
    ['indices all out of range', { mode: 'indices', indices: [99] }],
    ['selection is an array', []],
  ]
  for (const [label, selection] of invalid) {
    assert.throws(() => selectConversationTurns(conversation, selection), (error) => {
      assert.ok(error instanceof RequestError, label)
      assert.equal(error.status, 400, label)
      assert.ok(['invalid turn selection', 'select at least one turn'].includes(error.message), label)
      return true
    }, label)
  }
})

test('Markdown export applies first, last and middle selections to content, metadata and filename', async () => {
  const conversation = extractConversation(multiTurnEvents(5))
  const cases = [
    [{ mode: 'first', count: 2 }, [1, 2], '对话记录_范围选择测试_前2轮_2026-12-21.md'],
    [{ mode: 'last', count: 2 }, [4, 5], '对话记录_范围选择测试_后2轮_2026-12-21.md'],
    [{ mode: 'indices', indices: [4, 2] }, [2, 4], '对话记录_范围选择测试_自选2轮_2026-12-21.md'],
  ]
  for (const [selection, indexes, filename] of cases) {
    const out = await buildDocument(conversation, { format: 'md', lang: 'zh', redact: true, selection }, { exportedAt: EXPORTED_AT })
    assert.equal(out.filename, filename)
    assert.equal(out.stats.turns, 2)
    assert.equal(out.stats.answers, 2)
    assert.equal(out.stats.messages, 4)
    const text = Buffer.from(out.base64, 'base64').toString('utf8')
    assert.ok(text.includes('> 导出时间：2026年12月21日 10:30 · 2 轮对话 · 4 条消息'))
    for (let index = 1; index <= 5; index++) {
      const present = text.includes(`## 第 ${index} 轮`)
      assert.equal(present, indexes.includes(index), `turn ${index} in ${filename}`)
      assert.equal(text.includes(`问题${index}`), indexes.includes(index), `question ${index} in ${filename}`)
      assert.equal(text.includes(`回答${index}`), indexes.includes(index), `answer ${index} in ${filename}`)
    }
  }
})

test('DOCX and direct PDF honor the same selection and file suffix', async () => {
  const conversation = extractConversation(multiTurnEvents(5))
  const docx = await buildDocument(conversation, { format: 'docx', lang: 'zh', redact: true, selection: { mode: 'last', count: 2 } }, { exportedAt: EXPORTED_AT })
  assert.equal(docx.filename, '对话记录_范围选择测试_后2轮_2026-12-21.docx')
  assert.equal(docx.stats.turns, 2)
  assert.equal(docx.stats.messages, 4)
  const zip = await JSZip.loadAsync(Buffer.from(docx.base64, 'base64'))
  const xml = await zip.file('word/document.xml').async('string')
  for (const index of [1, 2, 3]) {
    assert.equal(xml.includes(`问题${index}`), false)
    assert.equal(xml.includes(`回答${index}`), false)
  }
  for (const index of [4, 5]) {
    assert.ok(xml.includes(`问题${index}`))
    assert.ok(xml.includes(`回答${index}`))
  }
  assert.ok(xml.includes('后2轮') === false, 'suffix belongs to filename, not document body')

  const pdf = await buildDocument(conversation, { format: 'pdf', lang: 'zh', redact: true, selection: { mode: 'indices', indices: [2, 4] }, compress: false }, { exportedAt: EXPORTED_AT })
  assert.equal(pdf.filename, '对话记录_范围选择测试_自选2轮_2026-12-21.pdf')
  assert.equal(pdf.stats.turns, 2)
  const raw = Buffer.from(pdf.base64, 'base64').toString('latin1')
  assert.equal(raw.split('0.12156862745098039 0.3058823529411765 0.4745098039215686 scn').length - 1, 6, 'two turns have six blue labels')
  assert.ok(raw.includes('/FontFile2'))
})

test('range filenames omit the suffix when every turn is selected; English has pluralized names', async () => {
  const conversation = extractConversation(multiTurnEvents(3, 'Range test'))
  const allFirst = await buildDocument(conversation, { format: 'md', lang: 'en', selection: { mode: 'first', count: 99 } }, { exportedAt: EXPORTED_AT })
  assert.equal(allFirst.filename, 'Conversation_Range_test_2026-12-21.md')
  const allPick = await buildDocument(conversation, { format: 'md', lang: 'en', selection: { mode: 'indices', indices: [3, 1, 2] } }, { exportedAt: EXPORTED_AT })
  assert.equal(allPick.filename, 'Conversation_Range_test_2026-12-21.md')
  const oneLast = await buildDocument(conversation, { format: 'md', lang: 'en', selection: { mode: 'last', count: 1 } }, { exportedAt: EXPORTED_AT })
  assert.equal(oneLast.filename, 'Conversation_Range_test_last-1-turn_2026-12-21.md')
  const twoFirst = await buildDocument(conversation, { format: 'md', lang: 'en', selection: { mode: 'first', count: 2 } }, { exportedAt: EXPORTED_AT })
  assert.equal(twoFirst.filename, 'Conversation_Range_test_first-2-turns_2026-12-21.md')
  const withExtras = await buildDocument(conversation, { format: 'md', lang: 'en', selection: { mode: 'indices', indices: [2, 3] } }, { exportedAt: EXPORTED_AT })
  assert.equal(withExtras.filename, 'Conversation_Range_test_selected-2-turns_2026-12-21.md')
})

test('redaction and optional sections are limited to the selected turns', async () => {
  const conversation = extractConversation(sampleEvents())
  const first = await buildDocument(conversation, { format: 'md', lang: 'zh', redact: true, selection: { mode: 'first', count: 1 } }, { exportedAt: EXPORTED_AT })
  assert.equal(first.stats.redactions, 3)
  const firstText = Buffer.from(first.base64, 'base64').toString('utf8')
  assert.ok(firstText.includes('[TOKEN]'))
  assert.equal(firstText.includes('安静，却一直在往前走'), false)

  const last = await buildDocument(conversation, { format: 'md', lang: 'zh', redact: true, selection: { mode: 'last', count: 1 } }, { exportedAt: EXPORTED_AT })
  assert.equal(last.stats.redactions, 0)
  const lastText = Buffer.from(last.base64, 'base64').toString('utf8')
  assert.equal(lastText.includes('[TOKEN]'), false)
  assert.equal(lastText.includes('当然可以'), false)
  assert.ok(lastText.includes('安静，却一直在往前走'))

  const extrasOnLast = await buildDocument(conversation, {
    format: 'md', lang: 'zh', redact: true, selection: { mode: 'last', count: 1 },
    includeReasoning: true, includeTools: true, includeIntermediate: true,
  }, { exportedAt: EXPORTED_AT })
  const extrasText = Buffer.from(extrasOnLast.base64, 'base64').toString('utf8')
  assert.equal(extrasText.includes('思考过程'), false)
  assert.equal(extrasText.includes('工具调用'), false)
  assert.equal(extrasText.includes('中间回复'), false)
})
