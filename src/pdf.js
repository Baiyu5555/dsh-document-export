/**
 * Direct PDF generation with a normal, printable document layout.
 *
 * PDFKit lays the text out itself on A4 pages; no browser print dialog or
 * intermediate screenshot is involved. Chinese text is embedded with a system
 * CJK font (DengXian on Windows) and remains selectable/searchable.
 */

import fs from 'node:fs'
import PDFDocument from 'pdfkit'
import { docStrings, formatText, summaryParts } from './i18n.js'
import { mergeRuns, parseMarkdown } from './markdown-model.js'
import { decodeDataUri, imageSizeForLayout } from './images.js'
import { formatBytes, formatDate, normalizeLang, prettyArguments } from './utils.js'

const LEFT = 54
const RIGHT = 54
const TOP = 56
const BOTTOM = 58
const FOOTER_Y = 34

const COLOR = {
  ink: '#24292F',
  title: '#111827',
  heading: '#1F4E79',
  muted: '#5F6B7A',
  quote: '#24292F',
  link: '#24292F',
  border: '#D0D7DE',
  codeBg: '#F6F8FA',
  codeBorder: '#DFE4EA',
  codeText: '#24292F',
  inlineCode: '#24292F',
  error: '#24292F',
  errorBg: '#FFF5F4',
  errorBorder: '#F1B5AE',
  headerBg: '#F2F4F7',
}

function firstExisting(paths) {
  for (const candidate of paths) {
    if (!candidate) continue
    try {
      if (fs.existsSync(candidate.path) && fs.statSync(candidate.path).isFile()) return candidate
    } catch {
      // Try the next candidate.
    }
  }
  return null
}

/** Resolve regular/bold CJK fonts and a Latin monospace font from the host. */
export function resolvePdfFonts() {
  const win = process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows'
  const windowsRegular = [
    { path: `${win}\\Fonts\\Deng.ttf` },
    { path: `${win}\\Fonts\\simhei.ttf` },
    { path: `${win}\\Fonts\\msyh.ttc`, family: 'Microsoft YaHei' },
    { path: `${win}\\Fonts\\simsun.ttc`, family: 'SimSun' },
  ]
  const windowsBold = [
    { path: `${win}\\Fonts\\Dengb.ttf` },
    { path: `${win}\\Fonts\\msyhbd.ttc`, family: 'Microsoft YaHei' },
    { path: `${win}\\Fonts\\simhei.ttf` },
  ]
  const linuxRegular = [
    { path: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', family: 'Noto Sans CJK SC' },
    { path: '/usr/share/fonts/opentype/noto/NotoSansCJKsc-Regular.otf', family: 'Noto Sans CJK SC' },
    { path: '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc', family: 'Noto Sans CJK JP' },
    { path: '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc', family: 'WenQuanYi Zen Hei' },
  ]
  const linuxBold = [
    { path: '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', family: 'Noto Sans CJK SC' },
    { path: '/usr/share/fonts/opentype/noto/NotoSansCJKsc-Bold.otf', family: 'Noto Sans CJK SC' },
    { path: '/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc', family: 'Noto Sans CJK JP' },
    { path: '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc', family: 'WenQuanYi Zen Hei' },
  ]
  const macRegular = [
    { path: '/System/Library/Fonts/PingFang.ttc', family: 'PingFang SC' },
    { path: '/System/Library/Fonts/Hiragino Sans GB.ttc', family: 'Hiragino Sans GB' },
    { path: '/Library/Fonts/Arial Unicode.ttf' },
  ]
  const macBold = [
    { path: '/System/Library/Fonts/PingFang.ttc', family: 'PingFang SC' },
    { path: '/System/Library/Fonts/Hiragino Sans GB.ttc', family: 'Hiragino Sans GB' },
  ]
  const regular = firstExisting([...windowsRegular, ...linuxRegular, ...macRegular])
  if (regular === null) throw new Error('pdf-font-missing')
  const bold = firstExisting([...windowsBold, ...linuxBold, ...macBold]) ?? regular
  const mono = firstExisting([
    { path: `${win}\\Fonts\\consola.ttf` },
    { path: '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf' },
    { path: '/System/Library/Fonts/Menlo.ttc', family: 'Menlo' },
  ])
  const monoBold = firstExisting([
    { path: `${win}\\Fonts\\consolab.ttf` },
    { path: '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf' },
    { path: '/System/Library/Fonts/Menlo.ttc', family: 'Menlo' },
  ])
  return { regular, bold, mono: mono ?? regular, monoBold: monoBold ?? bold }
}

function splitRunsByLineBreak(runs) {
  const lines = [[]]
  for (const run of runs ?? []) {
    if (!run || typeof run.text !== 'string') continue
    const parts = run.text.split('\n')
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) lines.push([])
      if (parts[i] !== '') lines[lines.length - 1].push({ ...run, text: parts[i] })
    }
  }
  return lines
}

