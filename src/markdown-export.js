/**
 * Markdown output for notes, editors and version control.
 *
 * Questions and answers keep their original Markdown (including lists,
 * tables, code fences and links). Embedded headings are demoted so the
 * exported outline stays Turn → Question/Answer → content.
 */

import { docStrings, formatText, summaryParts } from './i18n.js'
import { formatBytes, formatDate, normalizeLang, prettyArguments } from './utils.js'

function cleanBlock(value) {
  return String(value ?? '').replace(/\r\n?/gu, '\n').replace(/^\n+|\n+$/gu, '')
}

/** Escape only what could break a heading/inline label. Normal punctuation is kept readable. */
function inlineLabel(value) {
  return String(value ?? '')
    .replace(/\r?\n/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/([\\`*_{}\[\]<>])/gu, '\\$1')
}

/**
 * Split Markdown container prefixes (blockquotes and list markers) from a
 * line. The content that remains can itself start with a heading.
 */
function splitContainerPrefix(line) {
  let index = 0
  while (index < line.length) {
    const rest = line.slice(index)
    const quote = /^ {0,3}>[ \t]?/u.exec(rest)
    if (quote !== null) {
      index += quote[0].length
      continue
    }
    const item = /^ {0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+/u.exec(rest)
    if (item !== null) {
      index += item[0].length
      continue
    }
    break
  }
  return { prefix: line.slice(0, index), content: line.slice(index) }
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/u
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u
const ATX_HEADING = /^( {0,3})(#{1,6})([ \t]+.*)$/u
const SETEXT_UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/u

/**
 * Demote ATX and Setext headings outside fenced code by `by` levels, capped
 * at h6. Headings inside blockquotes and list items are handled as well,
 * because they still join the document outline in Markdown renderers.
 */
export function demoteMarkdownHeadings(markdown, by = 3) {
  const lines = cleanBlock(markdown).split('\n')
  const output = []
  let fence = null
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const { prefix, content } = splitContainerPrefix(line)

    if (fence !== null) {
      const close = FENCE_CLOSE.exec(content)
      if (close !== null && close[1][0] === fence.character && close[1].length >= fence.length) fence = null
      output.push(line)
      continue
    }

    const opening = FENCE_OPEN.exec(content)
    if (opening !== null) {
      fence = { character: opening[1][0], length: opening[1].length }
      output.push(line)
      continue
    }

    const heading = ATX_HEADING.exec(content)
    if (heading !== null) {
      output.push(`${prefix}${heading[1]}${'#'.repeat(Math.min(6, heading[2].length + by))}${heading[3]}`)
      continue
    }

    // A non-blank paragraph line followed by === or --- is a Setext heading.
    // Convert it to demoted ATX and consume its underline.
    if (content.trim() !== '' && !/^ {4}/u.test(content) && index + 1 < lines.length) {
      const next = splitContainerPrefix(lines[index + 1])
      const underline = SETEXT_UNDERLINE.exec(next.content)
      const compatibleContainer = next.prefix === prefix || next.prefix.trim() === ''
      if (underline !== null && compatibleContainer) {
        const level = underline[1][0] === '=' ? 1 : 2
        const text = content.replace(/^ {0,3}/u, '').trimEnd()
        output.push(`${prefix}${'#'.repeat(Math.min(6, level + by))} ${text}`)
        index++
        continue
      }
    }

    output.push(line)
  }
  return output.join('\n')
}

function fenceFor(code) {
  let longest = 0
  for (const match of code.matchAll(/`+/gu)) longest = Math.max(longest, match[0].length)
  return '`'.repeat(Math.max(3, longest + 1))
}

export function markdownCodeBlock(code, language = 'text') {
  const body = cleanBlock(code)
  const fence = fenceFor(body)
  return `${fence}${language}\n${body}\n${fence}`
}

function questionItemsMarkdown(items, strings) {
  const parts = []
  for (const item of items ?? []) {
    if (item.type === 'text') {
      const text = cleanBlock(item.text)
      if (text !== '') parts.push(demoteMarkdownHeadings(text, 3))
    } else if (item.type === 'image') {
      const dims = Number.isFinite(item.ref.width) && Number.isFinite(item.ref.height)
        ? ` · ${Math.round(item.ref.width)} × ${Math.round(item.ref.height)}` : ''
      parts.push(`[${strings.image}${item.ref.name ? `: ${item.ref.name}` : ''}${dims}]`)
    } else if (item.type === 'file') {
      const bytes = formatBytes(item.ref.bytes)
      parts.push(`[${strings.file}: ${item.ref.name}${bytes === '' ? '' : ` · ${bytes}`}]`)
    }
  }
  return parts.join('\n\n')
}

function toolStatus(call, strings) {
  return call.result === null
    ? strings.toolWaiting
    : call.result.isError ? strings.toolFailed : strings.toolDone
}

/**
 * @param {object} conversation redacted conversation model, already filtered to selected turns/extras
 * @param {{lang?: string, exportedAt?: number}} options
 * @returns {string}
 */
export function buildMarkdown(conversation, options = {}) {
  const lang = normalizeLang(options.lang)
  const strings = docStrings(lang)
  const exportedAt = Number.isFinite(options.exportedAt) ? options.exportedAt : Date.now()
  const parts = []
  const add = (value) => {
    const text = cleanBlock(value)
    if (text !== '') parts.push(text)
  }

  add(`# ${inlineLabel(conversation.title?.trim() || strings.untitled)}`)
  const counts = {
    turns: conversation.turns.length,
    messages: conversation.stats.humanMessages + conversation.stats.finalReplies,
  }
  const meta = [
    formatText(strings.exportedAt, { date: formatDate(exportedAt, lang, true) }),
    ...summaryParts(strings, counts),
  ].join(' · ')
  add(`> ${meta}`)

  for (const turn of conversation.turns) {
    add(`## ${inlineLabel(formatText(strings.turn, { n: turn.index }))}`)
    const questionCount = turn.questions.length
    turn.questions.forEach((question, index) => {
      const label = questionCount > 1 ? formatText(strings.questionNumbered, { n: index + 1 }) : strings.question
      add(`### ${inlineLabel(label)}`)
      add(questionItemsMarkdown(question.items, strings))
    })
    add(`### ${inlineLabel(strings.answer)}`)
    if (turn.answer !== null) {
      add(demoteMarkdownHeadings(turn.answer.text, 3))
    } else {
      add(`*${turn.inProgress ? strings.unfinishedLive : strings.unfinished}*`)
    }

    if (options.includeReasoning && turn.reasoning.length > 0) {
      add(`### ${inlineLabel(strings.reasoning)}`)
      turn.reasoning.forEach((item, index) => {
        if (turn.reasoning.length > 1) add(`**${inlineLabel(formatText(strings.reasoningPart, { n: index + 1 }))}**`)
        add(demoteMarkdownHeadings(item.text, 3))
      })
    }

    if (options.includeIntermediate && turn.intermediate.length > 0) {
      add(`### ${inlineLabel(strings.intermediate)}`)
      turn.intermediate.forEach((item, index) => {
        add(`**${inlineLabel(formatText(strings.intermediatePart, { n: index + 1 }))}**`)
        add(demoteMarkdownHeadings(item.text, 3))
      })
    }

    if (options.includeTools && turn.toolCalls.length > 0) {
      add(`### ${inlineLabel(strings.tools)}`)
      for (const call of turn.toolCalls) {
        add(`#### ${inlineLabel(call.name || 'tool')} · ${inlineLabel(toolStatus(call, strings))}`)
        add(`**${inlineLabel(strings.toolArgs)}**`)
        const args = prettyArguments(call.arguments)
        add(args.text === '' ? strings.noArgs : markdownCodeBlock(args.text, args.isJson ? 'json' : 'text'))
        if (call.argumentsTruncated) add(`*${formatText(strings.clipped, { n: call.argumentsOriginalLength })}*`)
        add(`**${inlineLabel(strings.toolResult)}**`)
        if (call.result === null) {
          add(strings.toolWaiting)
        } else {
          add(markdownCodeBlock(call.result.text === '' ? strings.emptyResult : call.result.text, 'text'))
          if (call.result.truncated) add(`*${formatText(strings.clipped, { n: call.result.originalLength })}*`)
        }
      }
    }
  }

  return `${parts.join('\n\n')}\n`
}
