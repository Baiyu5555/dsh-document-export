/**
 * Clean, editable Word output. The document deliberately uses ordinary Word
 * paragraphs, heading styles, tables, shading and fields, with no decorative
 * cover or custom theme. It can be edited, printed and navigated like any
 * normal working document.
 */

import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  HeadingLevel,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from 'docx'
import { docStrings, formatText, summaryParts } from './i18n.js'
import { parseMarkdown } from './markdown-model.js'
import { decodeDataUri, imageSizeForLayout } from './images.js'
import { formatBytes, formatDate, normalizeLang, prettyArguments } from './utils.js'

const FONT = { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: 'Microsoft YaHei', cs: 'Calibri' }
const CODE_FONT = { ascii: 'Consolas', hAnsi: 'Consolas', eastAsia: 'Microsoft YaHei', cs: 'Consolas' }

const COLOR = {
  ink: '24292F',
  title: '111827',
  heading: '1F4E79',
  muted: '5F6B7A',
  quote: '24292F',
  link: '24292F',
  border: 'D0D7DE',
  codeBg: 'F6F8FA',
  codeBorder: 'DFE4EA',
  codeText: '24292F',
  inlineCode: '24292F',
  error: '24292F',
  errorBg: 'FFF5F4',
  errorBorder: 'F1B5AE',
  headerBg: 'F2F4F7',
}

const PAGE = { width: 11906, height: 16838, margin: 1134 }
const CONTENT_WIDTH = PAGE.width - PAGE.margin * 2

const ALIGN = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
}

function textRunFor(run, options = {}, breakBefore = false) {
  const size = options.size ?? 21
  const color = run.code ? COLOR.inlineCode : (options.color ?? COLOR.ink)
  return new TextRun({
    text: run.text,
    ...(breakBefore ? { break: 1 } : {}),
    size: run.code ? Math.max(16, size - 1) : size,
    color,
    bold: options.forceBold === true || run.bold === true,
    italics: run.italic === true,
    strike: run.strike === true,
    font: run.code ? CODE_FONT : (options.font ?? FONT),
    ...(run.link ? {
      style: 'Hyperlink',
      color: COLOR.link,
      underline: { type: UnderlineType.SINGLE, color: COLOR.link },
    } : {}),
  })
}

/** Convert neutral inline runs to docx children, keeping hyperlinks clickable. */
function inlineChildren(runs, options = {}) {
  const children = []
  for (const run of Array.isArray(runs) ? runs : []) {
    if (!run || typeof run.text !== 'string' || run.text === '') continue
    const parts = run.text.split('\n')
    for (let index = 0; index < parts.length; index++) {
      if (parts[index] === '' && index === 0) continue
      const piece = { ...run, text: parts[index] }
      if (run.link) {
        const label = textRunFor({ ...piece, link: null }, options, index > 0)
        children.push(new ExternalHyperlink({ link: run.link, children: [label] }))
      } else {
        children.push(textRunFor(piece, options, index > 0))
      }
    }
  }
  return children
}

function spacing(after = 130, before = 0, extra = {}) {
  return { after, before, line: 320, ...extra }
}

function headingParagraph(text, level, options = {}) {
  return new Paragraph({
    heading: level,
    children: [new TextRun({
      text,
      bold: true,
      size: options.size ?? 23,
      color: options.color ?? COLOR.heading,
      font: FONT,
    })],
    spacing: spacing(options.after ?? 80, options.before ?? 170, { line: options.line ?? 300 }),
    keepNext: options.keepNext !== false,
  })
}

function paragraphFromRuns(runs, ctx, options = {}) {
  const size = options.size ?? ctx.size ?? 21
  const color = options.color ?? ctx.color ?? COLOR.ink
  const left = options.left ?? ctx.indent ?? 0
  return new Paragraph({
    heading: options.heading,
    alignment: options.alignment,
    children: inlineChildren(runs, { size, color, forceBold: options.forceBold }),
    spacing: spacing(options.after ?? 130, options.before ?? 0, {
      line: options.line ?? (size <= 19 ? 300 : 320),
      ...(options.keepNext === true ? { keepNext: true } : {}),
    }),
    ...(left > 0 || options.hanging ? { indent: { left, ...(options.hanging ? { hanging: options.hanging } : {}) } } : {}),
    ...(options.keepNext === true ? { keepNext: true } : {}),
    ...(options.border ? { border: options.border } : {}),
  })
}