class PdfWriter {
  constructor(doc, fonts, strings, lang, imageData) {
    this.doc = doc
    this.fonts = fonts
    this.strings = strings
    this.lang = lang
    this.imageData = imageData
  }

  get contentWidth() {
    return this.doc.page.width - LEFT - RIGHT
  }

  get maxY() {
    return this.doc.page.height - BOTTOM
  }

  atTop() {
    return this.doc.y <= TOP + 1.5
  }

  ensureSpace(height) {
    if (this.doc.y + height <= this.maxY) return
    if (this.atTop()) return
    this.doc.addPage()
  }

  fontName(run, forceBold = false) {
    if (run.code) return run.bold || forceBold ? 'monobold' : 'mono'
    return run.bold || forceBold ? 'bold' : 'regular'
  }

  /** Draw one wrapped line/paragraph segment run-by-run via PDFKit's continued text. */
  drawSegments(runs, options = {}) {
    const doc = this.doc
    const merged = mergeRuns(runs.filter((run) => run && typeof run.text === 'string' && run.text !== ''))
    if (merged.length === 0) {
      doc.y += (options.size ?? 10.5) * 1.35
      return
    }
    const size = options.size ?? 10.5
    const color = options.color ?? COLOR.ink
    const x = options.x ?? LEFT
    const width = options.width ?? this.contentWidth
    const align = options.align ?? 'left'
    const lineGap = options.lineGap ?? 2.6
    const forceBold = options.forceBold === true
    for (let index = 0; index < merged.length; index++) {
      const run = merged[index]
      const first = index === 0
      const last = index === merged.length - 1
      const effectiveSize = run.code ? Math.max(8, size * 0.92) : size
      doc.font(this.fontName(run, forceBold)).fontSize(effectiveSize)
      if (run.link) doc.fillColor(COLOR.link)
      else if (run.code) doc.fillColor(COLOR.inlineCode)
      else doc.fillColor(color)
      const textOptions = {
        continued: !last,
        lineGap: first ? lineGap : undefined,
        underline: run.link ? true : undefined,
        link: run.link || undefined,
        oblique: run.italic === true || undefined,
        strike: run.strike === true || undefined,
      }
      if (first) {
        textOptions.width = width
        textOptions.align = align
      }
      if (first) doc.text(run.text, x, doc.y, textOptions)
      else doc.text(run.text, textOptions)
    }
  }

