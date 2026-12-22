/** Labels used inside exported Word and PDF files. */

export const DOC_STRINGS = {
  zh: {
    untitled: '未命名对话',
    exportedAt: '导出时间：{date}',
    turn: '第 {n} 轮',
    turnNoun: '轮对话',
    messageNoun: '条消息',
    question: '提问',
    questionNumbered: '提问 {n}',
    answer: '回答',
    reasoning: '思考过程',
    reasoningPart: '片段 {n}',
    intermediate: '中间回复',
    intermediatePart: '草稿 {n}',
    tools: '工具调用',
    toolArgs: '参数',
    toolResult: '结果',
    toolDone: '已完成',
    toolFailed: '返回错误',
    toolWaiting: '没有返回记录',
    clipped: '原文共 {n} 字符，此处已截短。',
    noArgs: '（未记录参数）',
    emptyResult: '（空结果）',
    unfinished: '本轮没有最终回答。',
    unfinishedLive: '本轮仍在进行，以下为导出时的内容。',
    image: '图片',
    imageUnavailable: '图片未嵌入',
    file: '文件',
    pageProgress: '第 {page} 页 / 共 {total} 页',
    codeLabel: '代码',
    codeLanguage: '代码 · {lang}',
    linkUnsafe: '（链接已省略）',
    tableEmpty: '（空表格）',
    emptyDocument: '这段对话里还没有可以导出的问答。',
  },
  en: {
    untitled: 'Untitled conversation',
    exportedAt: 'Exported: {date}',
    turn: 'Turn {n}',
    turnNoun: 'turns',
    turnNounOne: 'turn',
    messageNoun: 'messages',
    messageNounOne: 'message',
    question: 'Question',
    questionNumbered: 'Question {n}',
    answer: 'Answer',
    reasoning: 'Thinking',
    reasoningPart: 'Passage {n}',
    intermediate: 'Intermediate replies',
    intermediatePart: 'Draft {n}',
    tools: 'Tool calls',
    toolArgs: 'Arguments',
    toolResult: 'Result',
    toolDone: 'Completed',
    toolFailed: 'Returned an error',
    toolWaiting: 'No result recorded',
    clipped: 'The original is {n} characters long; it is shortened here.',
    noArgs: '(No arguments recorded)',
    emptyResult: '(Empty result)',
    unfinished: 'This turn has no final reply.',
    unfinishedLive: 'This turn was still in progress. The content below is a snapshot from the export.',
    image: 'Image',
    imageUnavailable: 'Image not embedded',
    file: 'File',
    pageProgress: 'Page {page} of {total}',
    codeLabel: 'Code',
    codeLanguage: 'Code · {lang}',
    linkUnsafe: '(Link omitted)',
    tableEmpty: '(Empty table)',
    emptyDocument: 'There are no questions and answers to export yet.',
  },
}

/** Chinese uses the same noun for singular and plural; English needs a small plural helper. */
DOC_STRINGS.zh.turnNounOne = DOC_STRINGS.zh.turnNoun
DOC_STRINGS.zh.messageNounOne = DOC_STRINGS.zh.messageNoun

export function docStrings(lang) {
  return DOC_STRINGS[lang === 'en' ? 'en' : 'zh']
}

export function formatText(template, vars = {}) {
  let output = String(template ?? '')
  for (const key of Object.keys(vars)) output = output.split(`{${key}}`).join(String(vars[key]))
  return output
}

export function summaryParts(strings, counts) {
  const turns = counts.turns === 1 ? strings.turnNounOne : strings.turnNoun
  const messages = counts.messages === 1 ? strings.messageNounOne : strings.messageNoun
  return strings === DOC_STRINGS.zh
    ? [`${counts.turns} ${turns}`, `${counts.messages} ${messages}`]
    : [`${counts.turns} ${turns}`, `${counts.messages} ${messages}`]
}