function documentHeading(runs, level, ctx, options = {}) {
  const headingLevel = {
    1: HeadingLevel.HEADING_3,
    2: HeadingLevel.HEADING_4,
    3: HeadingLevel.HEADING_5,
    4: HeadingLevel.HEADING_6,
    5: HeadingLevel.HEADING_6,
    6: HeadingLevel.HEADING_6,
  }[level] ?? HeadingLevel.HEADING_6
  const sizes = ctx.compact ? [24, 22, 21, 20, 20, 20] : [27, 24, 22, 21, 21, 21]
  const color = ctx.color ?? COLOR.ink
  return new Paragraph({
    heading: headingLevel,
    children: inlineChildren(runs, { size: sizes[level - 1] ?? 21, color, forceBold: true }),
    spacing: spacing(ctx.compact ? 70 : 90, ctx.compact ? 130 : 190, { line: 300 }),
    keepNext: true,
  })
}

function markerForList(block, index) {
  const item = block.items[index]
  if (item.task) return item.checked ? '☑  ' : '☐  '
  if (block.ordered) return `${block.start + index}.  `
  return '•  '
}

function renderList(block, ctx, depth) {
  const out = []
  const base = (ctx.indent ?? 0) + 240 + depth * 300
  block.items.forEach((item, index) => {
    const marker = markerForList(block, index)
    const runs = [{ text: marker, link: undefined }, ...(item.runs ?? [])]
    const children = inlineChildren(runs, { size: ctx.size ?? 21, color: ctx.color ?? COLOR.ink, forceBold: false })
    if (children.length === 0) children.push(new TextRun({ text: '', font: FONT }))
    out.push(new Paragraph({
      children,
      spacing: spacing(65, 0, { line: ctx.size <= 19 ? 290 : 305 }),
      indent: { left: base, hanging: 215 },
    }))
    const itemIndent = base
    const nestedLists = []
    const otherChildren = []
    for (const child of item.children ?? []) {
      if (child.type === 'list') nestedLists.push(child)
      else otherChildren.push(child)
    }
    if (otherChildren.length > 0) {
      out.push(...renderBlocks(otherChildren, { ...ctx, indent: itemIndent }))
    }
    for (const list of nestedLists) out.push(...renderList(list, ctx, depth + 1))
  })
  return out
}

function tableCell(content, width, alignment, header, ctx) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    shading: header ? { fill: COLOR.headerBg, type: ShadingType.CLEAR, color: 'auto' } : undefined,
    margins: { top: 75, bottom: 75, left: 110, right: 110 },
    children: [new Paragraph({
      alignment: ALIGN[alignment] ?? AlignmentType.LEFT,
      children: inlineChildren(content, { size: 19, color: COLOR.ink, forceBold: header }),
      spacing: spacing(0, 0, { line: 275 }),
    })],
  })
}

function columnWidths(block, totalWidth) {
  const columnCount = Math.max(1, block.header.length, ...block.rows.map((row) => row.length))
  const weights = Array.from({ length: columnCount }, () => 5)
  for (let column = 0; column < columnCount; column++) {
    let maxLength = 1
    for (const row of [block.header, ...block.rows]) {
      const text = (row[column] ?? []).map((run) => run.text ?? '').join('').replace(/\s+/gu, ' ').trim()
      maxLength = Math.max(maxLength, [...text].length)
    }
    weights[column] = Math.max(5, Math.min(42, maxLength * 0.9 + 3))
  }
  const sum = weights.reduce((a, b) => a + b, 0)
  const widths = weights.map((weight) => Math.floor(totalWidth * weight / sum))
  widths[widths.length - 1] += totalWidth - widths.reduce((a, b) => a + b, 0)
  return widths
}

