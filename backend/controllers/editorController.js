const { Op } = require('sequelize');
const {
  sequelize,
  Plan,
  WorkspacePage,
  WorkspaceBlock,
  WorkspaceProperty,
  WorkspaceDatabaseView,
  PlanBlock,
  ScheduleBlock
} = require('../models');
const { invalidateUserCache } = require('../utils/cache');
const { loadBootstrapSnapshot } = require('../utils/bootstrapSnapshots');

const BLOCK_TYPES = new Set([
  'text',
  'heading',
  'todo',
  'page',
  'toggle',
  'collapse',
  'divider',
  'link_page',
  'video',
  'image',
  'audio',
  'code',
  'file',
  'bookmark',
  'quote',
  'callout',
  'table',
  'list',
  'database',
  'toc',
  'button',
  'breadcrumb',
  'equation',
  'formula',
  'template_button',
  'synced_block',
  'embed',
  'columns'
]);

const VIEW_TYPES = new Set(['table', 'list', 'board']);

const serialize = (record) => (
  typeof record?.toJSON === 'function' ? record.toJSON() : record
);

const fail = (res, status, error, code = status) => (
  res.status(status).json({ success: false, error, code })
);

const pageWhere = (id, userId) => ({ id, user_id: userId });
const blockInclude = [{ model: WorkspacePage, as: 'page', attributes: ['id', 'user_id'] }];

const getOwnedPage = (id, userId) => WorkspacePage.findOne({
  where: pageWhere(id, userId)
});

const getOwnedBlock = (id, userId) => WorkspaceBlock.findOne({
  where: { id },
  include: [{
    model: WorkspacePage,
    as: 'page',
    where: { user_id: userId },
    attributes: ['id', 'user_id']
  }]
});

const getPageDocumentPayload = async (page) => {
  const [blocks, properties, databaseViews] = await Promise.all([
    WorkspaceBlock.findAll({
      where: { page_id: page.id },
      order: [['position', 'ASC'], ['id', 'ASC']]
    }),
    WorkspaceProperty.findAll({
      where: { page_id: page.id },
      order: [['position', 'ASC'], ['id', 'ASC']]
    }),
    WorkspaceDatabaseView.findAll({
      where: { page_id: page.id },
      order: [['id', 'ASC']]
    })
  ]);

  return {
    page: serialize(page),
    blocks: blocks.map(serialize),
    properties: properties.map(serialize),
    databaseViews: databaseViews.map(serialize)
  };
};

const normalizePagePayload = (body = {}) => ({
  title: String(body.title || '无标题').trim().slice(0, 255) || '无标题',
  icon: body.icon === undefined ? null : String(body.icon || '').trim().slice(0, 32) || null,
  slug: body.slug === undefined ? null : String(body.slug || '').trim().slice(0, 191) || null,
  properties: body.properties && typeof body.properties === 'object' ? body.properties : {}
});

const ensurePageForPlan = async (sourcePlanId, userId, existingPlan = null) => {
  const planId = Number(sourcePlanId);
  if (!Number.isInteger(planId) || planId <= 0) return null;

  const existing = await WorkspacePage.findOne({
    where: { user_id: userId, source_plan_id: planId, status: 'active' }
  });
  if (existing) return existing;

  const plan = existingPlan || await Plan.findOne({ where: { id: planId, user_id: userId } });
  if (!plan || plan.status === 'archived') return null;

  return sequelize.transaction(async (transaction) => {
    const maxPage = await WorkspacePage.findOne({
      where: { user_id: userId, parent_id: null },
      order: [['position', 'DESC']],
      transaction
    });
    const page = await WorkspacePage.create({
      user_id: userId,
      title: plan.title || '无标题',
      source_plan_id: plan.id,
      properties: {
        status: plan.status,
        priority: plan.priority,
        type: plan.type,
        due_date: plan.due_date
      },
      position: Number(maxPage?.position || 0) + 1
    }, { transaction });

    let legacyBlocks = await PlanBlock.findAll({
      where: { plan_id: plan.id },
      order: [['order', 'ASC'], ['id', 'ASC']],
      transaction
    });

    if (!legacyBlocks.length) {
      const block = await PlanBlock.create({
        plan_id: plan.id,
        type: 'text',
        content: { text: '', html: '' },
        order: 1
      }, { transaction });
      legacyBlocks = [block];
    }

    await WorkspaceBlock.bulkCreate(legacyBlocks.map((block, index) => ({
      page_id: page.id,
      legacy_block_id: block.id,
      type: block.type,
      content: block.content || { text: '', html: '', document: null },
      position: Number(block.order || index + 1),
      version: 1
    })), { transaction });

    return page;
  });
};

