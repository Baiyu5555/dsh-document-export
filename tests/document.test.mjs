import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { extractConversation } from '../src/extract.js'
import { buildDocument, buildSummary, MIME } from '../src/production.js'
import { exportFilename, prettyArguments, safeFilenamePart } from '../src/utils.js'
import { docStrings, summaryParts } from '../src/i18n.js'
import { EXPORTED_AT, sampleEvents, inProgressEvents } from './helpers.mjs'

const BASE = { format: 'docx', lang: 'zh', includeReasoning: false, includeTools: false, includeIntermediate: false, redact: true }
const ALL = { ...BASE, includeReasoning: true, includeTools: true, includeIntermediate: true }
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')

function decodeXml(value) {
  return value
    .replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&quot;/gu, '"').replace(/&apos;/gu, "'")
    .replace(/&#(\d+);/gu, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/giu, (_m, n) => String.fromCodePoint(Number.parseInt(n, 16)))
    .replace(/&amp;/gu, '&')
}

async function docxParts(buffer) {
  const zip = await JSZip.loadAsync(buffer)
  const files = Object.keys(zip.files)
  const main = await zip.file('word/document.xml').async('string')
  const footers = []
  for (const name of files.filter((item) => /^word\/footer\d+\.xml$/u.test(item))) footers.push(await zip.file(name).async('string'))
  return { zip, files, main, footers }
}

function docText(xml) {
  return decodeXml(xml
    .replace(/<w:br[^>]*\/>/gu, '\n')
    .replace(/<w:tab[^>]*\/>/gu, '\t')
    .replace(/<\/w:p>/gu, '\n')
    .replace(/<[^>]+>/gu, ''))
}

test('default DOCX is a real zip package with a plain, structured document body', async () => {
  const conversation = extractConversation(sampleEvents())
  const result = await buildDocument(conversation, BASE, { exportedAt: EXPORTED_AT })
  const bytes = Buffer.from(result.base64, 'base64')
  assert.equal(result.format, 'docx')
  assert.equal(result.mime, MIME.docx)
  assert.equal(result.size, bytes.length)
  assert.equal(bytes.subarray(0, 2).toString('latin1'), 'PK')
  assert.match(result.filename, /^对话记录_把一天写成一首诗_2026-12-21\.docx$/u)
  const { files, main, footers } = await docxParts(bytes)
  assert.ok(files.includes('word/document.xml'))
  assert.ok(files.some((name) => name.startsWith('word/footer')))
  const text = docText(main)
  assert.match(text, /把一天写成一首诗/u)
  assert.match(text, /导出时间：2026年12月21日 10:30/u)
  assert.match(text, /2 轮对话/u)
  assert.match(text, /4 条消息/u)
  assert.match(text, /第 1 轮/u)
  assert.match(text, /第 2 轮/u)
  assert.match(text, /提问/u)
  assert.match(text, /回答/u)
  assert.match(text, /当然可以。把这段对话装订成册/u)
  assert.match(text, /它让人想到傍晚的风/u)
  assert.match(text, /纸色\s+气质\s+适合/u)
  assert.ok(main.includes('<w:tbl>'))
  assert.ok(main.includes('Heading1'))
  assert.ok(main.includes('Heading2'))
  assert.ok(main.includes('Heading4'), 'Markdown h2 becomes a Word subheading')
  const footer = footers.map(docText).join('\n')
  assert.ok(footers.some((xml) => xml.includes('PAGE') && xml.includes('NUMPAGES')), 'footer carries live page fields')
  assert.match(footer, /第/u)
  assert.match(footer, /页/u)
  assert.equal(main.includes('w:background'), false)
  assert.equal(main.includes('墨卷'), false)
})

test('DOCX line breaks and code fences survive as line breaks, not collapsed text', async () => {
  const conversation = extractConversation(sampleEvents())
  const result = await buildDocument(conversation, { ...BASE, redact: false }, { exportedAt: EXPORTED_AT })
  const { main } = await docxParts(Buffer.from(result.base64, 'base64'))
  const text = docText(main)
  assert.match(text, /const edition = "clearly written"\nconsole\.log\(edition\)/u)
  assert.match(text, /临时令牌 sk-test-1234567890abcdefghijklmnop/u)
  assert.equal(main.includes('<w:br'), true)
})

