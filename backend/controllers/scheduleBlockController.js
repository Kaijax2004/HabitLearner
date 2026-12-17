const { Op } = require('sequelize');
const { ScheduleBlock, Plan, PlanBlock, WorkspaceBlock, WorkspacePage } = require('../models');
const { recordWorkspaceEvent, serialize } = require('../utils/workspaceOps');
const { invalidateUserCache } = require('../utils/cache');
const { validateScheduleRange } = require('../utils/scheduleTime');
const { isValidDayKey, diffDays } = require('../utils/time');

const DAY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const VALID_SOURCE_TYPES = ['plan_block', 'quick_capture', 'manual'];
const VALID_STATUSES = ['scheduled', 'in_progress', 'completed', 'skipped'];

const toDayKey = (value = new Date()) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return DAY_FORMATTER.format(new Date());
  return DAY_FORMATTER.format(date);
};

const safeRecordEvent = async (payload) => {
  try {
    await recordWorkspaceEvent(payload);
  } catch (_error) {
    // Event logging should never break schedule writes.
  }
};

const getBlockTitle = (block) => {
  const content = block?.content || {};
  if (typeof content === 'string') return content.trim().slice(0, 160);

  const candidates = [
    content.title,
    content.text,
    content.value,
    content.caption,
    Array.isArray(content.items) ? content.items.map((item) => item?.text || item).join('、') : ''
  ];

  return candidates
    .map((item) => String(item || '').trim())
    .find(Boolean)
    ?.slice(0, 160) || '未命名计划块';
};

const clampDuration = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 60;
  return Math.min(Math.max(Math.round(parsed), 5), 480);
};

const validateTime = (value) => {
  const text = String(value || '').trim();
  if (!text) return null;
  return /^\d{2}:\d{2}$/.test(text) ? text : null;
};

const timeToMinutes = (value) => {
  const time = validateTime(value);
  if (!time) return null;
  const [hours, minutes] = time.split(':').map(Number);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
};

const getScheduleRange = (block) => {
  const start = timeToMinutes(block.start_time);
  if (start === null) return null;
  const duration = clampDuration(block.duration_minutes);
  return {
    start,
    end: start + duration
  };
};

const isActiveSchedule = (block) => !['completed', 'skipped'].includes(block.status);

const rangesOverlap = (left, right) => left && right && left.start < right.end && right.start < left.end;

const compactConflict = (block) => ({
  id: block.id,
  title: block.title,
  scheduled_date: block.scheduled_date,
  start_time: block.start_time,
  duration_minutes: block.duration_minutes,
  status: block.status
});

const attachConflicts = (block, conflicts = []) => ({
  ...serialize(block),
  conflicts: conflicts.map(compactConflict),
  conflict_count: conflicts.length
});

const parsePositiveId = (value) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

const findUserPlan = (id, userId) => {
  if (!id) return null;
  return Plan.findOne({ where: { id, user_id: userId } });
};

const findUserBlock = async (blockId, userId) => {
  if (!blockId) return null;
  return PlanBlock.findOne({
    where: { id: blockId },
    include: [{ model: Plan, as: 'plan', where: { user_id: userId } }]
  });
};

// The plan editor edits WorkspaceBlocks and mirrors each one to a PlanBlock
// via legacy_block_id. Manual scheduling used to send the WorkspaceBlock id
// as plan_block_id, so the PlanBlock lookup failed with 计划块不存在
// (Mentor-X sends true PlanBlock ids and worked). Resolve either id space.
const resolveEditorBlock = async (workspaceBlockId, userId) => {
  if (!workspaceBlockId) return null;
  const editorBlock = await WorkspaceBlock.findOne({
    where: { id: workspaceBlockId },
    include: [{
      model: WorkspacePage,
      as: 'page',
      where: { user_id: userId },
      attributes: ['id', 'user_id', 'source_plan_id']
    }]
  });
  if (!editorBlock?.page?.source_plan_id) return null;
  if (editorBlock.legacy_block_id) {
    const legacy = await findUserBlock(editorBlock.legacy_block_id, userId);
    if (legacy) return legacy;
  }
  const legacy = await PlanBlock.create({
    plan_id: editorBlock.page.source_plan_id,
    type: editorBlock.type || 'text',
    content: editorBlock.content || {},
    order: editorBlock.position || 1
  });
  editorBlock.legacy_block_id = legacy.id;
  await editorBlock.save();
  return legacy;
};

const findScheduleConflicts = async ({ userId, scheduledDate, startTime, durationMinutes, excludeId = null }) => {
  const probe = {
    scheduled_date: scheduledDate,
    start_time: startTime,
    duration_minutes: durationMinutes,
    status: 'scheduled'
  };
  const range = getScheduleRange(probe);
  if (!scheduledDate || !range) return [];

  const where = {
    user_id: userId,
    scheduled_date: scheduledDate,
    status: { [Op.notIn]: ['completed', 'skipped'] },
    start_time: { [Op.ne]: null }
  };
  if (excludeId) where.id = { [Op.ne]: excludeId };

  const candidates = await ScheduleBlock.findAll({ where });
  return candidates.filter((item) => rangesOverlap(range, getScheduleRange(item)));
};

