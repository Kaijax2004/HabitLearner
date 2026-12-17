const { Habit, HabitCheckIn, PomodoroSession, WorkspaceEvent } = require('../models');
const { Op } = require('sequelize');
const { dayKey, todayKey, tzHour, addDays, isValidDayKey, dayStartUtc, dayEndUtc, diffDays } = require('../utils/time');
const { streaksForCheckIns, effectiveFocusSeconds, effectiveBreakSeconds } = require('../utils/statsCore');

const DAY_FORMAT = 'YYYY-MM-DD';
const MAX_RANGE_DAYS = 366; // 洞察/统计区间上限
const RANGE_PRESETS = new Set(['today', '7d', '30d', 'custom']);

const toDayKey = (value = new Date()) => dayKey(value); // Asia/Shanghai
const formatHours = (seconds = 0) => Number((Number(seconds || 0) / 3600).toFixed(1));
const clampPositiveInt = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : fallback;
};

// 专注/休息秒数统一口径见 utils/statsCore（含运行中段已跑时长，封顶段结束）
const getSessionFocusSeconds = (session, now = new Date()) => effectiveFocusSeconds(session, now);
const getSessionBreakSeconds = (session, now = new Date()) => effectiveBreakSeconds(session, now);

const resolveRange = (query = {}) => {
  const preset = RANGE_PRESETS.has(query.range) ? query.range : 'today';
  const today = todayKey();

  const build = (range, label, startDate, endDate, truncated = false) => ({
    range,
    label,
    startDate,
    endDate,
    dayCount: diffDays(startDate, endDate) + 1,
    truncated,
    startAt: dayStartUtc(startDate),
    endAt: dayEndUtc(endDate)
  });

  if (preset === '7d') return build('7d', '最近 7 天', addDays(today, -6), today);
  if (preset === '30d') return build('30d', '最近 30 天', addDays(today, -29), today);

  if (preset === 'custom') {
    const startDate = isValidDayKey(query.startDate) ? query.startDate : today;
    let endDate = isValidDayKey(query.endDate) ? query.endDate : startDate;
    if (endDate < startDate) endDate = startDate;
    // 区间上限 366 天：超出截断到 start+365 并标记 truncated
    let truncated = false;
    if (diffDays(startDate, endDate) + 1 > MAX_RANGE_DAYS) {
      endDate = addDays(startDate, MAX_RANGE_DAYS - 1);
      truncated = true;
    }
    return build('custom', '自定义', startDate, endDate, truncated);
  }

  return build('today', '今日', today, today);
};

