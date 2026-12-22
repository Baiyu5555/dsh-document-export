import test from 'node:test'
import assert from 'node:assert/strict'
import { buildMarkdown, demoteMarkdownHeadings, markdownCodeBlock } from '../src/markdown-export.js'
import { buildDocument, MIME } from '../src/production.js'
import { extractConversation } from '../src/extract.js'
import { EXPORTED_AT, inProgressEvents, sampleEvents } from './helpers.mjs'

const ALL = { format: 'md', lang: 'zh', includeReasoning: true, includeTools: true, includeIntermediate: true }

test('Markdown export is a real UTF-8 .md file with a clear outline and original formatting', async () => {
  const out = await buildDocument(extractConversation(sampleEvents()), { format: 'md', lang: 'zh', redact: true }, { exportedAt: EXPORTED_AT })
  assert.equal(out.format, 'md')
  assert.equal(out.mime, MIME.md)
  assert.equal(out.mime, 'text/markdown; charset=utf-8')
  assert.equal(out.filename, '对话记录_把一天写成一首诗_2026-12-21.md')
  const bytes = Buffer.from(out.base64, 'base64')
  assert.equal(bytes.length, out.size)
  assert.equal(out.base64, bytes.toString('base64'))
  const text = bytes.toString('utf8')
  assert.ok(text.startsWith('# 把一天写成一首诗\n\n'))
  assert.match(text, /> 导出时间：2026年12月21日 10:30 · 2 轮对话 · 4 条消息/u)
  assert.match(text, /^## 第 1 轮$/mu)
  assert.match(text, /^### 提问$/mu)
  assert.match(text, /^### 回答$/mu)
  assert.match(text, /^## 第 2 轮$/mu)
  assert.match(text, /^##### 三个步骤$/mu, 'answer headings are demoted below Question/Answer')
  assert.ok(text.includes('| 纸色 | 气质 | 适合 |'))
  assert.ok(text.includes('| :--- | :---: | ---: |'))
  assert.ok(text.includes('- [x] 可读'))
  assert.ok(text.includes('- [ ] 可打印'))
  assert.ok(text.includes('```js\nconst edition = "clearly written"\nconsole.log(edition)\n```'))
  assert.ok(text.includes('> 慢一点读，反而更快抵达。'))
  assert.equal(text.includes('思考过程'), false)
  assert.equal(text.includes('工具调用'), false)
  assert.equal(text.includes('中间回复'), false)
  assert.equal(text.includes('sk-test-1234567890abcdefghijklmnop'), false)
  assert.equal(text.includes('hello@example.com'), false)
  assert.ok(text.includes('[TOKEN]'))
  assert.ok(text.includes('[EMAIL]'))
  assert.ok(text.includes('[PATH]'))
  assert.equal(out.stats.redactions, 3)
  assert.equal(out.stats.imagesEmbedded, 0)
  assert.ok(text.endsWith('\n'))
})

test('Markdown optional sections appear in order with readable arguments and results', async () => {
  const out = await buildDocument(extractConversation(sampleEvents()), { ...ALL, redact: false }, { exportedAt: EXPORTED_AT })
  const text = Buffer.from(out.base64, 'base64').toString('utf8')
  const answerAt = text.indexOf('当然可以。把这段对话装订成册')
  const reasoningAt = text.indexOf('### 思考过程')
  const intermediateAt = text.indexOf('### 中间回复')
  const toolsAt = text.indexOf('### 工具调用')
  assert.ok(answerAt > 0 && reasoningAt > answerAt && intermediateAt > reasoningAt && toolsAt > intermediateAt)
  assert.ok(text.includes('**片段 1**'))
  assert.ok(text.includes('先想一下：用户要的是一本'))
  assert.ok(text.includes('**草稿 1**'))
  assert.ok(text.includes('过程草稿：先看看行文'))
  assert.ok(text.includes('#### read · 已完成'))
  assert.ok(text.includes('#### write · 返回错误'))
  assert.match(text, /```json\n\{\n  "file_path": "D:\\\\Users\\\\demo\\\\notes\.md"\n\}\n```/u)
  assert.ok(text.includes('**参数**'))
  assert.ok(text.includes('**结果**'))
  assert.ok(text.includes('disk full'))
  assert.equal(text.includes('RUNTIME-CONTEXT-MUST-NOT-APPEAR'), false)
  assert.equal(text.includes('REWOUND-'), false)
})

test('heading demotion skips fenced code and code fences stay safe for embedded backticks', () => {
  assert.equal(demoteMarkdownHeadings('# A\n## B\n### C\n#### D\n##### E\n###### F', 3), '#### A\n##### B\n###### C\n###### D\n###### E\n###### F')
  const source = [
    '## outside',
    '```md',
    '# not a heading',
    '## still code',
    '```',
    '~~~',
    '## tilde code',
    '~~~',
    '### after',
    '    ## indented code is not an ATX heading',
  ].join('\n')
  assert.equal(demoteMarkdownHeadings(source, 2), [
    '#### outside',
    '```md',
    '# not a heading',
    '## still code',
    '```',
    '~~~',
    '## tilde code',
    '~~~',
    '##### after',
    '    ## indented code is not an ATX heading',
  ].join('\n'))
  assert.equal(markdownCodeBlock('plain', 'text'), '```text\nplain\n```')
  assert.equal(markdownCodeBlock('```js\nx\n```', 'md'), '````md\n```js\nx\n```\n````')
  assert.equal(markdownCodeBlock('a & b', 'json'), '```json\na & b\n```')
})

test('heading demotion also covers blockquotes, list items and Setext headings', () => {
  const source = [
    '> ## 引用标题',
    '> 正文',
    '',
    '- ## 列表标题',
    '- 条目',
    '',
    'Setext 标题',
    '===========',
    '',
    'Sub',
    '---',
    '',
    '> ```md',
    '> ## not heading',
    '> ```',
    '',
    '> ### after',
  ].join('\n')
  assert.equal(demoteMarkdownHeadings(source, 3), [
    '> ##### 引用标题',
    '> 正文',
    '',
    '- ##### 列表标题',
    '- 条目',
    '',
    '#### Setext 标题',
    '',
    '##### Sub',
    '',
    '> ```md',
    '> ## not heading',
    '> ```',
    '',
    '> ###### after',
  ].join('\n'))
  // A normal paragraph followed by --- is a Setext heading, while a blank line
  // before --- makes it a thematic break and must be left alone.
  assert.equal(demoteMarkdownHeadings('正文\n---', 3), '##### 正文')
  assert.equal(demoteMarkdownHeadings('正文\n\n---', 3), '正文\n\n---')
  assert.equal(demoteMarkdownHeadings('- 项目\n  ---\n- 下一项', 3), '- ##### 项目\n- 下一项')
})

test('an in-progress English Markdown export uses singular labels and a clear snapshot note', async () => {
  const out = await buildDocument(extractConversation(inProgressEvents()), { format: 'md', lang: 'en', redact: true }, { exportedAt: EXPORTED_AT })
  assert.equal(out.filename, 'Conversation_仍在进行的一轮_2026-12-21.md')
  const text = Buffer.from(out.base64, 'base64').toString('utf8')
  assert.ok(text.includes('# 仍在进行的一轮'))
  assert.ok(text.includes('> Exported: December 21, 2026, 10:30 · 1 turn · 1 message'))
  assert.ok(text.includes('## Turn 1'))
  assert.ok(text.includes('### Question'))
  assert.ok(text.includes('### Answer'))
  assert.ok(text.includes('*This turn was still in progress. The content below is a snapshot from the export.*'))
  assert.equal(text.includes('1 turns'), false)
  assert.equal(text.includes('1 messages'), false)
})

test('Markdown represents images and files as readable placeholders, not huge data URIs', async () => {
  const conversation = extractConversation(sampleEvents({ image: true }))
  const imageData = new Map([['att-1', 'data:image/png;base64,AAAA']])
  const out = await buildDocument(conversation, { format: 'md', lang: 'zh', redact: false }, { exportedAt: EXPORTED_AT, imageData })
  const text = Buffer.from(out.base64, 'base64').toString('utf8')
  assert.ok(text.includes('[图片: painted-sky.png · 320 × 180]'))
  assert.equal(text.includes('data:image'), false)
  assert.equal(out.stats.imagesEmbedded, 0)
})

test('buildMarkdown escapes heading labels but leaves the body Markdown untouched', () => {
  const conversation = {
    title: 'A *study* [note]',
    turns: [{
      index: 1,
      questions: [{ items: [{ type: 'text', text: '### raw question heading\n\n- item one\n- item two' }] }],
      answer: { text: '## raw answer heading\n\n**bold** and [a link](https://example.com)' },
      reasoning: [], intermediate: [], toolCalls: [], inProgress: false,
    }],
    stats: { humanMessages: 1, finalReplies: 1 },
  }
  const text = buildMarkdown(conversation, { lang: 'zh', exportedAt: EXPORTED_AT })
  assert.ok(text.startsWith('# A \\*study\\* \\[note\\]'))
  assert.ok(text.includes('###### raw question heading'))
  assert.ok(text.includes('- item one\n- item two'))
  assert.ok(text.includes('##### raw answer heading'))
  assert.ok(text.includes('**bold** and [a link](https://example.com)'))
})