function renderTable(block, ctx) {
  if (block.header.length === 0 && block.rows.length === 0) return []
  const totalWidth = Math.max(2400, CONTENT_WIDTH - (ctx.indent ?? 0))
  const columnCount = Math.max(1, block.header.length, ...block.rows.map((row) => row.length))
  const widths = columnWidths(block, totalWidth)
  const rows = []
  const headerCells = Array.from({ length: columnCount }, (_, index) => tableCell(
    block.header[index] ?? [{ text: '' }], widths[index], block.align[index] ?? 'left', true, ctx,
  ))
  rows.push(new TableRow({ children: headerCells, tableHeader: true, cantSplit: true }))
  for (const row of block.rows) {
    const cells = Array.from({ length: columnCount }, (_, index) => tableCell(
      row[index] ?? [{ text: '' }], widths[index], block.align[index] ?? 'left', false, ctx,
    ))
    rows.push(new TableRow({ children: cells, cantSplit: true }))
  }
  const borders = {
    top: { style: BorderStyle.SINGLE, size: 4, color: COLOR.border },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: COLOR.border },
    left: { style: BorderStyle.SINGLE, size: 4, color: COLOR.border },
    right: { style: BorderStyle.SINGLE, size: 4, color: COLOR.border },
    insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: COLOR.border },
    insideVertical: { style: BorderStyle.SINGLE, size: 4, color: COLOR.border },
  }
  return [new Table({
    rows,
    width: { size: totalWidth, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
  })]
}

function codeParagraph(text, ctx, options = {}) {
  const background = options.error ? COLOR.errorBg : COLOR.codeBg
  const border = options.error ? COLOR.errorBorder : COLOR.codeBorder
  const lines = text.replace(/\t/gu, '    ').split('\n')
  const codeRuns = lines.map((line, index) => new TextRun({
    text: line,
    ...(index > 0 ? { break: 1 } : {}),
    font: CODE_FONT,
    size: 18,
    color: options.error ? COLOR.error : COLOR.codeText,
  }))
  return new Paragraph({
    children: codeRuns,
    spacing: spacing(options.after ?? 130, options.before ?? 40, { line: 260 }),
    indent: { left: (ctx.indent ?? 0) + 160, right: 160 },
    shading: { fill: background, type: ShadingType.CLEAR, color: 'auto' },
    border: {
      top: { style: BorderStyle.SINGLE, size: 4, space: 5, color: border },
      bottom: { style: BorderStyle.SINGLE, size: 4, space: 5, color: border },
      left: { style: BorderStyle.SINGLE, size: 4, space: 5, color: border },
      right: { style: BorderStyle.SINGLE, size: 4, space: 5, color: border },
    },
    keepLines: text.split('\n').length <= 24,
  })
}

function renderCode(block, ctx) {
  const out = []
  if (block.text === '') return out
  if (block.lang && !ctx.compact) {
    out.push(new Paragraph({
      children: [new TextRun({ text: formatText(ctx.strings.codeLanguage, { lang: block.lang }), size: 16, color: COLOR.ink, font: FONT, bold: true })],
      spacing: spacing(35, 90, { line: 240 }),
      indent: { left: (ctx.indent ?? 0) + 160 },
      keepNext: true,
    }))
  }
  out.push(codeParagraph(block.text, ctx, { before: block.lang && !ctx.compact ? 0 : 50 }))
  return out
}

function renderBlocks(blocks, ctx) {
  const out = []
  for (const block of blocks ?? []) {
    if (!block) continue
    if (block.type === 'heading') {
      out.push(documentHeading(block.runs, block.level, ctx))
    } else if (block.type === 'paragraph') {
      if ((block.runs ?? []).length > 0) out.push(paragraphFromRuns(block.runs, ctx))
    } else if (block.type === 'list') {
      out.push(...renderList(block, ctx, 0))
    } else if (block.type === 'code') {
      out.push(...renderCode(block, ctx))
    } else if (block.type === 'blockquote') {
      const childCtx = { ...ctx, indent: (ctx.indent ?? 0) + 300, color: COLOR.ink }
      const nested = renderBlocks(block.blocks, childCtx)
      if (nested.length > 0) out.push(...nested)
    } else if (block.type === 'table') {
      out.push(...renderTable(block, ctx))
      out.push(new Paragraph({ children: [], spacing: spacing(0, 0, { line: 160 }) }))
    } else if (block.type === 'hr') {
      out.push(new Paragraph({
        children: [],
        spacing: spacing(100, 120, { line: 100 }),
        border: { bottom: { style: BorderStyle.SINGLE, size: 4, space: 1, color: COLOR.border } },
      }))
    }
  }
  return out
}