test('DOCX default edition excludes hidden extras and masks only what is rendered', async () => {
  const conversation = extractConversation(sampleEvents())
  const base = await buildDocument(conversation, BASE, { exportedAt: EXPORTED_AT })
  const { main } = await docxParts(Buffer.from(base.base64, 'base64'))
  const text = docText(main)
  assert.equal(text.includes('先想一下：用户要的是一本'), false)
  assert.equal(text.includes('TOOL-RESULT-'), false)
  assert.equal(text.includes('过程草稿：先看看行文'), false)
  assert.equal(text.includes('思考过程'), false)
  assert.equal(text.includes('工具调用'), false)
  assert.equal(text.includes('中间回复'), false)
  assert.equal(text.includes('RUNTIME-CONTEXT-MUST-NOT-APPEAR'), false)
  assert.equal(text.includes('REWOUND-'), false)
  assert.equal(base.stats.redactions, 3)
  assert.equal(text.includes('sk-test-1234567890abcdefghijklmnop'), false)
  assert.equal(text.includes('hello@example.com'), false)
  assert.equal(text.includes('D:\\Users\\demo\\note.txt'), false)
  assert.match(text, /\[TOKEN\]/u)
  assert.match(text, /\[PATH\]/u)
  assert.match(text, /\[EMAIL\]/u)
  const all = await buildDocument(conversation, ALL, { exportedAt: EXPORTED_AT })
  assert.ok(all.stats.redactions > base.stats.redactions)
})

test('DOCX optional sections are appended in a predictable order with tool details', async () => {
  const conversation = extractConversation(sampleEvents())
  const result = await buildDocument(conversation, ALL, { exportedAt: EXPORTED_AT })
  const { main } = await docxParts(Buffer.from(result.base64, 'base64'))
  const text = docText(main)
  const answerAt = text.indexOf('当然可以。把这段对话装订成册')
  const reasoningAt = text.indexOf('思考过程')
  const intermediateAt = text.indexOf('中间回复')
  const toolsAt = text.indexOf('工具调用')
  assert.ok(answerAt > 0 && reasoningAt > answerAt && intermediateAt > reasoningAt && toolsAt > intermediateAt)
  assert.match(text, /片段 1/u)
  assert.match(text, /先想一下：用户要的是一本/u)
  assert.match(text, /过程草稿：先看看行文/u)
  assert.match(text, /read\s+·\s+已完成/u)
  assert.match(text, /write\s+·\s+返回错误/u)
  assert.match(text, /"file_path": "\[PATH\]"/u)
  assert.match(text, /disk full/u)
  assert.equal(result.stats.imagesEmbedded, 0)
})

test('DOCX keeps web and email links clickable and handles emoji/CJK punctuation', async () => {
  const events = [
    { type: 'session/title', seq: 1, data: { title: '链接与符号测试' } },
    { type: 'turn/start', seq: 2, data: { turn: 1 } },
    { type: 'user/message', seq: 3, surfaceOp: 'append', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '请看 [示例](https://example.com/path?x=1&y=2) 和 [写信](mailto:test@example.com)。' }] } },
    { type: 'assistant/message', seq: 4, data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: '保留 **粗体**、*斜体*、`code` 和 😀。\n\n> 第一行\n> 第二行' }] } } },
    { type: 'turn/end', seq: 5, data: { turn: 1 } },
  ]
  const result = await buildDocument(extractConversation(events), { ...BASE, redact: false }, { exportedAt: EXPORTED_AT })
  const { zip, main } = await docxParts(Buffer.from(result.base64, 'base64'))
  const rels = await zip.file('word/_rels/document.xml.rels').async('string')
  assert.ok(rels.includes('Target="https://example.com/path?x=1&amp;y=2"'))
  assert.ok(rels.includes('Target="mailto:test@example.com"'))
  assert.ok(main.includes('<w:hyperlink'))
  assert.match(docText(main), /保留 粗体、斜体、code 和 😀。/u)
  assert.match(docText(main), /第一行/u)
  assert.match(docText(main), /第二行/u)
})