const buildHabitOverview = ({ habits, checkIns, allCheckIns = checkIns, range }) => {
  const habitById = new Map(habits.map((habit) => [habit.id, habit]));
  const habitProgressMap = new Map();
  const categoryMap = new Map();
  let totalCheckIns = 0;

  for (const checkIn of checkIns) {
    const habit = habitById.get(checkIn.habit_id);
    if (!habit) continue;

    const count = Number(checkIn.count || 0);
    totalCheckIns += count;

    const current = habitProgressMap.get(habit.id) || {
      id: habit.id,
      name: habit.name,
      category: habit.category || '未分类',
      color: habit.color || '#111111',
      target: Number(habit.target || 1),
      frequency: habit.frequency || 'daily',
      streak: Number(habit.streak || 0),
      totalCount: 0,
      activeDays: 0
    };

    current.totalCount += count;
    current.activeDays += 1;
    habitProgressMap.set(habit.id, current);

    const categoryKey = habit.category || '未分类';
    const categoryCurrent = categoryMap.get(categoryKey) || {
      name: categoryKey,
      totalCount: 0,
      habitCount: 0,
      activeHabits: new Set()
    };

    categoryCurrent.totalCount += count;
    categoryCurrent.activeHabits.add(habit.id);
    categoryMap.set(categoryKey, categoryCurrent);
  }

  for (const habit of habits) {
    const categoryKey = habit.category || '未分类';
    const categoryCurrent = categoryMap.get(categoryKey) || {
      name: categoryKey,
      totalCount: 0,
      habitCount: 0,
      activeHabits: new Set()
    };
    categoryCurrent.habitCount += 1;
    categoryMap.set(categoryKey, categoryCurrent);
  }

  const rankedHabits = [...habitProgressMap.values()]
    .map((item) => ({
      ...item,
      averagePerDay: Number((item.totalCount / range.dayCount).toFixed(1)),
      completionRate: item.target > 0
        ? Math.min(999, Math.round((item.totalCount / (item.target * range.dayCount)) * 100))
        : 0
    }))
    .sort((a, b) => b.totalCount - a.totalCount || b.streak - a.streak)
    .slice(0, 6);

  const activeHabits = rankedHabits.length;
  const totalHabits = habits.length;
  // 连续天数从全部真实打卡日期算（与成长轨迹同一口径）：longestStreak=历史最长，
  // currentStreak=当前连续（断连归零），totalStreak=各习惯当前连续之和
  let longestStreak = 0; let currentStreak = 0; let totalStreak = 0;
  const streakByHabit = new Map();
  for (const habit of habits) {
    const st = streaksForCheckIns(allCheckIns.filter((c) => c.habit_id === habit.id));
    streakByHabit.set(habit.id, st);
    longestStreak = Math.max(longestStreak, st.longestStreak);
    currentStreak = Math.max(currentStreak, st.currentStreak);
    totalStreak += st.currentStreak;
  }
  rankedHabits.forEach((item) => { item.streak = streakByHabit.get(item.id)?.currentStreak || 0; });
  const reminderEnabledCount = habits.filter((habit) => Boolean(habit.reminderEnabled)).length;
  const commentEnabledCount = habits.filter((habit) => Boolean(habit.enableComments)).length;
  const consistencyRate = totalHabits > 0 ? Math.round((habitProgressMap.size / totalHabits) * 100) : 0;
  const averageCheckInsPerDay = range.dayCount > 0 ? Number((totalCheckIns / range.dayCount).toFixed(1)) : 0;
  const categoryBreakdown = [...categoryMap.values()]
    .map((item) => ({
      name: item.name,
      totalCount: item.totalCount,
      habitCount: item.habitCount,
      activeHabitCount: item.activeHabits.size,
      percent: totalCheckIns > 0 ? Math.round((item.totalCount / totalCheckIns) * 100) : 0
    }))
    .sort((a, b) => b.totalCount - a.totalCount)
    .slice(0, 6);

  return {
    totalHabits,
    activeHabits: habitProgressMap.size,
    totalCheckIns,
    averageCheckInsPerDay,
    consistencyRate,
    longestStreak,
    currentStreak,
    totalStreak,
    reminderEnabledCount,
    commentEnabledCount,
    rankedHabits,
    categoryBreakdown
  };
};

const buildPomodoroOverview = ({ sessions, range }) => {
  const now = new Date();
  const taskMap = new Map();
  const focusDateMap = new Map();
  const focusTimeBuckets = {
    morning: 0,
    afternoon: 0,
    evening: 0,
    night: 0
  };

  let totalFocusSeconds = 0;
  let totalBreakSeconds = 0;
  let totalPomodoros = 0;
  let longestSessionFocusSeconds = 0;

  sessions.forEach((session) => {
    const focusSeconds = getSessionFocusSeconds(session, now);
    const breakSeconds = getSessionBreakSeconds(session, now);
    const pomodoros = Number(session.completed_pomodoros || 0);
    const title = String(session.title || '未命名任务').trim() || '未命名任务';
    const startedAt = session.started_at || session.createdAt;
    const dayKey = toDayKey(startedAt || new Date());

    totalFocusSeconds += focusSeconds;
    totalBreakSeconds += breakSeconds;
    totalPomodoros += pomodoros;
    longestSessionFocusSeconds = Math.max(longestSessionFocusSeconds, focusSeconds);

    focusDateMap.set(dayKey, (focusDateMap.get(dayKey) || 0) + focusSeconds);

    const current = taskMap.get(title) || {
      title,
      focusSeconds: 0,
      breakSeconds: 0,
      pomodoros: 0,
      sessionCount: 0
    };

    current.focusSeconds += focusSeconds;
    current.breakSeconds += breakSeconds;
    current.pomodoros += pomodoros;
    current.sessionCount += 1;
    taskMap.set(title, current);

    const hour = tzHour(startedAt || new Date());
    if (hour >= 6 && hour < 12) focusTimeBuckets.morning += focusSeconds;
    else if (hour >= 12 && hour < 18) focusTimeBuckets.afternoon += focusSeconds;
    else if (hour >= 18 && hour < 24) focusTimeBuckets.evening += focusSeconds;
    else focusTimeBuckets.night += focusSeconds;
  });

  const taskBreakdown = [...taskMap.values()]
    .map((item) => ({
      ...item,
      focusHours: formatHours(item.focusSeconds),
      percent: totalFocusSeconds > 0 ? Math.round((item.focusSeconds / totalFocusSeconds) * 100) : 0
    }))
    .sort((a, b) => b.focusSeconds - a.focusSeconds)
    .slice(0, 6);

  const focusDays = [...focusDateMap.entries()]
    .filter(([, focusSeconds]) => focusSeconds > 0)
    .map(([date]) => date)
    .sort();

  const dailyTrend = [];
  let cursor = range.startDate;
  while (cursor <= range.endDate) {
    dailyTrend.push({
      date: cursor,
      label: cursor.slice(5),
      focusSeconds: focusDateMap.get(cursor) || 0
    });
    cursor = addDays(cursor, 1);
  }

  let streakDays = 0;
  for (let index = dailyTrend.length - 1; index >= 0; index -= 1) {
    if (dailyTrend[index].focusSeconds > 0) streakDays += 1;
    else if (streakDays > 0) break;
  }

  const focusConsistencyRate = range.dayCount > 0 ? Math.round((focusDays.length / range.dayCount) * 100) : 0;

  return {
    totalFocusSeconds,
    totalFocusHours: formatHours(totalFocusSeconds),
    totalBreakSeconds,
    totalBreakHours: formatHours(totalBreakSeconds),
    totalPomodoros,
    sessionCount: sessions.length,
    averageSessionFocusSeconds: sessions.length ? Math.round(totalFocusSeconds / sessions.length) : 0,
    longestSessionFocusSeconds,
    focusConsistencyRate,
    streakDays,
    focusTimeBuckets,
    taskBreakdown,
    dailyTrend
  };
};