function renderAttachment(ref, ctx) {
  const dataUri = ctx.imageData?.get(ref.attachmentId)
  const decoded = decodeDataUri(dataUri)
  if (decoded !== null) {
    const type = decoded.mediaType === 'image/png' ? 'png'
      : decoded.mediaType === 'image/jpeg' ? 'jpg'
        : decoded.mediaType === 'image/gif' ? 'gif'
          : null
    if (type !== null) {
      try {
        const size = imageSizeForLayout(ref, decoded.buffer, decoded.mediaType)
        const scale = Math.min(1, 620 / size.width, 470 / size.height)
        const width = Math.max(1, Math.round(size.width * scale))
        const height = Math.max(1, Math.round(size.height * scale))
        const name = ref.name || ctx.strings.image
        const image = new ImageRun({
          type,
          data: decoded.buffer,
          transformation: { width, height },
          altText: { name, title: name, description: name },
        })
        return [
          new Paragraph({
            children: [image],
            spacing: spacing(45, 80, { line: 240 }),
            indent: { left: ctx.indent ?? 0 },
            keepNext: true,
          }),
          new Paragraph({
            children: [new TextRun({ text: `${ctx.strings.image} · ${name}`, size: 17, color: COLOR.ink, font: FONT })],
            spacing: spacing(115, 0, { line: 240 }),
            indent: { left: ctx.indent ?? 0 },
          }),
        ]
      } catch {
        // Fall through to the honest text placeholder below.
      }
    }
  }
  return [new Paragraph({
    children: [new TextRun({
      text: `[${ctx.strings.image}${ref.name ? `: ${ref.name}` : ''}${Number.isFinite(ref.width) && Number.isFinite(ref.height) ? ` · ${Math.round(ref.width)} × ${Math.round(ref.height)}` : ''}]`,
      size: 19,
      color: COLOR.ink,
      italics: true,
      font: FONT,
    })],
    spacing: spacing(100, 50),
    indent: { left: ctx.indent ?? 0 },
  })]
}

function renderQuestion(question, index, total, ctx) {
  const out = []
  const label = total > 1 ? formatText(ctx.strings.questionNumbered, { n: index + 1 }) : ctx.strings.question
  out.push(headingParagraph(label, HeadingLevel.HEADING_2, { size: 22, before: 155, after: 70 }))
  for (const item of question.items ?? []) {
    if (item.type === 'text') {
      out.push(...renderBlocks(parseMarkdown(item.text, { imageLabel: ctx.strings.image }), ctx))
    } else if (item.type === 'image') {
      out.push(...renderAttachment(item.ref, ctx))
    } else if (item.type === 'file') {
      const bytes = formatBytes(item.ref.bytes)
      out.push(new Paragraph({
        children: [new TextRun({
          text: `[${ctx.strings.file}: ${item.ref.name}${bytes === '' ? '' : ` · ${bytes}`}]`,
          size: 19, color: COLOR.ink, font: FONT,
        })],
        spacing: spacing(100, 50),
        indent: { left: ctx.indent ?? 0 },
      }))
    }
  }
  return out
}

function renderReasoning(turn, ctx) {
  const out = [headingParagraph(ctx.strings.reasoning, HeadingLevel.HEADING_3, { size: 21, before: 165, after: 65, color: COLOR.ink })]
  const reasoningCtx = { ...ctx, size: 19, color: COLOR.ink, compact: true, indent: 0 }
  turn.reasoning.forEach((item, index) => {
    if (turn.reasoning.length > 1) {
      out.push(new Paragraph({
        children: [new TextRun({ text: formatText(ctx.strings.reasoningPart, { n: index + 1 }), size: 17, color: COLOR.ink, font: FONT, bold: true })],
        spacing: spacing(35, 70, { line: 240 }),
        keepNext: true,
      }))
    }
    out.push(...renderBlocks(parseMarkdown(item.text, { imageLabel: ctx.strings.image }), reasoningCtx))
  })
  return out
}

