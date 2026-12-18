// 亮点后端：成长周报 + 7 天启动营（onboarding）状态。
// 周报按 Asia/Shanghai 周一~周日聚合真实行为；启动营进度存 WorkspaceState.summary.onboarding。
const { Op } = require('sequelize');
const {
  Habit, HabitCheckIn, ScheduleBlock, PomodoroSession,
  ReviewEntry, ReviewCard, WorkspaceState
} = require('../models');
const { dayKey, todayKey, addDays, diffDays, isValidDayKey, weekRange, dayStartUtc, dayEndUtc } = require('../utils/time');
const { streaksForCheckIns, effectiveFocusSeconds } = require('../utils/statsCore');
const { isDueBlock, nextAction } = require('../utils/loopHelpers');

const ok = (res, data, message = '成功') => res.json({ success: true, data, message, code: 200 });
const bad = (res, message) => res.status(400).json({ success: false, error: message, message, code: 400 });

const QUOTES = [
  { text: '种一棵树最好的时间是十年前，其次是现在。', author: '非洲谚语' },
  { text: '不积跬步，无以至千里。', author: '《荀子·劝学》' },
  { text: '我们重复做的事造就了我们。卓越不是行为，而是习惯。', author: '亚里士多德（意译）' },
  { text: '先完成，再完美。', author: '佚名' },
  { text: '流水不争先，争的是滔滔不绝。', author: '佚名' },
  { text: '把大目标拆到今天能做完的一小步。', author: 'HabitLearner' },
  { text: '断连不可怕，重启的最小版本才重要。', author: 'HabitLearner' },
  { text: '日拱一卒，功不唐捐。', author: '胡适' }
];
const quoteForWeek = (startDate) => {
  const seed = [...startDate].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return QUOTES[seed % QUOTES.length];
};

const sessionFocusSeconds = (session, now = new Date()) => effectiveFocusSeconds(session, now); // 统一口径 statsCore