const getPlanEditorBootstrapPayload = async (plan, userId, page) => {
  const [document, treePages, scheduleBlocks] = await Promise.all([
    getPageDocumentPayload(page),
    WorkspacePage.findAll({
      where: { user_id: userId, status: 'active' },
      order: [['position', 'ASC'], ['createdAt', 'ASC']]
    }),
    ScheduleBlock.findAll({
      where: { user_id: userId, plan_id: plan.id },
      include: [
        { model: Plan, as: 'plan', attributes: ['id', 'title', 'status', 'priority', 'type', 'custom_type_name'] },
        { model: PlanBlock, as: 'planBlock', attributes: ['id', 'type', 'content'] }
      ],
      order: [['scheduled_date', 'ASC'], ['start_time', 'ASC'], ['createdAt', 'ASC']],
      limit: 200
    })
  ]);

  return {
    plan: serialize(plan),
    editorPageId: page.id,
    pageTree: buildTree(treePages),
    scheduleBlocks: scheduleBlocks.map(serialize),
    ...document
  };
};

const buildTree = (pages) => {
  const nodes = new Map();
  pages.forEach((page) => {
    nodes.set(String(page.id), { ...serialize(page), children: [] });
  });

  const roots = [];
  pages.forEach((page) => {
    const node = nodes.get(String(page.id));
    const parent = page.parent_id ? nodes.get(String(page.parent_id)) : null;
    if (parent) parent.children.push(node);
    else roots.push(node);
  });

  const sortChildren = (items) => {
    items.sort((a, b) => (a.position || 0) - (b.position || 0) || a.id - b.id);
    items.forEach((item) => sortChildren(item.children));
  };
  sortChildren(roots);
  return roots;
};

const isDescendant = async (pageId, candidateParentId, userId) => {
  let currentId = candidateParentId;
  const seen = new Set();
  while (currentId && !seen.has(String(currentId))) {
    if (String(currentId) === String(pageId)) return true;
    seen.add(String(currentId));
    const parent = await WorkspacePage.findOne({
      where: { id: currentId, user_id: userId },
      attributes: ['parent_id']
    });
    currentId = parent?.parent_id || null;
  }
  return false;
};

