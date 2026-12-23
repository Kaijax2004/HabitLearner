const { Op } = require('sequelize');
const {
  sequelize,
  Habit,
  Plan,
  PlanBlock,
  PomodoroSession,
  QuickCapture,
  ReviewCard,
  ReviewEntry,
  ScheduleBlock,
  WorkspaceBlock,
  WorkspacePage,
  WorkspaceEvent,
  WorkspaceMemory,
  WorkspaceDecision
} = require('../models');
const { invalidateUserCache } = require('../utils/cache');
const {
  ensureWorkspaceState,
  getWorkspaceStateSnapshot,
  recordWorkspaceEvent,
  serialize
} = require('../utils/workspaceOps');

const VALID_MEMORY_TYPES = ['preference', 'pattern', 'risk', 'assistant_style', 'custom'];
const VALID_DECISION_STATUSES = ['active', 'reviewing', 'resolved', 'archived'];
const SAFE_ROLLBACK_ENTITIES = new Set(['quick_capture', 'review_entry', 'schedule_block']);

const { validateScheduleRange } = require('../utils/scheduleTime');

const responseError = (res, error) => res.status(error.statusCode || 500).json({
  success: false,
  error: error.message || '工作台操作失败',
  code: error.statusCode || 500,
  ...(error.code ? { errorCode: error.code } : {}),
  ...(error.currentVersion ? { currentVersion: error.currentVersion } : {})
});

const parseIds = (value) => (
  Array.isArray(value)
    ? value.map(Number).filter((id) => Number.isInteger(id) && id > 0)
    : []
);

const rollbackPatch = (snapshot = {}) => {
  const {
    id,
    user_id,
    createdAt,
    updatedAt,
    ...patch
  } = snapshot || {};
  return patch;
};

const listState = async (req, res, next) => {
  try {
    const state = await getWorkspaceStateSnapshot(req.userId);
    res.json({ success: true, data: state, message: '获取成功', code: 200 });
  } catch (error) {
    next(error);
  }
};

const listEvents = async (req, res, next) => {
  try {
    const where = { user_id: req.userId };
    if (req.query.entityType) where.entity_type = req.query.entityType;
    if (req.query.status) where.status = req.query.status;

    const events = await WorkspaceEvent.findAll({
      where,
      order: [['version', 'DESC']],
      limit: Math.min(Math.max(Number(req.query.limit) || 50, 1), 100)
    });

    res.json({ success: true, data: events.map(serialize), message: '获取成功', code: 200 });
  } catch (error) {
    next(error);
  }
};

const applyQuickCaptureOp = async (userId, op) => {
  if (op.action !== 'create') {
    const error = new Error('统一操作入口暂只支持创建收集记录');
    error.statusCode = 400;
    throw error;
  }

  const content = String(op.payload?.content || '').trim();
  if (!content) {
    const error = new Error('收集内容不能为空');
    error.statusCode = 400;
    throw error;
  }

  return QuickCapture.create({
    user_id: userId,
    type: ['idea', 'task', 'learning', 'plan', 'habit'].includes(op.payload?.type) ? op.payload.type : 'idea',
    content,
    metadata: op.payload?.metadata && typeof op.payload.metadata === 'object' ? op.payload.metadata : {}
  });
};

const applyScheduleOp = async (userId, op) => {
  if (op.action !== 'update') {
    const error = new Error('统一操作入口暂只支持更新日程块');
    error.statusCode = 400;
    throw error;
  }

  const block = await ScheduleBlock.findOne({ where: { id: op.entityId, user_id: userId } });
  if (!block) {
    const error = new Error('日程块不存在');
    error.statusCode = 404;
    throw error;
  }

  const before = serialize(block);
  const payload = op.payload || {};
  if (payload.title !== undefined) block.title = String(payload.title || '').trim().slice(0, 255) || block.title;
  const rangeCheck = validateScheduleRange({
    scheduledDate: payload.scheduled_date ?? payload.date,
    startTime: payload.start_time ?? payload.startTime,
    endTime: payload.end_time ?? payload.endTime,
    durationMinutes: payload.duration_minutes ?? payload.durationMinutes,
    fallback: {
      scheduled_date: String(block.scheduled_date).slice(0, 10),
      start_time: block.start_time,
      duration_minutes: block.duration_minutes
    }
  });
  if (rangeCheck.error) {
    const error = new Error(rangeCheck.error);
    error.statusCode = 400;
    throw error;
  }
  block.scheduled_date = rangeCheck.scheduled_date;
  block.start_time = rangeCheck.start_time;
  block.duration_minutes = rangeCheck.duration_minutes;
  if (['scheduled', 'in_progress', 'completed', 'skipped'].includes(payload.status)) block.status = payload.status;
  await block.save();
  return { record: block, before };
};

