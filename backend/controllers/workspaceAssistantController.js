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

const WORKSPACE_AI_TIMEOUT_MS = Math.max(
  Number(process.env.WORKSPACE_AI_TIMEOUT_MS || 45000),
  15000
);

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
  'create_capture',
  'save_review',
  'complete_today_schedule_block',
  'schedule_plan_block_today',
  'start_focus_session'
]);
const ASSISTANT_CLIENT_TYPES = new Set(['assistant_action', 'start_flow', 'navigate', 'open_quick_capture']);
const ASSISTANT_FLOWS = new Set(['habit', 'plan', 'capture', 'review']);
const CAPTURE_TYPES = new Set(['idea', 'task', 'learning', 'plan', 'habit']);
const HABIT_FREQUENCIES = new Set(['daily', 'weekly']);
const REVIEW_TYPES = new Set(['daily', 'weekly']);

const ACTION_LABELS = {
  create_habit: '创建习惯',
  create_plan: '创建计划',
  create_capture: '加入收集',
  save_review: '保存复盘',
  complete_today_schedule_block: '完成今日块',
  schedule_plan_block_today: '安排到今天',
  start_focus_session: '开始专注'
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
    // Mentor-X telemetry should never block the assistant response.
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
    captures: new Map(captures.map((item) => [Number(item.id), item]))
  };
};

const normalizeAssistantActionType = (value) => {
  const type = String(value || '').trim();
  if (type === 'backend_action' || type === 'execute' || type === 'action') return 'assistant_action';
  return ASSISTANT_CLIENT_TYPES.has(type) ? type : '';
};

const normalizeAssistantAction = (item = {}, contextIndex) => {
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
  const action = trimText(source.action, 80);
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

  return null;
};

const normalizeAssistantActionPlan = (parsed, context = {}) => {
  const contextIndex = buildContextIndex(context);
  const sourceActions = Array.isArray(parsed?.actions)
    ? parsed.actions
    : Array.isArray(parsed?.proposedActions)
      ? parsed.proposedActions
      : [];
  const actions = [];
  const seen = new Set();

  for (const sourceAction of sourceActions.slice(0, 6)) {
    const normalized = normalizeAssistantAction(sourceAction, contextIndex);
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
    reply: trimText(parsed?.reply || parsed?.answer || parsed?.message, 1000),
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
      items: habits.slice(0, 8).map((habit) => ({ id: habit.id, name: habit.name, streak: currentStreakOfHabit(habit) }))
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
      items: pendingCaptures.slice(0, 5).map((item) => ({ id: item.id, type: item.type, content: trimText(item.content, 160) }))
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

exports.chat = async (req, res, next) => {
  try {
    const message = String(req.body.message || '').trim();
    if (!message) {
      return res.status(400).json({ success: false, error: '请输入想让习知处理的问题。', code: 400 });
    }

    const providerId = req.body.providerId || req.body.provider_id || null;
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
    const previousMessages = conversation && Array.isArray(conversation.messages)
      ? conversation.messages.slice(-12).map((item) => ({
          role: item.role,
          content: String(item.content || '').slice(0, 6000)
        }))
      : [];

    try {
      const remote = await requestChatCompletion({
        userId: req.userId,
        providerId,
        model,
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
              `Mentor-X 内核摘要：${mentorXKernel.kernelText.slice(0, 9000)}`,
              `真实工作台上下文：${JSON.stringify(context).slice(0, 12000)}`,
              planContext
                ? `当前计划上下文：${JSON.stringify(planContext).slice(0, 9000)}`
                : ''
            ].filter(Boolean).join('\n\n')
          }
        ],
        maxTokens: 900,
        temperature: 0.28,
        timeoutMs: WORKSPACE_AI_TIMEOUT_MS
      });
      const parsedEnvelope = parseAssistantJson(remote.content);
      const normalizedActionPlan = parsedEnvelope
        ? normalizeAssistantActionPlan(parsedEnvelope, context)
        : {
            version: 1,
            source: 'ai_unstructured',
            reply: trimText(remote.content, 1000),
            actions: [],
            rejectedCount: 0,
            parseError: true
          };
      const actionPlan = enrichMentorXActionPlan(normalizedActionPlan, mentorXKernel);
      const assistantReply = actionPlan.reply || trimText(remote.content, 1000) || '我已经看过当前工作台，但这次没有整理出可确认动作。';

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
          model: remote.model || model || null,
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
            model: remote.model || model || null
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
            model: remote.model || model,
            source: 'provider'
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
            model: remote.model || model,
            capturedAt: new Date().toISOString()
          }),
          provider_id: Number(remote.provider?.id || providerId) || null,
          model: remote.model || model,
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
            name: 'Mentor-X',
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
          model: remote.provider?.model || model,
          conversationId: conversation?.id || conversationId
        },
        message: 'Mentor-X 已回复。',
        code: 200
      });
    } catch (error) {
      if (error?.code === 'AI_NOT_CONFIGURED') {
        return res.status(error.statusCode || 428).json({
          success: false,
          error: '尚未配置 Mentor-X 能力',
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
          message: '请先前往我的页面配置 Mentor-X 模型引擎。'
        });
      }
      return next(error);
    }
  } catch (error) {
    next(error);
  }
};

module.exports.buildAssistantContext = buildAssistantContext;
