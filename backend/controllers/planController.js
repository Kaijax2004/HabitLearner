const {
  sequelize,
  Plan,
  PlanBlock,
  PlanAiImageTask,
  PlanAiVideoTask,
  ScheduleBlock,
  WorkspacePage,
  WorkspaceBlock
} = require('../models');
const moment = require('moment');
const { invalidateUserCache } = require('../utils/cache');
const { parseSaveBaseline, isStaleUpdatedAt, sendConflict } = require('../utils/saveConflict');

const VALID_PLAN_STATUSES = ['not_started', 'in_progress', 'completed', 'archived'];
const VALID_PLAN_PRIORITIES = ['low', 'medium', 'high'];
const VALID_PLAN_TYPES = ['project', 'task', 'goal', 'custom'];
const VALID_BLOCK_TYPES = [
  'text', 'heading', 'todo', 'page', 'toggle', 'collapse', 'divider', 'link_page',
  'video', 'image', 'audio', 'code', 'file', 'bookmark', 'quote', 'callout',
  'table', 'list', 'database', 'toc', 'button', 'breadcrumb', 'equation', 'formula',
  'template_button', 'synced_block', 'embed', 'columns'
];

const normalizePlanStatus = (status) => {
  if (!status) return status;
  return status === 'done' ? 'completed' : status;
};

const normalizePlanType = (type) => {
  if (!type) return type;
  return type === 'note' ? 'goal' : type;
};

const normalizeCustomTypeName = (value) => String(value || '').trim();

const isValidDueDate = (value) => {
  if (value === null || value === undefined || value === '') return true;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value).trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

const resolvePlanTypeFields = (rawType, rawCustomTypeName) => {
  const normalizedType = normalizePlanType(String(rawType || '').trim());
  const customName = normalizeCustomTypeName(rawCustomTypeName);

  if (VALID_PLAN_TYPES.includes(normalizedType)) {
    return {
      type: normalizedType,
      custom_type_name: normalizedType === 'custom' ? customName : null
    };
  }

  if (normalizedType) {
    return {
      type: 'custom',
      custom_type_name: normalizeCustomTypeName(customName || normalizedType).slice(0, 50)
    };
  }

  return { type: 'project', custom_type_name: null };
};

const isPlanTypeSchemaError = (error) => {
  const message = String(error?.message || error?.parent?.sqlMessage || error?.original?.sqlMessage || '');
  return /Data truncated for column 'type'|incorrect.*type/i.test(message);
};

const savePlanWithTypeFallback = async (plan) => {
  try {
    await plan.save();
  } catch (error) {
    if (!isPlanTypeSchemaError(error) || plan.type !== 'custom') {
      throw error;
    }

    // Some production databases may still have an old ENUM without "custom".
    // Keep the user-facing label, but save a schema-safe core type.
    plan.type = 'project';
    await plan.save();
  }
};

const findUserPlan = (id, userId) => Plan.findOne({ where: { id, user_id: userId } });

const syncWorkspaceBlock = async (legacyBlock) => {
  if (!legacyBlock) return;
  const editorBlock = await WorkspaceBlock.findOne({
    where: { legacy_block_id: legacyBlock.id }
  });
  if (!editorBlock) return;
  editorBlock.type = legacyBlock.type;
  editorBlock.content = legacyBlock.content;
  editorBlock.position = legacyBlock.order;
  editorBlock.version += 1;
  await editorBlock.save();
};

exports.getPlans = async (req, res, next) => {
  try {
    const plans = await Plan.findAll({
      where: { user_id: req.userId },
      order: [['createdAt', 'DESC']]
    });

    res.json({ success: true, data: plans, message: 'ok' });
  } catch (error) {
    next(error);
  }
};

exports.getPlan = async (req, res, next) => {
  try {
    const plan = await findUserPlan(req.params.id, req.userId);
    if (!plan) {
      return res.status(404).json({ success: false, error: '计划不存在', code: 404 });
    }

    res.json({ success: true, data: plan });
  } catch (error) {
    next(error);
  }
};