const applyWorkspaceOp = async (req, res) => {
  try {
    const op = req.body || {};
    const entityType = String(op.entityType || op.entity_type || '').trim();
    const action = String(op.action || '').trim();
    const expectedVersion = op.expectedVersion ?? op.expected_version;
    const clientMutationId = op.clientMutationId || op.client_mutation_id;
    const mutationId = String(clientMutationId || '').trim();

    if (mutationId) {
      const existing = await WorkspaceEvent.findOne({
        where: {
          user_id: req.userId,
          client_mutation_id: mutationId
        }
      });
      if (existing) {
        return res.json({
          success: true,
          data: {
            event: serialize(existing),
            state: await getWorkspaceStateSnapshot(req.userId),
            duplicate: true
          },
          message: '操作已处理',
          code: 200
        });
      }
    }

    const state = await ensureWorkspaceState(req.userId);
    if (
      expectedVersion !== undefined &&
      expectedVersion !== null &&
      Number(expectedVersion) !== Number(state.version)
    ) {
      return res.status(409).json({
        success: false,
        error: '工作台状态已更新，请刷新后重试。',
        code: 409,
        errorCode: 'workspace_version_conflict',
        currentVersion: state.version
      });
    }

    let before = null;
    let record = null;

    if (entityType === 'quick_capture') {
      record = await applyQuickCaptureOp(req.userId, { action, payload: op.payload || {} });
    } else if (entityType === 'schedule_block') {
      const result = await applyScheduleOp(req.userId, {
        action,
        entityId: Number(op.entityId || op.entity_id),
        payload: op.payload || {}
      });
      record = result.record;
      before = result.before;
    } else {
      return res.status(400).json({ success: false, error: '不支持的工作台操作类型', code: 400 });
    }

    const eventResult = await recordWorkspaceEvent({
      userId: req.userId,
      clientMutationId,
      expectedVersion,
      eventType: `workspace.${entityType}.${action}`,
      entityType,
      entityId: record.id,
      action,
      riskLevel: op.riskLevel || op.risk_level || 'low',
      before,
      after: serialize(record),
      payload: op.payload || {},
      metadata: { source: 'workspace_ops' }
    });

    res.status(action === 'create' ? 201 : 200).json({
      success: true,
      data: {
        record: serialize(record),
        event: serialize(eventResult.event),
        state: serialize(eventResult.state),
        duplicate: eventResult.duplicate
      },
      message: eventResult.duplicate ? '操作已处理' : '操作已完成',
      code: action === 'create' ? 201 : 200
    });
  } catch (error) {
    responseError(res, error);
  }
};

/* ---------- AI 落库一键撤销：执行 handler 存入事件 payload.undo 的反转描述 ----------
   ops 由服务端 handler 生成（非客户端传入）；执行时仍逐条校验归属与字段白名单，
   全部 op 同一事务，任一失败整体回滚，事件保持 applied 可重试。 */
const UNDO_USER_MODELS = { Habit, QuickCapture, ReviewCard, ReviewEntry, ScheduleBlock, PomodoroSession };
const UNDO_RESTORE_FIELDS = {
  Habit: ['name', 'description', 'target', 'frequency', 'reminderEnabled', 'reminderTime', 'reminderTimes'],
  QuickCapture: ['status', 'linked_type', 'linked_id', 'metadata'],
  ReviewEntry: ['completed', 'blocked', 'next_step', 'mood', 'summary_snapshot'],
  ScheduleBlock: ['status', 'scheduled_date', 'title', 'start_time', 'duration_minutes'],
  PomodoroSession: ['status'],
  PlanBlock: ['content']
};

