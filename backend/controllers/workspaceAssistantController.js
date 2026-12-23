const { Op } = require('sequelize');
const {
  Habit,
  HabitCheckIn,
  Plan,
  PlanBlock,
  PomodoroSession,
  QuickCapture,
  ReviewEntry,
  ScheduleBlock,
  WorkspaceMemory,
  WorkspaceDecision
} = require('../models');
const { requestChatCompletion } = require('../utils/workspaceAiProviders');
const { buildMentorXKernel, enrichMentorXActionPlan } = require('../utils/mentorXKernel');
const { recordWorkspaceEvent } = require('../utils/workspaceOps');
const { currentStreakOfHabit, focusMinutesOf } = require('../utils/statsCore');
const { findConversation, normalizeMessages, normalizeContext } = require('./workspaceAiConversationController');
const { executeAssistantAction } = require('./workspaceAssistantActionController');
const {
  normalizeOutlineBlocks,
  parseOutlineText,
  looksLikeOutline,
  isPlanOutlineIntent,
  isConfirmFillIntent,
  deriveOutlineTitle
} = require('../utils/planOutline');
const {
  ACTION_LABELS: PROTOCOL_LABELS, normalizeCards, normalizeClassifyItems, normalizeRescue,
  normalizeReviewAdjustment, normalizeScheduleBlocks, normalizeUpdateBlocks,
  buildPreview, planFlowFields, buildCitations
} = require('../utils/aiActionProtocol');

const WORKSPACE_AI_TIMEOUT_MS = process.env.WORKSPACE_AI_TIMEOUT_MS
  ? Math.max(Number(process.env.WORKSPACE_AI_TIMEOUT_MS), 15000)
  : null; // 未设环境变量时走场景表单次超时

const DAY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const toDayKey = (value = new Date()) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return DAY_FORMATTER.format(new Date());
  return DAY_FORMATTER.format(date);
};

const getBeijingRange = (dayKey) => ({
  start: new Date(`${dayKey}T00:00:00+08:00`),
  end: new Date(`${dayKey}T23:59:59.999+08:00`)
});

const trimText = (value, max = 220) => String(value || '').trim().slice(0, max);
const clampInt = (value, min, max, fallback) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.round(parsed), min), max);
};

const getBlockTitle = (block) => {
  const content = block?.content || {};
  if (typeof content === 'string') return trimText(content, 160);
  return [
    content.title,
    content.text,
    content.value,
    content.caption,
    Array.isArray(content.items) ? content.items.map((item) => item?.text || item).join('、') : ''
  ].map((item) => trimText(item, 160)).find(Boolean) || '未命名计划块';
};

const ASSISTANT_BACKEND_ACTIONS = new Set([
  'create_habit',
  'create_plan',
  'fill_plan_outline',
  'create_capture',
  'save_review',
  'complete_today_schedule_block',
  'schedule_plan_block_today',
  'start_focus_session',
  'create_review_cards',
  'classify_captures',
  'rescue_habit',
  'apply_review_adjustment',
  'schedule_blocks',
  'update_blocks',
  'summarize_page',
  'split_page_tasks'
]);
const ASSISTANT_CLIENT_TYPES = new Set(['assistant_action', 'start_flow', 'navigate', 'open_quick_capture']);
const ASSISTANT_FLOWS = new Set(['habit', 'plan', 'capture', 'review']);
const CAPTURE_TYPES = new Set(['idea', 'task', 'learning', 'plan', 'habit']);
const HABIT_FREQUENCIES = new Set(['daily', 'weekly']);
const REVIEW_TYPES = new Set(['daily', 'weekly']);

const ACTION_LABELS = {
  create_habit: '创建习惯',
  create_plan: '创建计划',
  fill_plan_outline: '一键填充到计划',
  create_capture: '加入收集',
  save_review: '保存复盘',
  complete_today_schedule_block: '完成今日块',
  schedule_plan_block_today: '安排到今天',
  start_focus_session: '开始专注',
  ...PROTOCOL_LABELS
};

const safeObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const parsePositiveId = (value) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};
const validateTime = (value) => {
  const text = String(value || '').trim();
  if (!text) return null;
  if (!/^\d{2}:\d{2}$/.test(text)) return null;
  const [hours, minutes] = text.split(':').map(Number);
  return hours <= 23 && minutes <= 59 ? text : null;
};

const normalizeSourceSignals = (value) => (
  Array.isArray(value)
    ? [...new Set(value.map((item) => trimText(item, 40)).filter(Boolean))].slice(0, 6)
    : []
);

const safeRecordEvent = async (payload) => {
  try {
    await recordWorkspaceEvent(payload);
  } catch (_error) {
    // 小安 telemetry should never block the assistant response.
  }
};

const parseAssistantJson = (content = '') => {
  const raw = String(content || '').trim();
  if (!raw) return null;
  const candidates = [
    raw,
    raw.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim()
  ];
  const firstBrace = raw.indexOf('{');
  const lastBrace = raw.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(raw.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch (_error) {
      // Some providers still wrap JSON in prose. Try the next extraction candidate.
    }
  }
  return null;
};

const buildContextIndex = (context = {}) => {
  const schedules = Array.isArray(context.plans?.schedules) ? context.plans.schedules : [];
  const pendingBlocks = Array.isArray(context.plans?.pendingBlocks) ? context.plans.pendingBlocks : [];
  const captures = Array.isArray(context.captures?.items) ? context.captures.items : [];
  return {
    schedules: new Map(schedules.map((item) => [Number(item.id), item])),
    activeSchedules: new Map(schedules
      .filter((item) => !['completed', 'skipped'].includes(item.status))
      .map((item) => [Number(item.id), item])),
    pendingBlocks: new Map(pendingBlocks.map((item) => [Number(item.id), item])),
    captures: new Map(captures.map((item) => [Number(item.id), item])),
    habits: new Map((Array.isArray(context.habits?.items) ? context.habits.items : []).map((item) => [Number(item.id), item]))
  };
};