// GET /workbench/weekly-report?date=YYYY-MM-DD（任意一天，取其所在周）或 ?weekOffset=-1
exports.getWeeklyReport = async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    const offset = Math.min(0, Math.max(-52, parseInt(req.query.weekOffset, 10) || 0));
    const anchor = isValidDayKey(req.query.date) ? req.query.date : addDays(todayKey(), offset * 7);
    const { startDate, endDate } = weekRange(anchor);
    const userId = req.userId;

    const habits = await Habit.findAll({ where: { user_id: userId } });
    const habitIds = habits.map((h) => h.id);
    const [checkIns, allCheckIns, sessions, blocks, reviews, cards, state] = await Promise.all([
      habitIds.length ? HabitCheckIn.findAll({
        where: { habit_id: { [Op.in]: habitIds }, date: { [Op.between]: [startDate, endDate] } }
      }) : [],
      habitIds.length ? HabitCheckIn.findAll({
        where: { habit_id: { [Op.in]: habitIds } }, attributes: ['habit_id', 'date', 'count']
      }) : [],
      PomodoroSession.findAll({
        where: { user_id: userId, started_at: { [Op.between]: [dayStartUtc(startDate), dayEndUtc(endDate)] } }
      }),
      ScheduleBlock.findAll({
        where: { user_id: userId, scheduled_date: { [Op.between]: [startDate, endDate] } }
      }),
      ReviewEntry.findAll({
        where: { user_id: userId, review_date: { [Op.between]: [startDate, endDate] } }
      }),
      ReviewCard.findAll({ where: { user_id: userId } }),
      WorkspaceState.findOne({ where: { user_id: userId } })
    ]);

    // 习惯坚持（本周还没过完时分母只算已过的天数，不拿未来惩罚用户）
    const expectedDays = Math.min(7, Math.max(1, diffDays(startDate, todayKey()) + 1));
    const perHabit = habits.map((habit) => {
      const rows = checkIns.filter((c) => c.habit_id === habit.id);
      const target = Math.max(1, Number(habit.target) || 1);
      const completedDays = rows.filter((c) => Number(c.count) >= target).length;
      return {
        id: habit.id,
        name: habit.name,
        target,
        checkIns: rows.reduce((sum, c) => sum + Number(c.count || 0), 0),
        activeDays: new Set(rows.map((c) => String(c.date).slice(0, 10))).size,
        completedDays,
        expectedDays,
        completionRate: Math.round((completedDays / expectedDays) * 100),
        streak: streaksForCheckIns(allCheckIns.filter((c) => c.habit_id === habit.id)).currentStreak
      };
    }).sort((a, b) => b.completedDays - a.completedDays || b.checkIns - a.checkIns);
    const habitActiveDays = new Set(checkIns.map((c) => String(c.date).slice(0, 10))).size;
    const totalCheckIns = checkIns.reduce((sum, c) => sum + Number(c.count || 0), 0);

    // 专注
    const focusSeconds = sessions.reduce((sum, sItem) => sum + sessionFocusSeconds(sItem), 0);
    const focus = {
      focusSeconds,
      focusMinutes: Math.round(focusSeconds / 60),
      pomodoros: sessions.reduce((sum, sItem) => sum + Number(sItem.completed_pomodoros || 0), 0),
      sessionCount: sessions.length,
      activeDays: new Set(sessions.map((sItem) => dayKey(sItem.started_at))).size
    };

    // 完成块
    const completedBlocks = blocks.filter((b) => b.status === 'completed').length;
    const dueBlocks = blocks.filter((b) => isDueBlock(b)).length;
    const schedule = {
      totalBlocks: blocks.length, // 本周全部安排（含未来，兼容旧字段）
      dueBlocks, // 已到期该做的（完成率分母）
      upcomingBlocks: blocks.length - dueBlocks,
      completedBlocks,
      skippedBlocks: blocks.filter((b) => b.status === 'skipped').length,
      completionRate: dueBlocks ? Math.round((completedBlocks / dueBlocks) * 100) : 0
    };

    // 救援次数（killer.rescueConfirm 写入的 rescueLog）
    const rescueLog = Array.isArray(state?.summary?.rescueLog) ? state.summary.rescueLog : [];
    const weekRescues = rescueLog.filter((r) => r.date >= startDate && r.date <= endDate);
    const rescue = {
      rescueCount: weekRescues.length,
      rescuedBlocks: weekRescues.reduce((sum, r) => sum + Number(r.applied || 0), 0)
    };

    const contentReviews = reviews.filter((r) => [r.completed, r.blocked, r.next_step, r.mood].some((v) => String(v || '').trim()));
    // 宠物（与 getGrowth 同口径：全量行为折算 + 主动喂养，旧版只算喂养导致两处等级不一致）
    const pet = state?.summary?.petGrowth || { xp: 0, feeds: 0, lastFeedDate: null };
    const weekXpEarned = totalCheckIns * 10 + focus.focusMinutes + completedBlocks * 15 + contentReviews.length * 5;
    const [allSessions, allCompletedBlocks, allReviewCount] = await Promise.all([
      PomodoroSession.findAll({ where: { user_id: userId }, attributes: ['status', 'current_phase', 'total_focus_seconds', 'phase_started_at', 'phase_ends_at'] }).catch(() => []),
      ScheduleBlock.count({ where: { user_id: userId, status: 'completed' } }).catch(() => completedBlocks),
      ReviewEntry.count({ where: { user_id: userId } }).catch(() => contentReviews.length)
    ]);
    const allFocusMinutes = Math.round(allSessions.reduce((sum, x) => sum + effectiveFocusSeconds(x), 0) / 60);
    const allCheckInTotal = allCheckIns.reduce((sum, c) => sum + (Number(c.count) || 0), 0);
    const totalPetXp = allCheckInTotal * 10 + allFocusMinutes + allCompletedBlocks * 15 + allReviewCount * 5 + (pet.xp || 0);

    const quote = quoteForWeek(startDate);
    const headline = totalCheckIns || focus.focusMinutes || completedBlocks
      ? `本周坚持 ${habitActiveDays} 天、专注 ${focus.focusMinutes} 分钟、完成 ${completedBlocks} 个安排块${rescue.rescueCount ? `，救援重排 ${rescue.rescueCount} 次` : ''}。`
      : '本周还没有记录，从今天的最小版本开始重启。';

    ok(res, {
      period: { startDate, endDate, timezone: 'Asia/Shanghai', label: `${startDate} ~ ${endDate}` },
      headline,
      habits: {
        habitCount: habits.length,
        activeDays: habitActiveDays,
        totalCheckIns,
        completedDays: perHabit.reduce((sum, h) => sum + h.completedDays, 0),
        maxStreak: habits.reduce((max, h) => Math.max(max, streaksForCheckIns(allCheckIns.filter((c) => c.habit_id === h.id)).longestStreak), 0),
        currentStreak: habits.reduce((max, h) => Math.max(max, streaksForCheckIns(allCheckIns.filter((c) => c.habit_id === h.id)).currentStreak), 0),
        perHabit
      },
      focus,
      schedule,
      rescue,
      reviews: { count: contentReviews.length },
      reviewCards: {
        total: cards.length,
        dueCount: cards.filter((c) => String(c.next_review_date).slice(0, 10) <= todayKey()).length
      },
      pet: {
        xp: totalPetXp,
        feeds: pet.feeds || 0,
        lastFeedDate: pet.lastFeedDate || null,
        level: Math.floor(totalPetXp / 100) + 1,
        levelProgress: totalPetXp % 100,
        weekXpEarned
      },
      emptyState: (totalCheckIns || focus.focusMinutes || completedBlocks) ? null : {
        title: '本周还没有记录', description: '不用补作业：今天打一次卡或专注 10 分钟，周报就会动起来。'
      },
      nextAction: (totalCheckIns || focus.focusMinutes || completedBlocks)
        ? nextAction('review', '写一句下周第一步', '/review', '把周报变成行动：定下周最重要的一件事。')
        : nextAction('check_habit', '今天先打一次卡', '/dashboard', '最小版本也算，先重启节奏。'),
      quote
    }, '成长周报已生成');
  } catch (e) { next(e); }
};