exports.createPlan = async (req, res, next) => {
  try {
    const title = String(req.body.title || '').trim();
    const status = normalizePlanStatus(req.body.status) || 'not_started';
    const priority = req.body.priority || 'medium';
    const planType = resolvePlanTypeFields(req.body.type || 'project', req.body.custom_type_name);
    const type = planType.type;
    const due_date = req.body.due_date || null;
    const custom_type_name = planType.custom_type_name;

    if (!title) {
      return res.status(400).json({ success: false, error: '计划标题不能为空', code: 400 });
    }

    if (!isValidDueDate(due_date)) {
      return res.status(400).json({ success: false, error: '截止日期无效，请选择有效的截止日期', code: 400 });
    }

    if (!VALID_PLAN_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, error: '计划状态不合法', code: 400 });
    }

    if (!VALID_PLAN_PRIORITIES.includes(priority)) {
      return res.status(400).json({ success: false, error: '计划优先级不合法', code: 400 });
    }

    if (type === 'custom' && !custom_type_name) {
      return res.status(400).json({ success: false, error: '自定义类型名称不能为空', code: 400 });
    }

    if (custom_type_name && custom_type_name.length > 50) {
      return res.status(400).json({ success: false, error: '自定义类型名称不能超过 50 个字符', code: 400 });
    }

    const result = await sequelize.transaction(async (transaction) => {
      const plan = await Plan.create({
        user_id: req.userId,
        title,
        status,
        due_date,
        priority,
        type,
        custom_type_name
      }, { transaction });

      const page = await WorkspacePage.create({
        user_id: req.userId,
        title,
        source_plan_id: plan.id,
        properties: { status, priority, type, due_date },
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

    res.status(201).json({
      success: true,
      data: { ...result.plan.toJSON(), editor_page_id: result.page.id },
      message: '创建成功'
    });
  } catch (error) {
    next(error);
  }
};

exports.updatePlan = async (req, res, next) => {
  try {
    const plan = await findUserPlan(req.params.id, req.userId);
    if (!plan) {
      return res.status(404).json({ success: false, error: '计划不存在', code: 404 });
    }

    // 冲突不丢字：带 baseUpdatedAt 且服务端计划已更新 → 409 + 对方版计划；
    // 不带基线（旧客户端）/ force（保留我的）不检查，提交值与服务端
    // 一致（无实际变更）不误报。
    const baseline = parseSaveBaseline(req.body);
    if (!baseline.force && baseline.baseUpdatedAt !== undefined
      && isStaleUpdatedAt(baseline.baseUpdatedAt, plan.updatedAt)) {
      const identical = (req.body.title === undefined
          || String(req.body.title || '').trim() === plan.title)
        && (req.body.status === undefined
          || normalizePlanStatus(req.body.status) === plan.status)
        && (req.body.priority === undefined || req.body.priority === plan.priority)
        && (req.body.due_date === undefined
          || String(req.body.due_date || '') === String(plan.due_date || '').slice(0, 10));
      if (!identical) {
        return sendConflict(res, {
          code: 'PLAN_CONFLICT',
          message: '计划信息已被其他设备修改，请选择保留哪一版',
          server: typeof plan.toJSON === 'function' ? plan.toJSON() : plan,
          baseUpdatedAt: baseline.baseUpdatedAt
        });
      }
    }

    if (req.body.title !== undefined) {
      const title = String(req.body.title || '').trim();
      if (!title) {
        return res.status(400).json({ success: false, error: '计划标题不能为空', code: 400 });
      }
      plan.title = title;
    }

    if (req.body.status !== undefined) {
      const status = normalizePlanStatus(req.body.status);
      if (!VALID_PLAN_STATUSES.includes(status)) {
        return res.status(400).json({ success: false, error: '计划状态不合法', code: 400 });
      }
      plan.status = status;
    }

    if (req.body.due_date !== undefined) {
      if (!isValidDueDate(req.body.due_date)) {
        return res.status(400).json({ success: false, error: '截止日期无效，请选择有效的截止日期', code: 400 });
      }
      plan.due_date = req.body.due_date || null;
    }

    if (req.body.priority !== undefined) {
      if (!VALID_PLAN_PRIORITIES.includes(req.body.priority)) {
        return res.status(400).json({ success: false, error: '计划优先级不合法', code: 400 });
      }
      plan.priority = req.body.priority;
    }

    if (req.body.type !== undefined) {
      const planType = resolvePlanTypeFields(req.body.type, req.body.custom_type_name);
      plan.type = planType.type;
      plan.custom_type_name = planType.custom_type_name;
    }

    if (req.body.custom_type_name !== undefined || plan.type === 'custom') {
      const custom_type_name = plan.type === 'custom'
        ? normalizeCustomTypeName(req.body.custom_type_name !== undefined ? req.body.custom_type_name : plan.custom_type_name)
        : null;

      if (plan.type === 'custom' && !custom_type_name) {
        return res.status(400).json({ success: false, error: '自定义类型名称不能为空', code: 400 });
      }

      if (custom_type_name && custom_type_name.length > 50) {
        return res.status(400).json({ success: false, error: '自定义类型名称不能超过 50 个字符', code: 400 });
      }

      plan.custom_type_name = custom_type_name;
    }

    if (req.body.archived_at !== undefined) plan.archived_at = req.body.archived_at;
    if (req.body.archive_category !== undefined) plan.archive_category = req.body.archive_category;
    await savePlanWithTypeFallback(plan);

    const editorPage = await WorkspacePage.findOne({
      where: { user_id: req.userId, source_plan_id: plan.id }
    });
    if (editorPage) {
      editorPage.title = plan.title;
      editorPage.properties = {
        ...(editorPage.properties || {}),
        status: plan.status,
        priority: plan.priority,
        type: plan.type,
        due_date: plan.due_date
      };
      if (plan.status === 'archived') editorPage.status = 'archived';
      await editorPage.save();
    }
    invalidateUserCache(req.userId);

    res.json({ success: true, data: plan, message: '更新成功' });
  } catch (error) {
    next(error);
  }
};

exports.deletePlan = async (req, res, next) => {
  try {
    const plan = await findUserPlan(req.params.id, req.userId);
    if (!plan) {
      return res.status(404).json({ success: false, error: '计划不存在', code: 404 });
    }

    await PlanBlock.destroy({ where: { plan_id: req.params.id } });
    await ScheduleBlock.destroy({ where: { plan_id: req.params.id, user_id: req.userId } });
    await PlanAiImageTask.destroy({ where: { plan_id: req.params.id, user_id: req.userId } });
    await PlanAiVideoTask.destroy({ where: { plan_id: req.params.id, user_id: req.userId } });
    await WorkspacePage.update(
      { status: 'archived' },
      { where: { user_id: req.userId, source_plan_id: plan.id } }
    );
    await plan.destroy();
    invalidateUserCache(req.userId);

    res.json({ success: true, message: '删除成功' });
  } catch (error) {
    next(error);
  }
};

exports.archivePlan = async (req, res, next) => {
  try {
    const plan = await findUserPlan(req.params.id, req.userId);
    if (!plan) {
      return res.status(404).json({ success: false, error: '计划不存在', code: 404 });
    }

    plan.status = 'archived';
    plan.archived_at = moment().toDate();
    plan.archive_category = req.body.category || 'default';
    await plan.save();
    await WorkspacePage.update(
      { status: 'archived' },
      { where: { user_id: req.userId, source_plan_id: plan.id } }
    );

    res.json({ success: true, data: plan, message: '归档成功' });
  } catch (error) {
    next(error);
  }
};

exports.getBlocks = async (req, res, next) => {
  try {
    const plan = await findUserPlan(req.params.id, req.userId);
    if (!plan) {
      return res.status(404).json({ success: false, error: '计划不存在', code: 404 });
    }

    const blocks = await PlanBlock.findAll({
      where: { plan_id: req.params.id },
      order: [['order', 'ASC']]
    });

    res.json({ success: true, data: blocks, message: 'ok' });
  } catch (error) {
    next(error);
  }
};

exports.createBlock = async (req, res, next) => {
  try {
    const { plan_id, type, content } = req.body;
    const order = req.body.order || 1;

    if (!plan_id || !type || content === undefined || content === null) {
      return res.status(400).json({ success: false, error: 'plan_id、type、content 不能为空', code: 400 });
    }
    if (!VALID_BLOCK_TYPES.includes(type)) {
      return res.status(400).json({ success: false, error: '计划块类型不合法', code: 400 });
    }

    const plan = await findUserPlan(plan_id, req.userId);
    if (!plan) {
      return res.status(404).json({ success: false, error: '计划不存在', code: 404 });
    }

    const block = await PlanBlock.create({ plan_id, type, content, order });
    const page = await WorkspacePage.findOne({
      where: { user_id: req.userId, source_plan_id: plan_id, status: 'active' }
    });
    if (page) {
      await WorkspaceBlock.create({
        page_id: page.id,
        legacy_block_id: block.id,
        type: block.type,
        content: block.content,
        position: block.order,
        version: 1
      });
    }
    invalidateUserCache(req.userId);
    res.status(201).json({ success: true, data: block, message: '创建成功' });
  } catch (error) {
    next(error);
  }
};

exports.updateBlock = async (req, res, next) => {
  try {
    const block = await PlanBlock.findByPk(req.params.id, {
      include: [{ model: Plan, as: 'plan', where: { user_id: req.userId } }]
    });

    if (!block) {
      return res.status(404).json({ success: false, error: '块不存在', code: 404 });
    }

    if (req.body.type !== undefined) {
      if (!VALID_BLOCK_TYPES.includes(req.body.type)) {
        return res.status(400).json({ success: false, error: '计划块类型不合法', code: 400 });
      }
      block.type = req.body.type;
    }
    if (req.body.content !== undefined) block.content = req.body.content;
    if (req.body.order !== undefined) block.order = req.body.order;
    await block.save();
    await syncWorkspaceBlock(block);
    invalidateUserCache(req.userId);
    res.json({ success: true, data: block, message: '更新成功' });
  } catch (error) {
    next(error);
  }
};

exports.deleteBlock = async (req, res, next) => {
  try {
    const block = await PlanBlock.findByPk(req.params.id, {
      include: [{ model: Plan, as: 'plan', where: { user_id: req.userId } }]
    });

    if (!block) {
      return res.status(404).json({ success: false, error: '块不存在', code: 404 });
    }

    const editorBlock = await WorkspaceBlock.findOne({ where: { legacy_block_id: block.id } });
    await block.destroy();
    if (editorBlock) await editorBlock.destroy();
    invalidateUserCache(req.userId);
    res.json({ success: true, message: '删除成功' });
  } catch (error) {
    next(error);
  }
};

exports.reorderBlocks = async (req, res, next) => {
  try {
    const { orders } = req.body;
    if (!orders || typeof orders !== 'object') {
      return res.status(400).json({ success: false, error: 'orders 必须是对象', code: 400 });
    }

    const plan = await findUserPlan(req.params.id, req.userId);
    if (!plan) {
      return res.status(404).json({ success: false, error: '计划不存在', code: 404 });
    }
    await Promise.all(Object.entries(orders).map(async ([blockId, order]) => {
      await PlanBlock.update(
        { order },
        { where: { id: blockId, plan_id: req.params.id } }
      );
      await WorkspaceBlock.update(
        { position: order, version: WorkspaceBlock.sequelize.literal('version + 1') },
        { where: { legacy_block_id: blockId } }
      );
    }));
    invalidateUserCache(req.userId);

    res.json({ success: true, message: '排序成功' });
  } catch (error) {
    next(error);
  }
};







