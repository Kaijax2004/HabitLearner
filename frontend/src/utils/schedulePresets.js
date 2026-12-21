/* 待安排计划快捷安排预设：统一按 Asia/Shanghai 计算，与全站日期口径一致。
   纯函数（now 可注入），方便单测；不依赖浏览器本地时区。 */

export const QUICK_DURATION_MINUTES = 60

const pad = (n) => String(n).padStart(2, '0')

export function shanghaiNowParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(now)
  const get = (type) => Number(parts.find((p) => p.type === type)?.value || 0)
  const dateKey = `${get('year')}-${pad(get('month'))}-${pad(get('day'))}`
  // en-CA + hour12:false 午夜可能给出 24，归一到 0
  const hour = get('hour') % 24
  return { dateKey, hour, minute: get('minute'), weekday: weekdayOfDateKey(dateKey) }
}

export function weekdayOfDateKey(dateKey) {
  const [y, m, d] = String(dateKey).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0=周日 … 6=周六
}

export function addDaysToDateKey(dateKey, days) {
  const [y, m, d] = String(dateKey).split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d + days))
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

const minutesToTime = (total) => `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`

/** 今天的合理开始时间：下一个半点（至少留 ~15 分钟缓冲）；清晨默认 9:00；太晚返回 null。 */
export function todayStartTime(now = new Date()) {
  const { hour, minute } = shanghaiNowParts(now)
  const nowMinutes = hour * 60 + minute
  if (nowMinutes < 8 * 60) return '09:00'
  const next = Math.ceil((nowMinutes + 15) / 30) * 30
  if (next > 21 * 60 + 30) return null
  return minutesToTime(next)
}

const daysUntilNextMonday = (weekday) => ((1 - weekday + 7) % 7) || 7
const daysUntilSaturday = (weekday) => (6 - weekday + 7) % 7

/**
 * 一键安排预设（按时间先后）：今天（下一个半点）/ 今晚 20:00 / 明天 9:00 /
 * 本周六 10:00（与明天、下周一不重叠时）/ 下周一 9:00。默认时长 60 分钟。
 */
export function buildQuickPresets(now = new Date()) {
  const { dateKey, hour, minute } = shanghaiNowParts(now)
  const weekday = weekdayOfDateKey(dateKey)
  const presets = []
  const todayTime = todayStartTime(now)
  if (todayTime) {
    presets.push({ key: 'today', label: '今天', date: dateKey, startTime: todayTime, durationMinutes: QUICK_DURATION_MINUTES })
  }
  if (hour * 60 + minute < 19 * 60 && todayTime !== '20:00') {
    presets.push({ key: 'tonight', label: '今晚', date: dateKey, startTime: '20:00', durationMinutes: QUICK_DURATION_MINUTES })
  }
  presets.push({ key: 'tomorrow', label: '明天', date: addDaysToDateKey(dateKey, 1), startTime: '09:00', durationMinutes: QUICK_DURATION_MINUTES })
  const satOffset = daysUntilSaturday(weekday)
  if (satOffset >= 2 && satOffset <= 5) {
    presets.push({ key: 'saturday', label: '本周六', date: addDaysToDateKey(dateKey, satOffset), startTime: '10:00', durationMinutes: QUICK_DURATION_MINUTES })
  }
  // 周日时明天就是周一，与「明天 09:00」同槽，不重复出 chip
  if (daysUntilNextMonday(weekday) > 1) {
    presets.push({ key: 'next-monday', label: '下周一', date: addDaysToDateKey(dateKey, daysUntilNextMonday(weekday)), startTime: '09:00', durationMinutes: QUICK_DURATION_MINUTES })
  }
  return presets
}

/** 安排弹窗的快捷日期 chips（只定日期，不动已选时间/时长）。 */
export function buildDatePresets(now = new Date()) {
  const { dateKey } = shanghaiNowParts(now)
  const weekday = weekdayOfDateKey(dateKey)
  const presets = [
    { key: 'today', label: '今天', date: dateKey },
    { key: 'tomorrow', label: '明天', date: addDaysToDateKey(dateKey, 1) },
    { key: 'day-after', label: '后天', date: addDaysToDateKey(dateKey, 2) }
  ]
  const satOffset = daysUntilSaturday(weekday)
  // 仅周一~周三时本周六与今天/明天/后天不重叠；周日算出的周六已是下周
  if (weekday >= 1 && weekday <= 3) {
    presets.push({ key: 'saturday', label: '本周六', date: addDaysToDateKey(dateKey, satOffset) })
  }
  if (daysUntilNextMonday(weekday) > 1) {
    presets.push({ key: 'next-monday', label: '下周一', date: addDaysToDateKey(dateKey, daysUntilNextMonday(weekday)) })
  }
  return presets
}

/** 安排弹窗的时段 chips；「稍后」为今天下一个半点（太晚则不出现）。 */
export function buildTimePresets(now = new Date()) {
  const presets = []
  const soon = todayStartTime(now)
  if (soon) presets.push({ key: 'soon', label: `稍后 ${soon}`, startTime: soon })
  for (const [label, startTime] of [['上午 09:00', '09:00'], ['午后 14:00', '14:00'], ['傍晚 19:30', '19:30'], ['晚上 21:00', '21:00']]) {
    if (startTime !== soon) presets.push({ key: startTime, label, startTime })
  }
  return presets
}

export const DURATION_PRESETS = [
  { label: '15 分钟', minutes: 15 },
  { label: '25 分钟', minutes: 25 },
  { label: '45 分钟', minutes: 45 },
  { label: '1 小时', minutes: 60 },
  { label: '1.5 小时', minutes: 90 },
  { label: '2 小时', minutes: 120 }
]

export function formatDurationLabel(minutes) {
  const value = Number(minutes) || 0
  if (value < 60) return `${value} 分钟`
  const hours = value / 60
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1)} 小时`
}

const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export function formatSlotLabel(dateKey, startTime, durationMinutes) {
  if (!dateKey) return ''
  const [, m, d] = String(dateKey).split('-').map(Number)
  const base = `${m}月${d}日 ${WEEKDAY_LABELS[weekdayOfDateKey(dateKey)]}`
  const time = startTime ? ` ${startTime}` : ''
  const duration = durationMinutes ? ` · ${formatDurationLabel(durationMinutes)}` : ''
  return `${base}${time}${duration}`
}

/** 批量安排依次排开：第 index 个块从预设时间起顺延 index 个时长，跨午夜自动进位日期。 */
export function slotAtOffset(preset, index) {
  const [h, m] = String(preset.startTime || '09:00').split(':').map(Number)
  const total = h * 60 + m + index * (Number(preset.durationMinutes) || QUICK_DURATION_MINUTES)
  return {
    date: addDaysToDateKey(preset.date, Math.floor(total / 1440)),
    startTime: minutesToTime(total),
    durationMinutes: Number(preset.durationMinutes) || QUICK_DURATION_MINUTES
  }
}
