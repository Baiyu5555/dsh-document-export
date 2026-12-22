import test from 'node:test'
import assert from 'node:assert/strict'
import { inlineRuns, parseMarkdown, previewText, runsToPlainText } from '../src/markdown-model.js'

test('inline tokens become neutral styled runs and unsafe links are not linked', () => {
  const runs = inlineRuns([
    { type: 'text', text: '一段 ' },
    { type: 'strong', text: '加粗', tokens: [{ type: 'text', text: '加粗' }] },
    { type: 'text', text: '、' },
    { type: 'em', text: '斜体', tokens: [{ type: 'text', text: '斜体' }] },
    { type: 'del', text: '删除', tokens: [{ type: 'text', text: '删除' }] },
    { type: 'codespan', text: 'a_b' },
    { type: 'link', href: 'https://example.com/a', text: '链接', tokens: [{ type: 'text', text: '链接' }] },
    { type: 'link', href: 'javascript:alert(1)', text: '坏链接', tokens: [{ type: 'text', text: '坏链接' }] },
    { type: 'br' },
    { type: 'image', text: '示意图', href: 'https://example.com/x.png' },
  ], {}, { imageLabel: '图片' })
  assert.deepEqual(runs.map((run) => run.text), ['一段 ', '加粗', '、', '斜体', '删除', 'a_b', '链接', '坏链接\n[图片: 示意图]'])
  assert.equal(runs[1].bold, true)
  assert.equal(runs[3].italic, true)
  assert.equal(runs[4].strike, true)
  assert.equal(runs[5].code, true)
  assert.equal(runs[6].link, 'https://example.com/a')
  assert.equal(runs[7].link, undefined)
  assert.equal(runsToPlainText(runs), '一段 加粗、斜体删除a_b链接坏链接\n[图片: 示意图]')
})

test('parses headings, paragraphs, lists, nested lists, tasks, tables, code and quotes', () => {
  const blocks = parseMarkdown([
    '# 标题',
    '',
    '第一段  ',
    '换行',
    '',
    '- 一',
    '  - 嵌套 **二**',
    '- [x] 完成',
    '- [ ] 待办',
    '',
    '1. 甲',
    '2. 乙',
    '',
    '> 引用一段',
    '',
    '| 名称 | 值 |',
    '| :--- | ---: |',
    '| 甲 | 1 |',
    '',
    '```js',
    'const x = 1',
    '```',
    '',
    '---',
  ].join('\n'), { imageLabel: '图片' })
  assert.deepEqual(blocks.map((block) => block.type), ['heading', 'paragraph', 'list', 'list', 'blockquote', 'table', 'code', 'hr'])
  assert.equal(blocks[0].level, 1)
  assert.equal(runsToPlainText(blocks[0].runs), '标题')
  assert.equal(runsToPlainText(blocks[1].runs), '第一段\n换行')
  assert.equal(blocks[2].ordered, false)
  assert.equal(blocks[2].items.length, 3)
  assert.equal(blocks[2].items[0].runs[0].text, '一')
  assert.equal(blocks[2].items[0].children[0].type, 'list')
  assert.equal(blocks[2].items[0].children[0].items.length, 1)
  assert.equal(blocks[2].items[0].children[0].items[0].runs.find((run) => run.text === '二').bold, true)
  assert.equal(blocks[2].items[1].task, true)
  assert.equal(blocks[2].items[1].checked, true)
  assert.equal(blocks[2].items[2].checked, false)
  assert.equal(blocks[3].ordered, true)
  assert.equal(blocks[3].start, 1)
  assert.equal(blocks[4].blocks[0].type, 'paragraph')
  assert.equal(runsToPlainText(blocks[4].blocks[0].runs), '引用一段')
  assert.deepEqual(blocks[5].align, ['left', 'right'])
  assert.equal(runsToPlainText(blocks[5].header[0]), '名称')
  assert.equal(runsToPlainText(blocks[5].rows[0][1]), '1')
  assert.equal(blocks[6].lang, 'js')
  assert.equal(blocks[6].text, 'const x = 1')
  assert.equal(blocks[7].type, 'hr')
})

test('loose list items keep their following paragraphs as children', () => {
  const blocks = parseMarkdown('1. first\n\n   second paragraph\n2. next')
  assert.equal(blocks.length, 1)
  const list = blocks[0]
  assert.equal(list.items.length, 2)
  assert.equal(runsToPlainText(list.items[0].runs), 'first')
  assert.equal(list.items[0].children.length, 1)
  assert.equal(list.items[0].children[0].type, 'paragraph')
  assert.equal(runsToPlainText(list.items[0].children[0].runs), 'second paragraph')
});

test('raw HTML is kept as literal text and remote markdown images stay textual', () => {
  const blocks = parseMarkdown('<script>alert(1)</script>\n\n前 ![封面](https://example.com/a.png) 后', { imageLabel: '图片' })
  assert.equal(blocks[0].type, 'paragraph')
  assert.equal(runsToPlainText(blocks[0].runs), '<script>alert(1)</script>')
  assert.equal(runsToPlainText(blocks[1].runs), '前 [图片: 封面] 后')
})

test('empty input is safe and preview text removes markup', () => {
  assert.deepEqual(parseMarkdown(''), [])
  assert.deepEqual(parseMarkdown(null), [])
  assert.equal(previewText('## 标题\n\n**加粗** 和 `代码`'), '标题 加粗 和 代码')
  assert.equal(previewText('一二三四五六七八九十', 4), '一二三四…')
  assert.equal(previewText('```js\nconst x = 1\n```'), '')
})
