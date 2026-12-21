const { Op } = require('sequelize');
const {
  sequelize,
  Habit,
  Plan,
  PlanBlock,
  PomodoroPreference,
  PomodoroSession,
  QuickCapture,
  ReviewCard,
  ReviewEntry,
  ScheduleBlock,
  WorkspaceBlock,
  WorkspacePage
} = require('../models');
const { recordWorkspaceEvent } = require('../utils/workspaceOps');
const { invalidateUserCache } = require('../utils/cache');
const { normalizeOutlineBlocks, parseOutlineText, toEditorContent } = require('../utils/planOutline');
const { normalizeCards, normalizeClassifyItems, normalizeRescue, normalizeReviewAdjustment, normalizeScheduleBlocks, normalizeUpdateBlocks } = require('../utils/aiActionProtocol');
const recordsInternals = require('./recordsController')._internals;

const VALID_ACTIONS = new Set([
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
const VALID_HABIT_FREQUENCIES = new Set(['daily', 'weekly']);
const VALID_CAPTURE_TYPES = new Set(['idea', 'task', 'learning', 'plan', 'habit']);
const VALID_REVIEW_TYPES = new Set(['daily', 'weekly']);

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

const trimText = (value, limit = 255) => String(value || '').replace(/\u0000/g, '').trim().slice(0, limit);
const clampInt = (value, min, max, fallback) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.round(parsed), min), max);
};
const serialize = (record) => (typeof record?.toJSON === 'function' ? record.toJSON() : record);
const parsePositiveId = (value) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

const safeRecordEvent = async (payload) => {
  try {
    return await recordWorkspaceEvent(payload);
  } catch (_error) {
    // Assistant actions must not fail just because analytics logging failed.
    return null;
  }
};

// 撤销描述符：handler 返回 undo.ops，存入 WorkspaceEvent.payload.undo，
// 前端凭 eventId 调 POST /workspace/events/:id/rollback 一键反转。
const undoOf = (label, ops) => (ops && ops.length ? { label, ops } : null);
const del = (model, id) => ({ op: 'delete', model, id });
const restore = (model, id, fields) => ({ op: 'restore', model, id, fields });

const getBlockTitle = (block) => {
  const content = block?.content || {};
  if (typeof content === 'string') return trimText(content, 160);
  const candidates = [
    content.title,
    content.text,
    content.value,
    content.caption,
    Array.isArray(content.items) ? content.items.map((item) => item?.text || item).join('、') : ''
  ];
  return candidates.map((item) => trimText(item, 160)).find(Boolean) || '未命名计划块';
};

const validateTime = (value) => {
  const text = String(value || '').trim();
  if (!text) return null;
  if (!/^\d{2}:\d{2}$/.test(text)) return null;
  const [hours, minutes] = text.split(':').map(Number);
  if (hours > 23 || minutes > 59) return null;
  return text;
};