  /** Paragraph with soft/hard line breaks and a hanging-free indent. */
  writeRuns(runs, options = {}) {
    const doc = this.doc
    const indent = options.indent ?? 0
    const x = options.x ?? LEFT + indent
    const width = options.width ?? (this.contentWidth - indent)
    const size = options.size ?? 10.5
    const before = options.before ?? 0
    const after = options.after ?? 8
    if (before > 0 && !this.atTop()) doc.y += before
    const lines = splitRunsByLineBreak(runs)
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index]
      const nonempty = line.some((run) => run.text !== '')
      if (!nonempty) {
        doc.y += size * 1.36
        continue
      }
      this.drawSegments(line, {
        x,
        width,
        size,
        color: options.color ?? COLOR.ink,
        forceBold: options.forceBold === true,
        align: options.align ?? 'left',
        lineGap: options.lineGap ?? 2.6,
      })
    }
    if (after > 0) doc.y += after
  }

  heading(runs, level, ctx, options = {}) {
    const doc = this.doc
    const sizes = ctx.compact ? [12, 11.2, 10.8, 10.5, 10.5, 10.5] : [14, 12.5, 11.5, 10.8, 10.5, 10.5]
    const size = sizes[level - 1] ?? 10.5
    const color = ctx.color ?? COLOR.ink
    const plain = runs.map((run) => run.text).join('') || ' '
    doc.font('bold').fontSize(size)
    const height = doc.heightOfString(plain, { width: this.contentWidth - (ctx.indent ?? 0), lineGap: 2.2 })
    this.ensureSpace(height + (options.before ?? 8) + 28)
    if (!this.atTop()) doc.y += options.before ?? 8
    this.writeRuns(runs, {
      indent: ctx.indent ?? 0,
      size,
      color,
      forceBold: true,
      lineGap: 2.2,
      after: options.after ?? 5,
    })
  }

  paragraph(runs, ctx, options = {}) {
    this.writeRuns(runs, {
      indent: options.indent ?? ctx.indent ?? 0,
      size: options.size ?? ctx.size ?? 10.5,
      color: options.color ?? ctx.color ?? COLOR.ink,
      forceBold: options.forceBold,
      after: options.after ?? 8,
      before: options.before ?? 0,
      lineGap: options.lineGap ?? 2.6,
    })
  }

  writeList(block, ctx, depth) {
    const doc = this.doc
    const size = ctx.size ?? 10.5
    const base = LEFT + (ctx.indent ?? 0) + 10 + depth * 16
    block.items.forEach((item, index) => {
      let marker
      if (item.task) marker = item.checked ? '[x]  ' : '[ ]  '
      else if (block.ordered) marker = `${block.start + index}.  `
      else marker = '•  '
      doc.font('regular').fontSize(size)
      const markerWidth = Math.max(doc.widthOfString(marker), 10) + 2
      if (doc.y + size * 1.5 > this.maxY) doc.addPage()
      const y = doc.y
      doc.fillColor(COLOR.ink).text(marker, base, y, { lineBreak: false })
      doc.y = y
      const xText = base + markerWidth
      const width = Math.max(80, this.doc.page.width - RIGHT - xText)
      this.writeRuns(item.runs ?? [], { x: xText, width, size, color: ctx.color ?? COLOR.ink, after: 3.5, lineGap: 2.4 })
      const itemIndent = xText - LEFT
      const nested = []
      const others = []
      for (const child of item.children ?? []) {
        if (child.type === 'list') nested.push(child)
        else others.push(child)
      }
      if (others.length > 0) {
        this.writeBlocks(others, { ...ctx, indent: itemIndent })
        doc.y += 2.5
      }
      for (const list of nested) this.writeList(list, ctx, depth + 1)
    })
  }

  tableColumnWidths(block, totalWidth) {
    const columns = Math.max(1, block.header.length, ...block.rows.map((row) => row.length))
    const weights = Array.from({ length: columns }, () => 5)
    for (let column = 0; column < columns; column++) {
      let maxLength = 1
      for (const row of [block.header, ...block.rows]) {
        const text = (row[column] ?? []).map((run) => run.text ?? '').join('').replace(/\s+/gu, ' ').trim()
        maxLength = Math.max(maxLength, [...text].length)
      }
      weights[column] = Math.max(5, Math.min(42, maxLength * 0.9 + 3))
    }
    const total = weights.reduce((a, b) => a + b, 0)
    const widths = weights.map((weight) => totalWidth * weight / total)
    widths[widths.length - 1] += totalWidth - widths.reduce((a, b) => a + b, 0)
    return widths
  }

  writeTable(block, ctx) {
    const doc = this.doc
    const columns = Math.max(1, block.header.length, ...block.rows.map((row) => row.length))
    if (columns === 1 && block.header.length === 0 && block.rows.length === 0) return
    const startX = LEFT + (ctx.indent ?? 0)
    const totalWidth = Math.max(160, this.contentWidth - (ctx.indent ?? 0))
    const widths = this.tableColumnWidths(block, totalWidth)
    const paddingX = 5.5
    const paddingY = 4.2
    const bodySize = 8.8
    const headerSize = 8.8
    const lineGap = 2.1
    const align = (column) => block.align[column] ?? 'left'
    const cellText = (cell) => (cell ?? []).map((run) => run.text ?? '').join('') || ' '

    const rowHeight = (cells, isHeader) => {
      let height = 0
      for (let column = 0; column < columns; column++) {
        doc.font(isHeader ? 'bold' : 'regular').fontSize(isHeader ? headerSize : bodySize)
        height = Math.max(height, doc.heightOfString(cellText(cells[column]), {
          width: Math.max(12, widths[column] - paddingX * 2),
          lineGap,
        }))
      }
      return height + paddingY * 2
    }

    const drawRow = (cells, y, height, isHeader, tint) => {
      let x = startX
      for (let column = 0; column < columns; column++) {
        const width = widths[column]
        const fill = isHeader ? COLOR.headerBg : (tint ? '#FAFBFC' : '#FFFFFF')
        doc.save()
        doc.rect(x, y, width, height).fillColor(fill).fill()
        doc.rect(x, y, width, height).lineWidth(0.55).strokeColor(COLOR.border).stroke()
        doc.restore()
        doc.font(isHeader ? 'bold' : 'regular').fontSize(isHeader ? headerSize : bodySize).fillColor(COLOR.ink)
        doc.text(cellText(cells[column]), x + paddingX, y + paddingY, {
          width: Math.max(12, width - paddingX * 2),
          align: align(column),
          lineGap,
        })
        x += width
      }
      doc.x = startX
      doc.y = y + height
    }

    const headerHeight = rowHeight(block.header, true)
    const firstRowHeight = block.rows.length > 0 ? rowHeight(block.rows[0], false) : 0
    this.ensureSpace(headerHeight + firstRowHeight + 6)
    let y = doc.y
    drawRow(block.header, y, headerHeight, true, false)
    y += headerHeight
    block.rows.forEach((row, index) => {
      const height = rowHeight(row, false)
      if (y + height > this.maxY) {
        doc.addPage()
        y = doc.y
        drawRow(block.header, y, headerHeight, true, false)
        y += headerHeight
      }
      drawRow(row, y, height, false, index % 2 === 1)
      y += height
    })
    doc.x = LEFT
    doc.y = y + 9
  }

  codeSetup(ctx) {
    const indent = ctx.indent ?? 0
    return {
      indent,
      x: LEFT + indent,
      width: Math.max(120, this.contentWidth - indent),
      innerWidth: Math.max(100, this.contentWidth - indent - 16),
      padding: 8.4,
      size: 8.3,
      lineGap: 1.8,
    }
  }

  drawCodeBox(code, lang, ctx, options = {}) {
    const doc = this.doc
    const box = this.codeSetup(ctx)
    const hasCjk = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/u.test(code)
    const fontName = hasCjk ? 'regular' : 'mono'
    const isError = options.error === true
    const background = isError ? COLOR.errorBg : COLOR.codeBg
    const border = isError ? COLOR.errorBorder : COLOR.codeBorder
    const foreground = isError ? COLOR.error : COLOR.codeText
    const label = lang && !ctx.compact ? formatText(this.strings.codeLanguage, { lang }) : ''
    const labelHeight = label ? 12 : 0
    doc.font(fontName).fontSize(box.size)
    const textHeight = doc.heightOfString(code === '' ? ' ' : code, { width: box.innerWidth, lineGap: box.lineGap })
    const boxHeight = textHeight + box.padding * 2 + labelHeight
    const y = doc.y
    doc.save()
    doc.roundedRect(box.x, y, box.width, boxHeight, 4).fillColor(background).fill()
    doc.lineWidth(0.6).strokeColor(border).roundedRect(box.x, y, box.width, boxHeight, 4).stroke()
    doc.restore()
    let textY = y + box.padding
    if (label) {
      doc.font('regular').fontSize(7.5).fillColor(COLOR.ink).text(label, box.x + box.padding, textY, { lineBreak: false })
      textY += labelHeight
    }
    doc.font(fontName).fontSize(box.size).fillColor(foreground).text(code === '' ? ' ' : code, box.x + box.padding, textY, {
      width: box.innerWidth,
      lineGap: box.lineGap,
    })
    doc.x = LEFT
    doc.y = y + boxHeight + 8
  }

  writeCode(block, ctx, options = {}) {
    const doc = this.doc
    const code = String(block.text ?? '').replace(/\t/gu, '    ')
    if (code.trim() === '') return
    const box = this.codeSetup(ctx)
    const hasCjk = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/u.test(code)
    const fontName = hasCjk ? 'regular' : 'mono'
    const label = block.lang && !ctx.compact ? formatText(this.strings.codeLanguage, { lang: block.lang }) : ''
    const labelHeight = label ? 12 : 0
    doc.font(fontName).fontSize(box.size)
    const fullHeight = doc.heightOfString(code, { width: box.innerWidth, lineGap: box.lineGap }) + box.padding * 2 + labelHeight
    if (fullHeight <= this.maxY - TOP && doc.y + fullHeight + 6 > this.maxY) doc.addPage()

    const lines = code.split('\n')
    let chunk = []
    if (doc.y + fullHeight + 6 <= this.maxY) {
      this.drawCodeBox(code, block.lang, ctx, options)
      return
    }
    if (doc.y > TOP + 1.5) doc.addPage()
    const available = this.maxY - TOP - box.padding * 2 - labelHeight - 4
    let index = 0
    let firstChunk = true
    while (index < lines.length) {
      const candidate = [...chunk, lines[index]].join('\n')
      const height = doc.font(fontName).fontSize(box.size).heightOfString(candidate, { width: box.innerWidth, lineGap: box.lineGap })
      if (height > available && chunk.length > 0) {
        this.drawCodeBox(chunk.join('\n'), firstChunk ? block.lang : '', ctx, options)
        firstChunk = false
        chunk = []
        doc.addPage()
        continue
      }
      chunk.push(lines[index])
      index++
    }
    if (chunk.length > 0) this.drawCodeBox(chunk.join('\n'), firstChunk ? block.lang : '', ctx, options)
  }

  /** Keep a small "Arguments"/"Result" label with the start of its code box. */
  ensureCodeStartSpace(text, ctx, labelHeight = 14) {
    const doc = this.doc
    const box = this.codeSetup(ctx)
    const hasCjk = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/u.test(text)
    const fontName = hasCjk ? 'regular' : 'mono'
    doc.font(fontName).fontSize(box.size)
    const fullHeight = doc.heightOfString(text === '' ? ' ' : text, { width: box.innerWidth, lineGap: box.lineGap }) + box.padding * 2
    const fitsOnePage = fullHeight + 8 <= this.maxY - TOP
    // A one-page block keeps its label together with the whole box. A
    // multi-page block only needs the label and the start of the first chunk.
    const wanted = fitsOnePage ? fullHeight + 8 : 120
    if (doc.y + labelHeight + wanted > this.maxY && !this.atTop()) doc.addPage()
  }

  writeImage(ref, ctx) {
    const doc = this.doc
    const decoded = decodeDataUri(this.imageData.get(ref.attachmentId))
    const supported = decoded !== null && (decoded.mediaType === 'image/png' || decoded.mediaType === 'image/jpeg')
    if (supported) {
      try {
        const natural = imageSizeForLayout(ref, decoded.buffer, decoded.mediaType)
        const maxWidth = this.contentWidth - (ctx.indent ?? 0)
        const maxHeight = 330
        const naturalWidth = Math.max(1, natural.width * 0.75)
        const naturalHeight = Math.max(1, natural.height * 0.75)
        const scale = Math.min(1, maxWidth / naturalWidth, maxHeight / naturalHeight)
        const width = Math.max(1, naturalWidth * scale)
        const height = Math.max(1, naturalHeight * scale)
        this.ensureSpace(height + 24)
        const x = LEFT + (ctx.indent ?? 0)
        const y = doc.y
        doc.image(decoded.buffer, x, y, { width, height })
        doc.x = LEFT
        doc.y = y + height + 4
        this.writeRuns([{ text: `${this.strings.image} · ${ref.name || this.strings.image}` }], {
          indent: ctx.indent ?? 0, size: 8.2, color: COLOR.ink, after: 7, lineGap: 1.5,
        })
        return
      } catch {
        // Fall through to the honest text placeholder.
      }
    }
    const dimensions = Number.isFinite(ref.width) && Number.isFinite(ref.height)
      ? ` · ${Math.round(ref.width)} × ${Math.round(ref.height)}` : ''
    this.writeRuns([{ text: `[${this.strings.image}${ref.name ? `: ${ref.name}` : ''}${dimensions}]`, italic: true }], {
      indent: ctx.indent ?? 0, size: 9.4, color: COLOR.ink, after: 7,
    })
  }

  writeBlocks(blocks, ctx) {
    const doc = this.doc
    for (const block of blocks ?? []) {
      if (!block) continue
      if (block.type === 'heading') {
        this.heading(block.runs, block.level, ctx, { before: ctx.compact ? 7 : 10, after: ctx.compact ? 3 : 4 })
      } else if (block.type === 'paragraph') {
        this.writeRuns(block.runs, { indent: ctx.indent ?? 0, size: ctx.size ?? 10.5, color: ctx.color ?? COLOR.ink, after: 7.3, lineGap: 2.6 })
      } else if (block.type === 'list') {
        this.writeList(block, ctx, 0)
        doc.y += 2
      } else if (block.type === 'code') {
        this.writeCode(block, ctx)
      } else if (block.type === 'blockquote') {
        this.writeBlocks(block.blocks, { ...ctx, indent: (ctx.indent ?? 0) + 14, color: COLOR.ink })
        doc.y += 2
      } else if (block.type === 'table') {
        this.writeTable(block, ctx)
      } else if (block.type === 'hr') {
        this.ensureSpace(14)
        doc.y += 3
        doc.save().moveTo(LEFT + (ctx.indent ?? 0), doc.y).lineTo(doc.page.width - RIGHT, doc.y).lineWidth(0.6).strokeColor(COLOR.border).stroke().restore()
        doc.y += 11
      }
    }
  }

  sectionHeading(text, level, options = {}) {
    const size = options.size ?? 11.5
    const doc = this.doc
    doc.font('bold').fontSize(size)
    const height = doc.heightOfString(text, { width: this.contentWidth, lineGap: 2 })
    this.ensureSpace(height + (options.before ?? 12) + 24)
    if (!this.atTop()) doc.y += options.before ?? 12
    this.writeRuns([{ text }], { size, color: options.color ?? COLOR.ink, forceBold: true, after: options.after ?? 6, lineGap: 2 })
  }

  writeTitle(conversation, exportedAt) {
    const strings = this.strings
    const title = conversation.title?.trim() || strings.untitled
    this.writeRuns([{ text: title }], { size: 20, color: COLOR.title, forceBold: true, after: 6, lineGap: 2.5 })
    const counts = {
      turns: conversation.turns.length,
      messages: conversation.stats.humanMessages + conversation.stats.finalReplies,
    }
    const meta = [
      formatText(strings.exportedAt, { date: formatDate(exportedAt, this.lang, true) }),
      ...summaryParts(strings, counts),
    ].join('   ·   ')
    this.writeRuns([{ text: meta }], { size: 8.8, color: COLOR.muted, after: 10, lineGap: 2 })
    const doc = this.doc
    doc.save().moveTo(LEFT, doc.y).lineTo(doc.page.width - RIGHT, doc.y).lineWidth(0.8).strokeColor(COLOR.border).stroke().restore()
    doc.y += 17
  }

  writeQuestion(question, index, total, ctx) {
    const label = total > 1 ? formatText(this.strings.questionNumbered, { n: index + 1 }) : this.strings.question
    this.sectionHeading(label, 2, { size: 11.2, before: 10, after: 5, color: COLOR.heading })
    for (const item of question.items ?? []) {
      if (item.type === 'text') {
        this.writeBlocks(parseMarkdown(item.text, { imageLabel: this.strings.image }), ctx)
      } else if (item.type === 'image') {
        this.writeImage(item.ref, ctx)
      } else if (item.type === 'file') {
        const bytes = formatBytes(item.ref.bytes)
        this.writeRuns([{ text: `[${this.strings.file}: ${item.ref.name}${bytes === '' ? '' : ` · ${bytes}`}]` }], {
          indent: ctx.indent ?? 0, size: 9.4, color: COLOR.ink, after: 7,
        })
      }
    }
  }

  writeReasoning(turn, ctx) {
    this.sectionHeading(this.strings.reasoning, 3, { size: 10.5, color: COLOR.ink, before: 12, after: 4 })
    const childCtx = { ...ctx, size: 9.5, color: COLOR.ink, compact: true, indent: 0 }
    turn.reasoning.forEach((item, index) => {
      if (turn.reasoning.length > 1) {
        this.writeRuns([{ text: formatText(this.strings.reasoningPart, { n: index + 1 }) }], { size: 8.2, color: COLOR.ink, forceBold: true, before: 3, after: 2, lineGap: 1.8 })
      }
      this.writeBlocks(parseMarkdown(item.text, { imageLabel: this.strings.image }), childCtx)
    })
  }

  writeIntermediate(turn, ctx) {
    this.sectionHeading(this.strings.intermediate, 3, { size: 10.5, color: COLOR.ink, before: 12, after: 4 })
    const childCtx = { ...ctx, size: 10, color: COLOR.ink, compact: true, indent: 0 }
    turn.intermediate.forEach((item, index) => {
      this.writeRuns([{ text: formatText(this.strings.intermediatePart, { n: index + 1 }) }], { size: 8.2, color: COLOR.ink, forceBold: true, before: 3, after: 2, lineGap: 1.8 })
      this.writeBlocks(parseMarkdown(item.text, { imageLabel: this.strings.image }), childCtx)
    })
  }

  writeTools(turn, ctx) {
    this.sectionHeading(this.strings.tools, 3, { size: 10.5, color: COLOR.ink, before: 12, after: 4 })
    for (const call of turn.toolCalls) {
      const status = call.result === null
        ? this.strings.toolWaiting
        : call.result.isError ? this.strings.toolFailed : this.strings.toolDone
      this.ensureSpace(36)
      const doc = this.doc
      const y = doc.y
      doc.font('monobold').fontSize(10).fillColor(COLOR.ink).text(call.name || 'tool', LEFT, y, { lineBreak: false })
      doc.font('regular').fontSize(8.6).fillColor(COLOR.ink).text(`  ·  ${status}`, { lineBreak: false })
      doc.x = LEFT
      doc.y = y + 14
      const args = prettyArguments(call.arguments)
      if (args.text === '') {
        this.writeRuns([{ text: this.strings.toolArgs }], { size: 8.2, color: COLOR.ink, forceBold: true, after: 2.5, lineGap: 1.6 })
        this.writeRuns([{ text: this.strings.noArgs, italic: true }], { indent: 14, size: 9, color: COLOR.ink, after: 6 })
      } else {
        const codeCtx = { ...ctx, indent: 0, compact: true }
        this.ensureCodeStartSpace(args.text, codeCtx)
        this.writeRuns([{ text: this.strings.toolArgs }], { size: 8.2, color: COLOR.ink, forceBold: true, after: 2.5, lineGap: 1.6 })
        this.writeCode({ text: args.text, lang: '' }, codeCtx)
        if (call.argumentsTruncated) {
          this.writeRuns([{ text: formatText(this.strings.clipped, { n: call.argumentsOriginalLength }) }], { indent: 14, size: 8, color: COLOR.ink, after: 4, lineGap: 1.5 })
        }
      }
      if (call.result === null) {
        this.writeRuns([{ text: this.strings.toolResult }], { size: 8.2, color: COLOR.ink, forceBold: true, before: 2, after: 2.5, lineGap: 1.6 })
        this.writeRuns([{ text: this.strings.toolWaiting, italic: true }], { indent: 14, size: 9, color: COLOR.ink, after: 6 })
      } else if (call.result.isError) {
        const resultText = call.result.text === '' ? this.strings.emptyResult : call.result.text
        const codeCtx = { ...ctx, indent: 0, compact: true }
        if (doc.y > TOP + 1.5) doc.y += 2
        this.ensureCodeStartSpace(resultText, codeCtx)
        this.writeRuns([{ text: this.strings.toolResult }], { size: 8.2, color: COLOR.ink, forceBold: true, before: 2, after: 2.5, lineGap: 1.6 })
        this.writeCode({ text: resultText, lang: '' }, codeCtx, { error: true })
        if (call.result.truncated) this.writeRuns([{ text: formatText(this.strings.clipped, { n: call.result.originalLength }) }], { indent: 14, size: 8, color: COLOR.ink, after: 4, lineGap: 1.5 })
      } else {
        const resultText = call.result.text === '' ? this.strings.emptyResult : call.result.text
        const codeCtx = { ...ctx, indent: 0, compact: true }
        this.ensureCodeStartSpace(resultText, codeCtx)
        this.writeRuns([{ text: this.strings.toolResult }], { size: 8.2, color: COLOR.ink, forceBold: true, before: 2, after: 2.5, lineGap: 1.6 })
        this.writeCode({ text: resultText, lang: '' }, codeCtx)
        if (call.result.truncated) this.writeRuns([{ text: formatText(this.strings.clipped, { n: call.result.originalLength }) }], { indent: 14, size: 8, color: COLOR.ink, after: 4, lineGap: 1.5 })
      }
    }
  }

  finishPageNumbers() {
    const doc = this.doc
    const range = doc.bufferedPageRange()
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i)
      const previousBottom = doc.page.margins.bottom
      doc.page.margins.bottom = 0
      const label = formatText(this.strings.pageProgress, { page: i + 1, total: range.count })
      doc.font('regular').fontSize(8).fillColor(COLOR.muted).text(label, LEFT, doc.page.height - FOOTER_Y, {
        width: this.contentWidth, align: 'center', lineBreak: false,
      })
      doc.page.margins.bottom = previousBottom
    }
  }
}