// ---------- 7 天启动营 ----------
const ONBOARDING_DAYS = [
  { day: 1, key: 'first_habit', title: '建第一个习惯并打卡', description: '选一个 2 分钟能做完的最小习惯，今天打第一次卡。', action: '/habit/create' },
  { day: 2, key: 'morning_three', title: '晨间三件事', description: '早上确认今天最重要的三件事，排进时间块。', action: '/dashboard' },
  { day: 3, key: 'focus_25', title: '完成一次专注', description: '用番茄钟专注一个时间块，哪怕只有 10 分钟。', action: '/focus' },
  { day: 4, key: 'capture_card', title: '收集并做一张复习卡', description: '把一条学习内容丢进收集箱，生成复习卡。', action: '/captures' },
  { day: 5, key: 'daily_review', title: '写一次晚间复盘', description: '3 分钟写下完成、卡点和明天第一步。', action: '/review' },
  { day: 6, key: 'rescue_or_plan', title: '整理积压或排明天', description: '用救援重排积压安排，或提前排好明天三件事。', action: '/dashboard' },
  { day: 7, key: 'weekly_report', title: '看成长周报', description: '回顾这一周的坚持、专注和完成块，给自己定下周目标。', action: '/weekly-report' }
];

const loadState = async (userId) => {
  const [state] = await WorkspaceState.findOrCreate({
    where: { user_id: userId },
    defaults: { user_id: userId, summary: {} }
  });
  return state;
};

