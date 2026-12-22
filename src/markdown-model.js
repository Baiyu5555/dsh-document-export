/**
 * Turn practical GFM Markdown into a small renderer-neutral document model.
 * The Word and PDF builders consume the same blocks and inline runs.
 */

import { marked } from 'marked'

const MARKED_OPTIONS = Object.freeze({ gfm: true, breaks: true })

function text(value) {
  return typeof value === 'string' ? value : ''
}

function safeHref(value) {
  const href = text(value).trim()
  return /^(?:https?:|mailto:)/iu.test(href) ? href : null
}

function sameStyle(a, b) {
  return Boolean(a.bold) === Boolean(b.bold)
    && Boolean(a.italic) === Boolean(b.italic)
    && Boolean(a.strike) === Boolean(b.strike)
    && Boolean(a.code) === Boolean(b.code)
    && (a.link ?? null) === (b.link ?? null)
}

export function mergeRuns(runs) {
  const merged = []
  for (const run of runs) {
    const last = merged[merged.length - 1]
    if (last && sameStyle(last, run)) last.text += run.text
    else merged.push({ ...run })
  }
  return merged
}

/**
 * @param {readonly object[]} tokens inline Marked tokens
 * @param {object} [baseStyle]
 * @param {{imageLabel?: string}} [options]
 * @returns {{text: string, bold?: boolean, italic?: boolean, strike?: boolean, code?: boolean, link?: string}[]}
 */
export function inlineRuns(tokens, baseStyle = {}, options = {}) {
  const runs = []
  if (!Array.isArray(tokens)) return runs
  let guard = 0
  for (const token of tokens) {
    if (!token || typeof token !== 'object' || guard++ > 10000) continue
    const type = token.type
    if (type === 'text') {
      if (Array.isArray(token.tokens) && token.tokens.length > 0) {
        runs.push(...inlineRuns(token.tokens, baseStyle, options))
      } else {
        runs.push({ ...baseStyle, text: text(token.text) })
      }
    } else if (type === 'escape') {
      runs.push({ ...baseStyle, text: text(token.text) })
    } else if (type === 'strong') {
      runs.push(...inlineRuns(token.tokens?.length ? token.tokens : [{ type: 'text', text: token.text }], { ...baseStyle, bold: true }, options))
    } else if (type === 'em') {
      runs.push(...inlineRuns(token.tokens?.length ? token.tokens : [{ type: 'text', text: token.text }], { ...baseStyle, italic: true }, options))
    } else if (type === 'del') {
      runs.push(...inlineRuns(token.tokens?.length ? token.tokens : [{ type: 'text', text: token.text }], { ...baseStyle, strike: true }, options))
    } else if (type === 'codespan') {
      runs.push({ ...baseStyle, text: text(token.text), code: true })
    } else if (type === 'br') {
      runs.push({ ...baseStyle, text: '\n' })
    } else if (type === 'link') {
      const href = safeHref(token.href)
      const style = href ? { ...baseStyle, link: href } : baseStyle
      runs.push(...inlineRuns(token.tokens?.length ? token.tokens : [{ type: 'text', text: token.text }], style, options))
    } else if (type === 'image') {
      const alt = text(token.text).trim()
      const label = text(options.imageLabel) || 'Image'
      runs.push({ ...baseStyle, text: `[${label}${alt === '' ? '' : `: ${alt}`}]` })
    } else if (type === 'checkbox') {
      // The surrounding list item carries the task state.
    } else if (type === 'html') {
      runs.push({ ...baseStyle, text: text(token.text) })
    } else {
      const fallback = text(token.text ?? token.raw ?? '')
      if (fallback !== '') runs.push({ ...baseStyle, text: fallback })
    }
  }
  return mergeRuns(runs.filter((run) => run.text !== ''))
}

function cellRuns(cell, options) {
  if (Array.isArray(cell?.tokens) && cell.tokens.length > 0) {
    return inlineRuns(cell.tokens, {}, options)
  }
  return [{ text: text(cell?.text) }]
}