exports.listPages = async (req, res, next) => {
  try {
    const where = { user_id: req.userId };
    if (req.query.includeArchived !== 'true') where.status = 'active';
    if (req.query.source_plan_id) where.source_plan_id = req.query.source_plan_id;

    let pages = await WorkspacePage.findAll({
      where,
      order: [['position', 'ASC'], ['createdAt', 'ASC']]
    });

    if (!pages.length && req.query.source_plan_id && req.query.includeArchived !== 'true') {
      const page = await ensurePageForPlan(req.query.source_plan_id, req.userId);
      if (page) pages = [page];
    }

    res.json({ success: true, data: pages.map(serialize), message: '获取成功', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.getPageTree = async (req, res, next) => {
  try {
    const where = { user_id: req.userId };
    if (req.query.includeArchived !== 'true') where.status = 'active';

    const pages = await WorkspacePage.findAll({
      where,
      order: [['position', 'ASC'], ['createdAt', 'ASC']]
    });

    res.json({ success: true, data: buildTree(pages), message: '获取成功', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.getPage = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page) return fail(res, 404, '页面不存在');

    res.json({
      success: true,
      data: await getPageDocumentPayload(page),
      message: '获取成功',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

exports.getPlanDocument = async (req, res, next) => {
  try {
    const page = await ensurePageForPlan(req.params.planId, req.userId);
    if (!page) return fail(res, 404, '计划对应的编辑器页面不存在', 'EDITOR_PAGE_NOT_FOUND');

    res.json({
      success: true,
      data: await getPageDocumentPayload(page),
      message: '获取成功',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

exports.getPlanEditorBootstrap = async (req, res, next) => {
  try {
    const planId = Number(req.params.planId);
    if (!Number.isInteger(planId) || planId <= 0) {
      return fail(res, 400, '计划不存在');
    }

    const plan = await Plan.findOne({ where: { id: planId, user_id: req.userId } });
    if (!plan) return fail(res, 404, '计划不存在');
    const page = await ensurePageForPlan(planId, req.userId, plan);
    if (!page) return fail(res, 404, '计划对应的编辑器页面不存在', 'EDITOR_PAGE_NOT_FOUND');

    const shouldBypassCache = req.query.noCache === '1' || req.query.no_cache === '1' || req.query.force === '1';
    const loader = async () => getPlanEditorBootstrapPayload(plan, req.userId, page);
    const data = shouldBypassCache
      ? await loader()
      : await loadBootstrapSnapshot({
        userId: req.userId,
        scope: 'plan-editor-bootstrap',
        scopeKey: String(plan.id),
        loader
      });

    res.json({
      success: true,
      data,
      message: '获取成功',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

exports.createPage = async (req, res, next) => {
  try {
    const parentId = req.body.parent_id || null;
    if (parentId && !(await getOwnedPage(parentId, req.userId))) {
      return fail(res, 404, '父页面不存在');
    }

    const maxPage = await WorkspacePage.findOne({
      where: { user_id: req.userId, parent_id: parentId },
      order: [['position', 'DESC']]
    });
    const page = await WorkspacePage.create({
      user_id: req.userId,
      parent_id: parentId,
      position: Number(maxPage?.position || 0) + 1,
      source_plan_id: req.body.source_plan_id || null,
      ...normalizePagePayload(req.body)
    });
    invalidateUserCache(req.userId);

    const block = await WorkspaceBlock.create({
      page_id: page.id,
      type: 'text',
      content: { text: '', html: '', document: null },
      position: 1
    });

    res.status(201).json({
      success: true,
      data: { page: serialize(page), blocks: [serialize(block)] },
      message: '页面已创建',
      code: 201
    });
  } catch (error) {
    next(error);
  }
};

exports.updatePage = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page) return fail(res, 404, '页面不存在');

    if (req.body.parent_id !== undefined) {
      const nextParentId = req.body.parent_id || null;
      if (nextParentId && !(await getOwnedPage(nextParentId, req.userId))) {
        return fail(res, 404, '父页面不存在');
      }
      if (nextParentId && await isDescendant(page.id, nextParentId, req.userId)) {
        return fail(res, 400, '不能把页面移动到自己的子页面中');
      }
      page.parent_id = nextParentId;
    }

    const normalized = normalizePagePayload(req.body);
    if (req.body.title !== undefined) page.title = normalized.title;
    if (req.body.icon !== undefined) page.icon = normalized.icon;
    if (req.body.slug !== undefined) page.slug = normalized.slug;
    if (req.body.properties !== undefined) page.properties = normalized.properties;
    if (req.body.status === 'active' || req.body.status === 'archived') page.status = req.body.status;

    await page.save();
    invalidateUserCache(req.userId);
    res.json({ success: true, data: serialize(page), message: '页面已更新', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.deletePage = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page) return fail(res, 404, '页面不存在');

    await WorkspacePage.update(
      { status: 'archived' },
      { where: { user_id: req.userId, [Op.or]: [{ id: page.id }, { parent_id: page.id }] } }
    );
    invalidateUserCache(req.userId);

    res.json({ success: true, data: { id: page.id, status: 'archived' }, message: '页面已归档', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.reorderPages = async (req, res, next) => {
  try {
    const parentId = req.body.parent_id || null;
    const ids = Array.isArray(req.body.ids)
      ? req.body.ids
      : Object.keys(req.body.orders || {}).sort((a, b) => req.body.orders[a] - req.body.orders[b]);
    if (!ids.length) return fail(res, 400, 'ids 不能为空');

    const pages = await WorkspacePage.findAll({
      where: { user_id: req.userId, id: { [Op.in]: ids } },
      attributes: ['id', 'parent_id']
    });
    if (pages.length !== ids.length || pages.some((page) => String(page.parent_id || '') !== String(parentId || ''))) {
      return fail(res, 400, '页面排序范围不合法');
    }

    await Promise.all(ids.map((id, index) => WorkspacePage.update(
      { position: index + 1 },
      { where: { id, user_id: req.userId } }
    )));
    invalidateUserCache(req.userId);

    res.json({ success: true, data: { ids }, message: '页面排序成功', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.listBlocks = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page) return fail(res, 404, '页面不存在');

    const blocks = await WorkspaceBlock.findAll({
      where: { page_id: page.id },
      order: [['position', 'ASC'], ['id', 'ASC']]
    });
    res.json({ success: true, data: blocks.map(serialize), message: '获取成功', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.createBlock = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page) return fail(res, 404, '页面不存在');

    const type = String(req.body.type || 'text');
    if (!BLOCK_TYPES.has(type)) return fail(res, 400, '计划块类型不合法');

    if (req.body.parent_id) {
      const parentBlock = await WorkspaceBlock.findOne({
        where: { id: req.body.parent_id, page_id: page.id }
      });
      if (!parentBlock) return fail(res, 400, '父块不存在');
    }

    const maxBlock = await WorkspaceBlock.findOne({
      where: { page_id: page.id, parent_id: req.body.parent_id || null },
      order: [['position', 'DESC']]
    });
    let legacyBlock = null;
    if (page.source_plan_id) {
      legacyBlock = await PlanBlock.create({
        plan_id: page.source_plan_id,
        type,
        content: req.body.content && typeof req.body.content === 'object' ? req.body.content : {},
        order: Number(req.body.position) || Number(maxBlock?.position || 0) + 1
      });
    }

    const block = await WorkspaceBlock.create({
      page_id: page.id,
      legacy_block_id: legacyBlock?.id || null,
      parent_id: req.body.parent_id || null,
      type,
      content: req.body.content && typeof req.body.content === 'object' ? req.body.content : {},
      position: Number(req.body.position) || Number(maxBlock?.position || 0) + 1,
      version: 1
    });
    invalidateUserCache(req.userId);

    res.status(201).json({ success: true, data: serialize(block), message: '块已创建', code: 201 });
  } catch (error) {
    next(error);
  }
};

exports.updateBlock = async (req, res, next) => {
  try {
    const block = await getOwnedBlock(req.params.id, req.userId);
    if (!block) return fail(res, 404, '块不存在');

    if (req.body.expectedVersion !== undefined && Number(req.body.expectedVersion) !== block.version) {
      return res.status(409).json({ success: false, error: '块版本已变化，请刷新后重试', code: 'EDITOR_VERSION_CONFLICT' });
    }

    if (req.body.type !== undefined) {
      if (!BLOCK_TYPES.has(String(req.body.type))) return fail(res, 400, '计划块类型不合法');
      block.type = String(req.body.type);
    }
    if (req.body.content !== undefined) block.content = req.body.content || {};
    if (req.body.position !== undefined) block.position = Number(req.body.position) || block.position;
    if (req.body.parent_id !== undefined) {
      if (req.body.parent_id) {
        const parentBlock = await WorkspaceBlock.findOne({
          where: { id: req.body.parent_id, page_id: block.page_id }
        });
        if (!parentBlock || String(parentBlock.id) === String(block.id)) return fail(res, 400, '父块不合法');
      }
      block.parent_id = req.body.parent_id || null;
    }
    block.version += 1;
    await block.save();

    if (block.legacy_block_id) {
      const legacyBlock = await PlanBlock.findByPk(block.legacy_block_id);
      if (legacyBlock) {
        legacyBlock.type = block.type;
        legacyBlock.content = block.content;
        legacyBlock.order = block.position;
        await legacyBlock.save();
      }
    }
    invalidateUserCache(req.userId);

    res.json({ success: true, data: serialize(block), message: '块已更新', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.deleteBlock = async (req, res, next) => {
  try {
    const block = await getOwnedBlock(req.params.id, req.userId);
    if (!block) return fail(res, 404, '块不存在');

    const relatedBlocks = await WorkspaceBlock.findAll({
      where: { page_id: block.page_id, [Op.or]: [{ id: block.id }, { parent_id: block.id }] },
      attributes: ['id', 'legacy_block_id']
    });
    await WorkspaceBlock.destroy({
      where: { id: { [Op.in]: relatedBlocks.map((item) => item.id) } }
    });
    const legacyIds = relatedBlocks.map((item) => item.legacy_block_id).filter(Boolean);
    if (legacyIds.length) await PlanBlock.destroy({ where: { id: { [Op.in]: legacyIds } } });
    invalidateUserCache(req.userId);
    res.json({ success: true, message: '块已删除', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.reorderBlocks = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page) return fail(res, 404, '页面不存在');

    const ids = Array.isArray(req.body.ids)
      ? req.body.ids
      : Object.keys(req.body.orders || {}).sort((a, b) => req.body.orders[a] - req.body.orders[b]);
    if (!ids.length) return fail(res, 400, 'ids 不能为空');

    const blocks = await WorkspaceBlock.findAll({
      where: { page_id: page.id, id: { [Op.in]: ids } },
      attributes: ['id', 'legacy_block_id']
    });
    if (blocks.length !== ids.length) return fail(res, 400, '块排序范围不合法');

    await Promise.all(ids.map(async (id, index) => {
      const block = blocks.find((item) => String(item.id) === String(id));
      await WorkspaceBlock.update(
        { position: index + 1, version: WorkspaceBlock.sequelize.literal('version + 1') },
        { where: { id, page_id: page.id } }
      );
      if (block?.legacy_block_id) {
        await PlanBlock.update(
          { order: index + 1 },
          { where: { id: block.legacy_block_id } }
        );
      }
    }));
    invalidateUserCache(req.userId);

    res.json({ success: true, data: { ids }, message: '块排序成功', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.updateProperties = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page) return fail(res, 404, '页面不存在');

    const items = Array.isArray(req.body.properties)
      ? req.body.properties
      : Object.entries(req.body.properties || {}).map(([key, value], index) => ({
          key,
          type: typeof value === 'boolean' ? 'checkbox' : typeof value === 'number' ? 'number' : 'text',
          value,
          position: index
        }));

    const saved = [];
    for (const [index, item] of items.entries()) {
      const key = String(item.key || '').trim().slice(0, 100);
      if (!key) continue;
      const [property] = await WorkspaceProperty.findOrCreate({
        where: { page_id: page.id, key },
        defaults: {
          page_id: page.id,
          key,
          type: String(item.type || 'text').slice(0, 32),
          value: item.value ?? '',
          position: Number(item.position) || index
        }
      });
      if (!property.isNewRecord) {
        property.type = String(item.type || property.type).slice(0, 32);
        property.value = item.value ?? '';
        property.position = Number(item.position) || index;
        await property.save();
      }
      saved.push(serialize(property));
    }
    invalidateUserCache(req.userId);
    res.json({ success: true, data: saved, message: '属性已更新', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.listDatabaseViews = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page) return fail(res, 404, '页面不存在');
    const views = await WorkspaceDatabaseView.findAll({
      where: { page_id: page.id },
      order: [['id', 'ASC']]
    });
    res.json({ success: true, data: views.map(serialize), message: '获取成功', code: 200 });
  } catch (error) {
    next(error);
  }
};

exports.createDatabaseView = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.body.page_id, req.userId);
    if (!page) return fail(res, 404, '页面不存在');
    const viewType = VIEW_TYPES.has(req.body.view_type) ? req.body.view_type : 'table';

    if (req.body.block_id) {
      const block = await WorkspaceBlock.findOne({ where: { id: req.body.block_id, page_id: page.id } });
      if (!block) return fail(res, 400, '数据库块不存在');
    }

    const view = await WorkspaceDatabaseView.create({
      page_id: page.id,
      block_id: req.body.block_id || null,
      view_type: viewType,
      config: req.body.config && typeof req.body.config === 'object' ? req.body.config : {}
    });
    invalidateUserCache(req.userId);
    res.status(201).json({ success: true, data: serialize(view), message: '数据库视图已创建', code: 201 });
  } catch (error) {
    next(error);
  }
};

exports.updateDatabaseView = async (req, res, next) => {
  try {
    const view = await WorkspaceDatabaseView.findOne({
      where: { id: req.params.id },
      include: [{ model: WorkspacePage, as: 'page', where: { user_id: req.userId }, attributes: ['id'] }]
    });
    if (!view) return fail(res, 404, '数据库视图不存在');

    if (req.body.view_type !== undefined) {
      if (!VIEW_TYPES.has(req.body.view_type)) return fail(res, 400, '数据库视图类型不合法');
      view.view_type = req.body.view_type;
    }
    if (req.body.config && typeof req.body.config === 'object') view.config = req.body.config;
    await view.save();
    invalidateUserCache(req.userId);

    res.json({ success: true, data: serialize(view), message: '数据库视图已更新', code: 200 });
  } catch (error) {
    next(error);
  }
};

module.exports = exports;



