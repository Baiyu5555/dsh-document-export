/** Small shared helpers for the Word and PDF builders. */

export function normalizeLang(value) {
  return String(value || '').toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

export function formatDate(ms, lang = 'zh', withTime = true) {
  const date = new Date(Number.isFinite(ms) ? ms : Date.now())
  if (Number.isNaN(date.getTime())) return ''
  try {
    const parts = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
      year: 'numeric',
      month: lang === 'zh' ? 'numeric' : 'long',
      day: 'numeric',
      ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
    }).formatToParts(date)
    const p = {}
    for (const part of parts) p[part.type] = part.value
    if (lang === 'zh') {
      const day = `${p.year}年${p.month}月${p.day}日`
      return withTime ? `${day} ${p.hour}:${p.minute}` : day
    }
    const day = `${p.month} ${p.day}, ${p.year}`
    return withTime ? `${day}, ${p.hour}:${p.minute}` : day
  } catch {
    return date.toLocaleString()
  }
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`
}

export function safeFilenamePart(title) {
  let value = typeof title === 'string' ? title.normalize('NFC') : ''
  value = value
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu, ' ')
    .replace(/[<>:"/\\|?*：]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/[. ]+$/gu, '')
  const characters = [...value]
  if (characters.length > 44) value = characters.slice(0, 44).join('').trim().replace(/[. ]+$/gu, '')
  value = value.replace(/\s+/gu, '_').replace(/_+/gu, '_').replace(/^_+|_+$/gu, '')
  return value
}

export function localDateStamp(ms) {
  const date = new Date(Number.isFinite(ms) ? ms : Date.now())
  const valid = Number.isNaN(date.getTime()) ? new Date() : date
  return `${valid.getFullYear()}-${String(valid.getMonth() + 1).padStart(2, '0')}-${String(valid.getDate()).padStart(2, '0')}`
}

export function exportFilename(title, exportedAt, lang, extension, suffix = '') {
  const zh = normalizeLang(lang) === 'zh'
  const prefix = zh ? '对话记录' : 'Conversation'
  const fallback = zh ? '对话' : 'Conversation'
  const safe = safeFilenamePart(title)
  const range = safeFilenamePart(suffix)
  return `${prefix}_${safe || fallback}${range === '' ? '' : `_${range}`}_${localDateStamp(exportedAt)}.${extension}`
}

export function prettyArguments(raw) {
  const source = typeof raw === 'string' ? raw : ''
  if (source.trim() === '') return { text: '', isJson: false }
  try {
    const parsed = JSON.parse(source)
    return { text: JSON.stringify(parsed, null, 2), isJson: true }
  } catch {
    return { text: source, isJson: false }
  }
}

export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
}
