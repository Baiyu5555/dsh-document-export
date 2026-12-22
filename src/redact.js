/**
 * Conservative, local-only masking for text that people may share.
 * It is a convenience, not a guarantee: users can switch it off and should
 * still review a document before publishing it.
 */

function replaceRule(name, input, pattern, replacement, report) {
  return input.replace(pattern, (...args) => {
    // String.replace passes the whole match first, then captures, offset and
    // the original input. Rebuild the replacement through a tiny callback so
    // rules can keep surrounding labels while hiding only the value.
    const match = args[0]
    const groups = args.slice(1, -2)
    report.total++
    report.categories[name] = (report.categories[name] ?? 0) + 1
    return typeof replacement === 'function' ? replacement(match, ...groups) : replacement
  })
}

const RULES = [
  {
    name: 'privateKey',
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gu,
    replacement: '[PRIVATE_KEY]',
  },
  {
    name: 'secret',
    pattern: /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?key|private[_-]?key|password|passwd|pwd|secret|token)(["']?)(\s*[:=]\s*)(["']?)([^\s"'`,;<>]{4,})\4/giu,
    replacement: (_match, key, keyQuote, separator, valueQuote) => (
      `${key}${keyQuote}${separator}${valueQuote}[REDACTED]${valueQuote}`
    ),
  },
  {
    name: 'authorization',
    pattern: /\b(Bearer|Basic)(\s+)[A-Za-z0-9._~+\/=-]{8,}/giu,
    replacement: (_match, scheme, space) => `${scheme}${space}[TOKEN]`,
  },
  {
    name: 'token',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|sk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16})\b/gu,
    replacement: '[TOKEN]',
  },
  {
    name: 'jwt',
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/gu,
    replacement: '[TOKEN]',
  },
  {
    name: 'email',
    pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu,
    replacement: '[EMAIL]',
  },
  {
    name: 'path',
    pattern: /\b[A-Za-z]:\\[^\s"'<>|，。；）】]+/gu,
    replacement: '[PATH]',
  },
  {
    name: 'path',
    pattern: /\\\\[A-Za-z0-9._-]+\\[^\s"'<>|，。；）】]+/gu,
    replacement: '[PATH]',
  },
  {
    name: 'path',
    pattern: /(?<![\w:])\/(?:Users|home|root|etc|var|opt|mnt|Volumes|private|tmp)\/[^\s"'<>|，。；）】]+/gu,
    replacement: '[PATH]',
  },
  {
    name: 'phone',
    pattern: /(?<!\d)(?:\+?86[- ]?)?1[3-9]\d{9}(?!\d)/gu,
    replacement: '[PHONE]',
  },
  {
    name: 'phone',
    pattern: /(?<!\d)\+\d{1,3}[- ]?(?:\d[- ]?){7,14}\d(?!\d)/gu,
    replacement: '[PHONE]',
  },
  {
    name: 'ip',
    pattern: /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/gu,
    replacement: '[IP]',
  },
]

export function createRedactionReport() {
  return { total: 0, categories: {} }
}

/**
 * Mask sensitive fragments in a string. The report is updated in place.
 * @param {string} value
 * @param {{total: number, categories: Record<string, number>}} report
 */
export function redactString(value, report = createRedactionReport()) {
  if (typeof value !== 'string' || value === '') return value
  let result = value
  for (const rule of RULES) result = replaceRule(rule.name, result, rule.pattern, rule.replacement, report)
  return result
}

function redactItems(items, report) {
  return items.map((item) => {
    if (item.type === 'text') return { ...item, text: redactString(item.text, report) }
    return { ...item, ref: { ...item.ref, name: redactString(item.ref.name, report) } }
  })
}

/**
 * Return a redacted deep copy of the conversation model. Returns the original
 * model when masking is disabled.
 */
export function redactConversation(conversation, enabled) {
  const report = createRedactionReport()
  if (!enabled) return { conversation, report }
  const turns = conversation.turns.map((turn) => ({
    ...turn,
    questions: turn.questions.map((question) => ({
      ...question,
      items: redactItems(question.items, report),
    })),
    answer: turn.answer === null
      ? null
      : { ...turn.answer, text: redactString(turn.answer.text, report) },
    intermediate: turn.intermediate.map((step) => ({ ...step, text: redactString(step.text, report) })),
    reasoning: turn.reasoning.map((block) => ({ ...block, text: redactString(block.text, report) })),
    toolCalls: turn.toolCalls.map((call) => ({
      ...call,
      arguments: redactString(call.arguments, report),
      result: call.result === null
        ? null
        : { ...call.result, text: redactString(call.result.text, report) },
    })),
  }))
  return {
    conversation: {
      ...conversation,
      title: conversation.title === null ? null : redactString(conversation.title, report),
      turns,
    },
    report,
  }
}