const buildWorkbenchLoopOverview = (events = []) => {
  const countEvents = (patterns) => events.filter((event) => {
    const type = String(event.event_type || '');
    const action = String(event.action || '');
    return patterns.some((pattern) => pattern.test(type) || pattern.test(action));
  }).length;

  const dailyStartViews = countEvents([/dashboard_daily_start_view$/, /daily_start_view$/]);
  const nextStepClicks = countEvents([/dashboard_next_step_click$/, /next_step_click$/]);
  const focusStarts = countEvents([/pomodoro.*create/, /start_focus_session/, /focus_start/]);
  const scheduleCompletions = countEvents([/complete_today_schedule_block/, /status_completed/]);
  const reviewSaves = countEvents([/review\.(create|update)/]);
  const aiConfirmations = countEvents([/assistant\.action/]);
  const funnel = [
    { key: 'dailyStartViews', label: '日启动查看', value: dailyStartViews },
    { key: 'nextStepClicks', label: '下一步点击', value: nextStepClicks },
    { key: 'focusStarts', label: '专注开始', value: focusStarts },
    { key: 'scheduleCompletions', label: '任务完成', value: scheduleCompletions },
    { key: 'reviewSaves', label: '复盘保存', value: reviewSaves },
    { key: 'aiConfirmations', label: 'AI 确认执行', value: aiConfirmations }
  ];
  const max = Math.max(1, ...funnel.map((item) => item.value));

  return {
    dailyStartViews,
    nextStepClicks,
    focusStarts,
    scheduleCompletions,
    reviewSaves,
    aiConfirmations,
    activationRate: dailyStartViews ? Math.round((Math.max(nextStepClicks, focusStarts, scheduleCompletions) / dailyStartViews) * 100) : 0,
    closeLoopRate: dailyStartViews ? Math.round((reviewSaves / dailyStartViews) * 100) : 0,
    funnel: funnel.map((item) => ({ ...item, percent: Math.round((item.value / max) * 100) }))
  };
};

// 获取用户统计概览
exports.getOverview = async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store'); // 统计实时算，避免滞后
    const range = resolveRange(req.query || {});

    const habits = await Habit.findAll({ where: { user_id: req.userId } });
    const habitIds = habits.map((habit) => habit.id);

    const [checkIns, allCheckIns, pomodoroSessions, workspaceEvents] = await Promise.all([
      habitIds.length
        ? HabitCheckIn.findAll({
            where: {
              habit_id: { [Op.in]: habitIds },
              date: { [Op.between]: [range.startDate, range.endDate] }
            },
            order: [['date', 'ASC']]
          })
        : [],
      habitIds.length
        ? HabitCheckIn.findAll({ where: { habit_id: { [Op.in]: habitIds } }, attributes: ['habit_id', 'date', 'count'] })
        : [],
      PomodoroSession.findAll({
        where: {
          user_id: req.userId,
          started_at: { [Op.between]: [range.startAt, range.endAt] }
        },
        order: [['started_at', 'DESC']]
      }),
      WorkspaceEvent.findAll({
        where: {
          user_id: req.userId,
          createdAt: { [Op.between]: [range.startAt, range.endAt] }
        },
        attributes: ['event_type', 'action', 'createdAt'],
        order: [['createdAt', 'DESC']],
        limit: 500
      })
    ]);

    const habit = buildHabitOverview({ habits, checkIns, allCheckIns, range });
    const pomodoro = buildPomodoroOverview({ sessions: pomodoroSessions, range });
    const workbenchLoop = buildWorkbenchLoopOverview(workspaceEvents);

    res.json({
      success: true,
      data: {
        period: {
          range: range.range,
          label: range.label,
          startDate: range.startDate,
          endDate: range.endDate,
          dayCount: range.dayCount,
          truncated: Boolean(range.truncated),
          timezone: 'Asia/Shanghai'
        },
        habit,
        pomodoro,
        workbenchLoop,
        generatedAt: new Date().toISOString()
      }
    });
  } catch (error) {
    next(error);
  }
};