/**
 * @param {object} conversation redacted conversation model, already filtered to selected extras
 * @param {{lang?: string, exportedAt?: number, imageData?: Map<string,string>}} options
 * @returns {Promise<Buffer>}
 */
export async function buildPdf(conversation, options = {}) {
  const lang = normalizeLang(options.lang)
  const strings = docStrings(lang)
  const exportedAt = Number.isFinite(options.exportedAt) ? options.exportedAt : Date.now()
  const fonts = resolvePdfFonts()
  const imageData = options.imageData instanceof Map ? options.imageData : new Map()
  const title = conversation.title?.trim() || strings.untitled
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: TOP, bottom: BOTTOM, left: LEFT, right: RIGHT },
    autoFirstPage: false,
    bufferPages: true,
    compress: options.compress !== false,
    info: {
      Title: title,
      Author: 'DeepSeek Harness',
      Creator: 'DeepSeek Harness Document Export',
      Subject: lang === 'zh' ? 'DeepSeek Harness 对话记录' : 'DeepSeek Harness conversation record',
    },
  })
  const chunks = []
  const completion = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  doc.registerFont('regular', fonts.regular.path, fonts.regular.family)
  doc.registerFont('bold', fonts.bold.path, fonts.bold.family)
  doc.registerFont('mono', fonts.mono.path, fonts.mono.family)
  doc.registerFont('monobold', fonts.monoBold.path, fonts.monoBold.family)
  doc.addPage()
  const writer = new PdfWriter(doc, fonts, strings, lang, imageData)
  const baseCtx = { indent: 0, size: 10.5, color: COLOR.ink }
  writer.writeTitle(conversation, exportedAt)

  for (const turn of conversation.turns) {
    writer.sectionHeading(formatText(strings.turn, { n: turn.index }), 1, {
      size: 14, before: turn.index === 1 ? 5 : 18, after: 6, color: COLOR.heading,
    })
    for (let index = 0; index < turn.questions.length; index++) {
      writer.writeQuestion(turn.questions[index], index, turn.questions.length, baseCtx)
    }
    writer.sectionHeading(strings.answer, 2, { size: 11.2, before: 10, after: 5, color: COLOR.heading })
    if (turn.answer !== null) {
      writer.writeBlocks(parseMarkdown(turn.answer.text, { imageLabel: strings.image }), baseCtx)
    } else {
      writer.writeRuns([{ text: turn.inProgress ? strings.unfinishedLive : strings.unfinished, italic: true }], {
        size: 10, color: COLOR.ink, after: 9,
      })
    }
    if (options.includeReasoning && turn.reasoning.length > 0) writer.writeReasoning(turn, baseCtx)
    if (options.includeIntermediate && turn.intermediate.length > 0) writer.writeIntermediate(turn, baseCtx)
    if (options.includeTools && turn.toolCalls.length > 0) writer.writeTools(turn, baseCtx)
  }
  writer.finishPageNumbers()
  doc.end()
  return completion
}