const attachConflictsToList = async (blocks, userId) => {
  const dates = [...new Set(blocks.map((item) => item.scheduled_date).filter(Boolean))];
  if (!dates.length) return blocks.map((block) => attachConflicts(block));

  const activeBlocks = await ScheduleBlock.findAll({
    where: {
      user_id: userId,
      scheduled_date: { [Op.in]: dates },
      status: { [Op.notIn]: ['completed', 'skipped'] },
      start_time: { [Op.ne]: null }
    }
  });

  return blocks.map((block) => {
    if (!isActiveSchedule(block)) return attachConflicts(block);
    const range = getScheduleRange(block);
    const conflicts = activeBlocks.filter((item) => (
      Number(item.id) !== Number(block.id)
      && item.scheduled_date === block.scheduled_date
      && rangesOverlap(range, getScheduleRange(item))
    ));
    return attachConflicts(block, conflicts);
  });
};

exports.listScheduleBlocks = async (req, res, next) => {
  try {
    const where = { user_id: req.userId };
    const planId = parsePositiveId(req.query.planId || req.query.plan_id);

    if (req.query.date) {
      if (!isValidDayKey(req.query.date)) {
        return res.status(400).json({ success: false, error: 'date 必须是 YYYY-MM-DD 日期', code: 400 });
      }
      where.scheduled_date = req.query.date;
    }
    if (req.query.startDate && req.query.endDate) {
      if (!isValidDayKey(req.query.startDate) || !isValidDayKey(req.query.endDate) || req.query.endDate < req.query.startDate) {
        return res.status(400).json({ success: false, error: 'startDate/endDate 必须是 YYYY-MM-DD 且 endDate 不早于 startDate', code: 400 });
      }
      if (diffDays(req.query.startDate, req.query.endDate) + 1 > 366) {
        return res.status(400).json({ success: false, error: '查询区间不能超过 366 天', code: 400 });
      }
      where.scheduled_date = { [Op.between]: [req.query.startDate, req.query.endDate] };
    }
    if (planId) where.plan_id = planId;
    if (VALID_STATUSES.includes(req.query.status)) where.status = req.query.status;

    const blocks = await ScheduleBlock.findAll({
      where,
      include: [
        { model: Plan, as: 'plan', attributes: ['id', 'title', 'status', 'priority', 'type', 'custom_type_name'] },
        { model: PlanBlock, as: 'planBlock', attributes: ['id', 'type', 'content'] }
      ],
      order: [['scheduled_date', 'ASC'], ['start_time', 'ASC'], ['createdAt', 'ASC']],
      limit: Math.min(Math.max(Number(req.query.limit) || 100, 1), 200)
    });

    const enrichedBlocks = await attachConflictsToList(blocks, req.userId);
    res.json({ success: true, data: enrichedBlocks, message: '获取成功', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.createScheduleBlock = async (req, res, next) => {
  try {
    const sourceType = VALID_SOURCE_TYPES.includes(req.body.source_type) ? req.body.source_type : 'manual';
    const rangeCheck = validateScheduleRange({
      scheduledDate: req.body.scheduled_date || req.body.date || toDayKey(),
      startTime: req.body.start_time ?? req.body.startTime ?? null,
      endTime: req.body.end_time ?? req.body.endTime,
      durationMinutes: req.body.duration_minutes ?? req.body.durationMinutes
    });
    if (rangeCheck.error) {
      return res.status(400).json({ success: false, error: rangeCheck.error, code: 400 });
    }
    const scheduledDate = rangeCheck.scheduled_date;
    const startTime = rangeCheck.start_time;
    const durationMinutes = rangeCheck.duration_minutes;
    let planId = req.body.plan_id || req.body.planId || null;
    let planBlockId = req.body.plan_block_id || req.body.planBlockId || null;
    const workspaceBlockId = req.body.workspace_block_id || req.body.workspaceBlockId || null;
    let title = String(req.body.title || '').trim();

    if (planId) {
      const plan = await findUserPlan(planId, req.userId);
      if (!plan) return res.status(404).json({ success: false, error: '计划不存在', code: 404 });
      planId = plan.id;
      if (!title) title = plan.title;
    }

    if (workspaceBlockId || planBlockId) {
      let block = workspaceBlockId ? await resolveEditorBlock(workspaceBlockId, req.userId) : null;
      if (!block && planBlockId) block = await findUserBlock(planBlockId, req.userId);
      // Legacy clients sent the WorkspaceBlock id as plan_block_id.
      if (!block && planBlockId) block = await resolveEditorBlock(planBlockId, req.userId);
      if (!block) return res.status(404).json({ success: false, error: '计划块不存在', code: 404 });
      planBlockId = block.id;
      planId = block.plan_id;
      if (!title) title = getBlockTitle(block);
    }

    title = title.slice(0, 255);
    if (!title) {
      return res.status(400).json({ success: false, error: '日程标题不能为空', code: 400 });
    }

    const block = await ScheduleBlock.create({
      user_id: req.userId,
      source_type: sourceType,
      plan_id: planId,
      plan_block_id: planBlockId,
      title,
      scheduled_date: scheduledDate,
      start_time: startTime,
      duration_minutes: durationMinutes,
      status: VALID_STATUSES.includes(req.body.status) ? req.body.status : 'scheduled'
    });

    const conflicts = await findScheduleConflicts({
      userId: req.userId,
      scheduledDate: block.scheduled_date,
      startTime: block.start_time,
      durationMinutes: block.duration_minutes,
      excludeId: block.id
    });

    await safeRecordEvent({
      userId: req.userId,
      clientMutationId: req.body.clientMutationId,
      eventType: 'workspace.schedule_block.create',
      entityType: 'schedule_block',
      entityId: block.id,
      action: 'create',
      riskLevel: conflicts.length ? 'medium' : 'low',
      after: serialize(block),
      payload: req.body,
      metadata: {
        source: 'legacy_schedule_api',
        conflictCount: conflicts.length
      }
    });

    invalidateUserCache(req.userId);

    res.status(201).json({
      success: true,
      data: attachConflicts(block, conflicts),
      message: conflicts.length ? '已安排到日程，但存在时间重叠' : '已安排到日程',
      code: 201
    });
  } catch (error) {
    next(error);
  }
};

exports.updateScheduleBlock = async (req, res, next) => {
  try {
    const block = await ScheduleBlock.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!block) {
      return res.status(404).json({ success: false, error: '日程块不存在', code: 404 });
    }

    const before = serialize(block);

    if (req.body.title !== undefined) {
      const title = String(req.body.title || '').trim();
      if (!title) return res.status(400).json({ success: false, error: '日程标题不能为空', code: 400 });
      block.title = title.slice(0, 255);
    }
    const rangeCheck = validateScheduleRange({
      scheduledDate: req.body.scheduled_date ?? req.body.date,
      startTime: req.body.start_time ?? req.body.startTime,
      endTime: req.body.end_time ?? req.body.endTime,
      durationMinutes: req.body.duration_minutes ?? req.body.durationMinutes,
      fallback: {
        scheduled_date: String(block.scheduled_date).slice(0, 10),
        start_time: block.start_time,
        duration_minutes: block.duration_minutes
      }
    });
    if (rangeCheck.error) {
      return res.status(400).json({ success: false, error: rangeCheck.error, code: 400 });
    }
    block.scheduled_date = rangeCheck.scheduled_date;
    block.start_time = rangeCheck.start_time;
    block.duration_minutes = rangeCheck.duration_minutes;
    if (VALID_STATUSES.includes(req.body.status)) {
      block.status = req.body.status;
    }

    await block.save();
    invalidateUserCache(req.userId);
    const conflicts = await findScheduleConflicts({
      userId: req.userId,
      scheduledDate: block.scheduled_date,
      startTime: block.start_time,
      durationMinutes: block.duration_minutes,
      excludeId: block.id
    });
    const bodyKeys = Object.keys(req.body || {}).filter((key) => key !== 'clientMutationId');
    const action = req.body.status && bodyKeys.length === 1
      ? `status_${req.body.status}`
      : 'update';

    await safeRecordEvent({
      userId: req.userId,
      clientMutationId: req.body.clientMutationId,
      eventType: 'workspace.schedule_block.update',
      entityType: 'schedule_block',
      entityId: block.id,
      action,
      riskLevel: conflicts.length || before.scheduled_date !== block.scheduled_date ? 'medium' : 'low',
      before,
      after: serialize(block),
      payload: req.body,
      metadata: {
        source: 'legacy_schedule_api',
        conflictCount: conflicts.length
      }
    });

    invalidateUserCache(req.userId);

    res.json({
      success: true,
      data: attachConflicts(block, conflicts),
      message: conflicts.length ? '日程已更新，但存在时间重叠' : '日程已更新',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};


exports.deleteScheduleBlock = async (req, res, next) => {
  try {
    const block = await ScheduleBlock.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!block) {
      return res.status(404).json({ success: false, error: '日程块不存在', code: 404 });
    }
    const before = serialize(block);
    await block.destroy();
    invalidateUserCache(req.userId);
    await safeRecordEvent({
      userId: req.userId,
      clientMutationId: req.body?.clientMutationId,
      eventType: 'workspace.schedule_block.delete',
      entityType: 'schedule_block',
      entityId: before.id,
      action: 'delete',
      riskLevel: 'medium',
      before,
      after: null,
      payload: {},
      metadata: { source: 'legacy_schedule_api' }
    });
    invalidateUserCache(req.userId);
    res.json({ success: true, data: { id: before.id }, message: '日程已删除', code: 200 });
  } catch (error) {
    next(error);
  }
};