test('only the turn, Question and Answer labels are blue in the Word document', async () => {
  const conversation = extractConversation(sampleEvents())
  for (const settings of [BASE, ALL]) {
    const result = await buildDocument(conversation, { ...settings, redact: false }, { exportedAt: EXPORTED_AT })
    const { main } = await docxParts(Buffer.from(result.base64, 'base64'))
    const paragraphs = [...main.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/gu)].map((match) => match[0])
    const paragraphText = (xml) => docText(xml).replace(/\s+/gu, ' ').trim()
    const blueParagraphs = paragraphs.filter((xml) => xml.includes('w:color w:val="1F4E79"')).map(paragraphText)
    assert.deepEqual(blueParagraphs, ['第 1 轮', '提问', '回答', '第 2 轮', '提问', '回答'])
    const needles = ['当然可以。', '三个步骤', 'const edition', '纸色']
    if (settings === ALL) needles.push('先想一下：', '过程草稿：', 'read', 'disk full')
    for (const needle of needles) {
      const paragraph = paragraphs.find((xml) => paragraphText(xml).includes(needle))
      assert.ok(paragraph, `paragraph containing ${needle} should exist`)
      const colors = [...paragraph.matchAll(/<w:color w:val="([0-9A-F]{6})"\/>/gu)].map((match) => match[1])
      assert.ok(colors.length > 0, `paragraph containing ${needle} should carry explicit run colors`)
      assert.ok(colors.every((color) => color === '24292F'), `${needle} should be black, got ${colors.join(', ')}`)
    }
  }
  const linkConversation = extractConversation([
    { type: 'session/title', seq: 1, data: { title: '链接颜色' } },
    { type: 'turn/start', seq: 2, data: { turn: 1 } },
    { type: 'user/message', seq: 3, surfaceOp: 'append', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '请访问 [示例](https://example.com) 和 `code`。' }] } },
  ])
  const linked = await docxParts(Buffer.from((await buildDocument(linkConversation, { ...BASE, redact: false }, { exportedAt: EXPORTED_AT })).base64, 'base64'))
  const linkedParagraphs = [...linked.main.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/gu)].map((match) => match[0])
  const linkText = linkedParagraphs.find((xml) => docText(xml).includes('请访问'))
  assert.ok(linkText)
  const linkColors = [...linkText.matchAll(/<w:color w:val="([0-9A-F]{6})"\/>/gu)].map((match) => match[1])
  assert.ok(linkColors.length > 0)
  assert.ok(linkColors.every((color) => color === '24292F'), `links and inline code should stay black, got ${linkColors.join(', ')}`)
})

test('only the turn, Question and Answer labels use blue in the direct PDF', async () => {
  const conversation = extractConversation(sampleEvents())
  const blue = '0.12156862745098039 0.3058823529411765 0.4745098039215686 scn'
  const ink = '0.1411764705882353 0.1607843137254902 0.1843137254901961 scn'
  for (const settings of [BASE, ALL]) {
    const result = await buildDocument(conversation, { ...settings, format: 'pdf', redact: false, compress: false }, { exportedAt: EXPORTED_AT })
    const raw = Buffer.from(result.base64, 'base64').toString('latin1')
    assert.equal(raw.split(blue).length - 1, 6, '2 turns + 2 questions + 2 answers are the only blue labels')
    assert.ok(raw.includes(ink), 'ordinary dialogue content uses black fill')
  }
})

test('DOCX attachment embedding works for a real PNG and unsupported images keep a clear placeholder', async () => {
  const conversation = extractConversation(sampleEvents({ image: true }))
  const imageData = new Map([['att-1', `data:image/png;base64,${PNG_1X1.toString('base64')}`]])
  const withImage = await buildDocument(conversation, { ...BASE, redact: false }, { exportedAt: EXPORTED_AT, imageData })
  const parts = await docxParts(Buffer.from(withImage.base64, 'base64'))
  assert.ok(parts.files.includes('word/media/image1.png'))
  assert.ok(parts.main.includes('<w:drawing>'))
  assert.match(docText(parts.main), /图片 · painted-sky\.png/u)
  assert.equal(withImage.stats.imagesEmbedded, 1)

  const without = await buildDocument(conversation, BASE, { exportedAt: EXPORTED_AT })
  const noImageParts = await docxParts(Buffer.from(without.base64, 'base64'))
  assert.equal(noImageParts.files.some((name) => name.startsWith('word/media/')), false)
  assert.match(docText(noImageParts.main), /\[图片: painted-sky\.png · 320 × 180\]/u)
})