const applyUndoOps = async (userId, ops, transaction) => {
  let applied = 0;
  for (const op of ops.slice(0, 200)) {
    const id = Number(op?.id);
    if (op?.op === 'delete' && UNDO_USER_MODELS[op.model] && id > 0) {
      applied += await UNDO_USER_MODELS[op.model].destroy(
        { where: { id, user_id: userId }, transaction });
    } else if (op?.op === 'restore' && UNDO_RESTORE_FIELDS[op.model] && id > 0) {
      const fields = {};
      for (const key of UNDO_RESTORE_FIELDS[op.model]) {
        if (op.fields && key in op.fields) fields[key] = op.fields[key];
      }
      if (!Object.keys(fields).length) continue;
      if (op.model === 'PlanBlock') {
        const block = await PlanBlock.findOne({
          where: { id }, include: [{ model: Plan, as: 'plan', where: { user_id: userId } }], transaction
        });
        if (!block) continue;
        await block.update(fields, { transaction });
        const editor = await WorkspaceBlock.findOne({ where: { legacy_block_id: id }, transaction });
        if (editor) await editor.update({ content: fields.content, version: Number(editor.version || 0) + 1 }, { transaction });
        applied += 1;
      } else {
        const [count] = await UNDO_USER_MODELS[op.model].update(
          fields, { where: { id, user_id: userId }, transaction });
        applied += count;
      }
    } else if (op?.op === 'delete_plan' && id > 0) {
      const plan = await Plan.findOne({ where: { id, user_id: userId }, transaction });
      if (!plan) continue;
      const pages = await WorkspacePage.findAll(
        { where: { user_id: userId, source_plan_id: id }, attributes: ['id'], transaction });
      if (pages.length) {
        await WorkspaceBlock.destroy({ where: { page_id: pages.map((p) => p.id) }, transaction });
        await WorkspacePage.destroy({ where: { id: pages.map((p) => p.id), user_id: userId }, transaction });
      }
      await ScheduleBlock.destroy({ where: { user_id: userId, plan_id: id }, transaction });
      await PlanBlock.destroy({ where: { plan_id: id }, transaction });
      applied += await plan.destroy({ transaction }).then(() => 1);
    } else if (op?.op === 'delete_page' && id > 0) {
      const page = await WorkspacePage.findOne({ where: { id, user_id: userId }, transaction });
      if (!page) continue;
      await WorkspaceBlock.destroy({ where: { page_id: id }, transaction });
      applied += await page.destroy({ transaction }).then(() => 1);
    } else if (op?.op === 'delete_plan_blocks' && Array.isArray(op.ids)) {
      const ids = op.ids.map(Number).filter((x) => x > 0).slice(0, 100);
      if (!ids.length) continue;
      const owned = await PlanBlock.findAll({
        where: { id: ids }, attributes: ['id'],
        include: [{ model: Plan, as: 'plan', where: { user_id: userId } }], transaction
      });
      const ownedIds = owned.map((b) => b.id);
      if (!ownedIds.length) continue;
      await WorkspaceBlock.destroy({ where: { legacy_block_id: ownedIds }, transaction });
      await ScheduleBlock.destroy({ where: { user_id: userId, plan_block_id: ownedIds }, transaction });
      applied += await PlanBlock.destroy({ where: { id: ownedIds }, transaction });
    } else if (op?.op === 'delete_workspace_blocks' && Array.isArray(op.ids)) {
      const ids = op.ids.map(Number).filter((x) => x > 0).slice(0, 100);
      if (!ids.length) continue;
      const blocks = await WorkspaceBlock.findAll({ where: { id: ids }, transaction });
      const pages = await WorkspacePage.findAll({
        where: { id: [...new Set(blocks.map((b) => b.page_id))], user_id: userId },
        attributes: ['id'], transaction
      });
      const ownedPageIds = new Set(pages.map((p) => p.id));
      const owned = blocks.filter((b) => ownedPageIds.has(b.page_id));
      if (!owned.length) continue;
      const legacyIds = owned.map((b) => b.legacy_block_id).filter(Boolean);
      applied += await WorkspaceBlock.destroy({ where: { id: owned.map((b) => b.id) }, transaction });
      if (legacyIds.length) {
        const ownedLegacy = await PlanBlock.findAll({
          where: { id: legacyIds }, attributes: ['id'],
          include: [{ model: Plan, as: 'plan', where: { user_id: userId } }], transaction
        });
        if (ownedLegacy.length) {
          await PlanBlock.destroy({ where: { id: ownedLegacy.map((b) => b.id) }, transaction });
        }
      }
    }
  }
  return applied;
};

