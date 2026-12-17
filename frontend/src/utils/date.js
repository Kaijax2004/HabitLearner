const BEIJING_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
})

export const formatLocalDateKey = (value = new Date()) => {
  const date = value instanceof Date ? value : new Date(value)

  if (Number.isNaN(date.getTime())) return ''

  return BEIJING_DATE_FORMATTER.format(date)
}

// 全站统一日期展示：日期 YYYY-MM-DD，日期时间 YYYY-MM-DD HH:mm（Asia/Shanghai）
// 入参可为 'YYYY-MM-DD'、ISO 字符串或 Date；纯日期不做时区换算，避免跨日偏移
export const formatDisplayDate = (value) => {
  if (!value) return ''
  const raw = String(value)
  const dateOnly = raw.match(/^(\d{4}-\d{2}-\d{2})/)
  if (dateOnly) return dateOnly[1]
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? raw : formatLocalDateKey(date)
}

export const formatDisplayDateTime = (value) => {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false
  }).format(date)
  return `${formatLocalDateKey(date)} ${time}`
}
