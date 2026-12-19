// 周起算全产品统一周一（与后端 utils/time.js weekRange、手机端一致）。
// 返回本周一 00:00 与本周日 23:59:59.999（本地时区）。
export const mondayWeekRange = (base = new Date()) => {
  const mondayOffset = (base.getDay() + 6) % 7 // 周一=0 … 周日=6
  const startOfWeek = new Date(base)
  startOfWeek.setDate(base.getDate() - mondayOffset)
  startOfWeek.setHours(0, 0, 0, 0)
  const endOfWeek = new Date(startOfWeek)
  endOfWeek.setDate(startOfWeek.getDate() + 6)
  endOfWeek.setHours(23, 59, 59, 999)
  return { startOfWeek, endOfWeek }
}
