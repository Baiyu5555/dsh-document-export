import test from 'node:test'
import assert from 'node:assert/strict'
import { extractConversation, plainExcerpt, questionTitle, truncateCodePoints } from '../src/extract.js'
import { buildSummary } from '../src/production.js'
import { inProgressEvents, sampleEvents, DAY_ONE } from './helpers.mjs'

test('extracts human questions, final answers, and optional extras in order', () => {
  const conversation = extractConversation(sampleEvents())
  assert.equal(conversation.title, '把一天写成一首诗')
  assert.equal(conversation.turns.length, 2)
  assert.equal(conversation.stats.humanTurns, 2)
  assert.equal(conversation.stats.humanMessages, 2)
  assert.equal(conversation.stats.finalReplies, 2)
  assert.equal(conversation.stats.reasoningBlocks, 3)
  assert.equal(conversation.stats.toolCalls, 2)
  assert.equal(conversation.stats.intermediateReplies, 1)
  assert.equal(conversation.stats.inProgressTurns, 0)
  assert.deepEqual(conversation.capabilities, { reasoning: true, tools: true, intermediate: true })

  const first = conversation.turns[0]
  assert.equal(first.index, 1)
  assert.equal(first.inProgress, false)
  assert.match(first.questions[0].items[0].text, /排成一本可读的小书/u)
  assert.match(first.answer.text, /当然可以/u)
  assert.match(first.answer.text, /\| 纸色 \| 气质 \| 适合 \|/u)
  assert.equal(first.reasoning.length, 3)
  assert.match(first.reasoning[0].text, /读起来舒服/u)
  assert.equal(first.intermediate.length, 1)
  assert.match(first.intermediate[0].text, /过程草稿/u)
  assert.equal(first.toolCalls.length, 2)
  assert.equal(first.toolCalls[0].name, 'read')
  assert.equal(first.toolCalls[0].result.isError, false)
  assert.match(first.toolCalls[0].result.text, /^TOOL-RESULT-/u)
  assert.equal(first.toolCalls[1].name, 'write')
  assert.equal(first.toolCalls[1].result.isError, true)
  assert.equal(first.toolCalls[1].result.text, 'disk full')
  assert.equal(first.hasReasoning, true)
  assert.equal(first.hasTools, true)
  assert.equal(first.hasIntermediate, true)

  const second = conversation.turns[1]
  assert.equal(second.index, 2)
  assert.match(second.answer.text, /傍晚的风/u)
  assert.equal(second.reasoning.length, 0)
  assert.equal(second.toolCalls.length, 0)
})

test('does not leak injected context, system text, or rewound messages into the reading model', () => {
  const conversation = extractConversation(sampleEvents())
  const json = JSON.stringify(conversation)
  assert.equal(json.includes('RUNTIME-CONTEXT-MUST-NOT-APPEAR'), false)
  assert.equal(json.includes('REWOUND-QUESTION-MUST-NOT-APPEAR'), false)
  assert.equal(json.includes('REWOUND-ANSWER-MUST-NOT-APPEAR'), false)
  assert.equal(json.includes('rewind marker'), false)
})

test('an in-progress turn is preserved as a snapshot without inventing a final answer', () => {
  const conversation = extractConversation(inProgressEvents())
  assert.equal(conversation.turns.length, 1)
  const turn = conversation.turns[0]
  assert.equal(turn.answer, null)
  assert.equal(turn.inProgress, true)
  assert.equal(turn.reasoning.length, 1)
  assert.equal(turn.toolCalls.length, 1)
  assert.equal(conversation.stats.inProgressTurns, 1)
  assert.equal(conversation.capabilities.intermediate, false)
  const summary = buildSummary(conversation)
  assert.equal(summary.stats.turns, 1)
  assert.equal(summary.stats.finalReplies, 0)
  assert.equal(summary.stats.inProgressTurns, 1)
  assert.equal(summary.capabilities.tools, true)
})

test('assistant text followed by a tool call is commentary, and the last plain reply wins', () => {
  const events = [
    { type: 'session/title', seq: 1, data: { title: '工具之间的草稿' } },
    { type: 'turn/start', seq: 2, data: { turn: 1 } },
    { type: 'user/message', seq: 3, surfaceOp: 'append', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '开始吧' }] } },
    { type: 'assistant/message', seq: 4, data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: '我先看看。' }] } } },
    { type: 'assistant/message', seq: 5, data: { turn: 1, step: 2, message: { role: 'assistant', content: [{ type: 'text', text: '现在调用工具。' }, { type: 'tool-call', id: 'c1', name: 'read', arguments: '{}' }] } } },
    { type: 'tool/result', seq: 6, surfaceOp: 'append', data: { message: { role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: 'ok' }], isError: false } } },
    { type: 'assistant/message', seq: 7, data: { turn: 1, step: 3, message: { role: 'assistant', content: [{ type: 'text', text: '这是一份中间版本。' }] } } },
    { type: 'assistant/message', seq: 8, data: { turn: 1, step: 4, message: { role: 'assistant', content: [{ type: 'text', text: '这是最终回答。' }] } } },
    { type: 'turn/end', seq: 9, data: { turn: 1 } },
  ]
  const conversation = extractConversation(events)
  const turn = conversation.turns[0]
  assert.equal(turn.answer.text, '这是最终回答。')
  assert.deepEqual(turn.intermediate.map((step) => step.text), ['我先看看。', '现在调用工具。', '这是一份中间版本。'])
  assert.equal(conversation.stats.intermediateReplies, 3)
})

