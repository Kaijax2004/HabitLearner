// 统计统一口径（成长轨迹/洞察/周报/驾驶舱/助手共用，避免各算各的）：
// - 连续天数 currentStreak：以今天（未打卡则昨天）为锚往前数连续有打卡(count>0)的天数；
//   longestStreak：历史最长连续。两者都从真实打卡日期算，不用 habit.streak 缓存字段。
// - 专注秒数 effectiveFocusSeconds：已结算 total_focus_seconds + 运行中专注段已跑时长（封顶段结束）。
// - 打卡次数 checkInTotal：sum(Number(count)||0)，count=0 不算 1。
const { todayKey, addDays } = require('./time');

const dateSetOf = (checkIns = []) => new Set(
  checkIns.filter((c) => Number(c.count) > 0).map((c) => String(c.date).slice(0, 10))
);

function currentStreakFromDates(dates, today = todayKey()) {
  let cursor = dates.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (dates.has(cursor)) { streak += 1; cursor = addDays(cursor, -1); }
  return streak;
}

function longestStreakFromDates(dates) {
  let best = 0;
  for (const d of dates) {
    if (dates.has(addDays(d, -1))) continue; // 只从连续段起点数
    let len = 0; let cursor = d;
    while (dates.has(cursor)) { len += 1; cursor = addDays(cursor, 1); }
    if (len > best) best = len;
  }
  return best;
}

// checkIns: 某习惯全部打卡行 -> { currentStreak, longestStreak }
function streaksForCheckIns(checkIns = [], today = todayKey()) {
  const dates = dateSetOf(checkIns);
  return { currentStreak: currentStreakFromDates(dates, today), longestStreak: longestStreakFromDates(dates) };
}

// 只有 habit 行（无打卡明细）时的当前连续：缓存 streak 仅在最近完成日为今天/昨天时有效，
// 断连后归零——与从打卡日期重算的口径一致（recomputeStreak 写入的即该值）。
function currentStreakOfHabit(habit, today = todayKey()) {
  if (!habit?.lastCompleted) return 0;
  const { dayKey } = require('./time');
  const last = dayKey(habit.lastCompleted);
  return last >= addDays(today, -1) ? Number(habit.streak || 0) : 0;
}

function effectiveFocusSeconds(session, now = new Date()) {
  const stored = Number(session?.total_focus_seconds || 0);
  if (session?.status === 'running' && session.current_phase === 'focus' && session.phase_started_at) {
    const start = new Date(session.phase_started_at).getTime();
    if (Number.isNaN(start)) return stored;
    const end = session.phase_ends_at ? new Date(session.phase_ends_at).getTime() : now.getTime();
    const capped = Number.isNaN(end) ? now.getTime() : Math.min(now.getTime(), end);
    return stored + Math.max(0, Math.floor((capped - start) / 1000));
  }
  return stored;
}

function effectiveBreakSeconds(session, now = new Date()) {
  const stored = Number(session?.total_break_seconds || 0);
  if (session?.status === 'running' && session.current_phase !== 'focus' && session.phase_started_at) {
    const start = new Date(session.phase_started_at).getTime();
    if (Number.isNaN(start)) return stored;
    const end = session.phase_ends_at ? new Date(session.phase_ends_at).getTime() : now.getTime();
    const capped = Number.isNaN(end) ? now.getTime() : Math.min(now.getTime(), end);
    return stored + Math.max(0, Math.floor((capped - start) / 1000));
  }
  return stored;
}

const checkInTotal = (checkIns = []) => checkIns.reduce((s, c) => s + (Number(c.count) || 0), 0);
const focusMinutesOf = (sessions = [], now = new Date()) =>
  Math.round(sessions.reduce((s, x) => s + effectiveFocusSeconds(x, now), 0) / 60);

module.exports = {
  dateSetOf, currentStreakFromDates, longestStreakFromDates, streaksForCheckIns,
  currentStreakOfHabit, effectiveFocusSeconds, effectiveBreakSeconds, checkInTotal, focusMinutesOf
};