test('PDF is generated directly with embedded CJK fonts and document metadata', async () => {
  const conversation = extractConversation(sampleEvents())
  const result = await buildDocument(conversation, { ...BASE, format: 'pdf' }, { exportedAt: EXPORTED_AT })
  const bytes = Buffer.from(result.base64, 'base64')
  assert.equal(result.format, 'pdf')
  assert.equal(result.mime, 'application/pdf')
  assert.equal(bytes.length, result.size)
  assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-')
  assert.match(result.filename, /^对话记录_把一天写成一首诗_2026-12-21\.pdf$/u)
  const raw = bytes.toString('latin1')
  assert.ok(raw.includes('/Creator '))
  assert.ok(raw.includes('/Title '))
  assert.ok(raw.includes('/FontFile2'), 'a real font file is embedded')
  assert.ok(raw.includes('CIDFontType2') || raw.includes('Type0'), 'CJK text uses an embedded CID font')
  assert.ok(raw.includes('/Type /Page'))
  assert.ok((raw.match(/\/Type \/Page\b/gu) || []).length >= 1)
  assert.ok(raw.includes('%%EOF'))
  assert.equal(result.stats.imagesEmbedded, 0)
})

test('PDF optional details and embedded images are included when requested', async () => {
  const textOnly = extractConversation(sampleEvents())
  const full = await buildDocument(textOnly, { ...ALL, format: 'pdf', redact: false }, { exportedAt: EXPORTED_AT })
  assert.ok(Buffer.from(full.base64, 'base64').length > 80000)
  const imageConversation = extractConversation(sampleEvents({ image: true }))
  const imageData = new Map([['att-1', `data:image/png;base64,${PNG_1X1.toString('base64')}`]])
  const withImage = await buildDocument(imageConversation, { ...BASE, format: 'pdf', redact: false }, { exportedAt: EXPORTED_AT, imageData })
  const raw = Buffer.from(withImage.base64, 'base64').toString('latin1')
  assert.ok(raw.includes('/Subtype /Image'))
  assert.equal(withImage.stats.imagesEmbedded, 1)
})

test('a long PDF tool result is paginated into bounded code boxes instead of overflowing the footer', async () => {
  const lines = Array.from({ length: 70 }, (_, index) => `${String(index + 1).padStart(2, '0')}  result line: ${'甲'.repeat(24)} ${'lorem ipsum dolor sit amet '.repeat(3)}`)
  const events = [
    { type: 'session/title', seq: 1, data: { title: '长工具输出分页测试' } },
    { type: 'turn/start', seq: 2, data: { turn: 1 } },
    { type: 'user/message', seq: 3, surfaceOp: 'append', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '检查工具输出。' }] } },
    { type: 'assistant/message', seq: 4, data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'tool-call', id: 'c1', name: 'read', arguments: '{"path":"long.txt"}' }] } } },
    { type: 'tool/result', seq: 5, surfaceOp: 'append', data: { message: { role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: lines.join('\n') }], isError: false } } },
    { type: 'assistant/message', seq: 6, data: { turn: 1, step: 2, message: { role: 'assistant', content: [{ type: 'text', text: '检查完毕。' }] } } },
    { type: 'turn/end', seq: 7, data: { turn: 1 } },
  ]
  const result = await buildDocument(extractConversation(events), { format: 'pdf', lang: 'zh', includeTools: true, redact: false }, { exportedAt: EXPORTED_AT, imageData: new Map() })
  const raw = Buffer.from(result.base64, 'base64').toString('latin1')
  const pages = (raw.match(/\/Type \/Page\b/gu) || []).length
  assert.ok(pages >= 2, `long tool result should span pages, got ${pages}`)
})

