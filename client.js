/*
 * Conversation document export — Web client.
 *
 * A plain utility dialog: Word (.docx), PDF (.pdf) or Markdown (.md), a
 * turn-range picker, a few content options and a direct file download. It
 * intentionally avoids decorative themes or branding.
 */

window.__ModuleLoader__.load({
  id: '@local/dsh-document-export',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const { useEffect, useRef, useState } = React
    const useLocaleStore = typeof React.useSyncExternalStore === 'function'
      ? React.useSyncExternalStore
      : (_subscribe, getSnapshot) => getSnapshot()

    const NS = 'document-export'
    const EMPTY_SNAPSHOT = { revision: 0 }
    const SUMMARY_PATH = '/api/document-export.summary'
    const BUILD_PATH = '/api/document-export.build'
    const STYLE_ID = 'document-export/ui'

    const DICT = {
      zh: {
        entryLabel: '导出对话',
        entryTitle: '导出对话为 Word、PDF 或 Markdown 文档',
        dialogTitle: '导出对话',
        dialogSubtitle: '选择文件格式、导出范围和包含的内容，直接下载文档。',
        close: '关闭',
        loading: '正在读取当前对话…',
        retry: '重试',
        loadErrorTitle: '无法读取当前对话',
        loadErrorBody: '暂时无法读取当前对话：{detail}',
        unknownError: '未知错误',
        untitled: '未命名对话',
        docLabel: '当前对话',
        statTurns: '{n} 轮对话',
        statTurnsOne: '1 轮对话',
        statMessages: '{n} 条消息',
        statMessagesOne: '1 条消息',
        summaryLive: '这段对话仍在进行，导出的是此时的记录。',
        formatTitle: '文件格式',
        formatDocx: 'Word 文档',
        formatDocxTag: '.docx',
        formatDocxHint: '可编辑，适合整理笔记、继续修改。',
        formatPdf: 'PDF 文档',
        formatPdfTag: '.pdf',
        formatPdfHint: '版式固定，适合阅读、打印或提交。',
        formatMd: 'Markdown 文档',
        formatMdTag: '.md',
        formatMdHint: '纯文本，适合笔记软件和继续编辑。',
        scopeTitle: '导出范围',
        scopeAll: '全部',
        scopeFirst: '前几轮',
        scopeLast: '后几轮',
        scopeCustom: '自选轮次',
        scopeAllHint: '将导出全部 {n} 轮对话。',
        scopeFirstPrefix: '前',
        scopeLastPrefix: '后',
        scopeUnit: '轮',
        scopeFirstHint: '将导出第 1–{n} 轮。',
        scopeLastHint: '将导出第 {start}–{total} 轮。',
        scopeFirstHintOne: '将导出第 1 轮。',
        scopeLastHintOne: '将导出第 {n} 轮。',
        scopeCustomHint: '勾选需要导出的轮次，可以只保留中间的若干轮。',
        scopeSelected: '已选 {n} / {total} 轮',
        scopeTurnLabel: '第 {n} 轮',
        scopeCountAria: '要导出的轮数',
        scopeTurnsAria: '选择要导出的轮次',
        scopeNoPreview: '（无文字预览）',
        scopePick: '请至少选择一轮对话。',
        scopeSelectAll: '全选',
        scopeClear: '清空',
        contentTitle: '包含内容',
        contentHint: '默认只包含提问和最终回答。',
        optionReasoning: '包含思考过程',
        optionReasoningHint: '在回答后附上思考内容。',
        optionTools: '包含工具调用',
        optionToolsHint: '附上工具参数和结果。',
        optionIntermediate: '包含中间回复',
        optionIntermediateHint: '附上工具调用之间的助手文字。',
        optionRedact: '遮掩敏感信息',
        optionRedactHint: '隐藏常见密钥、令牌、邮箱和本地路径。',
        availableReasoning: '{n} 段',
        availableReasoningOne: '1 段',
        availableTools: '{n} 次',
        availableToolsOne: '1 次',
        availableIntermediate: '{n} 段',
        availableIntermediateOne: '1 段',
        unavailableReasoning: '没有思考内容',
        unavailableTools: '没有工具调用',
        unavailableIntermediate: '没有中间回复',
        privacy: '文件在本机生成，不会上传对话。',
        cancel: '取消',
        exportDocx: '导出 .docx',
        exportPdf: '导出 .pdf',
        exportMd: '导出 .md',
        exporting: '正在生成…',
        successFile: '已生成「{file}」。保存位置以浏览器保存窗口为准，也可查看下载内容。',
        successRedacted: '已遮掩 {n} 处敏感信息。',
        successRedactedOne: '已遮掩 1 处敏感信息。',
        errorRequest: '请求失败（HTTP {status}）{detail}',
        errorBadResponse: '本机返回了无法识别的内容，请再试一次。',
        networkError: '无法连接本机导出服务，请稍后重试。',
        errorEmpty: '这段对话里还没有可以导出的问答。',
        errorBuild: '生成文档时出了点问题，请再试一次。',
        emptyTitle: '暂无可导出的对话',
        emptyHint: '这段对话里还没有提问和回答。先聊一句，再回来导出。',
      },
      en: {
        entryLabel: 'Export conversation',
        entryTitle: 'Export this conversation as a Word, PDF or Markdown document',
        dialogTitle: 'Export conversation',
        dialogSubtitle: 'Choose a format, range and what to include, then download the document.',
        close: 'Close',
        loading: 'Reading the current conversation…',
        retry: 'Try again',
        loadErrorTitle: 'Could not read this conversation',
        loadErrorBody: 'Could not read this conversation right now: {detail}',
        unknownError: 'Unknown error',
        untitled: 'Untitled conversation',
        docLabel: 'Current conversation',
        statTurns: '{n} turns',
        statTurnsOne: '1 turn',
        statMessages: '{n} messages',
        statMessagesOne: '1 message',
        summaryLive: 'This conversation is still in progress. The export is a snapshot of this moment.',
        formatTitle: 'File format',
        formatDocx: 'Word document',
        formatDocxTag: '.docx',
        formatDocxHint: 'Editable — good for notes and further changes.',
        formatPdf: 'PDF document',
        formatPdfTag: '.pdf',
        formatPdfHint: 'Fixed layout — good for reading, printing or submission.',
        formatMd: 'Markdown document',
        formatMdTag: '.md',
        formatMdHint: 'Plain text — good for notes apps and further editing.',
        scopeTitle: 'Conversation range',
        scopeAll: 'All',
        scopeFirst: 'First turns',
        scopeLast: 'Last turns',
        scopeCustom: 'Pick turns',
        scopeAllHint: 'Export all {n} turns.',
        scopeFirstPrefix: 'First',
        scopeLastPrefix: 'Last',
        scopeUnit: 'turns',
        scopeFirstHint: 'Turns 1–{n} will be exported.',
        scopeLastHint: 'Turns {start}–{total} will be exported.',
        scopeFirstHintOne: 'Turn 1 will be exported.',
        scopeLastHintOne: 'Turn {n} will be exported.',
        scopeCustomHint: 'Tick the turns to keep. You can export just a block from the middle.',
        scopeSelected: '{n} of {total} turns selected',
        scopeTurnLabel: 'Turn {n}',
        scopeCountAria: 'Number of turns to export',
        scopeTurnsAria: 'Choose the turns to export',
        scopeNoPreview: '(No text preview)',
        scopePick: 'Select at least one turn.',
        scopeSelectAll: 'Select all',
        scopeClear: 'Clear',
        contentTitle: 'What to include',
        contentHint: 'Questions and final answers are included by default.',
        optionReasoning: 'Include thinking',
        optionReasoningHint: 'Add the thinking text after each answer.',
        optionTools: 'Include tool calls',
        optionToolsHint: 'Add tool arguments and results.',
        optionIntermediate: 'Include intermediate replies',
        optionIntermediateHint: 'Add assistant text written between tool calls.',
        optionRedact: 'Mask sensitive details',
        optionRedactHint: 'Hide common keys, tokens, emails and local paths.',
        availableReasoning: '{n} passages',
        availableReasoningOne: '1 passage',
        availableTools: '{n} calls',
        availableToolsOne: '1 call',
        availableIntermediate: '{n} drafts',
        availableIntermediateOne: '1 draft',
        unavailableReasoning: 'No thinking recorded',
        unavailableTools: 'No tool calls',
        unavailableIntermediate: 'No intermediate replies',
        privacy: 'Files are generated on this machine. Your conversation is not uploaded.',
        cancel: 'Cancel',
        exportDocx: 'Export .docx',
        exportPdf: 'Export .pdf',
        exportMd: 'Export .md',
        exporting: 'Generating…',
        successFile: 'Created “{file}”. Use the browser save dialog to choose its location, or check your downloads.',
        successRedacted: '{n} sensitive details masked.',
        successRedactedOne: '1 sensitive detail masked.',
        errorRequest: 'Request failed (HTTP {status}){detail}',
        errorBadResponse: 'The host returned an unexpected response. Please try again.',
        networkError: 'Could not reach the local export service. Please try again.',
        errorEmpty: 'There are no questions and answers to export yet.',
        errorBuild: 'Something went wrong while generating the document. Please try again.',
        emptyTitle: 'Nothing to export yet',
        emptyHint: 'There are no questions and answers in this conversation. Say something first, then come back.',
      },
    }

    const SERVER_ERRORS = {
      zh: {
        'method not allowed': '请求方式不受支持',
        unauthorized: '登录状态已失效，请刷新页面',
        forbidden: '没有权限读取这段对话',
        'content type must be application/json': '请求格式不正确',
        'request is too large': '请求内容过大',
        'request must be valid JSON': '请求内容不是有效的 JSON',
        'request must be a JSON object': '请求内容格式不正确',
        'request timed out': '读取对话超时，请再试一次',
        'request requires a valid sessionId': '会话编号无效，请刷新页面后再试',
        'session not found': '当前会话不可见，或还没有保存到对话记录里',
        'nothing to export yet': '这段对话里还没有可以导出的问答',
        'invalid turn selection': '导出范围无效，请重新选择',
        'select at least one turn': '请至少选择一轮对话',
        'pdf font unavailable': '系统中没有找到可用于 PDF 的中文字体，请改用 Word 格式',
        'document export failed': '生成文档失败，请再试一次',
        'request rejected': '请求被拒绝',
      },
      en: {
        'method not allowed': 'request method is not supported',
        unauthorized: 'your session has expired; refresh the page',
        forbidden: 'this conversation cannot be read',
        'content type must be application/json': 'the request format is not correct',
        'request is too large': 'the request is too large',
        'request must be valid JSON': 'the request is not valid JSON',
        'request must be a JSON object': 'the request format is not correct',
        'request timed out': 'reading the conversation timed out; try again',
        'request requires a valid sessionId': 'the conversation id is not valid; refresh and try again',
        'session not found': 'this conversation is not visible or has not been saved yet',
        'nothing to export yet': 'there are no questions and answers to export yet',
        'invalid turn selection': 'the conversation range is not valid; choose it again',
        'select at least one turn': 'select at least one turn',
        'pdf font unavailable': 'no Chinese font is available for PDF export; use Word or install a Chinese font',
        'document export failed': 'the document could not be generated; try again',
        'request rejected': 'the request was rejected',
      },
    }

    let boundTranslate = null
    let boundLocale = null
    let fallbackLang = 'en'

    function detectLang(tag) {
      return String(tag || '').toLowerCase().startsWith('zh') ? 'zh' : 'en'
    }

    function rawTranslate(lang, key) {
      return (DICT[lang] || DICT.en)[key] ?? DICT.en[key] ?? key
    }

    function t(key, vars) {
      let value = null
      if (boundTranslate) {
        try { value = boundTranslate(key) } catch { value = null }
      }
      if (typeof value !== 'string' || value === '' || value === key) value = rawTranslate(fallbackLang, key)
      if (vars) for (const name of Object.keys(vars)) value = value.split('{' + name + '}').join(String(vars[name]))
      return value
    }

    function currentLang() {
      try {
        const snapshot = boundLocale && typeof boundLocale.getLocale === 'function' ? boundLocale.getLocale() : null
        return detectLang((snapshot && (snapshot.active || snapshot.id || snapshot.locale)) || (typeof navigator !== 'undefined' ? navigator.language : ''))
      } catch {
        return fallbackLang
      }
    }

    function tCount(key, n) {
      return t(currentLang() === 'en' && n === 1 ? key + 'One' : key, { n })
    }

    function subscribeLocale(callback) {
      if (boundLocale && typeof boundLocale.subscribe === 'function') return boundLocale.subscribe(callback)
      return () => {}
    }

    function getLocaleRevision() {
      try {
        if (boundLocale && typeof boundLocale.getSnapshot === 'function') return boundLocale.getSnapshot()
      } catch { /* stable fallback */ }
      return EMPTY_SNAPSHOT
    }

    function localizeServerDetail(detail) {
      const text = String(detail || '').trim()
      if (text === '') return ''
      const mapped = SERVER_ERRORS[currentLang()][text]
      if (mapped) return mapped
      return text.length > 220 ? text.slice(0, 220) + '…' : text
    }

    // ---------- icons ----------

    function DocumentIcon({ size = 18 }) {
      return h('svg', { viewBox: '0 0 20 20', width: size, height: size, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('path', { d: 'M5.2 2.7h6.7l3.1 3.1v10.3a1.4 1.4 0 0 1-1.4 1.4H5.2a1.4 1.4 0 0 1-1.4-1.4V4.1a1.4 1.4 0 0 1 1.4-1.4Z' }),
        h('path', { d: 'M11.8 2.8v3.1h3.1M6.5 9h5.2M6.5 11.8h6.6M6.5 14.5h3.8' }))
    }

    function ExportIcon({ size = 16 }) {
      return h('svg', { viewBox: '0 0 20 20', width: size, height: size, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('path', { d: 'M10 2.8v9.3M6.6 9.1 10 12.5l3.4-3.4M4.2 13.8v1.8a1.5 1.5 0 0 0 1.5 1.5h8.6a1.5 1.5 0 0 0 1.5-1.5v-1.8' }))
    }

    function CloseIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 15, height: 15, 'aria-hidden': 'true' },
        h('path', { d: 'm3.5 3.5 9 9m0-9-9 9', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }))
    }

    function LockIcon({ size = 12 }) {
      return h('svg', { viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': 'true' },
        h('rect', { x: 3.1, y: 7.1, width: 9.8, height: 6.6, rx: 1.6, fill: 'none', stroke: 'currentColor', strokeWidth: 1.3 }),
        h('path', { d: 'M5.4 7.1V5.4a2.6 2.6 0 0 1 5.2 0v1.7', fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }))
    }

    // ---------- styles (host theme tokens only) ----------

    const STYLE = `
.dox-entry{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:28px;padding:0 8px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:12px;font-weight:550;line-height:1;white-space:nowrap;cursor:pointer;transition:background-color .16s ease,color .16s ease}
.dox-entry:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dox-entry:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dox-entry:disabled{opacity:.5;cursor:default}
.dox-entry svg{display:block;flex:none}
.dox-overlay{position:fixed;inset:0;z-index:1300;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.42);animation:dox-fade .16s ease both}
.dox-dialog{display:flex;flex-direction:column;width:min(640px,100%);max-height:min(860px,calc(100vh - 48px));overflow:hidden;border:1px solid var(--dsw-alias-border-l2);border-radius:16px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:inherit;line-height:1.5;box-shadow:0 24px 70px rgba(0,0,0,.34),0 4px 16px rgba(0,0,0,.12);animation:dox-rise .2s cubic-bezier(.2,.75,.25,1) both}
.dox-dialog:focus{outline:none}
.dox-head{display:flex;align-items:flex-start;gap:12px;flex:none;padding:22px 24px 16px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dox-head-icon{display:grid;place-items:center;flex:none;width:38px;height:38px;margin-top:1px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}
.dox-head-copy{min-width:0;flex:1}
.dox-dialog h2{margin:0 0 3px;color:var(--dsw-alias-label-primary);font-size:18px;font-weight:650;line-height:1.4;letter-spacing:-.005em}
.dox-subtitle{margin:0;color:var(--dsw-alias-label-secondary);font-size:12.5px;line-height:1.7}
.dox-close{display:grid;place-items:center;flex:none;width:30px;height:30px;margin:-3px -5px 0 0;padding:0;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;transition:background-color .16s ease,color .16s ease}
.dox-close:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dox-close:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dox-close:disabled{opacity:.4;cursor:default}
.dox-body{min-height:0;flex:1;overflow-y:auto;overscroll-behavior:contain;padding:18px 24px 20px;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l2) transparent}
.dox-doc{display:flex;align-items:flex-start;gap:11px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:11px;background:var(--dsw-alias-bg-layer-1)}
.dox-doc.is-error{border-color:var(--dsw-alias-state-error-primary)}
.dox-doc-icon{display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:8px;color:var(--dsw-alias-label-secondary)}
.dox-doc.is-error .dox-doc-icon{color:var(--dsw-alias-state-error-primary)}
.dox-doc-copy{min-width:0;flex:1}
.dox-doc-label{display:block;margin-bottom:1px;color:var(--dsw-alias-label-secondary);font-size:10px;font-weight:600;line-height:1.55;letter-spacing:.05em;text-transform:uppercase}
.dox-doc-title{margin:0;overflow-wrap:anywhere;color:var(--dsw-alias-label-primary);font-size:14px;font-weight:600;line-height:1.55;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.dox-doc.is-loading .dox-doc-title{color:var(--dsw-alias-label-secondary);font-weight:500}
.dox-doc-meta{display:flex;flex-wrap:wrap;align-items:center;margin-top:4px;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.55}
.dox-doc-meta span+span::before{content:"·";margin:0 7px;opacity:.6}
.dox-doc-hint{display:block;margin-top:4px;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.65}
.dox-section{margin-top:20px}
.dox-section-title{margin:0 0 10px;color:var(--dsw-alias-label-primary);font-size:13px;font-weight:650;line-height:1.5}
.dox-section-hint{margin:-5px 0 10px;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.65}
.dox-formats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}
.dox-format{display:flex;align-items:flex-start;gap:8px;min-width:0;padding:11px;border:1px solid var(--dsw-alias-border-l1);border-radius:11px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:inherit;text-align:left;cursor:pointer;transition:border-color .16s ease,background-color .16s ease}
.dox-format:hover:not(:disabled){border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2)}
.dox-format.is-selected{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2);box-shadow:0 0 0 1px var(--dsw-alias-brand-primary)}
.dox-format:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dox-format:disabled{opacity:.5;cursor:default}
.dox-radio{display:grid;place-items:center;flex:none;width:17px;height:17px;margin-top:2px;border:1px solid var(--dsw-alias-border-l2);border-radius:50%}
.dox-radio::after{content:"";width:9px;height:9px;border-radius:50%;background:transparent}
.dox-format.is-selected .dox-radio{border-color:var(--dsw-alias-brand-primary)}
.dox-format.is-selected .dox-radio::after{background:var(--dsw-alias-brand-primary)}
.dox-format-copy{min-width:0;flex:1}
.dox-format-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px}
.dox-format-name{font-size:13px;font-weight:650;line-height:1.5}
.dox-ext{color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:500;line-height:1.5}
.dox-format-hint{display:block;margin-top:3px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.6;overflow-wrap:anywhere}
.dox-scope-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:10px}
.dox-scope-head .dox-section-title{margin:0}
.dox-scope-count{flex:none;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.55}
.dox-scope-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;padding:3px;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-layer-1)}
.dox-scope-tab{min-height:30px;padding:5px 5px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:12px;font-weight:550;line-height:1.4;white-space:nowrap;cursor:pointer;transition:background-color .14s ease,color .14s ease}
.dox-scope-tab:hover:not(:disabled),.dox-scope-tab:focus-visible{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}
.dox-scope-tab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dox-scope-tab.is-selected{background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-weight:650;box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2)}
.dox-scope-tab:disabled{opacity:.5;cursor:default}
.dox-scope-panel{margin-top:10px}
.dox-scope-hint{margin:0;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.65}
.dox-scope-warning{margin:7px 0 0;color:var(--dsw-alias-state-error-primary);font-size:11.5px;line-height:1.65}
.dox-scope-count-row{display:flex;align-items:center;flex-wrap:wrap;gap:7px;color:var(--dsw-alias-label-primary);font-size:12px;line-height:1.6}
.dox-count-input{width:58px;height:31px;padding:0 6px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;text-align:center}
.dox-count-input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dox-scope-result{color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.65}
.dox-scope-custom-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.dox-scope-custom-head .dox-scope-hint{flex:1}
.dox-scope-links{display:flex;flex:none;align-items:center;gap:2px}
.dox-mini-btn{padding:2px 4px;border:0;border-radius:4px;background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:11px;line-height:1.5;text-decoration:underline;text-underline-offset:2px;cursor:pointer}
.dox-mini-btn:hover:not(:disabled),.dox-mini-btn:focus-visible{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}
.dox-mini-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dox-mini-btn:disabled{opacity:.45;cursor:default}
.dox-turn-list{max-height:174px;margin-top:8px;overflow-y:auto;overscroll-behavior:contain;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-layer-1);scrollbar-width:thin}
.dox-turn-item{display:flex;align-items:flex-start;gap:9px;padding:8px 10px;cursor:pointer}
.dox-turn-item+.dox-turn-item{border-top:1px solid var(--dsw-alias-border-l1)}
.dox-turn-item:hover{background:var(--dsw-alias-bg-layer-2)}
.dox-turn-item input{flex:none;width:15px;height:15px;margin:2px 0 0;accent-color:var(--dsw-alias-brand-primary);cursor:pointer}
.dox-turn-copy{display:flex;align-items:baseline;gap:7px;min-width:0;flex:1}
.dox-turn-label{flex:none;color:var(--dsw-alias-label-primary);font-size:12px;font-weight:600;line-height:1.55}
.dox-turn-question{min-width:0;overflow:hidden;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.6;text-overflow:ellipsis;white-space:nowrap}
.dox-options{overflow:hidden;border:1px solid var(--dsw-alias-border-l1);border-radius:11px;background:var(--dsw-alias-bg-layer-1)}
.dox-option{display:flex;align-items:flex-start;gap:10px;padding:11px 13px;cursor:pointer;transition:background-color .16s ease}
.dox-option+.dox-option{border-top:1px solid var(--dsw-alias-border-l1)}
.dox-option:hover{background:var(--dsw-alias-bg-layer-2)}
.dox-option.is-disabled{cursor:default;opacity:.56}
.dox-option.is-disabled:hover{background:transparent}
.dox-option input{flex:none;width:16px;height:16px;margin:2px 0 0;accent-color:var(--dsw-alias-brand-primary);cursor:inherit}
.dox-option-copy{min-width:0;flex:1}
.dox-option-title-row{display:flex;flex-wrap:wrap;align-items:center;gap:4px 7px}
.dox-option-title{font-size:12.5px;font-weight:600;line-height:1.55;color:var(--dsw-alias-label-primary)}
.dox-option-badge{color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:1.55;white-space:nowrap}
.dox-option-hint{display:block;margin-top:1px;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.65}
.dox-loading{display:flex;align-items:center;gap:8px;padding:22px 4px 8px;color:var(--dsw-alias-label-secondary);font-size:12px}
.dox-empty{display:flex;flex-direction:column;align-items:center;padding:24px 18px 16px;text-align:center}
.dox-empty-icon{display:grid;place-items:center;width:46px;height:46px;margin-bottom:12px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary)}
.dox-empty h3{margin:0 0 5px;color:var(--dsw-alias-label-primary);font-size:14px;font-weight:650;line-height:1.5}
.dox-empty p{max-width:370px;margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.75}
.dox-empty .dox-btn{margin-top:14px}
.dox-foot{display:flex;flex:none;flex-direction:column;gap:9px;padding:13px 24px 15px;border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
.dox-foot-row{display:flex;align-items:center;justify-content:space-between;gap:12px}
.dox-privacy{display:inline-flex;align-items:center;gap:6px;min-width:0;color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:1.6}
.dox-privacy svg{display:block;flex:none}
.dox-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex:none}
.dox-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;padding:8px 15px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12.5px;font-weight:600;line-height:1.4;cursor:pointer;transition:background-color .16s ease,opacity .16s ease}
.dox-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.dox-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dox-btn:disabled{opacity:.42;cursor:not-allowed}
.dox-btn-primary{border-color:var(--dsw-alias-label-primary);background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);padding-left:17px;padding-right:17px}
.dox-btn-primary:hover:not(:disabled){background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);opacity:.87}
.dox-btn svg{display:block;flex:none}
.dox-banner{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-left-width:3px;border-radius:8px;background:var(--dsw-alias-bg-base);font-size:11.5px;line-height:1.65}
.dox-banner.is-success{border-left-color:var(--dsw-alias-state-success-primary)}
.dox-banner.is-error{border-left-color:var(--dsw-alias-state-error-primary)}
.dox-banner.is-info{border-left-color:var(--dsw-alias-state-warn-primary)}
.dox-banner-mark{flex:none;display:grid;place-items:center;width:17px;height:17px;margin-top:1px;border:1px solid currentColor;border-radius:50%;font-size:10px;font-weight:700;line-height:1}
.dox-banner.is-success .dox-banner-mark{color:var(--dsw-alias-state-success-primary)}
.dox-banner.is-error .dox-banner-mark{color:var(--dsw-alias-state-error-primary)}
.dox-banner.is-info .dox-banner-mark{color:var(--dsw-alias-state-warn-primary)}
.dox-banner-copy{min-width:0;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.dox-banner-detail{display:block;margin-top:1px;color:var(--dsw-alias-label-secondary);font-size:10.5px}
.dox-spinner{display:inline-block;flex:none;width:14px;height:14px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:dox-spin .72s linear infinite}
@keyframes dox-fade{from{opacity:0}to{opacity:1}}
@keyframes dox-rise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
@keyframes dox-spin{to{transform:rotate(360deg)}}
@media(max-width:640px){
  .dox-overlay{align-items:flex-end;padding:10px}
  .dox-dialog{width:100%;max-height:calc(100vh - 20px);border-radius:16px 16px 12px 12px}
  .dox-head{padding:19px 18px 14px;gap:11px}
  .dox-head-icon{width:35px;height:35px}
  .dox-dialog h2{font-size:17px}
  .dox-body{padding:16px 18px 18px}
  .dox-foot{padding:12px 18px 14px}
  .dox-foot-row{flex-wrap:wrap}
  .dox-privacy{order:2;flex-basis:100%;justify-content:center}
  .dox-actions{order:1;flex:1;justify-content:flex-end}
}
@media(max-width:460px){
  .dox-entry-label{display:none}
  .dox-entry{width:28px;padding:0}
  .dox-actions{width:100%}
  .dox-actions .dox-btn{flex:1}
  .dox-head{padding-left:16px;padding-right:16px}
  .dox-body{padding-left:16px;padding-right:16px}
  .dox-foot{padding-left:16px;padding-right:16px}
}
@media(max-width:540px){
  .dox-formats{grid-template-columns:1fr}
  .dox-scope-tab{font-size:11px;padding-left:2px;padding-right:2px}
  .dox-scope-custom-head{flex-direction:column}
}
@media(prefers-reduced-motion:reduce){
  .dox-overlay,.dox-dialog,.dox-spinner{animation-duration:.01ms !important;animation-iteration-count:1 !important}
  .dox-entry,.dox-close,.dox-format,.dox-option,.dox-btn{transition-duration:.01ms !important}
}
`

    function ensureStyle() {
      if (typeof document === 'undefined') return () => {}
      if (document.querySelector('style[data-plugin-css="' + STYLE_ID + '"]') !== null) return () => {}
      const tag = document.createElement('style')
      tag.dataset.plugin = 'document-export'
      tag.dataset.pluginCss = STYLE_ID
      tag.textContent = STYLE
      document.head.appendChild(tag)
      return () => tag.remove()
    }

    // ---------- host requests and local download ----------

    class ApiError extends Error {
      constructor(status, detail) {
        super(detail || 'HTTP ' + status)
        this.name = 'ApiError'
        this.status = status
        this.detail = detail || ''
      }
    }

    async function postJson(path, body, signal) {
      const response = await fetch(new URL(path, window.location.origin), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        credentials: 'same-origin',
        signal,
      })
      if (!response.ok) {
        const detail = await response.text().catch(() => '')
        throw new ApiError(response.status, detail)
      }
      try {
        return await response.json()
      } catch {
        throw new Error('bad response')
      }
    }

    function base64ToBlob(base64, mime) {
      const binary = atob(base64)
      const bytes = new Uint8Array(binary.length)
      for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
      return new Blob([bytes], { type: mime || 'application/octet-stream' })
    }

    function downloadBlob(blob, filename) {
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      anchor.rel = 'noopener'
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 20000)
    }

    // ---------- presentational components ----------

    function FormatCard({ id, name, tag, hint, selected, onSelect, disabled }) {
      return h('button', {
        type: 'button', role: 'radio', 'aria-checked': selected,
        'data-format': id, tabIndex: selected ? 0 : -1,
        className: 'dox-format' + (selected ? ' is-selected' : ''),
        onClick: () => onSelect(id), disabled,
      },
      h('span', { className: 'dox-radio', 'aria-hidden': 'true' }),
      h('span', { className: 'dox-format-copy' },
        h('span', { className: 'dox-format-head' }, h('span', { className: 'dox-format-name' }, name), h('span', { className: 'dox-ext' }, tag)),
        h('span', { className: 'dox-format-hint' }, hint)))
    }

    function OptionRow({ id, checked, onChange, disabled, title, hint, badge }) {
      return h('label', { className: 'dox-option' + (disabled ? ' is-disabled' : ''), htmlFor: 'dox-opt-' + id },
        h('input', {
          id: 'dox-opt-' + id, type: 'checkbox', checked, disabled: !!disabled,
          'aria-describedby': 'dox-opt-' + id + '-hint',
          onChange: (event) => onChange(event.target.checked),
        }),
        h('span', { className: 'dox-option-copy' },
          h('span', { className: 'dox-option-title-row' },
            h('span', { className: 'dox-option-title' }, title),
            badge ? h('span', { className: 'dox-option-badge' }, badge) : null),
          h('span', { className: 'dox-option-hint', id: 'dox-opt-' + id + '-hint' }, hint)))
    }

    function Banner({ kind, text, detail }) {
      const mark = kind === 'success' ? '✓' : kind === 'error' ? '!' : 'i'
      return h('div', { className: 'dox-banner is-' + kind, role: kind === 'error' ? 'alert' : 'status', 'aria-live': 'polite' },
        h('span', { className: 'dox-banner-mark', 'aria-hidden': 'true' }, mark),
        h('span', { className: 'dox-banner-copy' }, text, detail ? h('span', { className: 'dox-banner-detail' }, detail) : null))
    }

    function ExportAction({ sessionId }) {
      useLocaleStore(subscribeLocale, getLocaleRevision)
      const [open, setOpen] = useState(false)
      const [summary, setSummary] = useState({ status: 'idle', data: null, error: null })
      const [format, setFormat] = useState('docx')
      const [scopeMode, setScopeMode] = useState('all')
      const [firstCount, setFirstCount] = useState(1)
      const [lastCount, setLastCount] = useState(1)
      const [customSelected, setCustomSelected] = useState(() => new Set())
      const [includeReasoning, setIncludeReasoning] = useState(false)
      const [includeTools, setIncludeTools] = useState(false)
      const [includeIntermediate, setIncludeIntermediate] = useState(false)
      const [redact, setRedact] = useState(true)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const [notice, setNotice] = useState(null)
      const dialogRef = useRef(null)
      const requestRef = useRef(0)
      const abortRef = useRef(null)
      const busyRef = useRef(false)

      useEffect(() => {
        if (!open) {
          requestRef.current++
          if (abortRef.current) {
            try { abortRef.current.abort() } catch { /* already gone */ }
            abortRef.current = null
          }
        }
      }, [open])

      useEffect(() => () => {
        requestRef.current++
        if (abortRef.current) {
          try { abortRef.current.abort() } catch { /* already gone */ }
          abortRef.current = null
        }
      }, [])

      async function loadSummary() {
        const request = ++requestRef.current
        if (abortRef.current) {
          try { abortRef.current.abort() } catch { /* ignore */ }
        }
        const controller = typeof AbortController === 'function' ? new AbortController() : null
        abortRef.current = controller
        setSummary({ status: 'loading', data: null, error: null })
        try {
          if (typeof sessionId !== 'string' || sessionId === '') throw new Error('session id missing')
          const value = await postJson(SUMMARY_PATH, { sessionId }, controller ? controller.signal : undefined)
          if (request !== requestRef.current) return
          const total = Number(value?.stats?.turns) || 0
          setFirstCount((current) => Math.min(Math.max(1, current), Math.max(1, total)))
          setLastCount((current) => Math.min(Math.max(1, current), Math.max(1, total)))
          setCustomSelected(new Set(Array.isArray(value?.turns) ? value.turns.map((turn) => turn.index) : []))
          setSummary({ status: 'ready', data: value, error: null })
        } catch (caught) {
          if (request !== requestRef.current) return
          if (caught && caught.name === 'AbortError') return
          let detail
          if (caught instanceof ApiError) detail = localizeServerDetail(caught.detail)
          else if (caught && caught.message === 'bad response') detail = t('errorBadResponse')
          else if (caught && /fetch|network|load failed/iu.test(String(caught.message || ''))) detail = t('networkError')
          else detail = caught && caught.message ? caught.message : t('unknownError')
          setSummary({ status: 'error', data: null, error: detail || t('unknownError') })
        } finally {
          if (abortRef.current === controller) abortRef.current = null
        }
      }

      function openDialog() {
        setError(null)
        setNotice(null)
        setScopeMode('all')
        setFirstCount(1)
        setLastCount(1)
        setCustomSelected(new Set())
        setRedact(true)
        setOpen(true)
        loadSummary()
      }

      function closeDialog() {
        if (busyRef.current) return
        setOpen(false)
      }

      function clearStatus() {
        setNotice(null)
        setError(null)
      }

      function chooseFormat(value) {
        if (busyRef.current) return
        setFormat(value)
        clearStatus()
      }

      function chooseOption(setter, value) {
        if (busyRef.current) return
        setter(value)
        clearStatus()
      }

      function chooseScope(value) {
        if (busyRef.current) return
        setScopeMode(value)
        clearStatus()
      }

      function chooseCount(setter, total, raw) {
        if (busyRef.current) return
        const parsed = Number.parseInt(String(raw), 10)
        if (!Number.isFinite(parsed)) return
        setter(Math.max(1, Math.min(total, parsed)))
        clearStatus()
      }

      function toggleCustomTurn(index, checked) {
        if (busyRef.current) return
        setCustomSelected((current) => {
          const next = new Set(current)
          if (checked) next.add(index)
          else next.delete(index)
          return next
        })
        clearStatus()
      }

      useEffect(() => {
        if (!open) return undefined
        const previous = document.activeElement
        const dialog = dialogRef.current
        const overlay = dialog && dialog.closest ? dialog.closest('.dox-overlay') : null
        const hidden = []
        for (const child of Array.from(document.body.children)) {
          if (child === overlay || child.tagName === 'SCRIPT' || child.tagName === 'STYLE') continue
          hidden.push({ element: child, inert: child.getAttribute('inert'), ariaHidden: child.getAttribute('aria-hidden') })
          child.setAttribute('inert', '')
          child.setAttribute('aria-hidden', 'true')
        }
        const frame = window.requestAnimationFrame(() => {
          if (dialogRef.current) dialogRef.current.focus()
        })
        const focusables = () => Array.from(dialog ? dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex]:not([tabindex="-1"])') : [])
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            if (busyRef.current) return
            event.preventDefault()
            setOpen(false)
            return
          }
          if (event.key !== 'Tab') return
          const items = focusables()
          if (items.length === 0) {
            event.preventDefault()
            return
          }
          const active = document.activeElement
          const first = items[0]
          const last = items[items.length - 1]
          if (event.shiftKey) {
            if (active === first || active === dialog) {
              event.preventDefault()
              last.focus()
            }
          } else if (active === last) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKeyDown)
        return () => {
          window.cancelAnimationFrame(frame)
          document.removeEventListener('keydown', onKeyDown)
          for (const entry of hidden) {
            if (entry.inert === null) entry.element.removeAttribute('inert')
            else entry.element.setAttribute('inert', entry.inert)
            if (entry.ariaHidden === null) entry.element.removeAttribute('aria-hidden')
            else entry.element.setAttribute('aria-hidden', entry.ariaHidden)
          }
          if (previous && typeof previous.focus === 'function') previous.focus()
        }
      }, [open])

      function setBusyState(value) {
        busyRef.current = value
        setBusy(value)
      }

      async function doExport() {
        if (busyRef.current) return
        const data = summary.status === 'ready' ? summary.data : null
        if (!data || !data.stats || data.stats.turns <= 0) return
        const totalTurns = Number(data.stats.turns) || 0
        const turnEntries = Array.isArray(data.turns) ? data.turns : []
        let selection = { mode: 'all' }
        if (totalTurns > 1 && scopeMode === 'first') {
          selection = { mode: 'first', count: Math.max(1, Math.min(totalTurns, firstCount)) }
        } else if (totalTurns > 1 && scopeMode === 'last') {
          selection = { mode: 'last', count: Math.max(1, Math.min(totalTurns, lastCount)) }
        } else if (totalTurns > 1 && scopeMode === 'custom') {
          const allowed = new Set(turnEntries.map((turn) => turn.index))
          const indices = Array.from(customSelected).filter((index) => allowed.has(index)).sort((a, b) => a - b)
          if (indices.length === 0) {
            setError(t('scopePick'))
            return
          }
          selection = { mode: 'indices', indices }
        }
        setError(null)
        setNotice(null)
        setBusyState(true)
        const controller = typeof AbortController === 'function' ? new AbortController() : null
        abortRef.current = controller
        const capabilities = data.capabilities || {}
        const chosenFormat = format === 'pdf' || format === 'md' ? format : 'docx'
        try {
          const value = await postJson(BUILD_PATH, {
            sessionId,
            format: chosenFormat,
            lang: currentLang(),
            includeReasoning: includeReasoning && capabilities.reasoning === true,
            includeTools: includeTools && capabilities.tools === true,
            includeIntermediate: includeIntermediate && capabilities.intermediate === true,
            redact,
            selection,
          }, controller ? controller.signal : undefined)
          if (typeof value?.base64 !== 'string' || typeof value?.filename !== 'string' || typeof value?.mime !== 'string') throw new Error('bad response')
          const blob = base64ToBlob(value.base64, value.mime)
          downloadBlob(blob, value.filename)
          const detail = value.stats && Number.isFinite(value.stats.redactions) && value.stats.redactions > 0
            ? tCount('successRedacted', value.stats.redactions)
            : ''
          setNotice({ kind: 'success', text: t('successFile', { file: value.filename }), detail })
        } catch (caught) {
          if (caught && caught.name === 'AbortError') return
          if (caught instanceof ApiError) {
            const localized = localizeServerDetail(caught.detail)
            if (localized === SERVER_ERRORS[currentLang()]['nothing to export yet']) setError(t('errorEmpty'))
            else setError(t('errorRequest', { status: caught.status, detail: localized ? ' · ' + localized : '' }))
          } else if (caught && caught.message === 'bad response') {
            setError(t('errorBadResponse'))
          } else if (caught && /fetch|network|load failed/iu.test(String(caught.message || ''))) {
            setError(t('networkError'))
          } else {
            setError(t('errorBuild'))
          }
        } finally {
          if (abortRef.current === controller) abortRef.current = null
          setBusyState(false)
        }
      }

      const entry = h('button', {
        type: 'button', className: 'dox-entry', title: t('entryTitle'), 'aria-label': t('entryLabel'),
        'aria-haspopup': 'dialog', 'aria-expanded': open, onClick: openDialog,
      },
      h(ExportIcon, { size: 15 }),
      h('span', { className: 'dox-entry-label' }, t('entryLabel')))

      if (!open) return entry

      const ready = summary.status === 'ready' && !!summary.data
      const info = ready ? summary.data : null
      const capabilities = info ? (info.capabilities || {}) : {}
      const counts = info ? (info.counts || {}) : {}
      const stats = info ? (info.stats || {}) : {}
      const turns = Number(stats.turns) || 0
      const turnEntries = info && Array.isArray(info.turns) ? info.turns : []
      const title = info && info.title ? info.title : t('untitled')
      const selectedScopeCount = scopeMode === 'all'
        ? turns
        : scopeMode === 'first' ? Math.min(Math.max(1, firstCount), turns)
          : scopeMode === 'last' ? Math.min(Math.max(1, lastCount), turns)
            : customSelected.size
      const canExport = ready && turns > 0 && !busy && selectedScopeCount > 0
      const disabledAll = busy || !ready

      let docCard
      if (summary.status === 'loading' || summary.status === 'idle') {
        docCard = h('div', { className: 'dox-doc is-loading', role: 'status', 'aria-live': 'polite' },
          h('span', { className: 'dox-doc-icon' }, h('span', { className: 'dox-spinner' })),
          h('div', { className: 'dox-doc-copy' },
            h('span', { className: 'dox-doc-label' }, t('docLabel')),
            h('p', { className: 'dox-doc-title' }, t('loading'))))
      } else if (summary.status === 'error') {
        docCard = h('div', { className: 'dox-doc is-error', role: 'alert' },
          h('span', { className: 'dox-doc-icon' }, h(DocumentIcon, { size: 20 })),
          h('div', { className: 'dox-doc-copy' },
            h('span', { className: 'dox-doc-label' }, t('docLabel')),
            h('p', { className: 'dox-doc-title' }, t('loadErrorTitle')),
            h('span', { className: 'dox-doc-hint' }, t('loadErrorBody', { detail: summary.error || t('unknownError') }))))
      } else {
        const meta = []
        meta.push(h('span', { key: 'turns' }, tCount('statTurns', turns)))
        if (stats.messages) meta.push(h('span', { key: 'messages' }, tCount('statMessages', stats.messages)))
        docCard = h('div', { className: 'dox-doc' },
          h('span', { className: 'dox-doc-icon' }, h(DocumentIcon, { size: 20 })),
          h('div', { className: 'dox-doc-copy' },
            h('span', { className: 'dox-doc-label' }, t('docLabel')),
            h('p', { className: 'dox-doc-title', title }, title),
            meta.length > 0 ? h('div', { className: 'dox-doc-meta' }, meta) : null,
            stats.inProgressTurns > 0 ? h('span', { className: 'dox-doc-hint' }, t('summaryLive')) : null))
      }

      let body
      if (summary.status === 'loading' || summary.status === 'idle') {
        body = docCard
      } else if (summary.status === 'error') {
        body = h('div', null, docCard,
          h('div', { className: 'dox-empty' },
            h('button', { type: 'button', className: 'dox-btn', onClick: () => loadSummary() }, t('retry'))))
      } else if (turns === 0) {
        body = h('div', null, docCard,
          h('div', { className: 'dox-empty' },
            h('span', { className: 'dox-empty-icon', 'aria-hidden': 'true' }, h(DocumentIcon, { size: 22 })),
            h('h3', null, t('emptyTitle')),
            h('p', null, t('emptyHint'))))
      } else {
        const badge = (available, count, key) => {
          if (!available) return null
          return tCount(key, count)
        }
        let scopeSection = null
        if (turns > 1) {
          const scopeOptions = [
            ['all', t('scopeAll')],
            ['first', t('scopeFirst')],
            ['last', t('scopeLast')],
            ['custom', t('scopeCustom')],
          ]
          let scopePanel
          if (scopeMode === 'all') {
            scopePanel = h('p', { className: 'dox-scope-hint' }, t('scopeAllHint', { n: turns }))
          } else if (scopeMode === 'first' || scopeMode === 'last') {
            const isFirst = scopeMode === 'first'
            const count = isFirst ? Math.min(Math.max(1, firstCount), turns) : Math.min(Math.max(1, lastCount), turns)
            scopePanel = h('div', { className: 'dox-scope-panel' },
              h('div', { className: 'dox-scope-count-row' },
                h('span', null, t(isFirst ? 'scopeFirstPrefix' : 'scopeLastPrefix')),
                h('input', {
                  className: 'dox-count-input', type: 'number', min: 1, max: turns, value: count, disabled: disabledAll,
                  'aria-label': t('scopeCountAria'),
                  onChange: (event) => chooseCount(isFirst ? setFirstCount : setLastCount, turns, event.target.value),
                }),
                h('span', null, t('scopeUnit')),
                h('span', { className: 'dox-scope-result' },
                  isFirst
                    ? t(count === 1 ? 'scopeFirstHintOne' : 'scopeFirstHint', { n: count })
                    : t(count === 1 ? 'scopeLastHintOne' : 'scopeLastHint', { start: turns - count + 1, total: turns, n: turns }))))
          } else {
            const allSelected = turnEntries.length > 0 && turnEntries.every((turn) => customSelected.has(turn.index))
            scopePanel = h('div', { className: 'dox-scope-panel' },
              h('div', { className: 'dox-scope-custom-head' },
                h('p', { className: 'dox-scope-hint' }, t('scopeCustomHint')),
                h('div', { className: 'dox-scope-links' },
                  h('button', {
                    type: 'button', className: 'dox-mini-btn', disabled: disabledAll || allSelected,
                    onClick: () => { setCustomSelected(new Set(turnEntries.map((turn) => turn.index))); clearStatus() },
                  }, t('scopeSelectAll')),
                  h('button', {
                    type: 'button', className: 'dox-mini-btn', disabled: disabledAll || customSelected.size === 0,
                    onClick: () => { setCustomSelected(new Set()); clearStatus() },
                  }, t('scopeClear')))),
              h('div', { className: 'dox-turn-list', role: 'group', 'aria-label': t('scopeTurnsAria') },
                turnEntries.map((turn) => h('label', { key: turn.index, className: 'dox-turn-item' },
                  h('input', {
                    type: 'checkbox', checked: customSelected.has(turn.index), disabled: disabledAll,
                    onChange: (event) => toggleCustomTurn(turn.index, event.target.checked),
                  }),
                  h('span', { className: 'dox-turn-copy' },
                    h('span', { className: 'dox-turn-label' }, t('scopeTurnLabel', { n: turn.index })),
                    h('span', { className: 'dox-turn-question' }, turn.question || t('scopeNoPreview')))))),
              customSelected.size === 0 ? h('p', { className: 'dox-scope-warning', role: 'alert' }, t('scopePick')) : null)
          }
          scopeSection = h('section', { className: 'dox-section', 'aria-labelledby': 'dox-scope-title' },
            h('div', { className: 'dox-scope-head' },
              h('h3', { className: 'dox-section-title', id: 'dox-scope-title' }, t('scopeTitle')),
              h('span', { className: 'dox-scope-count' }, t('scopeSelected', { n: selectedScopeCount, total: turns }))),
            h('div', {
              className: 'dox-scope-tabs', role: 'radiogroup', 'aria-labelledby': 'dox-scope-title',
              onKeyDown: (event) => {
                if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
                const tabs = Array.from(event.currentTarget.querySelectorAll('[role="radio"]'))
                const current = tabs.findIndex((button) => button.getAttribute('aria-checked') === 'true')
                if (current < 0 || tabs.length < 2) return
                event.preventDefault()
                const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1
                const nextIndex = (current + direction + tabs.length) % tabs.length
                chooseScope(scopeOptions[nextIndex][0])
                tabs[nextIndex].focus()
              },
            },
            scopeOptions.map(([id, label]) => h('button', {
              key: id, type: 'button', role: 'radio', 'aria-checked': scopeMode === id,
              tabIndex: scopeMode === id ? 0 : -1, 'data-scope': id,
              className: 'dox-scope-tab' + (scopeMode === id ? ' is-selected' : ''),
              onClick: () => chooseScope(id), disabled: disabledAll,
            }, label))),
            scopePanel)
        }
        body = h('div', null, docCard,
          h('section', { className: 'dox-section', 'aria-labelledby': 'dox-format-title' },
            h('h3', { className: 'dox-section-title', id: 'dox-format-title' }, t('formatTitle')),
            h('div', {
              className: 'dox-formats', role: 'radiogroup', 'aria-labelledby': 'dox-format-title',
              onKeyDown: (event) => {
                if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
                const radios = Array.from(event.currentTarget.querySelectorAll('[role="radio"]'))
                const current = radios.findIndex((button) => button.getAttribute('aria-checked') === 'true')
                if (current < 0 || radios.length < 2) return
                event.preventDefault()
                const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1
                const target = radios[(current + direction + radios.length) % radios.length]
                const next = target.getAttribute('data-format')
                chooseFormat(next === 'pdf' || next === 'md' ? next : 'docx')
                target.focus()
              },
            },
              h(FormatCard, {
                id: 'docx', name: t('formatDocx'), tag: t('formatDocxTag'), hint: t('formatDocxHint'),
                selected: format === 'docx', onSelect: chooseFormat, disabled: disabledAll,
              }),
              h(FormatCard, {
                id: 'pdf', name: t('formatPdf'), tag: t('formatPdfTag'), hint: t('formatPdfHint'),
                selected: format === 'pdf', onSelect: chooseFormat, disabled: disabledAll,
              }),
              h(FormatCard, {
                id: 'md', name: t('formatMd'), tag: t('formatMdTag'), hint: t('formatMdHint'),
                selected: format === 'md', onSelect: chooseFormat, disabled: disabledAll,
              }))),
          scopeSection,
          h('section', { className: 'dox-section', 'aria-labelledby': 'dox-content-title' },
            h('h3', { className: 'dox-section-title', id: 'dox-content-title' }, t('contentTitle')),
            h('p', { className: 'dox-section-hint' }, t('contentHint')),
            h('div', { className: 'dox-options' },
              h(OptionRow, {
                key: 'reasoning', id: 'reasoning', checked: includeReasoning && capabilities.reasoning === true,
                onChange: (value) => chooseOption(setIncludeReasoning, value),
                disabled: disabledAll || capabilities.reasoning !== true,
                title: t('optionReasoning'),
                hint: capabilities.reasoning === true ? t('optionReasoningHint') : t('unavailableReasoning'),
                badge: badge(capabilities.reasoning === true, counts.reasoningBlocks || 0, 'availableReasoning'),
              }),
              h(OptionRow, {
                key: 'tools', id: 'tools', checked: includeTools && capabilities.tools === true,
                onChange: (value) => chooseOption(setIncludeTools, value),
                disabled: disabledAll || capabilities.tools !== true,
                title: t('optionTools'),
                hint: capabilities.tools === true ? t('optionToolsHint') : t('unavailableTools'),
                badge: badge(capabilities.tools === true, counts.toolCalls || 0, 'availableTools'),
              }),
              h(OptionRow, {
                key: 'intermediate', id: 'intermediate', checked: includeIntermediate && capabilities.intermediate === true,
                onChange: (value) => chooseOption(setIncludeIntermediate, value),
                disabled: disabledAll || capabilities.intermediate !== true,
                title: t('optionIntermediate'),
                hint: capabilities.intermediate === true ? t('optionIntermediateHint') : t('unavailableIntermediate'),
                badge: badge(capabilities.intermediate === true, counts.intermediateReplies || 0, 'availableIntermediate'),
              }),
              h(OptionRow, {
                key: 'redact', id: 'redact', checked: redact,
                onChange: (value) => chooseOption(setRedact, value),
                disabled: disabledAll,
                title: t('optionRedact'), hint: t('optionRedactHint'),
              }))))
      }

      const banners = []
      if (error) banners.push(h(Banner, { key: 'error', kind: 'error', text: error }))
      if (notice) banners.push(h(Banner, { key: 'notice', kind: notice.kind || 'success', text: notice.text, detail: notice.detail || '' }))
      const exportLabel = busy
        ? t('exporting')
        : format === 'pdf' ? t('exportPdf') : format === 'md' ? t('exportMd') : t('exportDocx')

      const dialog = h('div', {
        className: 'dox-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dox-dialog-title',
        ref: dialogRef, tabIndex: -1,
      },
      h('div', { className: 'dox-head' },
        h('span', { className: 'dox-head-icon', 'aria-hidden': 'true' }, h(DocumentIcon, { size: 21 })),
        h('div', { className: 'dox-head-copy' },
          h('h2', { id: 'dox-dialog-title' }, t('dialogTitle')),
          h('p', { className: 'dox-subtitle' }, t('dialogSubtitle'))),
        h('button', { type: 'button', className: 'dox-close', 'aria-label': t('close'), title: t('close'), onClick: closeDialog, disabled: busy }, h(CloseIcon))),
      h('div', { className: 'dox-body' }, body),
      h('div', { className: 'dox-foot' },
        banners.length > 0 ? banners : null,
        h('div', { className: 'dox-foot-row' },
          h('span', { className: 'dox-privacy' }, h(LockIcon, { size: 12 }), h('span', null, t('privacy'))),
          h('div', { className: 'dox-actions' },
            h('button', { type: 'button', className: 'dox-btn', onClick: closeDialog, disabled: busy }, t('cancel')),
            h('button', { type: 'button', className: 'dox-btn dox-btn-primary', onClick: doExport, disabled: !canExport, 'aria-busy': busy ? 'true' : 'false' },
              busy ? h('span', { className: 'dox-spinner', 'aria-hidden': 'true' }) : h(ExportIcon, { size: 15 }),
              h('span', null, exportLabel))))))

      return h(React.Fragment, null,
        entry,
        ReactDOM.createPortal(h('div', {
          className: 'dox-overlay',
          onMouseDown: (event) => { if (event.target === event.currentTarget) closeDialog() },
        }, dialog), document.body))
    }

    return {
      inject: ['slots', 'locale'],
      __test: { DICT, SERVER_ERRORS, STYLE },
      apply(ctx) {
        if (typeof ctx.effect === 'function') ctx.effect(ensureStyle, 'document-export: styles')
        else ensureStyle()
        try {
          const locale = ctx.get?.('locale') ?? ctx.locale
          let active = null
          if (locale && typeof locale.getLocale === 'function') {
            const snapshot = locale.getLocale()
            active = snapshot && (snapshot.active || snapshot.id || snapshot.locale)
          }
          fallbackLang = detectLang(active || (typeof navigator !== 'undefined' ? navigator.language : 'en'))
          if (locale && typeof locale.register === 'function' && typeof locale.bind === 'function') {
            for (const code of ['zh', 'en']) {
              const register = () => locale.register(NS, code, DICT[code])
              if (typeof ctx.effect === 'function') ctx.effect(register, 'document-export: locale ' + code)
              else register()
            }
            boundTranslate = locale.bind(NS)
            boundLocale = locale
          }
        } catch {
          boundTranslate = null
          boundLocale = null
        }
        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'document-export',
          order: 18,
          label: () => t('entryLabel'),
        }, ExportAction))
      },
    }
  },
})
