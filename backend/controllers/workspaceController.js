const { Op } = require('sequelize');
const {
  Habit,
  HabitCheckIn,
  HabitComment,
  Plan,
  PlanBlock,
  PomodoroSession,
  QuickCapture,
  ScheduleBlock,
  ReviewEntry,
  ReviewCard,
  WorkspaceState,
  WorkspaceEvent,
  WorkspaceMemory,
  WorkspaceDecision,
  WorkspacePage,
  WorkspaceBlock
} = require('../models');
const { recordWorkspaceEvent } = require('../utils/workspaceOps');
const { invalidateUserCache } = require('../utils/cache');
const { loadBootstrapSnapshot } = require('../utils/bootstrapSnapshots');
const { currentStreakOfHabit, effectiveFocusSeconds } = require('../utils/statsCore');
const { nextAction } = require('../utils/loopHelpers');

const DAY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const VALID_CAPTURE_TYPES = ['idea', 'task', 'learning', 'plan', 'habit'];
const VALID_CAPTURE_STATUSES = ['pending', 'linked', 'archived'];
const VALID_REVIEW_TYPES = ['daily', 'weekly'];
const DEFAULT_APPEARANCE = {
  mode: 'system',
  accentColor: '#8f7350',
  backgroundImage: '',
  backgroundBlur: 10,
  backgroundDim: 18,
  surfaceOpacity: 92,
  radiusScale: 100,
  density: 'comfortable',
  motionLevel: 'balanced'
};
const VALID_APPEARANCE_MODES = ['light', 'dark', 'system'];
const VALID_DENSITIES = ['compact', 'comfortable', 'roomy'];
const VALID_MOTION_LEVELS = ['quiet', 'balanced', 'expressive'];

const clampNumber = (value, min, max, fallback) => {
  const next = Number(value);
  if (!Number.isFinite(next)) return fallback;
  return Math.min(max, Math.max(min, next));
};

const normalizeAppearance = (value = {}) => {
  const source = value && typeof value === 'object' ? value : {};
  const accentColor = /^#[0-9a-f]{6}$/i.test(String(source.accentColor || ''))
    ? String(source.accentColor)
    : DEFAULT_APPEARANCE.accentColor;
  const backgroundImage = String(source.backgroundImage || '').trim();

  return {
    mode: VALID_APPEARANCE_MODES.includes(source.mode) ? source.mode : DEFAULT_APPEARANCE.mode,
    accentColor,
    backgroundImage: backgroundImage.startsWith('/uploads/') || backgroundImage.startsWith('http') ? backgroundImage : '',
    backgroundBlur: clampNumber(source.backgroundBlur, 0, 28, DEFAULT_APPEARANCE.backgroundBlur),
    backgroundDim: clampNumber(source.backgroundDim, 0, 60, DEFAULT_APPEARANCE.backgroundDim),
    surfaceOpacity: clampNumber(source.surfaceOpacity, 72, 98, DEFAULT_APPEARANCE.surfaceOpacity),
    radiusScale: clampNumber(source.radiusScale, 75, 130, DEFAULT_APPEARANCE.radiusScale),
    density: VALID_DENSITIES.includes(source.density) ? source.density : DEFAULT_APPEARANCE.density,
    motionLevel: VALID_MOTION_LEVELS.includes(source.motionLevel) ? source.motionLevel : DEFAULT_APPEARANCE.motionLevel
  };
};

const ensureWorkspaceStateRecord = async (userId) => {
  const [state] = await WorkspaceState.findOrCreate({
    where: { user_id: userId },
    defaults: { user_id: userId, summary: {} }
  });
  return state;
};

const normalizePriorityItem = (item = {}) => {
  const sourceType = String(item.sourceType || item.source_type || '').trim();
  const sourceId = Number(item.sourceId || item.source_id || item.id) || null;
  const title = String(item.title || '').trim().slice(0, 140);
  if (!title) return null;

  return {
    id: String(item.id || `${sourceType || 'manual'}-${sourceId || Date.now()}`).slice(0, 80),
    sourceType: sourceType || 'manual',
    sourceId,
    title,
    description: String(item.description || '').trim().slice(0, 220),
    to: String(item.to || '').trim().slice(0, 240),
    status: String(item.status || '').trim(),
    createdAt: item.createdAt || new Date().toISOString()
  };
};

const buildTodayPriorityCandidates = ({ plans, captures } = {}) => {
  const candidates = [];
  const activeSchedules = Array.isArray(plans?.scheduleBlocks)
    ? plans.scheduleBlocks.filter((item) => item.status !== 'skipped')
    : [];

  activeSchedules.slice(0, 4).forEach((item) => {
    candidates.push(normalizePriorityItem({
      id: `schedule-${item.id}`,
      sourceType: 'schedule_block',
      sourceId: item.id,
      title: item.title,
      description: item.start_time
        ? `${item.start_time} · ${item.duration_minutes || 30} 分钟`
        : '今日已安排，待确定执行时间。',
      to: '/dashboard',
      status: item.status
    }));
  });

  (plans?.todayPlans || []).slice(0, 3).forEach((item) => {
    candidates.push(normalizePriorityItem({
      id: `plan-${item.id}`,
      sourceType: 'plan',
      sourceId: item.id,
      title: item.title,
      description: item.due_date ? `截止 ${item.due_date}` : '今日计划，建议拆成一个可执行块。',
      to: `/plan/${item.id}`
    }));
  });

  (captures || []).filter((item) => item.status === 'pending').slice(0, 3).forEach((item) => {
    candidates.push(normalizePriorityItem({
      id: `capture-${item.id}`,
      sourceType: 'quick_capture',
      sourceId: item.id,
      title: String(item.content || '').slice(0, 80),
      description: '收集箱待处理，建议转为计划或复盘。',
      to: '/captures'
    }));
  });

  const seen = new Set();
  return candidates.filter((item) => {
    if (!item || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  }).slice(0, 10);
};

const getStoredTodayPriorities = async (userId, date, candidates = []) => {
  const state = await ensureWorkspaceStateRecord(userId);
  const summary = state.summary && typeof state.summary === 'object' ? state.summary : {};
  const hasStoredForDate = Boolean(summary.todayPriorities && summary.todayPriorities.date === date);
  const stored = hasStoredForDate
    ? Array.isArray(summary.todayPriorities.items) ? summary.todayPriorities.items : []
    : [];
  const candidateMap = new Map(candidates.map((item) => [item.id, item]));
  // 今天从未设置过三件事时，用已安排的候选（AI 安排的日程块/今日计划/收集）种子填充，
  // 避免 AI 已安排但计数仍为 0/3；用户手动移除到空时 hasStoredForDate 为 true，不会重新填充。
  const seedItems = hasStoredForDate ? stored : candidates.slice(0, 3);
  const items = seedItems
    .map((item) => normalizePriorityItem({ ...item, ...candidateMap.get(item.id) }))
    .filter(Boolean)
    .slice(0, 3);

  return {
    date,
    items,
    candidates
  };
};

const parseInsightsRange = (query = {}) => {
  const todayKey = toDayKey();
  if (query.range === '7d') {
    return { label: '最近 7 天', startDate: addDays(todayKey, -6), endDate: todayKey };
  }
  if (query.range === '30d') {
    return { label: '最近 30 天', startDate: addDays(todayKey, -29), endDate: todayKey };
  }
  if (query.range === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(query.startDate || '') && /^\d{4}-\d{2}-\d{2}$/.test(query.endDate || '') && query.startDate <= query.endDate) {
    // 洞察区间上限 366 天，超出截断
    const maxEnd = addDays(query.startDate, 365);
    const endDate = query.endDate > maxEnd ? maxEnd : query.endDate;
    return {
      label: `${query.startDate} 至 ${endDate}`,
      startDate: query.startDate,
      endDate,
      truncated: endDate !== query.endDate
    };
  }
  return { label: '今日', startDate: todayKey, endDate: todayKey };
};

const toDayKey = (value = new Date()) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return DAY_FORMATTER.format(new Date());
  return DAY_FORMATTER.format(date);
};