const buildOnboarding = (state) => {
  const stored = state?.summary?.onboarding || {};
  const startedAt = isValidDayKey(stored.startedAt) ? stored.startedAt : null;
  const completedDays = [...new Set((Array.isArray(stored.completedDays) ? stored.completedDays : [])
    .map(Number).filter((d) => d >= 1 && d <= 7))].sort((a, b) => a - b);
  const today = todayKey();
  const currentDay = startedAt
    ? Math.min(7, Math.max(1, diffDays(startedAt, today) + 1))
    : 1;
  const status = completedDays.length >= 7
    ? 'completed'
    : startedAt ? 'in_progress' : 'not_started';
  return {
    status,
    startedAt,
    currentDay,
    completedDays,
    progressPercent: Math.round((completedDays.length / 7) * 100),
    days: ONBOARDING_DAYS.map((d) => ({
      ...d,
      completed: completedDays.includes(d.day),
      isToday: startedAt ? d.day === currentDay : d.day === 1
    })),
    updatedAt: stored.updatedAt || null,
    nextAction: status === 'completed'
      ? nextAction('weekly_report', '启动营毕业，去看成长周报', '/weekly-report', '7 天都走完了，看看这一周的变化。')
      : status === 'not_started'
        ? nextAction('onboarding_start', '开始 7 天启动营', '/onboarding', '每天一件小事，跟着走就行，不用自己想计划。')
        : (() => { const d = ONBOARDING_DAYS[currentDay - 1]; return nextAction(d.key, `第 ${currentDay} 天：${d.title}`, d.action, d.description); })()
  };
};

const saveOnboarding = async (state, patch) => {
  const current = state.summary?.onboarding || {};
  state.summary = {
    ...(state.summary || {}),
    onboarding: { ...current, ...patch, updatedAt: new Date().toISOString() }
  };
  await state.save();
  return buildOnboarding(state);
};

// GET /workbench/onboarding
exports.getOnboarding = async (req, res, next) => {
  try {
    const state = await loadState(req.userId);
    ok(res, buildOnboarding(state));
  } catch (e) { next(e); }
};

// POST /workbench/onboarding/start（幂等：已开始不重置）
exports.startOnboarding = async (req, res, next) => {
  try {
    const state = await loadState(req.userId);
    if (isValidDayKey(state.summary?.onboarding?.startedAt)) {
      return ok(res, buildOnboarding(state), '启动营已在进行中');
    }
    ok(res, await saveOnboarding(state, { startedAt: todayKey(), completedDays: [] }), '7 天启动营已开始');
  } catch (e) { next(e); }
};

// POST /workbench/onboarding/complete { day }（未开始时自动开始）
exports.completeOnboardingDay = async (req, res, next) => {
  try {
    const day = Number(req.body.day);
    if (!Number.isInteger(day) || day < 1 || day > 7) return bad(res, 'day 必须是 1-7');
    const state = await loadState(req.userId);
    const current = buildOnboarding(state);
    const completedDays = [...new Set([...current.completedDays, day])].sort((a, b) => a - b);
    const result = await saveOnboarding(state, {
      startedAt: current.startedAt || todayKey(),
      completedDays
    });
    ok(res, result, result.status === 'completed' ? '启动营全部完成，毕业！' : `第 ${day} 天已完成`);
  } catch (e) { next(e); }
};

// PUT /workbench/onboarding { completedDays?, startedAt?, reset? }
exports.updateOnboarding = async (req, res, next) => {
  try {
    const state = await loadState(req.userId);
    if (req.body.reset) {
      return ok(res, await saveOnboarding(state, { startedAt: null, completedDays: [] }), '启动营已重置');
    }
    const patch = {};
    if (req.body.startedAt !== undefined) {
      if (req.body.startedAt !== null && !isValidDayKey(req.body.startedAt)) {
        return bad(res, 'startedAt 必须是 YYYY-MM-DD 或 null');
      }
      patch.startedAt = req.body.startedAt;
    }
    if (req.body.completedDays !== undefined) {
      if (!Array.isArray(req.body.completedDays)) return bad(res, 'completedDays 必须是数组');
      patch.completedDays = [...new Set(req.body.completedDays.map(Number)
        .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))].sort((a, b) => a - b);
      if (!patch.startedAt && !state.summary?.onboarding?.startedAt && patch.completedDays.length) {
        patch.startedAt = todayKey();
      }
    }
    ok(res, await saveOnboarding(state, patch), '启动营进度已更新');
  } catch (e) { next(e); }
};