// 获取习惯完成历史
exports.getHabitHistory = async (req, res, next) => {
  try {
    const { habitId } = req.params;
    const days = Math.min(Math.max(parseInt(req.query.days) || 30, 1), MAX_RANGE_DAYS);

    const habit = await Habit.findOne({ where: { id: habitId, user_id: req.userId } });

    if (!habit) {
      return res.status(404).json({ success: false, error: '习惯不存在', code: 404 });
    }

    const startDate = addDays(todayKey(), -(days - 1));
    const checkIns = await HabitCheckIn.findAll({
      where: { habit_id: habitId, date: { [Op.gte]: startDate } },
      order: [['date', 'ASC']]
    });

    const byDate = new Map();
    checkIns.forEach((ci) => byDate.set(ci.date, ci));

    const history = [];
    for (let i = 0; i < days; i += 1) {
      const date = addDays(startDate, i);
      const checkIn = byDate.get(date);
      history.push({
        date,
        completed: !!checkIn,
        count: Number(checkIn?.count || 0),
        timestamp: checkIn ? new Date(checkIn.createdAt).toISOString() : undefined,
        notes: checkIn && (checkIn.comment_title || checkIn.comment_content)
          ? (checkIn.comment_title || checkIn.comment_content)
          : undefined
      });
    }

    res.json({ success: true, data: history });
  } catch (error) {
    next(error);
  }
};

// 获取月度详细报告
exports.getMonthlyReport = async (req, res, next) => {
  try {
    const today = todayKey();
    const year = Math.min(Math.max(clampPositiveInt(req.query.year, Number(today.slice(0, 4))), 2000), 2100);
    const month = Math.min(Math.max(clampPositiveInt(req.query.month, Number(today.slice(5, 7))), 1), 12);

    const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
    const endDate = addDays(month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`, -1);

    const habits = await Habit.findAll({ where: { user_id: req.userId } });
    const habitIds = habits.map((habit) => habit.id);
    const checkIns = habitIds.length
      ? await HabitCheckIn.findAll({
          where: {
            habit_id: { [Op.in]: habitIds },
            date: { [Op.between]: [startDate, endDate] }
          }
        })
      : [];

    const daysInMonth = diffDays(startDate, endDate) + 1;
    const uniqueDays = new Set(checkIns.map((checkIn) => checkIn.date));
    const completionRate = daysInMonth > 0 ? (uniqueDays.size / daysInMonth).toFixed(2) : '0.00';

    let bestHabit = null;
    let maxCount = -1;
    habits.forEach((habit) => {
      const totalCount = checkIns
        .filter((checkIn) => checkIn.habit_id === habit.id)
        .reduce((sum, checkIn) => sum + Number(checkIn.count || 0), 0);
      if (totalCount > maxCount) {
        maxCount = totalCount;
        bestHabit = { id: habit.id, name: habit.name, completed_days: totalCount };
      }
    });

    const weekly = [];
    let cursor = startDate;
    while (cursor <= endDate) {
      // 周一为一周开始（与周报一致）
      const dow = new Date(`${cursor}T12:00:00Z`).getUTCDay();
      const weekStartKey = addDays(cursor, dow === 0 ? -6 : 1 - dow);
      const weekEndKey = addDays(weekStartKey, 6);
      const completedDays = checkIns
        .filter((checkIn) => checkIn.date >= weekStartKey && checkIn.date <= weekEndKey)
        .reduce((sum, checkIn) => sum + Number(checkIn.count || 0), 0);
      weekly.push({ week_start: weekStartKey, week_end: weekEndKey, completed_days: completedDays });
      cursor = addDays(weekEndKey, 1);
    }

    const insights = habits.length === 0
      ? '本月还没有习惯数据，可以先从一个容易坚持的小动作开始。'
      : '先稳住高频习惯，再把注意力放到完成次数偏低的习惯上。';

    res.json({ success: true, data: { completion_rate: completionRate, best_habit: bestHabit, weekly, insights } });
  } catch (error) {
    next(error);
  }
};