const addDays = (dayKey, days) => {
  const date = new Date(`${dayKey}T00:00:00+08:00`);
  date.setUTCDate(date.getUTCDate() + days);
  return toDayKey(date);
};

const getBeijingRange = (startKey, endKey = startKey) => ({
  start: new Date(`${startKey}T00:00:00+08:00`),
  end: new Date(`${endKey}T23:59:59.999+08:00`)
});

const serialize = (record) => (typeof record?.toJSON === 'function' ? record.toJSON() : record);
const appendCaptureHistory = (capture, event) => {
  const metadata = capture.metadata && typeof capture.metadata === 'object' ? { ...capture.metadata } : {};
  const history = Array.isArray(metadata.history) ? metadata.history : [];
  capture.metadata = {
    ...metadata,
    history: [
      ...history.slice(-9),
      {
        ...event,
        at: new Date().toISOString()
      }
    ]
  };
};

const safeRecordEvent = async (payload) => {
  try {
    await recordWorkspaceEvent(payload);
  } catch (_error) {
    // Event logging must not break the original business operation.
  }
};

const getBlockTitle = (block) => {
  const content = block?.content || {};
  if (typeof content === 'string') return content.trim().slice(0, 120);

  const candidates = [
    content.title,
    content.text,
    content.value,
    content.caption,
    content.language ? `${content.language} 代码块` : '',
    Array.isArray(content.items) ? content.items.map((item) => item?.text || item).join('、') : ''
  ];

  return candidates
    .map((item) => String(item || '').trim())
    .find(Boolean)
    ?.slice(0, 120) || '未命名计划块';
};

const buildHabitSnapshot = async (userId, todayKey) => {
  const habits = await Habit.findAll({
    where: { user_id: userId },
    order: [['createdAt', 'DESC']]
  });
  const habitIds = habits.map((habit) => habit.id);
  const checkIns = habitIds.length
    ? await HabitCheckIn.findAll({ where: { habit_id: { [Op.in]: habitIds }, date: todayKey } })
    : [];
  const checkInByHabit = new Map(checkIns.map((item) => [Number(item.habit_id), item]));

  const items = habits.map((habit) => {
    const checkIn = checkInByHabit.get(Number(habit.id));
    const count = Number(checkIn?.count || 0);
    const target = Math.max(1, Number(habit.target || 1));
    return {
      id: habit.id,
      name: habit.name,
      color: habit.color,
      target,
      count,
      done: count >= target,
      streak: currentStreakOfHabit(habit) // 统一口径：断连归零
    };
  });
  const completed = items.filter((item) => item.done).length;
  const total = items.length;

  return {
    total,
    completed,
    pending: Math.max(0, total - completed),
    completionRate: total ? Math.round((completed / total) * 100) : 0,
    items: items.slice(0, 8)
  };
};

const buildFocusSnapshot = async (userId, todayKey) => {
  const range = getBeijingRange(todayKey);
  const sessions = await PomodoroSession.findAll({
    where: {
      user_id: userId,
      started_at: { [Op.between]: [range.start, range.end] }
    },
    order: [['started_at', 'DESC']]
  });

  const totalFocusSeconds = sessions.reduce((sum, item) => sum + effectiveFocusSeconds(item), 0); // 含运行中段
  const completedPomodoros = sessions.reduce((sum, item) => sum + Number(item.completed_pomodoros || 0), 0);
  const byTitle = new Map();

  sessions.forEach((session) => {
    const title = String(session.title || '未命名专注').trim() || '未命名专注';
    const current = byTitle.get(title) || { title, seconds: 0, pomodoros: 0, sessions: 0 };
    current.seconds += Number(session.total_focus_seconds || 0);
    current.pomodoros += Number(session.completed_pomodoros || 0);
    current.sessions += 1;
    byTitle.set(title, current);
  });

  return {
    totalFocusSeconds,
    focusMinutes: Math.round(totalFocusSeconds / 60),
    completedPomodoros,
    sessionCount: sessions.length,
    taskBreakdown: Array.from(byTitle.values()).sort((a, b) => b.seconds - a.seconds).slice(0, 8)
  };
};

const buildPlanSnapshot = async (userId, todayKey) => {
  const soonEnd = addDays(todayKey, 2);
  const [todayPlans, upcomingPlans, scheduleBlocks] = await Promise.all([
    Plan.findAll({
      where: {
        user_id: userId,
        due_date: todayKey,
        status: { [Op.notIn]: ['completed', 'done', 'archived'] }
      },
      order: [['priority', 'DESC'], ['createdAt', 'DESC']],
      limit: 8
    }),
    Plan.findAll({
      where: {
        user_id: userId,
        due_date: { [Op.between]: [todayKey, soonEnd] },
        status: { [Op.notIn]: ['completed', 'done', 'archived'] }
      },
      order: [['due_date', 'ASC'], ['priority', 'DESC']],
      limit: 12
    }),
    ScheduleBlock.findAll({
      where: { user_id: userId, scheduled_date: todayKey },
      include: [
        { model: Plan, as: 'plan', attributes: ['id', 'title', 'status', 'priority', 'type', 'custom_type_name'] },
        { model: PlanBlock, as: 'planBlock', attributes: ['id', 'type', 'content'] }
      ],
      order: [['start_time', 'ASC'], ['createdAt', 'ASC']],
      limit: 20
    })
  ]);

  return {
    todayPlans: todayPlans.map(serialize),
    upcomingPlans: upcomingPlans.map(serialize),
    scheduleBlocks: scheduleBlocks.map(serialize),
    dueTodayCount: todayPlans.length,
    scheduledTodayCount: scheduleBlocks.length,
    completedScheduleCount: scheduleBlocks.filter((item) => item.status === 'completed').length,
    activeScheduleCount: scheduleBlocks.filter((item) => !['completed', 'skipped'].includes(item.status)).length
  };
};