function parseListItems(items, options) {
  return (Array.isArray(items) ? items : []).map((item) => {
    const tokens = (Array.isArray(item.tokens) ? item.tokens : [])
      .filter((token) => token && token.type !== 'checkbox' && token.type !== 'space')
    let runs = []
    let children = []
    const first = tokens[0]
    if (first && (first.type === 'text' || first.type === 'paragraph')) {
      runs = inlineRuns(first.tokens?.length ? first.tokens : [{ type: 'text', text: first.text }], {}, options)
      children = blocksFrom(tokens.slice(1), options)
    } else {
      children = blocksFrom(tokens, options)
      if (runs.length === 0 && typeof item.text === 'string' && item.text.trim() !== '') {
        runs = [{ text: item.text.split('\n')[0] }]
      }
    }
    return {
      task: item.task === true,
      checked: item.checked === true,
      runs,
      children,
    }
  })
}

function blocksFrom(tokens, options) {
  const blocks = []
  if (!Array.isArray(tokens)) return blocks
  for (const token of tokens) {
    if (!token || typeof token !== 'object') continue
    const type = token.type
    if (type === 'space' || type === 'def') continue
    if (type === 'heading') {
      blocks.push({
        type: 'heading',
        level: Math.max(1, Math.min(6, Number(token.depth) || 1)),
        runs: inlineRuns(token.tokens?.length ? token.tokens : [{ type: 'text', text: token.text }], {}, options),
      })
    } else if (type === 'paragraph' || type === 'text' || type === 'html') {
      const runs = inlineRuns(token.tokens?.length ? token.tokens : [{ type: 'text', text: token.text ?? token.raw ?? '' }], {}, options)
      if (runs.length > 0) blocks.push({ type: 'paragraph', runs })
    } else if (type === 'list') {
      blocks.push({
        type: 'list',
        ordered: token.ordered === true,
        start: Number.isSafeInteger(Number(token.start)) ? Number(token.start) : 1,
        items: parseListItems(token.items, options),
      })
    } else if (type === 'code') {
      blocks.push({
        type: 'code',
        lang: text(token.lang).trim().slice(0, 32),
        text: text(token.text).replace(/\n+$/u, ''),
      })
    } else if (type === 'blockquote') {
      blocks.push({ type: 'blockquote', blocks: blocksFrom(token.tokens, options) })
    } else if (type === 'table') {
      blocks.push({
        type: 'table',
        align: Array.isArray(token.align) ? token.align : [],
        header: (Array.isArray(token.header) ? token.header : []).map((cell) => cellRuns(cell, options)),
        rows: (Array.isArray(token.rows) ? token.rows : []).map((row) => (
          (Array.isArray(row) ? row : []).map((cell) => cellRuns(cell, options))
        )),
      })
    } else if (type === 'hr') {
      blocks.push({ type: 'hr' })
    } else if (typeof token.text === 'string' && token.text.trim() !== '') {
      blocks.push({ type: 'paragraph', runs: [{ text: token.text }] })
    }
  }
  return blocks
}

/**
 * @param {string} markdown
 * @param {{imageLabel?: string}} [options]
 */
export function parseMarkdown(markdown, options = {}) {
  if (typeof markdown !== 'string' || markdown.trim() === '') return []
  // Marked writes its tokenizer onto the options object; always pass a fresh
  // object rather than a shared frozen one.
  return blocksFrom(marked.lexer(markdown, { ...MARKED_OPTIONS }), options)
}

export function runsToPlainText(runs) {
  return (Array.isArray(runs) ? runs : []).map((run) => text(run?.text)).join('')
}

/** Compact text preview used by summary rows; never returns markup. */
export function previewText(markdown, max = 48) {
  if (typeof markdown !== 'string') return ''
  const plain = markdown
    .replace(/```[\s\S]*?```/gu, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
    .replace(/^[ \t]{0,3}(?:#{1,6}|>|[-+*]|\d+[.)])[ \t]+/gmu, '')
    .replace(/[`*_~|]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
  const chars = [...plain]
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : plain
}