function renderIntermediate(turn, ctx) {
  const out = [headingParagraph(ctx.strings.intermediate, HeadingLevel.HEADING_3, { size: 21, before: 165, after: 65, color: COLOR.ink })]
  const stepCtx = { ...ctx, size: 20, color: COLOR.quote, compact: true, indent: 0 }
  turn.intermediate.forEach((item, index) => {
    out.push(new Paragraph({
      children: [new TextRun({ text: formatText(ctx.strings.intermediatePart, { n: index + 1 }), size: 17, color: COLOR.ink, font: FONT, bold: true })],
      spacing: spacing(35, 70, { line: 240 }),
      keepNext: true,
    }))
    out.push(...renderBlocks(parseMarkdown(item.text, { imageLabel: ctx.strings.image }), stepCtx))
  })
  return out
}

function renderTools(turn, ctx) {
  const out = [headingParagraph(ctx.strings.tools, HeadingLevel.HEADING_3, { size: 21, before: 165, after: 60, color: COLOR.ink })]
  for (const call of turn.toolCalls) {
    const status = call.result === null
      ? ctx.strings.toolWaiting
      : call.result.isError ? ctx.strings.toolFailed : ctx.strings.toolDone
    out.push(new Paragraph({
      children: [
        new TextRun({ text: call.name || 'tool', bold: true, size: 21, color: COLOR.ink, font: CODE_FONT }),
        new TextRun({
          text: `  ·  ${status}`,
          size: 18,
          color: COLOR.ink,
          font: FONT,
        }),
      ],
      spacing: spacing(35, 125, { line: 280 }),
      keepNext: true,
    }))
    const args = prettyArguments(call.arguments)
    out.push(new Paragraph({
      children: [new TextRun({ text: ctx.strings.toolArgs, size: 17, color: COLOR.ink, bold: true, font: FONT })],
      spacing: spacing(20, 35, { line: 230 }),
      keepNext: true,
    }))
    if (args.text === '') {
      out.push(paragraphFromRuns([{ text: ctx.strings.noArgs, italic: true }], { ...ctx, size: 18, color: COLOR.ink }, { indent: 160 }))
    } else {
      out.push(codeParagraph(args.text, ctx, { before: 0, after: call.argumentsTruncated ? 30 : 100 }))
      if (call.argumentsTruncated) {
        out.push(paragraphFromRuns([{ text: formatText(ctx.strings.clipped, { n: call.argumentsOriginalLength }) }], { ...ctx, size: 17, color: COLOR.ink }, { indent: 160, after: 90 }))
      }
    }
    out.push(new Paragraph({
      children: [new TextRun({ text: ctx.strings.toolResult, size: 17, color: COLOR.ink, bold: true, font: FONT })],
      spacing: spacing(20, 40, { line: 230 }),
      keepNext: true,
    }))
    if (call.result === null) {
      out.push(paragraphFromRuns([{ text: ctx.strings.toolWaiting, italic: true }], { ...ctx, size: 18, color: COLOR.ink }, { indent: 160, after: 110 }))
    } else {
      out.push(codeParagraph(call.result.text === '' ? ctx.strings.emptyResult : call.result.text, ctx, {
        before: 0,
        after: call.result.truncated ? 30 : 110,
        error: call.result.isError === true,
      }))
      if (call.result.truncated) {
        out.push(paragraphFromRuns([{ text: formatText(ctx.strings.clipped, { n: call.result.originalLength }) }], { ...ctx, size: 17, color: COLOR.ink }, { indent: 160, after: 100 }))
      }
    }
  }
  return out
}