/* 内置小安回执撤销复用：按 eventId 反转 AI 落库 undo.ops；已撤销幂等返回 */
const rollbackEventById = async (userId, eventId) => {
  const event = await WorkspaceEvent.findOne({ where: { id: Number(eventId), user_id: userId } });
  if (!event) throw Object.assign(new Error('事件不存在'), { statusCode: 404 });
  if (event.status === 'rolled_back') return { event: serialize(event), applied: 0, undone: true, alreadyUndone: true };
  const undoOps = event.payload?.undo?.ops;
  if (!Array.isArray(undoOps) || !undoOps.length) {
    throw Object.assign(new Error('这次落库没有可撤销描述'), { statusCode: 400 });
  }
  const applied = await sequelize.transaction(async (transaction) => {
    const count = await applyUndoOps(userId, undoOps, transaction);
    event.status = 'rolled_back';
    await event.save({ transaction });
    return count;
  });
  const rollback = await recordWorkspaceEvent({
    userId,
    clientMutationId: `rollback_${event.id}_${Date.now()}`,
    eventType: 'workspace.assistant_action.rollback',
    entityType: 'assistant_action',
    entityId: event.entity_id,
    action: 'rollback',
    riskLevel: 'medium',
    payload: { rollbackOf: event.id, applied },
    metadata: { source: 'xiaoan_undo' }
  }).catch(() => null);
  if (rollback?.event) {
    event.rollback_event_id = rollback.event.id;
    await event.save().catch(() => {});
  }
  invalidateUserCache(userId);
  return { event: serialize(event), applied, undone: true };
};