const buildSeventyTwoHours = async (userId, todayKey) => {
  const endKey = addDays(todayKey, 2);
  const [plans, scheduleBlocks] = await Promise.all([
    Plan.findAll({
      where: {
        user_id: userId,
        due_date: { [Op.between]: [todayKey, endKey] },
        status: { [Op.notIn]: ['completed', 'done', 'archived'] }
      },
      order: [['due_date', 'ASC'], ['priority', 'DESC']]
    }),
    ScheduleBlock.findAll({
      where: {
        user_id: userId,
        scheduled_date: { [Op.between]: [todayKey, endKey] }
      },
      order: [['scheduled_date', 'ASC'], ['start_time', 'ASC']]
    })
  ]);

  // 已跳过的日程块不计入 72 小时事项
  const activeScheduleBlocks = scheduleBlocks.filter((item) => item.status !== 'skipped');
  const days = [0, 1, 2].map((offset) => {
    const date = addDays(todayKey, offset);
    return {
      date,
      label: offset === 0 ? '今天' : offset === 1 ? '明天' : '后天',
      plans: plans.filter((item) => item.due_date === date).map(serialize),
      scheduleBlocks: activeScheduleBlocks.filter((item) => item.scheduled_date === date).map(serialize)
    };
  });

  return {
    range: { startDate: todayKey, endDate: endKey },
    days,
    totalPlans: plans.length,
    totalScheduleBlocks: activeScheduleBlocks.length
  };
};

const hasReviewContent = (review) => Boolean(
  review && [review.completed, review.blocked, review.next_step, review.mood].some((value) => String(value || '').trim())
);

const buildCurrentTruth = ({ habits, focus, plans, seventyTwoHours, pendingCaptureCount, latestReview }) => {
  const nextActions = [];
  const risks = [];
  const firstActiveSchedule = plans.scheduleBlocks?.find((item) => !['completed', 'skipped'].includes(item.status));
  const firstDuePlan = plans.todayPlans?.[0];

  if (firstActiveSchedule) {
    nextActions.push({ type: 'schedule', title: `先处理计划任务：${firstActiveSchedule.title}`, targetId: firstActiveSchedule.id });
  } else if (firstDuePlan) {
    nextActions.push({ type: 'plan', title: `把今日计划拆成一个可执行动作：${firstDuePlan.title}`, targetId: firstDuePlan.id });
  }
  if (habits.pending > 0) {
    nextActions.push({ type: 'habit', title: `完成 ${habits.pending} 个还未打卡的习惯，先选阻力最低的一项` });
  }
  if (pendingCaptureCount >= 3) {
    nextActions.push({ type: 'capture', title: `清理 ${pendingCaptureCount} 条待处理收集，先转化最明确的一条` });
  }
  if (!latestReview) {
    nextActions.push({ type: 'review', title: '结束前做一次 3 分钟复盘，写下明天第一步' });
  }
  if (!nextActions.length) {
    nextActions.push({ type: 'review', title: '今天节奏稳定，可以做一次轻复盘收口' });
  }

  if (habits.total > 0 && habits.completionRate < 50) {
    risks.push({ type: 'habit', title: '今日习惯完成率偏低，建议先做最容易完成的一项。' });
  }
  if (plans.activeScheduleCount >= 4) {
    risks.push({ type: 'schedule', title: '今天未完成的日程块偏多，建议减少切换，只保留 1-2 个重点。' });
  }
  if (seventyTwoHours.totalPlans + seventyTwoHours.totalScheduleBlocks >= 6) {
    risks.push({ type: 'plan', title: '接下来 72 小时事项较密集，建议提前安排时间块。' });
  }
  if (pendingCaptureCount >= 6) {
    risks.push({ type: 'capture', title: '收集箱待处理内容较多，可能会变成新的心理负担。' });
  }
  if (focus.focusMinutes === 0) {
    risks.push({ type: 'focus', title: '今天还没有专注记录，可以从 20 分钟开始。' });
  }
  if (!latestReview && (habits.completed > 0 || focus.focusMinutes > 0 || plans.scheduledTodayCount > 0)) {
    risks.push({ type: 'review', title: '今天已经有行动记录，但还没有复盘收口。' });
  }

  const summary = `今天已完成 ${habits.completed}/${habits.total} 个习惯，专注 ${focus.focusMinutes} 分钟，安排 ${plans.scheduledTodayCount} 个计划任务，收集箱待处理 ${pendingCaptureCount} 条。`;
  const focusSuggestion = firstActiveSchedule
    ? `下一段专注建议直接推进：${firstActiveSchedule.title}`
    : pendingCaptureCount >= 3
      ? '下一段 20 分钟可以先清理收集箱，把一个明确事项转成计划块。'
      : focus.focusMinutes > 0
        ? '延续当前节奏，下一段专注建议处理未完成计划。'
        : '建议先开一轮短专注，把最小可行动任务推进一步。';

  return {
    summary,
    nextActions: nextActions.slice(0, 3),
    risks: risks.slice(0, 3),
    focusSuggestion,
    generatedAt: new Date().toISOString()
  };
};