function pageFooter(strings, lang) {
  const size = 16
  const field = (value) => new TextRun({ children: [value], size, color: COLOR.muted, font: FONT })
  const label = (text) => new TextRun({ text, size, color: COLOR.muted, font: FONT })
  return new Footer({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: spacing(0, 0, { line: 220 }),
      children: lang === 'zh'
        ? [label('第 '), field(PageNumber.CURRENT), label(' 页 / 共 '), field(PageNumber.TOTAL_PAGES), label(' 页')]
        : [label('Page '), field(PageNumber.CURRENT), label(' of '), field(PageNumber.TOTAL_PAGES)],
    })],
  })
}

function titleBlocks(conversation, ctx, exportedAt) {
  const strings = ctx.strings
  const title = conversation.title?.trim() || strings.untitled
  const baseStats = {
    turns: conversation.turns.length,
    messages: conversation.stats.humanMessages + conversation.stats.finalReplies,
  }
  const meta = [
    formatText(strings.exportedAt, { date: formatDate(exportedAt, ctx.lang, true) }),
    ...summaryParts(strings, baseStats),
  ].join('   ·   ')
  return [
    new Paragraph({
      children: [new TextRun({ text: title, bold: true, size: 42, color: COLOR.title, font: FONT })],
      spacing: spacing(95, 0, { line: 500 }),
      keepNext: true,
    }),
    new Paragraph({
      children: [new TextRun({ text: meta, size: 18, color: COLOR.muted, font: FONT })],
      spacing: spacing(280, 0, { line: 250 }),
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, space: 10, color: COLOR.border } },
    }),
  ]
}

/**
 * @param {object} conversation redacted conversation model, already filtered to selected extras
 * @param {{lang?: string, exportedAt?: number, imageData?: Map<string,string>}} options
 * @returns {Promise<Buffer>}
 */
export async function buildDocx(conversation, options = {}) {
  const lang = normalizeLang(options.lang)
  const strings = docStrings(lang)
  const exportedAt = Number.isFinite(options.exportedAt) ? options.exportedAt : Date.now()
  const imageData = options.imageData instanceof Map ? options.imageData : new Map()
  const baseCtx = { lang, strings, imageData, indent: 0, size: 21, color: COLOR.ink }
  const children = titleBlocks(conversation, baseCtx, exportedAt)

  for (const turn of conversation.turns) {
    children.push(headingParagraph(
      formatText(strings.turn, { n: turn.index }),
      HeadingLevel.HEADING_1,
      { size: 28, before: turn.index === 1 ? 140 : 310, after: 90 },
    ))
    for (let index = 0; index < turn.questions.length; index++) {
      children.push(...renderQuestion(turn.questions[index], index, turn.questions.length, baseCtx))
    }
    children.push(headingParagraph(strings.answer, HeadingLevel.HEADING_2, { size: 22, before: 155, after: 70 }))
    if (turn.answer !== null) {
      children.push(...renderBlocks(parseMarkdown(turn.answer.text, { imageLabel: strings.image }), baseCtx))
    } else {
      children.push(paragraphFromRuns(
        [{ text: turn.inProgress ? strings.unfinishedLive : strings.unfinished, italic: true }],
        { ...baseCtx, size: 20, color: COLOR.ink },
        { after: 140 },
      ))
    }
    if (options.includeReasoning && turn.reasoning.length > 0) children.push(...renderReasoning(turn, baseCtx))
    if (options.includeIntermediate && turn.intermediate.length > 0) children.push(...renderIntermediate(turn, baseCtx))
    if (options.includeTools && turn.toolCalls.length > 0) children.push(...renderTools(turn, baseCtx))
  }

  const title = conversation.title?.trim() || strings.untitled
  const doc = new Document({
    creator: 'DeepSeek Harness',
    title,
    description: lang === 'zh' ? 'DeepSeek Harness 对话记录导出' : 'DeepSeek Harness conversation export',
    styles: {
      default: {
        document: {
          run: { font: FONT, size: 21, color: COLOR.ink },
          paragraph: { spacing: { line: 320, after: 130 } },
        },
      },
    },
    sections: [{
      properties: {
        page: {
          size: { width: PAGE.width, height: PAGE.height },
          margin: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin, header: 650, footer: 650 },
        },
      },
      footers: { default: pageFooter(strings, lang) },
      children,
    }],
  })
  return Packer.toBuffer(doc)
}