const normalizeAssistantActionType = (value) => {
  const type = String(value || '').trim();
  if (type === 'backend_action' || type === 'execute' || type === 'action') return 'assistant_action';
  // 模型常把 type 写成动作名本身（如 type:"fill_plan_outline"），按后端动作处理
  if (ASSISTANT_BACKEND_ACTIONS.has(type)) return 'assistant_action';
  return ASSISTANT_CLIENT_TYPES.has(type) ? type : '';
};

// 回复防 JSON 外露：reply 本身是 JSON 信封时只取内层 reply；
// 解析失败但像 JSON 时降级为纯文本提示，绝不把 actions 原文展示给用户。
const sanitizeAssistantReply = (value, fallback = '') => {
  let text = String(value || '').trim();
  for (let depth = 0; depth < 3; depth += 1) {
    if (!text.startsWith('{') && !text.startsWith('```')) break;
    const parsed = parseAssistantJson(text);
    if (!parsed) break;
    const inner = String(parsed.reply || parsed.answer || parsed.message || '').trim();
    if (!inner || inner === text) break;
    text = inner;
  }
  if (/^\{/.test(text) && /"(actions|reply|payload|blocks)"/.test(text)) {
    const match = text.match(/"reply"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (match) {
      try { return trimText(JSON.parse(`"${match[1]}"`), 4000); } catch (_e) { /* fallthrough */ }
    }
    return fallback || '已生成计划大纲，见下方卡片。';
  }
  return trimText(text, 4000);
};

const normalizeAssistantAction = (item = {}, contextIndex, planContext = null) => {
  const source = safeObject(item);
  const type = normalizeAssistantActionType(source.type || source.kind);
  const payload = safeObject(source.payload);
  const reason = trimText(source.reason || source.description || source.rationale, 180);
  const confidence = Math.min(Math.max(Number(source.confidence || 0), 0), 1) || null;
  const sourceSignals = normalizeSourceSignals(source.sourceSignals || source.source_signals);

  if (type === 'navigate') {
    const to = trimText(payload.to || source.to, 160);
    if (!to || !to.startsWith('/') || to.startsWith('//')) return null;
    return {
      type: 'navigate',
      label: trimText(source.label, 24) || '打开页面',
      title: trimText(source.title, 100) || to,
      payload: { to },
      reason,
      confidence,
      sourceSignals
    };
  }

  if (type === 'open_quick_capture') {
    return {
      type: 'open_quick_capture',
      label: trimText(source.label, 24) || '快速收集',
      title: trimText(source.title, 100) || '把内容放进收集箱',
      payload: {},
      reason,
      confidence,
      sourceSignals
    };
  }

  if (type === 'start_flow') {
    const flow = trimText(source.flow || payload.flow, 40);
    if (!ASSISTANT_FLOWS.has(flow)) return null;
    return {
      type: 'start_flow',
      flow,
      label: trimText(source.label, 24) || '补充信息',
      title: trimText(source.title, 100) || '继续确认信息',
      payload: { flow },
      reason,
      confidence,
      sourceSignals
    };
  }

  if (type !== 'assistant_action') return null;
  const action = trimText(source.action, 80) || (ASSISTANT_BACKEND_ACTIONS.has(String(source.type||'')) ? String(source.type) : '');
  if (!ASSISTANT_BACKEND_ACTIONS.has(action)) return null;

  if (action === 'complete_today_schedule_block') {
    const scheduleId = parsePositiveId(payload.scheduleBlockId || payload.schedule_block_id);
    const schedule = contextIndex.activeSchedules.get(scheduleId);
    if (!schedule) return null;
    return {
      type: 'assistant_action',
      action,
      label: trimText(source.label, 24) || ACTION_LABELS[action],
      title: schedule.title,
      payload: { scheduleBlockId: schedule.id },
      reason,
      confidence,
      sourceSignals
    };
  }

  if (action === 'schedule_plan_block_today') {
    const planBlockId = parsePositiveId(payload.planBlockId || payload.plan_block_id);
    const block = contextIndex.pendingBlocks.get(planBlockId);
    if (!block) return null;
    const nextPayload = {
      planBlockId: block.id,
      durationMinutes: clampInt(payload.durationMinutes || payload.duration_minutes, 5, 480, 30)
    };
    const startTime = validateTime(payload.startTime || payload.start_time);
    if (startTime) nextPayload.startTime = startTime;
    return {
      type: 'assistant_action',
      action,
      label: trimText(source.label, 24) || ACTION_LABELS[action],
      title: block.title,
      payload: nextPayload,
      reason,
      confidence,
      sourceSignals
    };
  }

  if (action === 'start_focus_session') {
    const scheduleId = parsePositiveId(payload.scheduleBlockId || payload.schedule_block_id);
    const planBlockId = parsePositiveId(payload.planBlockId || payload.plan_block_id);
    const schedule = contextIndex.activeSchedules.get(scheduleId);
    const block = contextIndex.pendingBlocks.get(planBlockId);
    const title = trimText(payload.title || schedule?.title || block?.title || source.title || '今日专注任务', 160);
    const nextPayload = {
      title,
      durationMinutes: clampInt(payload.durationMinutes || payload.duration_minutes, 5, 180, 30)
    };
    if (schedule) {
      nextPayload.scheduleBlockId = schedule.id;
      if (schedule.plan_block_id) nextPayload.planBlockId = schedule.plan_block_id;
    } else if (block) {
      nextPayload.planBlockId = block.id;
    }
    return {
      type: 'assistant_action',
      action,
      label: trimText(source.label, 24) || ACTION_LABELS[action],
      title,
      payload: nextPayload,
      reason,
      confidence,
      sourceSignals
    };
  }

  if (action === 'create_capture') {
    const content = trimText(payload.content || source.title, 1200);
    if (!content) return { type: 'start_flow', flow: 'capture', label: '补收集内容', title: '创建收集记录', payload: { flow: 'capture' }, reason, confidence, sourceSignals };
    return {
      type: 'assistant_action',
      action,
      label: trimText(source.label, 24) || ACTION_LABELS[action],
      title: trimText(content, 100),
      payload: {
        content,
        type: CAPTURE_TYPES.has(payload.type) ? payload.type : 'idea'
      },
      reason,
      confidence,
      sourceSignals
    };
  }

  if (action === 'create_habit') {
    const name = trimText(payload.name || source.title, 100);
    if (!name) return { type: 'start_flow', flow: 'habit', label: '补习惯名', title: '创建习惯', payload: { flow: 'habit' }, reason, confidence, sourceSignals };
    return {
      type: 'assistant_action',
      action,
      label: trimText(source.label, 24) || ACTION_LABELS[action],
      title: name,
      payload: {
        name,
        frequency: HABIT_FREQUENCIES.has(payload.frequency) ? payload.frequency : 'daily',
        target: clampInt(payload.target, 1, 99, 1),
        reminderEnabled: Boolean(payload.reminderEnabled)
      },
      reason,
      confidence,
      sourceSignals
    };
  }

  if (action === 'create_plan') {
    const title = trimText(payload.title || source.title, 120);
    if (!title) return { type: 'start_flow', flow: 'plan', label: '补计划标题', title: '创建计划', payload: { flow: 'plan' }, reason, confidence, sourceSignals };
    return {
      type: 'assistant_action',
      action,
      label: trimText(source.label, 24) || ACTION_LABELS[action],
      title,
      payload: {
        title,
        priority: ['low', 'medium', 'high'].includes(payload.priority) ? payload.priority : 'medium',
        type: ['project', 'task', 'goal', 'custom'].includes(payload.type) ? payload.type : 'project'
      },
      reason,
      confidence,
      sourceSignals
    };
  }

  if (action === 'fill_plan_outline') {
    let blocks = normalizeOutlineBlocks(payload.blocks || payload.outline || payload.sections);
    if (!blocks.length && payload.outlineText) blocks = parseOutlineText(payload.outlineText);
    if (!blocks.length) return null;
    // 编辑器内聊天默认填充当前计划；无当前计划则新建（需标题，缺省用首个标题块）
    const planId = parsePositiveId(payload.planId || payload.plan_id) || planContext?.planId || null;
    const title = trimText(payload.title || source.title, 120)
      || (planId ? trimText(planContext?.planTitle, 120) : '')
      || deriveOutlineTitle('', blocks);
    return {
      type: 'assistant_action',
      action,
      label: trimText(source.label, 24) || ACTION_LABELS[action],
      title,
      payload: {
        ...(planId ? { planId } : {}),
        title,
        summary: trimText(payload.summary, 500),
        priority: ['low', 'medium', 'high'].includes(payload.priority) ? payload.priority : 'medium',
        type: ['project', 'task', 'goal', 'custom'].includes(payload.type) ? payload.type : 'goal',
        blocks
      },
      preview: buildPreview('fill_plan_outline', { blocks }),
      reason: reason || `大纲共 ${blocks.length} 个块，确认后${planId ? '追加到当前计划' : '新建计划并填充'}。`,
      confidence,
      sourceSignals
    };
  }

  if (action === 'save_review') {
    const completed = trimText(payload.completed, 1200);
    const blocked = trimText(payload.blocked, 1200);
    const nextStep = trimText(payload.nextStep || payload.next_step, 1200);
    const mood = trimText(payload.mood, 80);
    if (!completed && !blocked && !nextStep && !mood) {
      return { type: 'start_flow', flow: 'review', label: '补复盘内容', title: '保存今日复盘', payload: { flow: 'review' }, reason, confidence, sourceSignals };
    }
    return {
      type: 'assistant_action',
      action,
      label: trimText(source.label, 24) || ACTION_LABELS[action],
      title: trimText(source.title, 100) || '保存今日复盘',
      payload: {
        type: REVIEW_TYPES.has(payload.type) ? payload.type : 'daily',
        completed,
        blocked,
        nextStep,
        mood
      },
      reason,
      confidence,
      sourceSignals
    };
  }

  if (action === 'create_review_cards') {
    const cards = normalizeCards(payload.cards);
    const planBlockId = parsePositiveId(payload.planBlockId || payload.plan_block_id);
    const block = planBlockId ? contextIndex.pendingBlocks.get(planBlockId) : null;
    if (!cards.length) return null;
    const sourcePageId = parsePositiveId(payload.sourcePageId || payload.source_page_id || payload.pageId || payload.page_id);
    const nextPayload = { cards, ...(block ? { planBlockId: block.id } : {}), ...(sourcePageId ? { sourcePageId } : {}), ...(payload.text ? { text: trimText(payload.text, 3000) } : {}) };
    return { type: 'assistant_action', action, label: trimText(source.label, 24) || ACTION_LABELS[action],
      title: cards[0]?.title || block?.title || '生成复习卡', payload: nextPayload,
      preview: buildPreview(action, nextPayload), reason, confidence, sourceSignals };
  }
  if (action === 'classify_captures') {
    const items = normalizeClassifyItems(payload.items, contextIndex.captures);
    if (!items.length) return null;
    const nextPayload = { items };
    return { type: 'assistant_action', action, label: trimText(source.label, 24) || ACTION_LABELS[action],
      title: `批量分类 ${items.length} 条收集`, payload: nextPayload,
      preview: buildPreview(action, nextPayload), reason, confidence, sourceSignals };
  }
  if (action === 'summarize_page' || action === 'split_page_tasks') {
    const pageId = parsePositiveId(payload.pageId || payload.page_id || payload.recordPageId);
    if (!pageId) return null;
    const nextPayload = { pageId, ...(payload.text ? { text: trimText(payload.text, 3000) } : {}), ...(payload.createPlan || payload.create_plan ? { createPlan: true } : {}) };
    return { type: 'assistant_action', action, label: trimText(source.label, 24) || ACTION_LABELS[action],
      title: ACTION_LABELS[action], payload: nextPayload,
      preview: buildPreview(action, nextPayload), reason, confidence, sourceSignals };
  }
  if (action === 'rescue_habit') {
    const norm = normalizeRescue(payload, contextIndex.habits);
    if (!norm) return null;
    const habit = contextIndex.habits.get(norm.habitId);
    return { type: 'assistant_action', action, label: trimText(source.label, 24) || ACTION_LABELS[action],
      title: habit?.name || '习惯救援', payload: norm,
      preview: buildPreview(action, norm), reason, confidence, sourceSignals };
  }
  if (action === 'apply_review_adjustment') {
    const norm = normalizeReviewAdjustment(payload);
    if (!norm) return null;
    return { type: 'assistant_action', action, label: trimText(source.label, 24) || ACTION_LABELS[action],
      title: '应用复盘调整', payload: norm,
      preview: buildPreview(action, norm), reason, confidence, sourceSignals };
  }
  if (action === 'schedule_blocks') {
    const items = normalizeScheduleBlocks(payload.items, contextIndex.pendingBlocks);
    if (!items.length) return null;
    const nextPayload = { items };
    return { type: 'assistant_action', action, label: trimText(source.label, 24) || ACTION_LABELS[action],
      title: `批量排程 ${items.length} 块`, payload: nextPayload,
      preview: buildPreview(action, nextPayload), reason, confidence, sourceSignals };
  }
  if (action === 'update_blocks') {
    const items = normalizeUpdateBlocks(payload.items, contextIndex.pendingBlocks);
    if (!items.length) return null;
    const nextPayload = { items };
    return { type: 'assistant_action', action, label: trimText(source.label, 24) || ACTION_LABELS[action],
      title: `批量改 ${items.length} 块`, payload: nextPayload,
      preview: buildPreview(action, nextPayload), reason, confidence, sourceSignals };
  }

  return null;
};

const normalizeAssistantActionPlan = (parsed, context = {}, planContext = null) => {
  const contextIndex = buildContextIndex(context);
  const sourceActions = Array.isArray(parsed?.actions)
    ? parsed.actions
    : Array.isArray(parsed?.proposedActions)
      ? parsed.proposedActions
      : [];
  const actions = [];
  const seen = new Set();

  for (const sourceAction of sourceActions.slice(0, 6)) {
    const normalized = normalizeAssistantAction(sourceAction, contextIndex, planContext);
    if (!normalized) continue;
    const key = [
      normalized.type,
      normalized.action || normalized.flow || normalized.payload?.to || '',
      JSON.stringify(normalized.payload || {})
    ].join(':');
    if (seen.has(key)) continue;
    seen.add(key);
    actions.push(normalized);
    if (actions.length >= 4) break;
  }

  return {
    version: 1,
    source: 'ai_structured',
    reply: sanitizeAssistantReply(parsed?.reply || parsed?.answer || parsed?.message),
    actions,
    rejectedCount: Math.max(0, sourceActions.length - actions.length)
  };
};

const buildAssistantContext = async (userId) => {
  const todayKey = toDayKey();
  const todayRange = getBeijingRange(todayKey);

  const [habits, plans, schedules, planBlocks, sessions, pendingCaptures, latestReview, memories, decisions] = await Promise.all([
    Habit.findAll({ where: { user_id: userId }, order: [['createdAt', 'DESC']], limit: 30 }),
    Plan.findAll({
      where: {
        user_id: userId,
        status: { [Op.notIn]: ['completed', 'done', 'archived'] }
      },
      order: [['due_date', 'ASC'], ['updatedAt', 'DESC']],
      limit: 12
    }),
    ScheduleBlock.findAll({ where: { user_id: userId, scheduled_date: todayKey }, order: [['start_time', 'ASC']], limit: 16 }),
    PlanBlock.findAll({
      include: [{ model: Plan, as: 'plan', where: { user_id: userId, status: { [Op.notIn]: ['completed', 'done', 'archived'] } } }],
      order: [['plan_id', 'DESC'], ['order', 'ASC']],
      limit: 24
    }),
    PomodoroSession.findAll({
      where: { user_id: userId, started_at: { [Op.between]: [todayRange.start, todayRange.end] } },
      order: [['started_at', 'DESC']],
      limit: 30
    }),
    QuickCapture.findAll({ where: { user_id: userId, status: 'pending' }, order: [['createdAt', 'DESC']], limit: 12 }),
    ReviewEntry.findOne({ where: { user_id: userId, review_date: todayKey, type: 'daily' } }),
    WorkspaceMemory.findAll({ where: { user_id: userId, status: 'active' }, order: [['updatedAt', 'DESC']], limit: 8 }),
    WorkspaceDecision.findAll({ where: { user_id: userId, status: { [Op.ne]: 'archived' } }, order: [['decided_at', 'DESC']], limit: 6 })
  ]);

  const habitIds = habits.map((habit) => Number(habit.id)).filter(Boolean);
  const checkIns = habitIds.length
    ? await HabitCheckIn.findAll({ where: { habit_id: { [Op.in]: habitIds }, date: todayKey } })
    : [];

  const todayCheckIns = checkIns.filter((item) => Number(item.count || 0) > 0);
  const focusMinutes = focusMinutesOf(sessions); // 统一口径含运行中段
  const completedSchedules = schedules.filter((item) => item.status === 'completed').length;

  return {
    date: todayKey,
    habits: {
      total: habits.length,
      completed: todayCheckIns.length,
      items: habits.slice(0, 12).map((habit) => ({ id: habit.id, name: habit.name, streak: currentStreakOfHabit(habit), frequency: habit.frequency, target: habit.target, reminderEnabled: habit.reminderEnabled, reminderTime: habit.reminderTime, lastCompleted: habit.lastCompleted }))
    },
    plans: {
      active: plans.length,
      dueSoon: plans.slice(0, 6).map((plan) => ({ id: plan.id, title: plan.title, due_date: plan.due_date, priority: plan.priority })),
      schedules: schedules.map((item) => ({
        id: item.id,
        title: item.title,
        plan_id: item.plan_id,
        plan_block_id: item.plan_block_id,
        start_time: item.start_time,
        duration_minutes: item.duration_minutes,
        status: item.status
      })),
      pendingBlocks: planBlocks
        .filter((block) => {
          const content = block.content || {};
          return block.type !== 'todo' || !content.done;
        })
        .slice(0, 8)
        .map((block) => ({
          id: block.id,
          plan_id: block.plan_id,
          planTitle: block.plan?.title || '',
          type: block.type,
          title: getBlockTitle(block)
        })),
      completedSchedules
    },
    focus: {
      focusMinutes,
      sessionCount: sessions.length
    },
    captures: {
      pending: pendingCaptures.length,
      items: pendingCaptures.slice(0, 12).map((item) => ({ id: item.id, type: item.type, content: trimText(item.content, 160) }))
    },
    review: latestReview ? { completed: Boolean(latestReview.completed), next_step: latestReview.next_step || '' } : null,
    memories: memories.map((memory) => ({
      id: memory.id,
      type: memory.type,
      title: memory.title,
      content: trimText(memory.content),
      confidence: memory.confidence,
      source_type: memory.source_type,
      updatedAt: memory.updatedAt
    })),
    decisions: decisions.map((decision) => ({
      id: decision.id,
      title: decision.title,
      decision: trimText(decision.decision),
      reason: trimText(decision.reason),
      status: decision.status,
      decided_at: decision.decided_at,
      review_at: decision.review_at
    }))
  };
};

// 历史里最近一张待确认填充卡（用户说「确认填入」时直接执行它，不再问模型）
const findPendingFillAction = (conversation) => {
  const messages = Array.isArray(conversation?.messages) ? conversation.messages : [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const actions = Array.isArray(messages[i]?.actions) ? messages[i].actions : [];
    const fill = actions.find((a) => a?.action === 'fill_plan_outline' && a?.payload?.blocks?.length);
    if (fill) return fill;
  }
  return null;
};

// 上下文预算裁剪（方案§2）：日常 内核4k/工作台6k/历史最近8条共6k；
// 计划/结构化任务才给满（内核9k/工作台12k/计划9k/历史12条共12k）。
// 工作台上下文按字段瘦身而非硬截 JSON 字符串，避免截出非法 JSON。
const CONTEXT_BUDGETS = {
  chat: { kernel: 4000, workspace: 6000, plan: 4000, historyCount: 8, historyPerMsg: 1500, historyTotal: 6000 },
  plan: { kernel: 9000, workspace: 12000, plan: 9000, historyCount: 12, historyPerMsg: 3000, historyTotal: 12000 },
  structured: { kernel: 6000, workspace: 9000, plan: 9000, historyCount: 10, historyPerMsg: 2500, historyTotal: 9000 }
};
const STRUCTURED_INTENT_RE = /复习卡|排版|改写|润色|拆成|拆解|分类|排程|安排到|总结|摘要|大纲|填充|生成计划|做计划|救援|调整计划/;
const pickScene = (message, confirmFill) => (
  (isPlanOutlineIntent(message) || confirmFill) ? 'plan'
    : STRUCTURED_INTENT_RE.test(String(message || '')) ? 'structured' : 'chat'
);
const budgetHistory = (messages, budget) => {
  const all = Array.isArray(messages) ? messages : [];
  const recent = all.slice(-budget.historyCount);
  const kept = [];
  let total = 0;
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const content = String(recent[i].content || '').slice(0, budget.historyPerMsg);
    if (kept.length && total + content.length > budget.historyTotal) break;
    kept.unshift({ role: recent[i].role, content });
    total += content.length;
  }
  const dropped = all.length - kept.length;
  if (dropped > 0) {
    // 更早历史只带抽取式摘要（每条截 60 字），不整段塞入
    const summary = all.slice(0, dropped).slice(-6)
      .map((m) => `${m.role === 'user' ? '用户' : '小安'}：${String(m.content || '').replace(/\s+/g, ' ').slice(0, 60)}`)
      .join('；').slice(0, 800);
    kept.unshift({ role: 'system', content: `较早对话摘要（共 ${dropped} 条，已裁剪）：${summary}` });
  }
  return kept;
};
const trimWorkspaceContext = (context, budgetChars) => {
  const slim = JSON.parse(JSON.stringify(context || {}));
  const shrink = (level) => {
    if (slim.habits?.items) slim.habits.items = slim.habits.items.slice(0, level ? 5 : 8);
    if (slim.plans?.pendingBlocks) slim.plans.pendingBlocks = slim.plans.pendingBlocks.slice(0, level ? 4 : 8);
    if (slim.plans?.dueSoon) slim.plans.dueSoon = slim.plans.dueSoon.slice(0, level ? 3 : 6);
    if (slim.captures?.items) slim.captures.items = slim.captures.items.slice(0, level ? 4 : 8)
      .map((c) => ({ ...c, content: trimText(c.content, level ? 60 : 100) }));
    if (slim.memories) slim.memories = slim.memories.slice(0, level ? 2 : 4)
      .map((m) => ({ ...m, content: trimText(m.content, level ? 80 : 140) }));
    if (slim.decisions) slim.decisions = slim.decisions.slice(0, level ? 2 : 4)
      .map((d) => ({ ...d, decision: trimText(d.decision, 100), reason: trimText(d.reason, 80) }));
    if (level >= 2) { delete slim.memories; delete slim.decisions; if (slim.captures) slim.captures.items = []; }
  };
  shrink(0);
  let json = JSON.stringify(slim);
  if (json.length > budgetChars) { shrink(1); json = JSON.stringify(slim); }
  if (json.length > budgetChars) { shrink(2); json = JSON.stringify(slim); }
  return json.length > budgetChars ? JSON.stringify({ date: slim.date, habits: slim.habits, plans: { active: slim.plans?.active, schedules: slim.plans?.schedules }, focus: slim.focus, review: slim.review }) : json;
};
const trimPlanContext = (planContext, budgetChars) => {
  if (!planContext) return '';
  const blocks = (planContext.blocks || []).slice(0, budgetChars > 6000 ? 40 : 20)
    .map((b) => ({ type: b.type, text: trimText(b.text, budgetChars > 6000 ? 500 : 250) }));
  let json = JSON.stringify({ planId: planContext.planId, planTitle: planContext.planTitle, blocks });
  while (json.length > budgetChars && blocks.length > 5) {
    blocks.splice(Math.floor(blocks.length / 2));
    json = JSON.stringify({ planId: planContext.planId, planTitle: planContext.planTitle, blocks });
  }
  return json;
};

exports.chat = async (req, res, next) => {
  try {
    const message = String(req.body.message || '').trim();
    if (!message) {
      return res.status(400).json({ success: false, error: '请输入想让习知处理的问题。', code: 400 });
    }

    const providerId = req.body.providerId || req.body.provider_id || null;
    const thinking = typeof req.body.thinking === 'boolean' ? req.body.thinking : null;
    const webSearch = typeof req.body.webSearch === 'boolean' ? req.body.webSearch : (typeof req.body.web_search === 'boolean' ? req.body.web_search : null);
    const model = String(req.body.model || req.body.selectedModel || '').trim() || null;
    const conversationId = Number(req.body.conversationId || req.body.conversation_id) || null;
    const planContext = req.body.context && typeof req.body.context === 'object'
      ? {
          planId: Number(req.body.context.planId) || null,
          planTitle: trimText(req.body.context.planTitle, 255),
          blocks: Array.isArray(req.body.context.blocks)
            ? req.body.context.blocks.slice(0, 40).map((block) => ({
                type: trimText(block?.type, 40),
                text: trimText(block?.text || block?.summary, 500)
              }))
            : []
        }
      : null;
    const context = await buildAssistantContext(req.userId);
    const mentorXKernel = buildMentorXKernel({ context, planContext });
    const conversation = conversationId
      ? await findConversation(conversationId, req.userId)
      : null;
    const rawHistory = conversation && Array.isArray(conversation.messages) ? conversation.messages : [];

    const scene = pickScene(message, isConfirmFillIntent(message));
    const budget = CONTEXT_BUDGETS[scene];
    const previousMessages = budgetHistory(rawHistory, budget);
    // 确认意图直落库：用户已确认，就执行历史待确认填充卡，绝不只回「确认后填充」文本
    const confirmFill = isConfirmFillIntent(message);
    if (confirmFill) {
      const pendingFill = findPendingFillAction(conversation);
      if (pendingFill) {
        const payload = { ...pendingFill.payload };
        if (!payload.planId && planContext?.planId) payload.planId = planContext.planId;
        const result = await executeAssistantAction(req.userId, 'fill_plan_outline', payload);
        const reply = result.message || '已填充到计划。';
        if (conversation) {
          const stripped = (Array.isArray(conversation.messages) ? conversation.messages : []).map((item) => ({
            ...item,
            actions: Array.isArray(item.actions)
              ? item.actions.filter((a) => a?.action !== 'fill_plan_outline')
              : item.actions
          }));
          await conversation.update({
            messages: normalizeMessages([
              ...stripped,
              { id: `user-${Date.now()}`, role: 'user', content: message, createdAt: new Date().toISOString(), model },
              { id: `assistant-${Date.now() + 1}`, role: 'assistant', content: reply, createdAt: new Date().toISOString(), model, source: 'executed' }
            ]),
            last_message_at: new Date()
          });
        }
        await safeRecordEvent({
          userId: req.userId, eventType: 'mentor_x.action_executed', entityType: 'mentor_x',
          action: 'fill_plan_outline', payload: { via: 'confirm_intent', planId: result.entity?.id || payload.planId || null }
        });
        return res.json({
          success: true,
          data: {
            reply, source: 'executed', model,
            actionPlan: { version: 1, source: 'confirm_executed', reply, actions: [] },
            proposedActions: [], planFlow: null,
            executedAction: { action: 'fill_plan_outline', ...result },
            conversationId: conversation?.id || conversationId
          },
          message: reply, code: 200
        });
      }
    }

    try {
      const remote = await requestChatCompletion({
        userId: req.userId,
        providerId,
        model,
        thinking,
        webSearch,
        messages: [
          {
            role: 'system',
            content: mentorXKernel.systemPrompt
          },
          ...previousMessages,
          {
            role: 'user',
            content: [
              `用户问题：${message}`,
              `小安 内核摘要：${mentorXKernel.kernelText.slice(0, budget.kernel)}`,
              `真实工作台上下文：${trimWorkspaceContext(context, budget.workspace)}`,
              planContext
                ? `当前计划上下文：${trimPlanContext(planContext, budget.plan)}`
                : '',
              confirmFill
                ? '用户已确认填充：必须基于对话历史立刻返回 fill_plan_outline 动作（payload.blocks 完整大纲 8-30 块），禁止只回文本、禁止再说「确认后填充」、禁止追问。系统会直接执行落库。'
                : ''
            ].filter(Boolean).join('\n\n')
          }
        ],
        // 场景表定温度/maxTokens/总时限：计划 0.2/2200、结构化 0.25/2600、日常 0.35/900
        scene,
        timeoutMs: WORKSPACE_AI_TIMEOUT_MS
      });
      const parsedEnvelope = parseAssistantJson(remote.content);
      const normalizedActionPlan = parsedEnvelope
        ? normalizeAssistantActionPlan(parsedEnvelope, context, planContext)
        : {
            version: 1,
            source: 'ai_unstructured',
            reply: sanitizeAssistantReply(remote.content, 'AI 返回了结构化内容，已整理为下方卡片。'),
            actions: [],
            rejectedCount: 0,
            parseError: true
          };
      // 兜底闭环：用户要计划大纲、模型只回了文本大纲（没给结构化动作）时，
      // 把文本解析成块并合成一键填充动作，避免大纲只能看不能填。
      const hasFillAction = normalizedActionPlan.actions.some((action) => action.action === 'fill_plan_outline');
      if (!hasFillAction && isPlanOutlineIntent(message)) {
        const outlineSource = parsedEnvelope?.reply || remote.content;
        if (looksLikeOutline(outlineSource)) {
          const blocks = parseOutlineText(outlineSource);
          if (blocks.length >= 3) {
            const title = planContext?.planTitle || deriveOutlineTitle(message, blocks);
            normalizedActionPlan.actions = [
              {
                type: 'assistant_action',
                action: 'fill_plan_outline',
                label: '一键填充到计划',
                title,
                payload: {
                  ...(planContext?.planId ? { planId: planContext.planId } : {}),
                  title,
                  summary: '',
                  priority: 'medium',
                  type: 'goal',
                  blocks
                },
                reason: `已把回复里的大纲整理成 ${blocks.length} 个块，确认后${planContext?.planId ? '追加到当前计划' : '新建计划并填充'}。`,
                confidence: 0.8,
                sourceSignals: planContext?.planId ? ['plan_context'] : []
              },
              ...normalizedActionPlan.actions
            ].slice(0, 4);
          }
        }
      }
      // 模型只回「正在插入」文本、没给动作时强制重试一次，只许返回结构化动作
      if (!normalizedActionPlan.actions.some((a)=>a.action==='fill_plan_outline') && isPlanOutlineIntent(message)
        && (/正在插入|已生成|插入当前计划/.test(String(normalizedActionPlan.reply||'')) || /周期|分钟|体重|斤/.test(previousMessages.map((m)=>m.content).join(' ')))) {
        try {
          const retry = await requestChatCompletion({ userId:req.userId, providerId, model, thinking, webSearch, scene:'plan', timeoutMs:WORKSPACE_AI_TIMEOUT_MS,
            messages:[{role:'system',content:mentorXKernel.systemPrompt},...previousMessages,{role:'user',content:`用户问题：${message}\n上一轮你只回了文本没给动作。立刻只返回 JSON：{"reply":"已生成大纲","actions":[{"type":"assistant_action","action":"fill_plan_outline","label":"一键填充到计划","title":"计划大纲","payload":{"title":"计划大纲","blocks":[{"type":"heading","text":"第一阶段","level":2},{"type":"todo","text":"具体行动","level":2}]},"reason":"直接插入","confidence":0.9}]}，blocks 8-30个，结合历史信息，禁止只回文本、禁止说正在插入。`}] });
          const rp = parseAssistantJson(retry.content);
          if (rp) { const rn = normalizeAssistantActionPlan(rp, context, planContext); if (rn.actions.some((a)=>a.action==='fill_plan_outline')) { normalizedActionPlan.actions = rn.actions; normalizedActionPlan.reply = rn.reply; } }
        } catch (_e) { /* 重试失败走诚实回执 */ }
      }
      const actionPlan = enrichMentorXActionPlan(normalizedActionPlan, mentorXKernel);
      // 确认轮模型刚产出的填充卡也直接执行，不让用户再点一次确认
      let executedAction = null;
      // 计划页内生成大纲直接插入当前计划（回执即确认，可撤销），不再等二次确认
      if (confirmFill || planContext?.planId) {
        const fillAction = actionPlan.actions.find((a) => a.action === 'fill_plan_outline');
        if (fillAction) {
          const result = await executeAssistantAction(req.userId, 'fill_plan_outline', fillAction.payload);
          executedAction = { action: 'fill_plan_outline', ...result };
          actionPlan.actions = actionPlan.actions.filter((a) => a !== fillAction);
          actionPlan.reply = result.message || '已填充到计划。';
        }
      }
      // 计划生成强制流程：要大纲但没产出填充卡（多半在追问）→ 给表单式追问，前端填完拼回对话
      const needsPlanInfo = !confirmFill && isPlanOutlineIntent(message)
        && !actionPlan.actions.some((a) => a.action === 'fill_plan_outline');
      const planFlow = needsPlanInfo
        ? { kind: 'plan_intake', step: 1, totalSteps: 3, title: '先补齐关键信息，再生成可填充大纲', fields: planFlowFields(message) }
        : null;
      const citations = buildCitations(context);
      const actualModel = remote.model || remote.routing?.model || model || '已配置模型';
      const sourceLabel = `${remote.routing?.providerName || '小安'} · ${actualModel}${remote.routing?.fallbackFrom ? '（已降级）' : ''}${remote.routing?.webSearch ? ' · 联网' : ''}${remote.routing?.thinking ? ' · 深度思考' : ''}`;
      if (!executedAction && /正在插入|正在填充|插入当前计划页/.test(String(actionPlan.reply||'')) && !actionPlan.actions.some((a)=>a.action==='fill_plan_outline')) {
        actionPlan.reply = '这次模型只回了说明、没产出可插入的大纲块，所以还没插入。你再说一次「生成后直接插入当前计划页」，我会重新生成并落库。';
      }
      const assistantReply = executedAction?.message || sanitizeAssistantReply(actionPlan.reply) || sanitizeAssistantReply(remote.content, '已生成计划大纲，见下方卡片。') || '我已经看过当前工作台，但这次没有整理出可确认动作。';

      await safeRecordEvent({
        userId: req.userId,
        eventType: 'mentor_x.chat',
        entityType: 'mentor_x',
        action: 'chat',
        payload: {
          message: trimText(message, 500),
          reply: trimText(assistantReply, 500),
          actionCount: actionPlan.actions.length
        },
        metadata: {
          source: 'assistant_chat',
          providerId: Number(remote.provider?.id || providerId) || null,
          model: actualModel,
          workflowSignals: mentorXKernel.workflowSignals.map((item) => item.key),
          memorySignals: mentorXKernel.memorySignals.map((item) => item.signal),
          decisionSignals: mentorXKernel.decisionSignals.map((item) => item.id)
        }
      });

      if (actionPlan.actions.length) {
        await safeRecordEvent({
          userId: req.userId,
          eventType: 'mentor_x.action_proposed',
          entityType: 'mentor_x',
          action: 'action_proposed',
          payload: {
            actions: actionPlan.actions.map((action) => ({
              type: action.type,
              action: action.action || '',
              title: action.title || '',
              reason: action.reason || '',
              confidence: action.confidence || null,
              sourceSignals: action.sourceSignals || []
            }))
          },
          metadata: {
            source: 'assistant_chat',
            providerId: Number(remote.provider?.id || providerId) || null,
            model: actualModel
          }
        });
      }

      if (conversation) {
        const nextMessages = normalizeMessages([
          ...(Array.isArray(conversation.messages) ? conversation.messages : []),
          {
            id: `user-${Date.now()}`,
            role: 'user',
            content: message,
            createdAt: new Date().toISOString(),
            model
          },
          {
            id: `assistant-${Date.now() + 1}`,
            role: 'assistant',
            content: assistantReply,
            createdAt: new Date().toISOString(),
            model: actualModel,
            routing: remote.routing || null,
            source: 'provider',
            // 待确认动作随对话保存，刷新/重开对话后仍可一键填充
            actions: actionPlan.actions
          }
        ]);
        const currentTitle = String(conversation.title || '').trim();
        await conversation.update({
          title: currentTitle && currentTitle !== '新对话'
            ? currentTitle
            : message.slice(0, 40) || '新对话',
          messages: nextMessages,
          context_snapshot: normalizeContext({
            ...planContext,
            model: actualModel,
            capturedAt: new Date().toISOString()
          }),
          provider_id: Number(remote.provider?.id || providerId) || null,
          model: actualModel,
          last_message_at: new Date()
        });
      }

      return res.json({
        success: true,
        data: {
          reply: assistantReply,
          source: 'provider',
          provider: remote.provider,
          mascot: {
            name: '小安',
            mood: context.captures.pending >= 6 ? 'concerned' : context.focus.focusMinutes > 0 ? 'focused' : 'ready'
          },
          agent: {
            ...mentorXKernel.agent,
            kernel: 'mentor_x_kernel_v1'
          },
          contextSummary: mentorXKernel.contextSummary,
          memorySignals: mentorXKernel.memorySignals,
          decisionSignals: mentorXKernel.decisionSignals,
          workflowSignals: mentorXKernel.workflowSignals,
          actionPlan,
          proposedActions: actionPlan.actions,
          planFlow,
          executedAction,
          citations,
          sourceLabel,
          model: actualModel,
          routing: remote.routing || null,
          conversationId: conversation?.id || conversationId
        },
        message: '小安 已回复。',
        code: 200
      });
    } catch (error) {
      if (error?.code === 'AI_NOT_CONFIGURED') {
        return res.status(error.statusCode || 428).json({
          success: false,
          error: '尚未配置 小安 能力',
          code: 'AI_NOT_CONFIGURED',
          data: {
            setupRequired: true,
            setupPath: '/profile/ai-providers',
            agent: mentorXKernel.agent,
            contextSummary: mentorXKernel.contextSummary,
            memorySignals: mentorXKernel.memorySignals,
            decisionSignals: mentorXKernel.decisionSignals,
            workflowSignals: mentorXKernel.workflowSignals
          },
          message: '请先前往我的页面配置 小安 模型引擎。'
        });
      }
      return next(error);
    }
  } catch (error) {
    next(error);
  }
};

module.exports.buildAssistantContext = buildAssistantContext;
// 小安 v2 复用：动作规范化（真实 id 校验）与回复防 JSON 外露，不另写一套
module.exports.normalizeAssistantActionPlan = normalizeAssistantActionPlan;
module.exports.sanitizeAssistantReply = sanitizeAssistantReply;
module.exports.parseAssistantJson = parseAssistantJson;
module.exports._internals = { CONTEXT_BUDGETS, pickScene, budgetHistory, trimWorkspaceContext, trimPlanContext };