const rollbackEvent = async (req, res, next) => {
  try {
    const event = await WorkspaceEvent.findOne({
      where: {
        id: req.params.id,
        user_id: req.userId
      }
    });

    if (!event) return res.status(404).json({ success: false, error: '事件不存在', code: 404 });
    if (event.status === 'rolled_back') return res.status(400).json({ success: false, error: '事件已经撤销', code: 400 });

    // AI 落库撤销：payload.undo.ops 事务反转（计划/习惯/收集/复习/复盘等）
    const undoOps = event.payload?.undo?.ops;
    if (Array.isArray(undoOps) && undoOps.length) {
      const applied = await sequelize.transaction(async (transaction) => {
        const count = await applyUndoOps(req.userId, undoOps, transaction);
        event.status = 'rolled_back';
        await event.save({ transaction });
        return count;
      });
      const rollback = await recordWorkspaceEvent({
        userId: req.userId,
        clientMutationId: `rollback_${event.id}_${Date.now()}`,
        eventType: 'workspace.assistant_action.rollback',
        entityType: 'assistant_action',
        entityId: event.entity_id,
        action: 'rollback',
        riskLevel: 'medium',
        payload: { rollbackOf: event.id, applied },
        metadata: { source: 'undo' }
      }).catch(() => null);
      if (rollback?.event) {
        event.rollback_event_id = rollback.event.id;
        await event.save().catch(() => {});
      }
      invalidateUserCache(req.userId);
      return res.json({
        success: true,
        data: { event: serialize(event), applied, undone: true },
        message: '已撤销这次落库',
        code: 200
      });
    }

    if (!SAFE_ROLLBACK_ENTITIES.has(event.entity_type)) {
      return res.status(400).json({ success: false, error: '该事件暂不支持回滚', code: 400 });
    }

    const before = event.before_snapshot;
    if (!before || !event.entity_id) {
      return res.status(400).json({ success: false, error: '缺少回滚快照，无法安全回滚', code: 400 });
    }

    let record = null;
    if (event.entity_type === 'quick_capture') {
      record = await QuickCapture.findOne({ where: { id: event.entity_id, user_id: req.userId } });
    } else if (event.entity_type === 'review_entry') {
      record = await ReviewEntry.findOne({ where: { id: event.entity_id, user_id: req.userId } });
    } else if (event.entity_type === 'schedule_block') {
      record = await ScheduleBlock.findOne({ where: { id: event.entity_id, user_id: req.userId } });
    }

    if (!record) return res.status(404).json({ success: false, error: '原记录不存在，无法回滚', code: 404 });

    await record.update(rollbackPatch(before));
    const rollback = await recordWorkspaceEvent({
      userId: req.userId,
      clientMutationId: `rollback_${event.id}_${Date.now()}`,
      eventType: `workspace.${event.entity_type}.rollback`,
      entityType: event.entity_type,
      entityId: event.entity_id,
      action: 'rollback',
      riskLevel: 'medium',
      before: event.after_snapshot,
      after: serialize(record),
      payload: { rollbackOf: event.id },
      metadata: { source: 'rollback' }
    });

    event.status = 'rolled_back';
    event.rollback_event_id = rollback.event.id;
    await event.save();

    res.json({
      success: true,
      data: { event: serialize(event), rollbackEvent: serialize(rollback.event), record: serialize(record) },
      message: '已回滚',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

const listMemories = async (req, res, next) => {
  try {
    const where = { user_id: req.userId };
    if (req.query.status) where.status = req.query.status;
    if (VALID_MEMORY_TYPES.includes(req.query.type)) where.type = req.query.type;
    const memories = await WorkspaceMemory.findAll({
      where,
      order: [['updatedAt', 'DESC']],
      limit: Math.min(Math.max(Number(req.query.limit) || 80, 1), 120)
    });
    res.json({ success: true, data: memories.map(serialize), message: '获取成功', code: 200 });
  } catch (error) {
    next(error);
  }
};

const createMemory = async (req, res, next) => {
  try {
    const title = String(req.body.title || '').trim().slice(0, 160);
    const content = String(req.body.content || '').trim();
    if (!title || !content) return res.status(400).json({ success: false, error: '记忆标题和内容不能为空', code: 400 });
    const memory = await WorkspaceMemory.create({
      user_id: req.userId,
      type: VALID_MEMORY_TYPES.includes(req.body.type) ? req.body.type : 'custom',
      title,
      content,
      confidence: Math.max(0, Math.min(1, Number(req.body.confidence ?? 0.6))),
      source_type: req.body.source_type || req.body.sourceType || null,
      evidence: Array.isArray(req.body.evidence) ? req.body.evidence : []
    });
    await recordWorkspaceEvent({
      userId: req.userId,
      clientMutationId: req.body.clientMutationId,
      eventType: 'workspace.memory.create',
      entityType: 'workspace_memory',
      entityId: memory.id,
      action: 'create',
      after: serialize(memory),
      payload: req.body
    });
    res.status(201).json({ success: true, data: memory, message: '记忆已保存', code: 201 });
  } catch (error) {
    next(error);
  }
};

const updateMemory = async (req, res, next) => {
  try {
    const memory = await WorkspaceMemory.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!memory) return res.status(404).json({ success: false, error: '记忆不存在', code: 404 });
    const before = serialize(memory);
    const patch = {};
    if (req.body.title !== undefined) patch.title = String(req.body.title || '').trim().slice(0, 160);
    if (req.body.content !== undefined) patch.content = String(req.body.content || '').trim();
    if (VALID_MEMORY_TYPES.includes(req.body.type)) patch.type = req.body.type;
    if (['active', 'corrected', 'archived'].includes(req.body.status)) patch.status = req.body.status;
    if (req.body.confidence !== undefined) patch.confidence = Math.max(0, Math.min(1, Number(req.body.confidence)));
    if (req.body.evidence !== undefined) patch.evidence = Array.isArray(req.body.evidence) ? req.body.evidence : [];
    await memory.update(patch);
    await recordWorkspaceEvent({
      userId: req.userId,
      clientMutationId: req.body.clientMutationId,
      eventType: 'workspace.memory.update',
      entityType: 'workspace_memory',
      entityId: memory.id,
      action: 'update',
      before,
      after: serialize(memory),
      payload: req.body
    });
    res.json({ success: true, data: memory, message: '记忆已更新', code: 200 });
  } catch (error) {
    next(error);
  }
};

const deleteMemory = async (req, res, next) => {
  try {
    const memory = await WorkspaceMemory.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!memory) return res.status(404).json({ success: false, error: '记忆不存在', code: 404 });
    const before = serialize(memory);
    await memory.update({ status: 'archived' });
    await recordWorkspaceEvent({
      userId: req.userId,
      eventType: 'workspace.memory.archive',
      entityType: 'workspace_memory',
      entityId: memory.id,
      action: 'archive',
      before,
      after: serialize(memory),
      payload: {}
    });
    res.json({ success: true, data: memory, message: '记忆已归档', code: 200 });
  } catch (error) {
    next(error);
  }
};

const listDecisions = async (req, res, next) => {
  try {
    const where = { user_id: req.userId };
    if (VALID_DECISION_STATUSES.includes(req.query.status)) where.status = req.query.status;
    const decisions = await WorkspaceDecision.findAll({
      where,
      order: [['decided_at', 'DESC'], ['updatedAt', 'DESC']],
      limit: Math.min(Math.max(Number(req.query.limit) || 80, 1), 120)
    });
    res.json({ success: true, data: decisions.map(serialize), message: '获取成功', code: 200 });
  } catch (error) {
    next(error);
  }
};

const createDecision = async (req, res, next) => {
  try {
    const title = String(req.body.title || '').trim().slice(0, 180);
    const decisionText = String(req.body.decision || '').trim();
    if (!title || !decisionText) return res.status(400).json({ success: false, error: '决策标题和内容不能为空', code: 400 });
    const decision = await WorkspaceDecision.create({
      user_id: req.userId,
      title,
      decision: decisionText,
      reason: String(req.body.reason || '').trim() || null,
      outcome: String(req.body.outcome || '').trim() || null,
      status: VALID_DECISION_STATUSES.includes(req.body.status) ? req.body.status : 'active',
      review_at: req.body.review_at || req.body.reviewAt || null,
      evidence: Array.isArray(req.body.evidence) ? req.body.evidence : []
    });
    await recordWorkspaceEvent({
      userId: req.userId,
      clientMutationId: req.body.clientMutationId,
      eventType: 'workspace.decision.create',
      entityType: 'workspace_decision',
      entityId: decision.id,
      action: 'create',
      after: serialize(decision),
      payload: req.body,
      riskLevel: 'medium'
    });
    res.status(201).json({ success: true, data: decision, message: '决策已保存', code: 201 });
  } catch (error) {
    next(error);
  }
};

const updateDecision = async (req, res, next) => {
  try {
    const decision = await WorkspaceDecision.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!decision) return res.status(404).json({ success: false, error: '决策不存在', code: 404 });
    const before = serialize(decision);
    const patch = {};
    ['title', 'decision', 'reason', 'outcome'].forEach((field) => {
      if (req.body[field] !== undefined) patch[field] = String(req.body[field] || '').trim() || null;
    });
    if (VALID_DECISION_STATUSES.includes(req.body.status)) patch.status = req.body.status;
    if (req.body.review_at !== undefined || req.body.reviewAt !== undefined) patch.review_at = req.body.review_at || req.body.reviewAt || null;
    if (req.body.evidence !== undefined) patch.evidence = Array.isArray(req.body.evidence) ? req.body.evidence : [];
    await decision.update(patch);
    await recordWorkspaceEvent({
      userId: req.userId,
      clientMutationId: req.body.clientMutationId,
      eventType: 'workspace.decision.update',
      entityType: 'workspace_decision',
      entityId: decision.id,
      action: 'update',
      before,
      after: serialize(decision),
      payload: req.body,
      riskLevel: 'medium'
    });
    res.json({ success: true, data: decision, message: '决策已更新', code: 200 });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  applyWorkspaceOp,
  createDecision,
  createMemory,
  deleteMemory,
  listDecisions,
  listEvents,
  listMemories,
  listState,
  rollbackEvent,
  rollbackEventById,
  updateDecision,
  updateMemory
};