exports.getAppearance = async (req, res, next) => {
  try {
    const data = await loadBootstrapSnapshot({
      userId: req.userId,
      scope: 'appearance',
      scopeKey: 'current',
      loader: async () => {
        const state = await ensureWorkspaceStateRecord(req.userId);
        const summary = state.summary && typeof state.summary === 'object' ? state.summary : {};
        return normalizeAppearance(summary.appearance);
      }
    });
    res.json({ success: true, data, message: '获取成功', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.updateAppearance = async (req, res, next) => {
  try {
    const state = await ensureWorkspaceStateRecord(req.userId);
    const summary = state.summary && typeof state.summary === 'object' ? { ...state.summary } : {};
    const appearance = normalizeAppearance({ ...summary.appearance, ...req.body });

    state.summary = { ...summary, appearance };
    await state.save();
    invalidateUserCache(req.userId);

    res.json({
      success: true,
      data: appearance,
      message: '外观设置已保存',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

exports.getToday = async (req, res, next) => {
  try {
    const todayKey = toDayKey();
    const shouldBypassCache = req.query.noCache === '1' || req.query.no_cache === '1' || req.query.force === '1';
    const loadToday = async () => {
      const [habits, focus, plans, seventyTwoHours, captures, pendingCaptureCount, latestReviewEntry, reviewDueCount] = await Promise.all([
        buildHabitSnapshot(req.userId, todayKey),
        buildFocusSnapshot(req.userId, todayKey),
        buildPlanSnapshot(req.userId, todayKey),
        buildSeventyTwoHours(req.userId, todayKey),
        QuickCapture.findAll({
          where: { user_id: req.userId },
          order: [['createdAt', 'DESC']],
          limit: 8
        }),
        QuickCapture.count({ where: { user_id: req.userId, status: 'pending' } }),
        ReviewEntry.findOne({
          where: { user_id: req.userId, review_date: todayKey, type: 'daily' },
          order: [['updatedAt', 'DESC']]
        }),
        ReviewCard.count({ where: { user_id: req.userId, next_review_date: { [Op.lte]: todayKey } } }).catch(() => 0)
      ]);

      const latestReview = hasReviewContent(latestReviewEntry) ? latestReviewEntry : null;
      const currentTruth = buildCurrentTruth({ habits, focus, plans, seventyTwoHours, pendingCaptureCount, latestReview });
      const stability = Math.round(((habits.completionRate || 0) + (focus.focusMinutes > 0 ? 100 : 0) + (plans.completedScheduleCount > 0 ? 100 : 0)) / 3);
      const priorityCandidates = buildTodayPriorityCandidates({ plans, captures: captures.map(serialize) });
      const todayPriorities = await getStoredTodayPriorities(req.userId, todayKey, priorityCandidates);

      return {
        date: todayKey,
        statusBar: {
          stability,
          focusMinutes: focus.focusMinutes,
          habitCompleted: habits.completed,
          habitTotal: habits.total,
          todayPlanCount: plans.dueTodayCount + plans.scheduledTodayCount,
          pendingCaptureCount
        },
        habits,
        focus,
        plans,
        seventyTwoHours,
        captures: captures.map(serialize),
        latestReview: latestReview ? serialize(latestReview) : null,
        todayPriorities,
        battleBoard: {
          date: todayKey,
          priorities: todayPriorities?.items || [],
          focusMinutes: focus.focusMinutes || 0,
          reviewDueCount,
          pendingCaptureCount,
          habitCompleted: habits.completed || 0,
          habitTotal: habits.total || 0,
          scheduleTotal: plans.scheduledTodayCount || 0,
          scheduleCompleted: plans.completedScheduleCount || 0,
          scheduleBlocks: plans.scheduleBlocks || []
        },
        currentTruth
      };
    };
    const data = shouldBypassCache
      ? await loadToday()
      : await loadBootstrapSnapshot({
        userId: req.userId,
        scope: 'today-bootstrap',
        scopeKey: todayKey,
        loader: loadToday
      });

    res.json({ success: true, data, message: '获取成功', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.getBootstrap = exports.getToday;

exports.updateTodayPriorities = async (req, res, next) => {
  try {
    const todayKey = toDayKey();
    const rawItems = Array.isArray(req.body.items) ? req.body.items : [];
    const items = rawItems
      .map(normalizePriorityItem)
      .filter(Boolean)
      .slice(0, 3);

    const state = await ensureWorkspaceStateRecord(req.userId);
    const summary = state.summary && typeof state.summary === 'object' ? { ...state.summary } : {};
    state.summary = {
      ...summary,
      todayPriorities: {
        date: todayKey,
        items,
        updatedAt: new Date().toISOString()
      }
    };
    await state.save();

    await safeRecordEvent({
      userId: req.userId,
      clientMutationId: req.body.clientMutationId,
      eventType: 'workspace.today_priorities.update',
      entityType: 'today_priorities',
      action: 'update',
      after: { date: todayKey, items },
      payload: { itemCount: items.length },
      metadata: { source: 'dashboard' }
    });
    invalidateUserCache(req.userId);

    return res.json({
      success: true,
      data: { date: todayKey, items },
      message: '今日三件事已更新',
      code: 200
    });
  } catch (error) {
    return next(error);
  }
};

exports.trackEvent = async (req, res, next) => {
  try {
    const eventType = String(req.body.eventType || req.body.event_type || '').trim().slice(0, 80);
    const action = String(req.body.action || eventType || 'track').trim().slice(0, 80);
    if (!eventType) {
      return res.status(400).json({ success: false, error: '事件类型不能为空', code: 400 });
    }

    const payload = req.body.payload && typeof req.body.payload === 'object' ? req.body.payload : {};
    const metadata = req.body.metadata && typeof req.body.metadata === 'object' ? req.body.metadata : {};
    await safeRecordEvent({
      userId: req.userId,
      clientMutationId: req.body.clientMutationId,
      eventType: eventType.startsWith('workspace.') ? eventType : `workspace.${eventType}`,
      entityType: String(req.body.entityType || req.body.entity_type || 'workbench_event').trim().slice(0, 80),
      entityId: Number(req.body.entityId || req.body.entity_id) || null,
      action,
      riskLevel: 'low',
      payload,
      metadata: { source: 'client_track', ...metadata }
    });

    return res.json({ success: true, data: { tracked: true }, message: '事件已记录', code: 200 });
  } catch (error) {
    return next(error);
  }
};

exports.getDashboardSummary = async (req, res, next) => {
  try {
    const todayKey = toDayKey();
    const shouldBypassCache = req.query.noCache === '1' || req.query.no_cache === '1' || req.query.force === '1';
    const loadSummary = async () => {
      const [habits, focus, plans, seventyTwoHours, latestReviewEntry, pendingCaptureCount] = await Promise.all([
        buildHabitSnapshot(req.userId, todayKey),
        buildFocusSnapshot(req.userId, todayKey),
        buildPlanSnapshot(req.userId, todayKey),
        buildSeventyTwoHours(req.userId, todayKey),
        ReviewEntry.findOne({
          where: { user_id: req.userId, review_date: todayKey, type: 'daily' },
          order: [['updatedAt', 'DESC']]
        }),
        QuickCapture.count({ where: { user_id: req.userId, status: 'pending' } })
      ]);

      return {
        date: todayKey,
        statusBar: {
          stability: Math.round(((habits.completionRate || 0) + (focus.focusMinutes > 0 ? 100 : 0) + (plans.completedScheduleCount > 0 ? 100 : 0)) / 3),
          focusMinutes: focus.focusMinutes,
          habitCompleted: habits.completed,
          habitTotal: habits.total,
          todayPlanCount: plans.dueTodayCount + plans.scheduledTodayCount,
          pendingCaptureCount
        },
        currentTruth: buildCurrentTruth({ habits, focus, plans, seventyTwoHours, pendingCaptureCount, latestReview: hasReviewContent(latestReviewEntry) ? latestReviewEntry : null }),
        habits: {
          total: habits.total,
          completed: habits.completed,
          pending: habits.pending,
          completionRate: habits.completionRate
        },
        focus: {
          focusMinutes: focus.focusMinutes,
          completedPomodoros: focus.completedPomodoros,
          sessionCount: focus.sessionCount
        },
        plans: {
          dueTodayCount: plans.dueTodayCount,
          scheduledTodayCount: plans.scheduledTodayCount,
          completedScheduleCount: plans.completedScheduleCount
        },
        seventyTwoHours: {
          range: seventyTwoHours.range,
          totalPlans: seventyTwoHours.totalPlans,
          totalScheduleBlocks: seventyTwoHours.totalScheduleBlocks,
          days: seventyTwoHours.days.map((day) => ({
            date: day.date,
            label: day.label,
            plans: day.plans.slice(0, 4),
            scheduleBlocks: day.scheduleBlocks.slice(0, 4)
          }))
        },
        latestReview: hasReviewContent(latestReviewEntry) ? serialize(latestReviewEntry) : null
      };
    };
    const data = shouldBypassCache
      ? await loadSummary()
      : await loadBootstrapSnapshot({
        userId: req.userId,
        scope: 'dashboard-summary',
        scopeKey: todayKey,
        loader: loadSummary
      });

    res.json({ success: true, data, message: '获取成功', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.getInsights = async (req, res, next) => {
  try {
    const period = parseInsightsRange(req.query);
    const range = getBeijingRange(period.startDate, period.endDate);
    const [
      plans,
      scheduleBlocks,
      reviews,
      events,
      memories,
      decisions,
      pendingCaptures
    ] = await Promise.all([
      Plan.findAll({
        where: {
          user_id: req.userId,
          createdAt: { [Op.lte]: range.end }
        },
        order: [['updatedAt', 'DESC']],
        limit: 80
      }),
      ScheduleBlock.findAll({
        where: {
          user_id: req.userId,
          scheduled_date: { [Op.between]: [period.startDate, period.endDate] }
        },
        order: [['scheduled_date', 'ASC'], ['start_time', 'ASC']],
        limit: 160
      }),
      ReviewEntry.findAll({
        where: {
          user_id: req.userId,
          review_date: { [Op.between]: [period.startDate, period.endDate] }
        },
        order: [['review_date', 'DESC']],
        limit: 80
      }),
      WorkspaceEvent.findAll({
        where: {
          user_id: req.userId,
          createdAt: { [Op.between]: [range.start, range.end] }
        },
        order: [['version', 'DESC']],
        limit: 80
      }),
      WorkspaceMemory.findAll({ where: { user_id: req.userId, status: 'active' }, order: [['updatedAt', 'DESC']], limit: 40 }),
      WorkspaceDecision.findAll({ where: { user_id: req.userId, status: { [Op.ne]: 'archived' } }, order: [['decided_at', 'DESC']], limit: 40 }),
      QuickCapture.count({ where: { user_id: req.userId, status: 'pending' } })
    ]);

    const activePlans = plans.filter((plan) => !['completed', 'done', 'archived'].includes(plan.status));
    const completedSchedules = scheduleBlocks.filter((item) => item.status === 'completed').length;
    const conflictSchedules = scheduleBlocks.filter((item) => Number(item.conflict_count || 0) > 0).length;
    const completedReviews = reviews.filter((item) => item.completed || item.blocked || item.next_step).length;
    const eventRiskCount = events.filter((item) => ['medium', 'high'].includes(item.risk_level)).length;

    const interpretations = [
      activePlans.length
        ? `仍有 ${activePlans.length} 个计划处于推进中，建议优先把最近 72 小时事项安排到时间块。`
        : '当前没有明显积压的活跃计划，可以把精力放在复盘收口。',
      scheduleBlocks.length
        ? `本周期安排 ${scheduleBlocks.length} 个日程块，完成 ${completedSchedules} 个。`
        : '本周期还没有日程块，计划暂时没有进入具体执行面。',
      completedReviews
        ? `本周期保存 ${completedReviews} 条复盘，已经开始形成收口记录。`
        : '本周期复盘记录偏少，建议每天用 3 分钟写下明日第一步。',
      eventRiskCount
        ? `本周期有 ${eventRiskCount} 次中高风险操作，适合定期检查是否需要回滚或修正。`
        : '本周期关键操作风险较低。'
    ];

    res.json({
      success: true,
      data: {
        period,
        plan: {
          total: plans.length,
          active: activePlans.length,
          completed: plans.filter((plan) => ['completed', 'done'].includes(plan.status)).length,
          archived: plans.filter((plan) => plan.status === 'archived').length
        },
        schedule: {
          total: scheduleBlocks.length,
          completed: completedSchedules,
          skipped: scheduleBlocks.filter((item) => item.status === 'skipped').length,
          conflicts: conflictSchedules
        },
        review: {
          total: reviews.length,
          completed: completedReviews,
          latest: reviews[0] ? serialize(reviews[0]) : null
        },
        workbench: {
          pendingCaptures,
          events: events.length,
          riskEvents: eventRiskCount,
          memories: memories.length,
          decisions: decisions.length
        },
        interpretations
      },
      message: '获取成功',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

exports.listCaptures = async (req, res, next) => {
  try {
    const where = { user_id: req.userId };
    if (VALID_CAPTURE_STATUSES.includes(req.query.status)) where.status = req.query.status;
    if (VALID_CAPTURE_TYPES.includes(req.query.type)) where.type = req.query.type;

    const { rows: captures, count } = await QuickCapture.findAndCountAll({
      where,
      order: [['createdAt', 'DESC']],
      limit: Math.min(Math.max(Number(req.query.limit) || 50, 1), 100)
    });

    res.json({ success: true, data: captures, total: count, message: '获取成功', code: 200 });
  } catch (error) {
    next(error);
  }
};
exports.createCapture = async (req, res, next) => {
  try {
    const shareMeta = req.body.metadata && typeof req.body.metadata === 'object' ? req.body.metadata : {};
    const shareUrl = String(req.body.url || shareMeta.url || '').trim().slice(0, 2000);
    const shareTitle = String(req.body.title || shareMeta.title || '').trim().slice(0, 300);
    const content = String(req.body.content || '').trim()
      || [shareTitle, shareUrl].filter(Boolean).join('\n')
      || (shareMeta.imageUrl ? '分享的图片' : '');
    const type = VALID_CAPTURE_TYPES.includes(req.body.type) ? req.body.type : 'idea';

    if (!content) {
      return res.status(400).json({ success: false, error: '收集内容不能为空', code: 400 });
    }

    const capture = await QuickCapture.create({
      user_id: req.userId,
      type,
      content,
      metadata: {
        ...shareMeta,
        ...(shareUrl ? { url: shareUrl } : {}),
        ...(shareTitle ? { title: shareTitle } : {}),
        source: String(shareMeta.source || req.body.source || 'manual').slice(0, 40)
      }
    });
    await safeRecordEvent({
      userId: req.userId,
      clientMutationId: req.body.clientMutationId,
      eventType: 'workspace.capture.create',
      entityType: 'quick_capture',
      entityId: capture.id,
      action: 'create',
      after: serialize(capture),
      payload: req.body,
      metadata: { source: 'capture_api' }
    });
    invalidateUserCache(req.userId);

    res.status(201).json({
      success: true,
      data: serialize(capture),
      message: '已加入收集箱',
      code: 201
    });
  } catch (error) {
    next(error);
  }
};

exports.batchUpdateCaptures = async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter((id) => Number.isInteger(id) && id > 0) : [];
    const payload = req.body || {};

    if (!ids.length) {
      return res.status(400).json({ success: false, error: '请选择要更新的收集项', code: 400 });
    }

    const captures = await QuickCapture.findAll({
      where: { user_id: req.userId, id: { [Op.in]: ids } }
    });

    const updated = [];
    for (const capture of captures) {
      if (payload.type && VALID_CAPTURE_TYPES.includes(payload.type)) capture.type = payload.type;
      if (payload.status && VALID_CAPTURE_STATUSES.includes(payload.status)) capture.status = payload.status;
      if (payload.content !== undefined) {
        const content = String(payload.content || '').trim();
        if (content) capture.content = content;
      }
      if (payload.metadata && typeof payload.metadata === 'object') {
        capture.metadata = { ...(capture.metadata && typeof capture.metadata === 'object' ? capture.metadata : {}), ...payload.metadata };
      }
      if (payload.linked_type !== undefined) capture.linked_type = payload.linked_type || null;
      if (payload.linked_id !== undefined) capture.linked_id = payload.linked_id ? Number(payload.linked_id) : null;
      await capture.save();
      updated.push(serialize(capture));
    }

    invalidateUserCache(req.userId);
    res.json({ success: true, data: updated, message: '收集已更新', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.updateCapture = async (req, res, next) => {
  try {
    const capture = await QuickCapture.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!capture) {
      return res.status(404).json({ success: false, error: '收集项不存在', code: 404 });
    }

    const content = req.body.content !== undefined ? String(req.body.content || '').trim() : null;
    if (content !== null) capture.content = content || capture.content;
    if (VALID_CAPTURE_TYPES.includes(req.body.type)) capture.type = req.body.type;
    if (VALID_CAPTURE_STATUSES.includes(req.body.status)) capture.status = req.body.status;
    if (req.body.linked_type !== undefined) capture.linked_type = req.body.linked_type || null;
    if (req.body.linked_id !== undefined) capture.linked_id = req.body.linked_id ? Number(req.body.linked_id) : null;
    if (req.body.metadata && typeof req.body.metadata === 'object') {
      capture.metadata = { ...(capture.metadata && typeof capture.metadata === 'object' ? capture.metadata : {}), ...req.body.metadata };
    }

    await capture.save();
    invalidateUserCache(req.userId);
    res.json({ success: true, data: serialize(capture), message: '收集已更新', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.deleteCapture = async (req, res, next) => {
  try {
    const capture = await QuickCapture.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!capture) {
      return res.status(404).json({ success: false, error: '收集项不存在', code: 404 });
    }

    const before = serialize(capture);
    await capture.destroy();
    await safeRecordEvent({
      userId: req.userId,
      clientMutationId: req.body?.clientMutationId,
      eventType: 'workspace.capture.delete',
      entityType: 'quick_capture',
      entityId: before.id,
      action: 'delete',
      before,
      payload: req.body || {},
      metadata: { source: 'capture_api' }
    });
    invalidateUserCache(req.userId);

    res.json({ success: true, data: { id: before.id }, message: '收集项已删除', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.linkCapture = async (req, res, next) => {
  try {
    const targetType = String(req.body.targetType || req.body.target_type || req.body.linked_type || req.body.linkedType || '').trim();
    const result = await QuickCapture.sequelize.transaction(async (transaction) => {
      const capture = await QuickCapture.findOne({ where: { id: req.params.id, user_id: req.userId }, transaction });
      if (!capture) {
        const error = new Error('收集项不存在');
        error.statusCode = 404;
        throw error;
      }

      // Already truly converted: return the existing target, never duplicate.
      // Legacy rows marked linked without a linked_id were fake conversions
      // (status only) and are allowed to convert for real below.
      if (capture.status === 'linked' && capture.linked_id) {
        return {
          capture,
          linkedEntity: null,
          target: {
            type: capture.linked_type,
            id: capture.linked_id,
            title: capture.metadata?.linkedTitle || '',
            planId: capture.metadata?.planId || null,
            habitId: capture.metadata?.habitId || null
          },
          alreadyLinked: true
        };
      }

      const content = String(capture.content || '').trim();
      const firstLine = content.split(/\r?\n/).map((line) => line.trim()).find(Boolean) || '未命名收集';
      const fail = (statusCode, message) => {
        const error = new Error(message);
        error.statusCode = statusCode;
        throw error;
      };

      let linkedType = null;
      let linkedId = null;
      let linkedEntity = null;
      let targetTitle = '';
      const targetMeta = {};

      if (targetType === 'plan') {
        const title = firstLine.slice(0, 255);
        const plan = await Plan.create({
          user_id: req.userId,
          title,
          status: 'not_started',
          priority: 'medium',
          type: 'project',
          custom_type_name: null,
          due_date: null
        }, { transaction });
        const page = await WorkspacePage.create({
          user_id: req.userId,
          title,
          source_plan_id: plan.id,
          properties: { status: plan.status, priority: plan.priority, type: plan.type, due_date: null },
          position: 1
        }, { transaction });
        const blockContent = { text: content, html: '' };
        const legacyBlock = await PlanBlock.create({
          plan_id: plan.id, type: 'text', content: blockContent, order: 1
        }, { transaction });
        await WorkspaceBlock.create({
          page_id: page.id,
          legacy_block_id: legacyBlock.id,
          type: 'text',
          content: { ...blockContent, document: null },
          position: 1,
          version: 1
        }, { transaction });
        linkedType = 'plan';
        linkedId = plan.id;
        linkedEntity = plan;
        targetTitle = plan.title;
        targetMeta.planId = plan.id;
      } else if (targetType === 'plan_block') {
        const planId = Number(req.body.planId || req.body.plan_id);
        if (!Number.isInteger(planId) || planId <= 0) fail(400, '请选择目标计划');
        const plan = await Plan.findOne({ where: { id: planId, user_id: req.userId }, transaction });
        if (!plan) fail(404, '目标计划不存在');
        const maxBlock = await PlanBlock.findOne({
          where: { plan_id: plan.id }, order: [['order', 'DESC']], transaction
        });
        const order = Number(maxBlock?.order || 0) + 1;
        const blockContent = { text: content, html: '' };
        const legacyBlock = await PlanBlock.create({
          plan_id: plan.id, type: 'text', content: blockContent, order
        }, { transaction });
        const page = await WorkspacePage.findOne({
          where: { user_id: req.userId, source_plan_id: plan.id, status: 'active' }, transaction
        });
        if (page) {
          await WorkspaceBlock.create({
            page_id: page.id,
            legacy_block_id: legacyBlock.id,
            type: 'text',
            content: { ...blockContent, document: null },
            position: order,
            version: 1
          }, { transaction });
        }
        linkedType = 'plan_block';
        linkedId = legacyBlock.id;
        linkedEntity = legacyBlock;
        targetTitle = plan.title;
        targetMeta.planId = plan.id;
      } else if (targetType === 'habit_comment') {
        const habitId = Number(req.body.habitId || req.body.habit_id);
        if (!Number.isInteger(habitId) || habitId <= 0) fail(400, '请选择目标习惯');
        const habit = await Habit.findOne({ where: { id: habitId, user_id: req.userId }, transaction });
        if (!habit) fail(404, '目标习惯不存在');
        const date = toDayKey();
        let comment = await HabitComment.findOne({ where: { habit_id: habit.id, date }, transaction });
        if (comment) {
          comment.content = [comment.content, content].filter(Boolean).join('\n');
          await comment.save({ transaction });
        } else {
          comment = await HabitComment.create({
            habit_id: habit.id, date, title: firstLine.slice(0, 255), content
          }, { transaction });
        }
        linkedType = 'habit_comment';
        linkedId = comment.id;
        linkedEntity = comment;
        targetTitle = habit.name;
        targetMeta.habitId = habit.id;
      } else if (targetType === 'habit') {
        const habit = await Habit.create({
          user_id: req.userId,
          name: firstLine.slice(0, 255),
          description: content,
          frequency: 'daily',
          target: 1
        }, { transaction });
        linkedType = 'habit';
        linkedId = habit.id;
        linkedEntity = habit;
        targetTitle = habit.name;
        targetMeta.habitId = habit.id;
      } else if (targetType === 'review_question' || targetType === 'review') {
        const reviewDate = toDayKey();
        let entry = await ReviewEntry.findOne({
          where: { user_id: req.userId, review_date: reviewDate, type: 'daily' }, transaction
        });
        if (entry) {
          entry.blocked = [entry.blocked, content].filter(Boolean).join('\n');
          await entry.save({ transaction });
        } else {
          entry = await ReviewEntry.create({
            user_id: req.userId,
            review_date: reviewDate,
            type: 'daily',
            completed: '',
            blocked: content,
            next_step: '',
            mood: '',
            summary_snapshot: {}
          }, { transaction });
        }
        linkedType = 'review_question';
        linkedId = entry.id;
        linkedEntity = entry;
        targetTitle = `${reviewDate} 复盘`;
      } else {
        fail(400, '转换目标不合法');
      }

      const extraMetadata = req.body.metadata && typeof req.body.metadata === 'object' ? req.body.metadata : {};
      capture.metadata = {
        ...(capture.metadata && typeof capture.metadata === 'object' ? capture.metadata : {}),
        ...extraMetadata,
        ...targetMeta,
        linkedTitle: targetTitle
      };
      appendCaptureHistory(capture, {
        action: 'linked',
        targetType: linkedType,
        targetId: linkedId,
        targetTitle
      });
      capture.status = 'linked';
      capture.linked_type = linkedType;
      capture.linked_id = linkedId;
      await capture.save({ transaction });
      return {
        capture,
        linkedEntity,
        target: { type: linkedType, id: linkedId, title: targetTitle, ...targetMeta },
        alreadyLinked: false
      };
    });

    await safeRecordEvent({
      userId: req.userId,
      clientMutationId: req.body.clientMutationId,
      eventType: 'workspace.capture.link',
      entityType: 'quick_capture',
      entityId: result.capture.id,
      action: `link_${result.capture.linked_type || targetType || 'target'}`,
      after: serialize(result.capture),
      payload: req.body,
      metadata: { source: 'capture_api', linkedType: result.capture.linked_type || null, linkedId: result.capture.linked_id || null }
    });
    invalidateUserCache(req.userId);
    res.json({
      success: true,
      data: {
        capture: serialize(result.capture),
        linkedEntity: result.linkedEntity ? serialize(result.linkedEntity) : null,
        target: result.target,
        ...serialize(result.capture)
      },
      message: result.alreadyLinked ? '已转化，无需重复转换' : '转换成功',
      code: 200
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.statusCode });
    }
    return next(error);
  }
};

exports.saveReview = async (req, res, next) => {
  try {
    const reviewDate = req.body.reviewDate || req.body.review_date || toDayKey();
    const type = VALID_REVIEW_TYPES.includes(req.body.type) ? req.body.type : 'daily';

    const [entry, created] = await ReviewEntry.findOrCreate({
      where: { user_id: req.userId, review_date: reviewDate, type },
      defaults: {
        user_id: req.userId,
        review_date: reviewDate,
        type,
        completed: '',
        blocked: '',
        next_step: '',
        mood: '',
        summary_snapshot: {}
      }
    });

    const before = created ? null : serialize(entry);
    if (req.body.completed !== undefined) entry.completed = String(req.body.completed || '');
    if (req.body.blocked !== undefined) entry.blocked = String(req.body.blocked || '');
    if (req.body.nextStep !== undefined || req.body.next_step !== undefined) {
      entry.next_step = String(req.body.nextStep ?? req.body.next_step ?? '');
    }
    if (req.body.mood !== undefined) entry.mood = String(req.body.mood || '');
    if (req.body.summary_snapshot && typeof req.body.summary_snapshot === 'object') {
      entry.summary_snapshot = { ...(entry.summary_snapshot || {}), ...req.body.summary_snapshot };
    }

    // 复盘回流计划：next_step 自动排进次日安排（同一块随编辑同步标题/日期，
    // 清空则撤下），明天打开时间线直接能做，不只躺在复盘文本里
    let nextStepBlock = null;
    if (type === 'daily') {
      const snapshot = { ...(entry.summary_snapshot || {}) };
      const linkedId = Number(snapshot.nextStepBlockId) || null;
      const linked = linkedId
        ? await ScheduleBlock.findOne({ where: { id: linkedId, user_id: req.userId } }).catch(() => null)
        : null;
      const stepTitle = String(entry.next_step || '').trim().slice(0, 255);
      const targetDate = addDays(reviewDate, 1);
      if (stepTitle) {
        if (linked && ['scheduled', 'in_progress'].includes(linked.status)) {
          linked.title = stepTitle;
          if (String(linked.scheduled_date).slice(0, 10) < toDayKey()) linked.scheduled_date = targetDate < toDayKey() ? toDayKey() : targetDate;
          await linked.save().catch(() => {});
          nextStepBlock = linked;
        } else if (!linked) {
          // 次日已有同名未完成块就复用，避免和晨间确认重复建
          nextStepBlock = await ScheduleBlock.findOne({
            where: { user_id: req.userId, title: stepTitle, scheduled_date: targetDate, status: { [Op.in]: ['scheduled', 'in_progress'] } }
          }).catch(() => null);
          if (!nextStepBlock) {
            nextStepBlock = await ScheduleBlock.create({
              user_id: req.userId, source_type: 'manual', title: stepTitle,
              scheduled_date: targetDate < toDayKey() ? toDayKey() : targetDate,
              start_time: '09:00', duration_minutes: 25, status: 'scheduled'
            }).catch(() => null);
          }
        }
        if (nextStepBlock) snapshot.nextStepBlockId = nextStepBlock.id;
      } else if (linked && linked.status === 'scheduled') {
        linked.status = 'skipped';
        await linked.save().catch(() => {});
        delete snapshot.nextStepBlockId;
      }
      entry.summary_snapshot = snapshot;
    }

    await entry.save();
    await safeRecordEvent({
      userId: req.userId,
      clientMutationId: req.body.clientMutationId,
      eventType: created ? 'workspace.review.create' : 'workspace.review.update',
      entityType: 'review_entry',
      entityId: entry.id,
      action: created ? 'create' : 'update',
      before,
      after: serialize(entry),
      payload: req.body,
      metadata: { source: 'review_api', reviewDate, reviewType: type }
    });
    invalidateUserCache(req.userId);

    res.status(created ? 201 : 200).json({
      success: true,
      data: {
        ...serialize(entry),
        nextStepBlock: nextStepBlock ? { id: nextStepBlock.id, title: nextStepBlock.title, scheduled_date: String(nextStepBlock.scheduled_date).slice(0, 10), start_time: nextStepBlock.start_time } : null,
        nextAction: String(entry.next_step || '').trim()
          ? nextAction('morning', '明天第一步已排好', '/dashboard', `「${String(entry.next_step).trim().slice(0, 40)}」已排进 ${nextStepBlock ? String(nextStepBlock.scheduled_date).slice(0, 10) : '明天'}，明天打开就能做。`)
          : nextAction('review', '补一句明天第一步', '/review', '写下明天先做什么，明早不用再想。')
      },
      message: created ? '复盘已保存' : '复盘已更新',
      code: created ? 201 : 200
    });
  } catch (error) {
    next(error);
  }
};

exports.getReview = async (req, res, next) => {
  try {
    const reviewDate = req.query.review_date || req.query.reviewDate || toDayKey();
    const type = VALID_REVIEW_TYPES.includes(req.query.type) ? req.query.type : 'daily';
    const entry = await ReviewEntry.findOne({
      where: {
        user_id: req.userId,
        review_date: reviewDate,
        type
      },
      order: [['updatedAt', 'DESC']]
    });

    res.json({
      success: true,
      data: entry ? serialize(entry) : null,
      message: entry ? '获取成功' : '暂无复盘记录',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};



/* ---------- 晚间复盘仪式（双端共用：今日完成/未完成拖明天/明日3件） ---------- */
const buildEveningReview = async (userId, date) => {
  const tomorrow = addDays(date, 1);
  const [blocks, habits, focus, entry, state] = await Promise.all([
    ScheduleBlock.findAll({
      where: { user_id: userId, scheduled_date: date },
      order: [['start_time', 'ASC'], ['createdAt', 'ASC']]
    }),
    buildHabitSnapshot(userId, date),
    buildFocusSnapshot(userId, date),
    ReviewEntry.findOne({ where: { user_id: userId, review_date: date, type: 'daily' }, order: [['updatedAt', 'DESC']] }),
    ensureWorkspaceStateRecord(userId)
  ]);
  const summary = state.summary && typeof state.summary === 'object' ? state.summary : {};
  const tomorrowPriorities = summary.todayPriorities && summary.todayPriorities.date === tomorrow
    ? (summary.todayPriorities.items || []) : [];
  const plain = blocks.map(serialize);
  return {
    date,
    tomorrow,
    completedBlocks: plain.filter((b) => b.status === 'completed'),
    unfinishedBlocks: plain.filter((b) => ['scheduled', 'in_progress'].includes(b.status)),
    habits: { completed: habits.completed || 0, total: habits.total || 0 },
    focusMinutes: focus.focusMinutes || 0,
    review: entry ? serialize(entry) : null,
    tomorrowPriorities,
    done: Boolean(entry && entry.summary_snapshot && entry.summary_snapshot.eveningDoneAt)
  };
};

exports.getEveningReview = async (req, res, next) => {
  try {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : toDayKey();
    res.json({ success: true, data: await buildEveningReview(req.userId, date), message: '获取成功', code: 200 });
  } catch (error) { next(error); }
};

exports.saveEveningReview = async (req, res, next) => {
  try {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.body.date || '') ? req.body.date : toDayKey();
    const tomorrow = addDays(date, 1);
    // noteOnly：专注心得/离开记录等「只往复盘里记一笔」的写入。只更新
    // completed/blocked 内容，不打 eveningDoneAt（不冒充今晚已复盘）、
    // 不拖未完成块、不覆盖明日3件/next_step——那些副作用只属于用户在
    // 晚间复盘里显式保存。已复盘过的 eveningDoneAt 原样保留，不清除。
    const noteOnly = req.body.noteOnly === true || req.body.markDone === false;
    const moveIds = (Array.isArray(req.body.moveUnfinishedIds) ? req.body.moveUnfinishedIds : [])
      .map(Number).filter(Boolean).slice(0, 50);
    const priorities = (Array.isArray(req.body.tomorrowPriorities) ? req.body.tomorrowPriorities : [])
      .map((item) => normalizePriorityItem(typeof item === 'string' ? { title: item, sourceType: 'evening_review' } : item))
      .filter(Boolean).slice(0, 3);
    // 拖明日 + 明日3件 + 复盘条目同一事务：任一步失败整体回滚，
    // 不再出现「复盘已保存、明日没排上」的部分成功；三步本身幂等，失败原样重试即可。
    const { entry, moved } = await ScheduleBlock.sequelize.transaction(async (transaction) => {
      let movedCount = 0;
      if (!noteOnly && moveIds.length) {
        const [count] = await ScheduleBlock.update(
          { scheduled_date: tomorrow, status: 'scheduled' },
          { where: { id: moveIds, user_id: req.userId, scheduled_date: date, status: ['scheduled', 'in_progress'] }, transaction }
        );
        movedCount = count;
      }
      if (!noteOnly && priorities.length) {
        const [state] = await WorkspaceState.findOrCreate({
          where: { user_id: req.userId },
          defaults: { user_id: req.userId, summary: {} },
          transaction
        });
        const summary = state.summary && typeof state.summary === 'object' ? { ...state.summary } : {};
        summary.todayPriorities = { date: tomorrow, items: priorities, updatedAt: new Date().toISOString() };
        state.summary = summary;
        await state.save({ transaction });
      }
      const [row] = await ReviewEntry.findOrCreate({
        where: { user_id: req.userId, review_date: date, type: 'daily' },
        defaults: { user_id: req.userId, review_date: date, type: 'daily', completed: '', blocked: '', next_step: '', mood: '', summary_snapshot: {} },
        transaction
      });
      if (req.body.completed !== undefined) row.completed = String(req.body.completed || '');
      if (req.body.blocked !== undefined) row.blocked = String(req.body.blocked || '');
      if (!noteOnly) {
        if (priorities.length) row.next_step = priorities[0].title;
        row.summary_snapshot = {
          ...(row.summary_snapshot || {}),
          eveningDoneAt: new Date().toISOString(),
          eveningMovedIds: moveIds,
          tomorrowPriorities: priorities.map((item) => item.title)
        };
      }
      await row.save({ transaction });
      return { entry: row, moved: movedCount };
    });
    await safeRecordEvent({
      userId: req.userId, clientMutationId: req.body.clientMutationId,
      eventType: 'workspace.evening_review.save', entityType: 'review_entry', entityId: entry.id,
      action: 'update', after: serialize(entry), payload: { date, moved, noteOnly, priorityCount: noteOnly ? 0 : priorities.length },
      metadata: { source: req.body.source || 'evening_review' }
    });
    invalidateUserCache(req.userId);
    res.json({
      success: true,
      data: { ...(await buildEveningReview(req.userId, date)), moved },
      message: noteOnly ? '已记入晚间复盘' : '晚间复盘已保存，明日作战台已备好', code: 200
    });
  } catch (error) { next(error); }
};