const timeToMinutes = (value) => {
  const time = validateTime(value);
  if (!time) return null;
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

const rangesOverlap = (left, right) => left && right && left.start < right.end && right.start < left.end;

const getScheduleRange = (block) => {
  const start = timeToMinutes(block.start_time);
  if (start === null) return null;
  const duration = clampInt(block.duration_minutes, 5, 480, 30);
  return { start, end: start + duration };
};

const findUserPlanBlock = (blockId, userId, transaction) => PlanBlock.findOne({
  where: { id: blockId },
  include: [{ model: Plan, as: 'plan', where: { user_id: userId } }],
  transaction
});

const syncWorkspaceBlock = async (legacyBlock, transaction) => {
  if (!legacyBlock) return;
  const editorBlock = await WorkspaceBlock.findOne({
    where: { legacy_block_id: legacyBlock.id },
    transaction
  });
  if (!editorBlock) return;
  editorBlock.type = legacyBlock.type;
  editorBlock.content = legacyBlock.content;
  editorBlock.position = legacyBlock.order;
  editorBlock.version = Number(editorBlock.version || 0) + 1;
  await editorBlock.save({ transaction });
};

const normalizeReminderTimes = (value) => {
  const source = Array.isArray(value) ? value : String(value || '').split(',');
  return [...new Set(source
    .map((item) => String(item || '').trim())
    .filter((item) => /^\d{2}:\d{2}$/.test(item))
  )].slice(0, 6);
};

const createHabitAction = async (userId, payload = {}) => {
  const name = trimText(payload.name, 100);
  const frequency = VALID_HABIT_FREQUENCIES.has(payload.frequency) ? payload.frequency : 'daily';
  const target = clampInt(payload.target, 1, 99, 1);
  const reminderEnabled = Boolean(payload.reminderEnabled);
  const reminderTimes = reminderEnabled ? normalizeReminderTimes(payload.reminderTimes || payload.reminderTime) : [];

  if (!name) {
    const error = new Error('习惯名称不能为空。');
    error.statusCode = 400;
    throw error;
  }

  const habit = await Habit.create({
    user_id: userId,
    name,
    description: trimText(payload.description, 500),
    icon: trimText(payload.icon, 20) || 'pin',
    color: trimText(payload.color, 32) || '#18181b',
    category: trimText(payload.category, 80) || '其他',
    frequency,
    target,
    enableComments: Boolean(payload.enableComments),
    reminderEnabled,
    reminderTime: reminderTimes[0] || null,
    reminderTimes: reminderTimes.length ? JSON.stringify(reminderTimes) : null,
    streak: 0
  });

  return {
    entity: serialize(habit),
    undo: undoOf(`撤销创建习惯「${habit.name}」`, [del('Habit', habit.id)]),
    message: `已创建习惯「${habit.name}」。`,
    actionState: 'done',
    suggestions: [{ type: 'navigate', label: '查看习惯', title: habit.name, to: `/habit/${habit.id}` }]
  };
};

const createPlanAction = async (userId, payload = {}) => {
  const title = trimText(payload.title, 120);
  if (!title) {
    const error = new Error('计划标题不能为空。');
    error.statusCode = 400;
    throw error;
  }

  const result = await sequelize.transaction(async (transaction) => {
    const plan = await Plan.create({
      user_id: userId,
      title,
      status: 'not_started',
      priority: ['low', 'medium', 'high'].includes(payload.priority) ? payload.priority : 'medium',
      type: ['project', 'task', 'goal', 'custom'].includes(payload.type) ? payload.type : 'project',
      custom_type_name: trimText(payload.custom_type_name, 50) || null,
      due_date: payload.due_date || null
    }, { transaction });

    const page = await WorkspacePage.create({
      user_id: userId,
      title,
      source_plan_id: plan.id,
      properties: {
        status: plan.status,
        priority: plan.priority,
        type: plan.type,
        due_date: plan.due_date
      },
      position: 1
    }, { transaction });

    const legacyBlock = await PlanBlock.create({
      plan_id: plan.id,
      type: 'text',
      content: { text: '', html: '' },
      order: 1
    }, { transaction });

    await WorkspaceBlock.create({
      page_id: page.id,
      legacy_block_id: legacyBlock.id,
      type: 'text',
      content: { text: '', html: '', document: null },
      position: 1
    }, { transaction });

    return { plan, page };
  });

  return {
    entity: { ...serialize(result.plan), editor_page_id: result.page.id },
    undo: undoOf(`撤销创建计划「${result.plan.title}」`, [{ op: 'delete_plan', id: result.plan.id }]),
    message: `已创建计划「${result.plan.title}」。`,
    actionState: 'done',
    suggestions: [{ type: 'navigate', label: '打开计划', title: result.plan.title, to: `/plan/${result.plan.id}` }]
  };
};

// AI 大纲一键填充：有 planId 追加到已有计划（替换单个空占位块），无则新建计划后填充。
// PlanBlock 与 WorkspaceBlock 双写，与 createPlanAction / planController.createBlock 保持一致。
const fillPlanOutlineAction = async (userId, payload = {}) => {
  let blocks = normalizeOutlineBlocks(payload.blocks || payload.outline || payload.sections);
  if (!blocks.length && payload.outlineText) blocks = parseOutlineText(payload.outlineText);
  const summary = trimText(payload.summary, 500);
  if (summary && !blocks.some((block) => block.text === summary)) {
    blocks = [{ type: 'callout', text: summary }, ...blocks].slice(0, 40);
  }
  if (!blocks.length) {
    const error = new Error('大纲内容为空，无法填充到计划。');
    error.statusCode = 400;
    throw error;
  }

  const requestedPlanId = parsePositiveId(payload.planId || payload.plan_id);
  const title = trimText(payload.title, 120);

  const result = await sequelize.transaction(async (transaction) => {
    let plan = null;
    let page = null;
    let created = false;

    if (requestedPlanId) {
      plan = await Plan.findOne({ where: { id: requestedPlanId, user_id: userId }, transaction });
      if (!plan) {
        const error = new Error('计划不存在或无权访问。');
        error.statusCode = 404;
        throw error;
      }
      page = await WorkspacePage.findOne({
        where: { user_id: userId, source_plan_id: plan.id, status: 'active' },
        transaction
      });
    }

    if (!plan) {
      if (!title) {
        const error = new Error('计划标题不能为空。');
        error.statusCode = 400;
        throw error;
      }
      plan = await Plan.create({
        user_id: userId,
        title,
        status: 'not_started',
        priority: ['low', 'medium', 'high'].includes(payload.priority) ? payload.priority : 'medium',
        type: ['project', 'task', 'goal', 'custom'].includes(payload.type) ? payload.type : 'goal',
        due_date: payload.due_date || null
      }, { transaction });
      created = true;
    }

    if (!page) {
      page = await WorkspacePage.create({
        user_id: userId,
        title: plan.title,
        source_plan_id: plan.id,
        properties: { status: plan.status, priority: plan.priority, type: plan.type, due_date: plan.due_date },
        position: 1
      }, { transaction });
    }

    const existing = await PlanBlock.findAll({
      where: { plan_id: plan.id },
      order: [['order', 'ASC'], ['id', 'ASC']],
      transaction
    });
    const isEmptyPlaceholder = (block) => {
      const content = block.content || {};
      return block.type === 'text' && !String(content.text || content.html || '').trim();
    };
    // 新建/刚创建的计划只有一个空文本块时直接替换，避免大纲前面留空行
    let startOrder = 1;
    if (existing.length === 1 && isEmptyPlaceholder(existing[0])) {
      await WorkspaceBlock.destroy({ where: { legacy_block_id: existing[0].id }, transaction });
      await existing[0].destroy({ transaction });
    } else if (existing.length) {
      startOrder = Math.max(...existing.map((block) => Number(block.order || 0))) + 1;
    }

    const createdBlocks = [];
    for (let index = 0; index < blocks.length; index += 1) {
      const block = blocks[index];
      const order = startOrder + index;
      const content = toEditorContent(block);
      const legacyBlock = await PlanBlock.create(
        { plan_id: plan.id, type: block.type, content, order },
        { transaction }
      );
      await WorkspaceBlock.create({
        page_id: page.id,
        legacy_block_id: legacyBlock.id,
        type: block.type,
        content,
        position: order,
        version: 1
      }, { transaction });
      createdBlocks.push(legacyBlock);
    }

    return { plan, page, created, blockCount: createdBlocks.length, createdBlockIds: createdBlocks.map((b) => b.id) };
  });

  return {
    entity: {
      ...serialize(result.plan),
      editor_page_id: result.page.id,
      block_count: result.blockCount,
      created: result.created
    },
    undo: result.created
      ? undoOf(`撤销新建计划「${result.plan.title}」`, [{ op: 'delete_plan', id: result.plan.id }])
      : undoOf(`撤销填充的 ${result.blockCount} 个大纲块`, [{ op: 'delete_plan_blocks', ids: result.createdBlockIds }]),
    message: result.created
      ? `已创建计划「${result.plan.title}」并填充 ${result.blockCount} 个大纲块。`
      : `已把 ${result.blockCount} 个大纲块填充到「${result.plan.title}」。`,
    actionState: 'done',
    suggestions: [{ type: 'navigate', label: '打开计划', title: result.plan.title, to: `/plan/${result.plan.id}` }]
  };
};

const createCaptureAction = async (userId, payload = {}) => {
  const content = trimText(payload.content, 1600);
  if (!content) {
    const error = new Error('收集内容不能为空。');
    error.statusCode = 400;
    throw error;
  }

  const type = VALID_CAPTURE_TYPES.has(payload.type) ? payload.type : 'idea';
  const capture = await QuickCapture.create({
    user_id: userId,
    type,
    content,
    metadata: payload.metadata && typeof payload.metadata === 'object'
      ? { ...payload.metadata, source: 'workspace_assistant' }
      : { source: 'workspace_assistant' }
  });

  return {
    entity: serialize(capture),
    undo: undoOf('撤销这条收集', [del('QuickCapture', capture.id)]),
    message: `已加入收集箱：${trimText(capture.content, 80)}`,
    actionState: 'done',
    suggestions: [{ type: 'navigate', label: '查看收集箱', title: '打开收集页', to: '/captures' }]
  };
};

const saveReviewAction = async (userId, payload = {}) => {
  const reviewDate = payload.reviewDate || payload.review_date || toDayKey();
  const type = VALID_REVIEW_TYPES.has(payload.type) ? payload.type : 'daily';
  const values = {
    user_id: userId,
    review_date: reviewDate,
    type,
    completed: trimText(payload.completed, 2400) || null,
    blocked: trimText(payload.blocked, 2400) || null,
    next_step: trimText(payload.nextStep || payload.next_step, 2400) || null,
    mood: trimText(payload.mood, 120) || null,
    summary_snapshot: payload.summary_snapshot && typeof payload.summary_snapshot === 'object' ? payload.summary_snapshot : {}
  };

  const existing = await ReviewEntry.findOne({
    where: { user_id: userId, review_date: reviewDate, type }
  });
  const before = existing ? {
    completed: existing.completed, blocked: existing.blocked,
    next_step: existing.next_step, mood: existing.mood,
    summary_snapshot: existing.summary_snapshot
  } : null;
  const [entry, created] = await ReviewEntry.findOrCreate({
    where: { user_id: userId, review_date: reviewDate, type },
    defaults: values
  });
  if (!created) await entry.update(values);

  return {
    entity: serialize(entry),
    undo: undoOf('撤销这次复盘保存', [
      created ? del('ReviewEntry', entry.id) : restore('ReviewEntry', entry.id, before)
    ]),
    message: '复盘已保存。',
    actionState: 'review',
    suggestions: [{ type: 'navigate', label: '打开复盘', title: '进入复盘页', to: '/review' }]
  };
};

const completeTodayScheduleBlockAction = async (userId, payload = {}) => {
  const scheduleBlockId = parsePositiveId(payload.scheduleBlockId || payload.schedule_block_id);
  if (!scheduleBlockId) {
    const error = new Error('请选择要完成的今日计划块。');
    error.statusCode = 400;
    throw error;
  }

  const todayKey = toDayKey();
  const result = await sequelize.transaction(async (transaction) => {
    const schedule = await ScheduleBlock.findOne({
      where: { id: scheduleBlockId, user_id: userId, scheduled_date: todayKey },
      transaction
    });
    if (!schedule) {
      const error = new Error('今日计划块不存在。');
      error.statusCode = 404;
      throw error;
    }

    const beforeStatus = schedule.status;
    schedule.status = 'completed';
    await schedule.save({ transaction });

    let planBlock = null;
    if (schedule.plan_block_id) {
      planBlock = await findUserPlanBlock(schedule.plan_block_id, userId, transaction);
      if (planBlock?.type === 'todo') {
        planBlock._beforeContent = planBlock.content;
        planBlock.content = {
          ...(planBlock.content && typeof planBlock.content === 'object' ? planBlock.content : {}),
          done: true
        };
        await planBlock.save({ transaction });
        await syncWorkspaceBlock(planBlock, transaction);
      }
    }

    return { schedule, planBlock, beforeStatus };
  });

  return {
    entity: {
      schedule: serialize(result.schedule),
      planBlock: result.planBlock ? serialize(result.planBlock) : null
    },
    undo: undoOf(`撤销完成「${result.schedule.title}」`, [
      restore('ScheduleBlock', result.schedule.id, { status: result.beforeStatus }),
      ...(result.planBlock?._beforeContent !== undefined
        ? [restore('PlanBlock', result.planBlock.id, { content: result.planBlock._beforeContent })] : [])
    ]),
    message: `已完成「${result.schedule.title}」。`,
    actionState: 'done',
    suggestions: [{ type: 'navigate', label: '查看今日', title: '回到今日时间线', to: '/dashboard' }]
  };
};

const schedulePlanBlockTodayAction = async (userId, payload = {}) => {
  const planBlockId = parsePositiveId(payload.planBlockId || payload.plan_block_id);
  if (!planBlockId) {
    const error = new Error('请选择要安排到今天的计划块。');
    error.statusCode = 400;
    throw error;
  }

  const block = await findUserPlanBlock(planBlockId, userId);
  if (!block) {
    const error = new Error('计划块不存在。');
    error.statusCode = 404;
    throw error;
  }

  const scheduledDate = payload.scheduledDate || payload.scheduled_date || payload.date || toDayKey();
  const startTime = validateTime(payload.startTime || payload.start_time);
  const durationMinutes = clampInt(payload.durationMinutes || payload.duration_minutes, 5, 480, 30);
  const title = trimText(payload.title || getBlockTitle(block), 255);

  const schedule = await ScheduleBlock.create({
    user_id: userId,
    source_type: 'plan_block',
    plan_id: block.plan_id,
    plan_block_id: block.id,
    title,
    scheduled_date: scheduledDate,
    start_time: startTime,
    duration_minutes: durationMinutes,
    status: 'scheduled'
  });

  let conflicts = [];
  const range = getScheduleRange(schedule);
  if (range) {
    const activeBlocks = await ScheduleBlock.findAll({
      where: {
        user_id: userId,
        scheduled_date: scheduledDate,
        id: { [Op.ne]: schedule.id },
        status: { [Op.notIn]: ['completed', 'skipped'] },
        start_time: { [Op.ne]: null }
      }
    });
    conflicts = activeBlocks.filter((item) => rangesOverlap(range, getScheduleRange(item)));
  }

  return {
    entity: {
      ...serialize(schedule),
      conflicts: conflicts.map((item) => ({
        id: item.id,
        title: item.title,
        start_time: item.start_time,
        duration_minutes: item.duration_minutes,
        status: item.status
      })),
      conflict_count: conflicts.length
    },
    undo: undoOf('撤销这次排程', [del('ScheduleBlock', schedule.id)]),
    message: conflicts.length ? '已安排到今天，但存在时间重叠。' : '已安排到今天。',
    actionState: 'done',
    suggestions: [{ type: 'navigate', label: '查看今日', title: title, to: '/dashboard' }]
  };
};

const startFocusSessionAction = async (userId, payload = {}) => {
  const activeSession = await PomodoroSession.findOne({
    where: { user_id: userId, status: { [Op.in]: ['running', 'paused'] } },
    order: [['updatedAt', 'DESC']]
  });
  if (activeSession) {
    const error = new Error('当前已有进行中的番茄钟。');
    error.statusCode = 409;
    error.data = { activeSession: serialize(activeSession) };
    throw error;
  }

  const preference = await PomodoroPreference.findOne({ where: { user_id: userId } });
  const scheduleBlockId = parsePositiveId(payload.scheduleBlockId || payload.schedule_block_id);
  const planBlockId = parsePositiveId(payload.planBlockId || payload.plan_block_id);
  let linkedSchedule = null;
  let linkedBlock = null;

  if (scheduleBlockId) {
    linkedSchedule = await ScheduleBlock.findOne({ where: { id: scheduleBlockId, user_id: userId } });
    if (!linkedSchedule) {
      const error = new Error('日程块不存在。');
      error.statusCode = 404;
      throw error;
    }
  }

  if (planBlockId) {
    linkedBlock = await findUserPlanBlock(planBlockId, userId);
    if (!linkedBlock) {
      const error = new Error('计划块不存在。');
      error.statusCode = 404;
      throw error;
    }
  }

  const durationMinutes = clampInt(
    payload.durationMinutes || payload.duration_minutes,
    5,
    180,
    Number(preference?.focus_duration_minutes || 20)
  );
  const title = trimText(
    payload.title || linkedSchedule?.title || (linkedBlock ? getBlockTitle(linkedBlock) : '') || preference?.default_task_title || '今日专注任务',
    255
  );
  const now = new Date();

  const session = await PomodoroSession.create({
    user_id: userId,
    title,
    schedule_block_id: linkedSchedule ? linkedSchedule.id : null, // 完成结算时后端同步计划块
    status: 'running',
    current_phase: 'focus',
    focus_duration_minutes: durationMinutes,
    short_break_duration_minutes: Number(preference?.short_break_duration_minutes || 5),
    long_break_duration_minutes: Number(preference?.long_break_duration_minutes || preference?.short_break_duration_minutes || 5),
    pomodoros_per_cycle: 1,
    total_cycles: clampInt(payload.totalCycles || payload.total_cycles, 1, 12, Number(preference?.total_cycles || 1)),
    current_pomodoro: 1,
    current_cycle: 1,
    remaining_seconds: durationMinutes * 60,
    total_focus_seconds: 0,
    total_break_seconds: 0,
    auto_start_breaks: payload.autoStartBreaks !== undefined ? Boolean(payload.autoStartBreaks) : Boolean(preference?.auto_start_breaks ?? true),
    auto_start_focus: payload.autoStartFocus !== undefined ? Boolean(payload.autoStartFocus) : Boolean(preference?.auto_start_focus ?? true),
    sound_enabled: payload.soundEnabled !== undefined ? Boolean(payload.soundEnabled) : Boolean(preference?.sound_enabled ?? true),
    started_at: now,
    phase_started_at: now,
    phase_ends_at: new Date(now.getTime() + durationMinutes * 60 * 1000),
    last_action: 'started',
    timeline: [
      { id: `${Date.now()}-created`, type: 'session_created', label: '番茄钟已创建', occurredAt: now.toISOString(), title },
      { id: `${Date.now()}-focus`, type: 'phase_started', label: '专注开始', occurredAt: now.toISOString(), phase: 'focus', cycle: 1, pomodoro: 1 }
    ]
  });

  const linkedBeforeStatus = linkedSchedule?.status || null;
  if (linkedSchedule && linkedSchedule.status === 'scheduled') {
    linkedSchedule.status = 'in_progress';
    await linkedSchedule.save();
  }

  return {
    entity: serialize(session),
    undo: undoOf('撤销这次专注', [
      del('PomodoroSession', session.id),
      ...(linkedSchedule && linkedBeforeStatus !== linkedSchedule.status
        ? [restore('ScheduleBlock', linkedSchedule.id, { status: linkedBeforeStatus })] : [])
    ]),
    message: `已开始 ${durationMinutes} 分钟专注：${title}`,
    actionState: 'running',
    suggestions: [{ type: 'navigate', label: '打开专注', title, to: '/focus' }]
  };
};


const addDaysKey = (dayKey, days) => {
  const d = new Date(`${dayKey}T00:00:00+08:00`); d.setDate(d.getDate() + days); return toDayKey(d);
};
const err = (msg, code=400) => { const e = new Error(msg); e.statusCode = code; return e; };

// 计划块/文本 → 复习卡（一步到位，明天到期）
const createReviewCardsAction = async (userId, payload = {}) => {
  // 复习卡只来自笔记/备忘的 AI 生成或手动自定；计划页不生成，不做规则切分兜底
  const cards = normalizeCards(payload.cards).filter((card) => card.question && card.answer);
  if (!cards.length) throw err('没有 AI 生成的复习卡内容：请让 AI 根据笔记/备忘生成，或手动新建。');
  const nextDate = addDaysKey(toDayKey(), clampInt(payload.intervalDays, 1, 30, 1));
  const created = await sequelize.transaction(async (transaction) => {
    const rows = [];
    for (const card of cards) {
      rows.push(await ReviewCard.create({
        user_id: userId, capture_id: parsePositiveId(payload.captureId) || null,
        source_page_id: parsePositiveId(payload.sourcePageId || payload.source_page_id || payload.pageId || payload.page_id) || null,
        generation_source: 'ai',
        title: card.title, points: card.points, question: card.question,
        answer: card.answer || card.title, next_review_date: nextDate
      }, { transaction }));
    }
    return rows;
  });
  return { entity: { cards: created.map(serialize), count: created.length, next_review_date: nextDate },
    undo: undoOf(`撤销生成的 ${created.length} 张复习卡`, created.map((c) => del('ReviewCard', c.id))),
    message: `已生成 ${created.length} 张复习卡，${nextDate} 到期。`, actionState: 'done',
    suggestions: [{ type: 'navigate', label: '去复习', title: '复习卡', to: '/review' }] };
};

// 收集箱批量分类转卡：一次确认，事务落库
const classifyCapturesAction = async (userId, payload = {}) => {
  const items = normalizeClassifyItems(payload.items);
  if (!items.length) throw err('没有可分类的收集项。');
  const undoOps = [];
  const results = await sequelize.transaction(async (transaction) => {
    const out = [];
    for (const item of items) {
      const capture = await QuickCapture.findOne({ where: { id: item.captureId, user_id: userId, status: 'pending' }, transaction });
      if (!capture) { out.push({ captureId: item.captureId, skipped: true }); continue; }
      undoOps.push(restore('QuickCapture', capture.id, {
        status: capture.status, linked_type: capture.linked_type,
        linked_id: capture.linked_id, metadata: capture.metadata
      }));
      const title = item.title || trimText(capture.content, 80);
      let linkedType = null; let linkedId = null;
      if (item.destination === 'archive') {
        await capture.update({ status: 'archived' }, { transaction });
      } else if (item.destination === 'habit') {
        const habit = await Habit.create({ user_id: userId, name: title, description: trimText(capture.content, 500), icon: 'pin', color: '#18181b', category: '收集箱', frequency: 'daily', target: 1, streak: 0 }, { transaction });
        linkedType = 'habit'; linkedId = habit.id;
        undoOps.push(del('Habit', habit.id));
      } else if (item.destination === 'schedule') {
        const s = await ScheduleBlock.create({ user_id: userId, source_type: 'quick_capture', title, scheduled_date: toDayKey(), duration_minutes: 30, status: 'scheduled' }, { transaction });
        linkedType = 'schedule_block'; linkedId = s.id;
        undoOps.push(del('ScheduleBlock', s.id));
      } else if (item.destination === 'review') {
        const [entry, entryCreated] = await ReviewEntry.findOrCreate({ where: { user_id: userId, review_date: toDayKey(), type: 'daily' }, defaults: { user_id: userId, review_date: toDayKey(), type: 'daily', completed: trimText(capture.content, 1600) }, transaction });
        linkedType = 'review'; linkedId = entry.id;
        if (entryCreated) undoOps.push(del('ReviewEntry', entry.id));
      } else if (item.destination === 'note' || item.destination === 'memo') {
        const { page } = await recordsInternals.createRecordPage(userId, {
          page_type: item.destination, title, content: capture.content
        }, transaction);
        linkedType = item.destination; linkedId = page.id;
        undoOps.push({ op: 'delete_page', id: page.id });
        capture.metadata = { ...(capture.metadata || {}), recordPageId: page.id, archivedTo: item.destination };
      } else { // plan
        const plan = await Plan.create({ user_id: userId, title, status: 'not_started', priority: 'medium', type: 'project' }, { transaction });
        const page = await WorkspacePage.create({ user_id: userId, title, source_plan_id: plan.id, properties: { status: plan.status, priority: 'medium', type: 'project' }, position: 1 }, { transaction });
        const content = { text: trimText(capture.content, 1000), html: '' };
        const lb = await PlanBlock.create({ plan_id: plan.id, type: 'text', content, order: 1 }, { transaction });
        await WorkspaceBlock.create({ page_id: page.id, legacy_block_id: lb.id, type: 'text', content: { ...content, document: null }, position: 1 }, { transaction });
        linkedType = 'plan'; linkedId = plan.id;
        undoOps.push({ op: 'delete_plan', id: plan.id });
      }
      if (item.destination !== 'archive') {
        await capture.update({ status: 'linked', linked_type: linkedType, linked_id: linkedId,
          metadata: { ...(capture.metadata || {}), linkedTitle: title, classifiedBy: 'ai_action' } }, { transaction });
      }
      out.push({ captureId: capture.id, destination: item.destination, linkedType, linkedId });
    }
    return out;
  });
  const done = results.filter((r) => !r.skipped).length;
  return { entity: { results, count: done }, undo: undoOf(`撤销批量分类 ${done} 条`, undoOps),
    message: `已批量分类 ${done} 条收集项。`, actionState: 'done',
    suggestions: [{ type: 'navigate', label: '查看收集箱', title: '收集箱', to: '/captures' }] };
};

// 习惯断链救援：最小版/改时间/暂停
const rescueHabitAction = async (userId, payload = {}) => {
  const norm = normalizeRescue(payload);
  if (!norm) throw err('请选择要救援的习惯。');
  const habit = await Habit.findOne({ where: { id: norm.habitId, user_id: userId } });
  if (!habit) throw err('习惯不存在。', 404);
  const before = {
    target: habit.target, description: habit.description,
    reminderEnabled: habit.reminderEnabled, reminderTime: habit.reminderTime,
    reminderTimes: habit.reminderTimes
  };
  const updates = {};
  if (norm.strategy === 'minimum') {
    updates.target = 1;
    if (norm.minimumText) updates.description = `${habit.description ? `${habit.description}\n` : ''}最小版：${norm.minimumText}`.slice(0, 1000);
  } else if (norm.strategy === 'reschedule') {
    if (!norm.reminderTime) throw err('改时间需要给出新的提醒时间（HH:mm）。');
    updates.reminderEnabled = true; updates.reminderTime = norm.reminderTime;
    updates.reminderTimes = JSON.stringify([norm.reminderTime]);
  } else {
    updates.reminderEnabled = false;
  }
  if (norm.target) updates.target = norm.target;
  await habit.update(updates);
  const label = { minimum: '已切到最小版，先保住不断链', reschedule: `提醒已改到 ${norm.reminderTime}`, pause: '已暂停提醒，习惯保留' }[norm.strategy];
  return { entity: serialize(habit), undo: undoOf(`撤销「${habit.name}」救援调整`, [restore('Habit', habit.id, before)]),
    message: `「${habit.name}」${label}。`, actionState: 'done',
    suggestions: [{ type: 'navigate', label: '查看习惯', title: habit.name, to: `/habit/${habit.id}` }] };
};

// 复盘调整卡：保存复盘 + 下周调整（加块/排程/习惯强度/建习惯）事务落库
const applyReviewAdjustmentAction = async (userId, payload = {}) => {
  const norm = normalizeReviewAdjustment(payload);
  if (!norm) throw err('没有可应用的复盘调整。');
  const undoOps = [];
  const result = await sequelize.transaction(async (transaction) => {
    let entry = null;
    const { review, adjustments } = norm;
    if (review.completed || review.blocked || review.nextStep || review.mood) {
      const [row, created] = await ReviewEntry.findOrCreate({
        where: { user_id: userId, review_date: toDayKey(), type: review.type },
        defaults: { user_id: userId, review_date: toDayKey(), type: review.type,
          completed: review.completed || null, blocked: review.blocked || null,
          next_step: review.nextStep || null, mood: review.mood || null }, transaction });
      if (created) {
        undoOps.push(del('ReviewEntry', row.id));
      } else {
        undoOps.push(restore('ReviewEntry', row.id, {
          completed: row.completed, blocked: row.blocked, next_step: row.next_step, mood: row.mood
        }));
        await row.update({ completed: review.completed || row.completed, blocked: review.blocked || row.blocked, next_step: review.nextStep || row.next_step, mood: review.mood || row.mood }, { transaction });
      }
      entry = row;
    }
    const applied = [];
    for (const adj of adjustments) {
      if (adj.kind === 'add_block') {
        let plan = adj.planId ? await Plan.findOne({ where: { id: adj.planId, user_id: userId }, transaction }) : null;
        const planCreated = !plan;
        if (!plan) plan = await Plan.create({ user_id: userId, title: adj.title.slice(0, 80) || '复盘调整计划', status: 'not_started', priority: 'medium', type: 'goal' }, { transaction });
        if (planCreated) undoOps.push({ op: 'delete_plan', id: plan.id });
        const maxOrder = await PlanBlock.max('order', { where: { plan_id: plan.id }, transaction }) || 0;
        const content = { text: adj.title, html: '', done: false };
        const lb = await PlanBlock.create({ plan_id: plan.id, type: 'todo', content, order: maxOrder + 1 }, { transaction });
        const page = await WorkspacePage.findOne({ where: { user_id: userId, source_plan_id: plan.id, status: 'active' }, transaction })
          || await WorkspacePage.create({ user_id: userId, title: plan.title, source_plan_id: plan.id, properties: {}, position: 1 }, { transaction });
        await WorkspaceBlock.create({ page_id: page.id, legacy_block_id: lb.id, type: 'todo', content, position: maxOrder + 1 }, { transaction });
        if (!planCreated) undoOps.push({ op: 'delete_plan_blocks', ids: [lb.id] });
        if (adj.date) {
          const sb = await ScheduleBlock.create({ user_id: userId, source_type: 'plan_block', plan_id: plan.id, plan_block_id: lb.id, title: adj.title, scheduled_date: adj.date, start_time: adj.startTime, duration_minutes: adj.durationMinutes, status: 'scheduled' }, { transaction });
          if (!planCreated) undoOps.push(del('ScheduleBlock', sb.id));
        }
        applied.push({ kind: adj.kind, planId: plan.id, planBlockId: lb.id });
      } else if (adj.kind === 'schedule_block' && adj.planBlockId) {
        const block = await findUserPlanBlock(adj.planBlockId, userId, transaction);
        if (!block) continue;
        const s = await ScheduleBlock.create({ user_id: userId, source_type: 'plan_block', plan_id: block.plan_id, plan_block_id: block.id, title: adj.title || getBlockTitle(block), scheduled_date: adj.date || addDaysKey(toDayKey(), 1), start_time: adj.startTime, duration_minutes: adj.durationMinutes, status: 'scheduled' }, { transaction });
        undoOps.push(del('ScheduleBlock', s.id));
        applied.push({ kind: adj.kind, scheduleId: s.id });
      } else if (adj.kind === 'habit_intensity' && adj.habitId) {
        const habit = await Habit.findOne({ where: { id: adj.habitId, user_id: userId }, transaction });
        if (!habit) continue;
        undoOps.push(restore('Habit', habit.id, { target: habit.target, frequency: habit.frequency }));
        await habit.update({ target: adj.target || 1, frequency: adj.frequency }, { transaction });
        applied.push({ kind: adj.kind, habitId: habit.id });
      } else if (adj.kind === 'create_habit' && adj.title) {
        const habit = await Habit.create({ user_id: userId, name: adj.title, icon: 'pin', color: '#18181b', category: '复盘调整', frequency: adj.frequency, target: adj.target || 1, streak: 0 }, { transaction });
        undoOps.push(del('Habit', habit.id));
        applied.push({ kind: adj.kind, habitId: habit.id });
      }
    }
    return { entry, applied };
  });
  return { entity: { review: result.entry ? serialize(result.entry) : null, applied: result.applied },
    undo: undoOf('撤销复盘与调整', undoOps),
    message: `复盘已保存，${result.applied.length} 项调整已落库。`, actionState: 'review',
    suggestions: [{ type: 'navigate', label: '打开复盘', title: '复盘', to: '/review' }] };
};

// 批量排程 / 批量改块
const scheduleBlocksAction = async (userId, payload = {}) => {
  const items = normalizeScheduleBlocks(payload.items);
  if (!items.length) throw err('没有可排程的计划块。');
  const created = await sequelize.transaction(async (transaction) => {
    const out = [];
    for (const item of items) {
      const block = await findUserPlanBlock(item.planBlockId, userId, transaction);
      if (!block) continue;
      out.push(await ScheduleBlock.create({ user_id: userId, source_type: 'plan_block', plan_id: block.plan_id, plan_block_id: block.id,
        title: item.title || getBlockTitle(block), scheduled_date: item.date || toDayKey(),
        start_time: item.startTime, duration_minutes: item.durationMinutes, status: 'scheduled' }, { transaction }));
    }
    return out;
  });
  if (!created.length) throw err('计划块不存在或无权访问。', 404);
  return { entity: { schedules: created.map(serialize), count: created.length },
    undo: undoOf(`撤销排程 ${created.length} 个块`, created.map((s) => del('ScheduleBlock', s.id))),
    message: `已排程 ${created.length} 个计划块。`, actionState: 'done',
    suggestions: [{ type: 'navigate', label: '查看今日', title: '今日', to: '/dashboard' }] };
};

const updateBlocksAction = async (userId, payload = {}) => {
  const items = normalizeUpdateBlocks(payload.items);
  if (!items.length) throw err('没有可修改的计划块。');
  const undoOps = [];
  const updated = await sequelize.transaction(async (transaction) => {
    const out = [];
    for (const item of items) {
      const block = await findUserPlanBlock(item.planBlockId, userId, transaction);
      if (!block) continue;
      undoOps.push(restore('PlanBlock', block.id, { content: block.content }));
      const content = { ...(block.content && typeof block.content === 'object' ? block.content : {}) };
      if (item.text) { content.text = item.text; content.html = ''; }
      if (item.done !== undefined) content.done = item.done;
      block.content = content;
      await block.save({ transaction });
      await syncWorkspaceBlock(block, transaction);
      out.push(block);
    }
    return out;
  });
  if (!updated.length) throw err('计划块不存在或无权访问。', 404);
  return { entity: { blocks: updated.map(serialize), count: updated.length },
    undo: undoOf(`撤销修改 ${updated.length} 个块`, undoOps),
    message: `已更新 ${updated.length} 个计划块。`, actionState: 'done', suggestions: [] };
};

// 记录页 AI：总结插入页首 / 拆待办落库（复用 recordsController 核心，BYOK+规则兜底）
const summarizePageAction = async (userId, payload = {}) => {
  const pageId = parsePositiveId(payload.pageId || payload.page_id || payload.recordPageId);
  if (!pageId) throw err('缺少要总结的页面。');
  const page = await recordsInternals.getOwnedPage(pageId, userId);
  if (!page || page.status === 'archived') throw err('页面不存在。', 404);
  const result = await recordsInternals.summarizePage(userId, page, { text: payload.text });
  return { entity: { summary: result.summary, source: result.source, recordPageId: page.id },
    undo: result.block ? undoOf('撤销插入的摘要', [{ op: 'delete_workspace_blocks', ids: [result.block.id] }]) : null,
    message: '摘要已插入页首。', actionState: 'done',
    suggestions: [{ type: 'navigate', label: '打开记录', title: page.title, to: `/records/${page.id}` }] };
};

const splitPageTasksAction = async (userId, payload = {}) => {
  const pageId = parsePositiveId(payload.pageId || payload.page_id || payload.recordPageId);
  if (!pageId) throw err('缺少要拆任务的页面。');
  const page = await recordsInternals.getOwnedPage(pageId, userId);
  if (!page || page.status === 'archived') throw err('页面不存在。', 404);
  const result = await recordsInternals.splitPageTasks(userId, page, {
    text: payload.text, create_plan: Boolean(payload.createPlan || payload.create_plan)
  });
  return { entity: { tasks: result.tasks, source: result.source, recordPageId: result.targetPage.id, planId: result.plan?.id || null },
    undo: result.plan
      ? undoOf('撤销拆出的计划', [{ op: 'delete_plan', id: result.plan.id }])
      : undoOf(`撤销拆出的 ${result.tasks.length} 条待办`, [{ op: 'delete_workspace_blocks', ids: (result.blocks || []).map((b) => b.id) }]),
    message: `已拆出 ${result.tasks.length} 条待办并落库。`, actionState: 'done',
    suggestions: [{ type: 'navigate', label: '打开记录', title: result.targetPage.title, to: `/records/${result.targetPage.id}` }] };
};

const handlers = {
  create_habit: createHabitAction,
  create_plan: createPlanAction,
  fill_plan_outline: fillPlanOutlineAction,
  create_capture: createCaptureAction,
  save_review: saveReviewAction,
  complete_today_schedule_block: completeTodayScheduleBlockAction,
  schedule_plan_block_today: schedulePlanBlockTodayAction,
  start_focus_session: startFocusSessionAction,
  create_review_cards: createReviewCardsAction,
  classify_captures: classifyCapturesAction,
  rescue_habit: rescueHabitAction,
  apply_review_adjustment: applyReviewAdjustmentAction,
  schedule_blocks: scheduleBlocksAction,
  update_blocks: updateBlocksAction,
  summarize_page: summarizePageAction,
  split_page_tasks: splitPageTasksAction
};

// 落库事件统一记录：undo 描述符进 payload，前端凭 eventId 一键撤销。
// 事件记录失败时 undoable=false 如实返回，不假装可撤销。
const recordAssistantAction = async (userId, action, payload, result, { clientMutationId, source } = {}) => {
  const recorded = await safeRecordEvent({
    userId,
    clientMutationId,
    eventType: 'workspace.assistant.action',
    entityType: 'assistant_action',
    action,
    after: result.entity || null,
    payload: { action, payload, undo: result.undo || null },
    metadata: { source: source || 'workspace_assistant', actionState: result.actionState || 'done' }
  });
  const eventId = recorded?.event?.id || null;
  return {
    ...result,
    eventId,
    undoable: Boolean(eventId && result.undo?.ops?.length),
    undoLabel: result.undo?.label || null
  };
};

// 供聊天确认意图直执行复用（同一套落库逻辑，避免两处实现漂移）
exports.executeAssistantAction = async (userId, action, payload = {}, options = {}) => {
  if (!VALID_ACTIONS.has(action)) throw err('小安 暂不支持这个动作。', 400);
  const result = await handlers[action](userId, payload || {});
  const withEvent = await recordAssistantAction(userId, action, payload || {}, result, {
    clientMutationId: options.clientMutationId, source: options.source || 'assistant_chat'
  });
  invalidateUserCache(userId);
  return withEvent;
};

exports.runAction = async (req, res, next) => {
  try {
    const action = trimText(req.body.action, 80);
    if (!VALID_ACTIONS.has(action)) {
      return res.status(400).json({ success: false, error: '小安 暂不支持这个动作。', code: 'ASSISTANT_ACTION_UNSUPPORTED' });
    }

    const payload = req.body.payload && typeof req.body.payload === 'object' ? req.body.payload : {};
    const raw = await handlers[action](req.userId, payload);
    const result = await recordAssistantAction(req.userId, action, payload, raw, {
      clientMutationId: req.body.clientMutationId, source: req.body.source || 'workspace_assistant'
    });
    invalidateUserCache(req.userId);

    return res.json({
      success: true,
      data: {
        action,
        ...result
      },
      message: result.message,
      code: 200
    });
  } catch (error) {
    await safeRecordEvent({
      userId: req.userId,
      clientMutationId: req.body.clientMutationId
        ? `${String(req.body.clientMutationId).slice(0, 88)}_failed`
        : undefined,
      eventType: 'workspace.assistant.action',
      entityType: 'assistant_action',
      action: trimText(req.body.action, 80) || 'unknown',
      status: 'failed',
      payload: {
        action: trimText(req.body.action, 80) || '',
        payload: req.body.payload && typeof req.body.payload === 'object' ? req.body.payload : {},
        error: error.message || '小安 动作执行失败。'
      },
      metadata: { source: 'workspace_assistant', actionState: 'failed' }
    });
    if (error.statusCode || error.status) {
      return res.status(error.statusCode || error.status).json({
        success: false,
        error: error.message || '小安 动作执行失败。',
        data: error.data || null,
        code: error.code || error.statusCode || error.status
      });
    }
    return next(error);
  }
};