test('a tool result after an assistant text clears that text as a final answer', () => {
  const events = [
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    { type: 'user/message', seq: 2, surfaceOp: 'append', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '查一下' }] } },
    { type: 'assistant/message', seq: 3, data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: '稍等，我这就查。' }] } } },
    { type: 'tool/call', seq: 4, data: { callId: 'c1', name: 'lookup', arguments: '{}' } },
    { type: 'tool/result', seq: 5, surfaceOp: 'append', data: { message: { role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: '结果' }], isError: false } } },
    { type: 'turn/end', seq: 6, data: { turn: 1 } },
  ]
  const conversation = extractConversation(events)
  assert.equal(conversation.turns[0].answer, null)
  assert.equal(conversation.turns[0].inProgress, false)
  assert.deepEqual(conversation.turns[0].intermediate.map((step) => step.text), ['稍等，我这就查。'])
  assert.equal(conversation.turns[0].toolCalls[0].name, 'lookup')
  assert.equal(conversation.stats.finalReplies, 0)
})

test('preserves image and file attachments inline and counts them', () => {
  const conversation = extractConversation(sampleEvents({ image: true }))
  const items = conversation.turns[1].questions[0].items
  assert.equal(items.length, 2)
  assert.equal(items[0].type, 'text')
  assert.equal(items[1].type, 'image')
  assert.equal(items[1].ref.attachmentId, 'att-1')
  assert.equal(items[1].ref.name, 'painted-sky.png')
  assert.equal(items[1].ref.width, 320)
  assert.equal(items[1].ref.height, 180)
  assert.equal(conversation.stats.imageBlocks, 1)

  const withFile = extractConversation([
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    { type: 'user/message', seq: 2, surfaceOp: 'append', data: { source: { kind: 'user' }, content: [
      { type: 'text', text: '附件在这里' },
      { type: 'file', attachment: { name: 'report.pdf', mediaType: 'application/pdf', bytes: 2048 } },
    ] } },
  ])
  assert.equal(withFile.turns[0].questions[0].items[1].type, 'file')
  assert.equal(withFile.stats.fileBlocks, 1)
})

test('tool arguments and results are truncated safely on code point boundaries', () => {
  const long = '😀'.repeat(260)
  const events = [
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    { type: 'user/message', seq: 2, surfaceOp: 'append', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '跑一下' }] } },
    { type: 'assistant/message', seq: 3, data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'tool-call', id: 'c1', name: 'big', arguments: long }] } } },
    { type: 'tool/result', seq: 4, surfaceOp: 'append', data: { message: { role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: long }], isError: false } } },
  ]
  const conversation = extractConversation(events, { maxToolArgumentChars: 200, maxToolResultChars: 200 })
  const call = conversation.turns[0].toolCalls[0]
  assert.equal(call.argumentsTruncated, true)
  assert.equal(call.argumentsOriginalLength, 260)
  assert.equal([...call.arguments].length, 200)
  assert.equal(call.arguments.includes('�'), false)
  assert.equal(call.result.truncated, true)
  assert.equal(call.result.originalLength, 260)
  assert.equal([...call.result.text].length, 200)
  assert.equal(resultNoReplacement(call.result.text), true)
  assert.equal(truncateCodePoints('abc', 10).truncated, false)
})

function resultNoReplacement(value) {
  return !value.includes('\uFFFD')
}

test('plain text excerpts remove common Markdown markers and truncate by code point', () => {
  assert.equal(plainExcerpt('## 标题\n\n**加粗** 和 `代码`', 80), '标题 加粗 和 代码')
  assert.equal(plainExcerpt('```js\nconst hidden = true\n```', 40), 'const hidden = true')
  assert.equal(plainExcerpt('一二三四五六七八九十', 4), '一二三四…')
  assert.equal(questionTitle({ items: [{ type: 'text', text: '一段用于目录的提问' }] }, 6), '一段用于目录…')
  assert.equal(questionTitle({ items: [{ type: 'text', text: '   ' }] }), null)
})

test('an empty log yields an empty conversation with no capabilities', () => {
  const conversation = extractConversation([])
  assert.equal(conversation.title, null)
  assert.equal(conversation.turns.length, 0)
  assert.deepEqual(conversation.capabilities, { reasoning: false, tools: false, intermediate: false })
  assert.equal(conversation.startedAt, null)
  const summary = buildSummary(conversation)
  assert.equal(summary.stats.turns, 0)
  assert.equal(summary.title, null)
})

test('a human message without turn markers still becomes a readable turn', () => {
  const conversation = extractConversation([
    { type: 'user/message', seq: 1, time: DAY_ONE, surfaceOp: 'append', data: { source: { kind: 'goal' }, content: [{ type: 'text', text: '目标也要保留' }] } },
    { type: 'assistant/message', seq: 2, time: DAY_ONE + 1, data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: '收到目标。' }] } } },
  ])
  assert.equal(conversation.turns.length, 1)
  assert.equal(conversation.turns[0].questions[0].items[0].text, '目标也要保留')
  assert.equal(conversation.turns[0].answer.text, '收到目标。')
  assert.equal(conversation.startedAt, DAY_ONE)
})