test('both formats handle in-progress turns, empty sections, and English plural labels', async () => {
  const inProgress = extractConversation(inProgressEvents())
  const enPdf = await buildDocument(inProgress, { ...BASE, format: 'pdf', lang: 'en' }, { exportedAt: EXPORTED_AT })
  assert.equal(enPdf.format, 'pdf')
  assert.match(enPdf.filename, /^Conversation_仍在进行的一轮_2026-12-21\.pdf$/u)
  const enDocx = await buildDocument(inProgress, { ...BASE, format: 'docx', lang: 'en' }, { exportedAt: EXPORTED_AT })
  const { main } = await docxParts(Buffer.from(enDocx.base64, 'base64'))
  const text = docText(main)
  assert.match(text, /Exported: December 21, 2026, 10:30/u)
  assert.match(text, /1 turn/u)
  assert.match(text, /1 message/u)
  assert.match(text, /Turn 1/u)
  assert.match(text, /Question/u)
  assert.match(text, /Answer/u)
  assert.equal(text.includes('Question QUESTION'), false)
  assert.match(text, /still in progress/u)
  const enFull = await buildDocument(extractConversation(sampleEvents()), { ...ALL, lang: 'en' }, { exportedAt: EXPORTED_AT })
  const fullText = docText((await docxParts(Buffer.from(enFull.base64, 'base64'))).main)
  assert.match(fullText, /Draft 1/u)
  assert.match(fullText, /Thinking/u)
  assert.match(fullText, /Tool calls/u)
})

test('helpers produce safe filenames, readable JSON arguments and localized summaries', () => {
  assert.equal(safeFilenamePart('  a/b:c*d?e"f<g>h|i  '), 'a_b_c_d_e_f_g_h_i')
  assert.equal(safeFilenamePart('...   '), '')
  assert.equal(safeFilenamePart('x'.repeat(80)).length, 44)
  assert.equal(exportFilename('', EXPORTED_AT, 'zh', 'docx'), '对话记录_对话_2026-12-21.docx')
  assert.equal(exportFilename('', EXPORTED_AT, 'en', 'pdf'), 'Conversation_Conversation_2026-12-21.pdf')
  const awkward = exportFilename('一年/一天：关于 "纸色" 的对话', EXPORTED_AT, 'zh', 'docx')
  assert.match(awkward, /^对话记录_一年_一天_关于_纸色_的对话_2026-12-21\.docx$/u)
  assert.deepEqual(prettyArguments('{"a":1,"b":[true]}'), { text: '{\n  "a": 1,\n  "b": [\n    true\n  ]\n}', isJson: true })
  assert.deepEqual(prettyArguments('not json'), { text: 'not json', isJson: false })
  assert.deepEqual(prettyArguments(''), { text: '', isJson: false })
  assert.deepEqual(summaryParts(docStrings('zh'), { turns: 1, messages: 2 }), ['1 轮对话', '2 条消息'])
  assert.deepEqual(summaryParts(docStrings('en'), { turns: 1, messages: 1 }), ['1 turn', '1 message'])
  assert.deepEqual(summaryParts(docStrings('en'), { turns: 2, messages: 4 }), ['2 turns', '4 messages'])
})

test('summary exposes only counts, previews and capability flags', () => {
  const summary = buildSummary(extractConversation(sampleEvents()))
  assert.equal(summary.title, '把一天写成一首诗')
  assert.equal(summary.stats.turns, 2)
  assert.equal(summary.stats.messages, 4)
  assert.equal(summary.capabilities.reasoning, true)
  assert.equal(summary.capabilities.tools, true)
  assert.equal(summary.capabilities.intermediate, true)
  assert.equal(summary.counts.reasoningBlocks, 3)
  assert.equal(summary.counts.toolCalls, 2)
  assert.equal(summary.counts.intermediateReplies, 1)
  assert.equal(JSON.stringify(summary).includes('当然可以'), false)
  assert.equal(JSON.stringify(summary).includes('先想一下'), false)
})
