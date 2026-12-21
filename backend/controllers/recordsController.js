// 记录体系 P0：计划 / 笔记 / 备忘统一入口。
// 同一份数据 WorkspacePage + WorkspaceBlock，page_type 只是语义标签。
// 计划沿用 Plan + WorkspacePage 双写；笔记/备忘只写 WorkspacePage。
// 备忘无提醒（不进作战台、不排通知）。
const { Op } = require('sequelize');
const {
  sequelize,
  Plan,
  PlanBlock,
  QuickCapture,
  ReviewCard,
  WorkspaceBlock,
  WorkspacePage
} = require('../models');
const { invalidateUserCache } = require('../utils/cache');
const { generateJson } = require('../utils/aiSupply');
const { parseSaveBaseline, isStaleUpdatedAt, recordSyncToken, sendConflict } = require('../utils/saveConflict');

const PAGE_TYPES = ['plan', 'note', 'memo'];
const isPageType = (value) => PAGE_TYPES.includes(value);

const serialize = (record) => (typeof record?.toJSON === 'function' ? record.toJSON() : record);
const trimText = (value, limit = 255) => String(value || '').replace(/\u0000/g, '').trim().slice(0, limit);
const posId = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const fail = (res, status, error) => res.status(status).json({ success: false, error, code: status });
const httpError = (status, message) => {
  const error = new Error(message);
  error.statusCode = status;
  return error;
};

// 块内容 → 纯文本（兼容 text/title/value/html/document 等形态）
const blockText = (block) => {
  const content = block?.content;
  if (!content) return '';
  if (typeof content === 'string') return content.trim();
  const direct = content.text || content.title || content.value || '';
  if (String(direct).trim()) return String(direct).trim();
  if (content.html) return String(content.html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return '';
};

const pagePreview = (blocks = []) => {
  const texts = blocks.map(blockText).filter(Boolean);
  return texts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 160);
};

const serializeRecord = (page, blocks) => {
  const json = serialize(page);
  const { _history, ...safeProperties } = json.properties || {};
  return {
    ...json,
    properties: safeProperties,
    history_count: Array.isArray(_history) ? _history.length : 0,
    page_type: isPageType(json.page_type) ? json.page_type : 'plan',
    pinned: Boolean(json.pinned),
    updated_at: json.updatedAt || null,
    created_at: json.createdAt || null,
    // 冲突基线：全量保存时原样带回 baseSyncToken，服务端据此判冲突
    ...(blocks ? { sync_token: recordSyncToken(json, blocks), summary: pagePreview(blocks), preview: pagePreview(blocks) } : {})
  };
};

const getOwnedPage = (id, userId, transaction) => WorkspacePage.findOne({
  where: { id, user_id: userId },
  ...(transaction ? { transaction } : {})
});

const paragraphsOf = (content) => String(content || '')
  .split(/\n{2,}|\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean)
  .slice(0, 200);

// 把一段文本按段落落成块；计划页同步双写 PlanBlock（legacy 关联）
const appendBlocks = async (page, items, transaction) => {
  const maxBlock = await WorkspaceBlock.findOne({
    where: { page_id: page.id },
    order: [['position', 'DESC']],
    transaction
  });
  let position = Number(maxBlock?.position || 0);
  const created = [];
  for (const item of items) {
    position += 1;
    const type = item.type || 'text';
    const content = item.content && typeof item.content === 'object'
      ? item.content
      : { text: trimText(item.text || '', 4000), html: '' };
    let legacyBlockId = null;
    if (page.source_plan_id) {
      const legacy = await PlanBlock.create({
        plan_id: page.source_plan_id,
        type: ['text', 'heading', 'todo', 'quote', 'callout', 'list'].includes(type) ? type : 'text',
        content: { text: content.text || '', html: content.html || '', ...(type === 'todo' ? { done: Boolean(content.done) } : {}) },
        order: position
      }, { transaction });
      legacyBlockId = legacy.id;
    }
    created.push(await WorkspaceBlock.create({
      page_id: page.id,
      legacy_block_id: legacyBlockId,
      type,
      content: { document: null, ...content },
      position
    }, { transaction }));
  }
  return created;
};

const appendTextToPage = async (page, text, transaction) => {
  const paragraphs = paragraphsOf(text);
  if (!paragraphs.length) return [];
  return appendBlocks(page, paragraphs.map((line) => ({ type: 'text', text: line })), transaction);
};

// 建页核心：plan 双写 Plan+WorkspacePage，note/memo 只写 WorkspacePage
const createRecordPage = async (userId, { page_type, title, content, parent_id, pinned } = {}, transaction) => {
  const type = isPageType(page_type) ? page_type : 'memo';
  const safeTitle = trimText(title, 255) || trimText(paragraphsOf(content)[0], 80) || '无标题';
  const parentId = posId(parent_id);
  if (parentId && !(await getOwnedPage(parentId, userId, transaction))) {
    throw httpError(404, '父页面不存在');
  }
  const maxPage = await WorkspacePage.findOne({
    where: { user_id: userId, parent_id: parentId },
    order: [['position', 'DESC']],
    transaction
  });

  let plan = null;
  if (type === 'plan') {
    plan = await Plan.create({
      user_id: userId,
      title: safeTitle,
      status: 'not_started',
      priority: 'medium',
      type: 'project',
      custom_type_name: null,
      due_date: null
    }, { transaction });
  }

  const page = await WorkspacePage.create({
    user_id: userId,
    parent_id: parentId,
    title: safeTitle,
    page_type: type,
    pinned: Boolean(pinned),
    source_plan_id: plan ? plan.id : null,
    properties: plan
      ? { status: plan.status, priority: plan.priority, type: plan.type, due_date: null }
      : {},
    position: Number(maxPage?.position || 0) + 1
  }, { transaction });

  const paragraphs = paragraphsOf(content);
  if (paragraphs.length) {
    await appendTextToPage(page, content, transaction);
  } else {
    await appendBlocks(page, [{ type: 'text', text: '' }], transaction);
  }
  return { page, plan };
};

const loadBlocks = (pageId, transaction) => WorkspaceBlock.findAll({
  where: { page_id: pageId },
  order: [['position', 'ASC'], ['id', 'ASC']],
  ...(transaction ? { transaction } : {})
});

/* 版本历史（P2）：快照存 properties._history，封顶 20 版，每版标题+块（文本/类型/内容）。
   正文或标题变更前自动留版；回滚前先把当前版也留一份，可再滚回来。 */
const HISTORY_CAP = 20;
const snapshotOf = (page, blocks, source) => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  at: new Date().toISOString(),
  source: source || 'edit',
  title: page.title,
  blocks: (blocks || []).slice(0, 500).map((block) => ({
    type: block.type || 'text',
    text: blockText(block).slice(0, 4000),
    content: block.content && typeof block.content === 'object' ? block.content : undefined
  }))
});
const pushHistory = (page, snapshot) => {
  const history = Array.isArray(page.properties?._history) ? page.properties._history : [];
  // 与上一版完全相同不重复留版
  const prev = history[history.length - 1];
  if (prev && prev.title === snapshot.title
    && JSON.stringify(prev.blocks) === JSON.stringify(snapshot.blocks)) return;
  page.properties = { ...(page.properties || {}), _history: [...history, snapshot].slice(-HISTORY_CAP) };
};

const countsFor = async (userId) => {
  const rows = await WorkspacePage.findAll({
    where: { user_id: userId, status: 'active' },
    attributes: ['page_type', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
    group: ['page_type'],
    raw: true
  });
  const counts = { plan: 0, note: 0, memo: 0 };
  rows.forEach((row) => {
    const type = isPageType(row.page_type) ? row.page_type : 'plan';
    counts[type] += Number(row.count || 0);
  });
  return counts;
};

// GET /api/workspace/records?type=plan|note|memo&q=关键词
exports.listRecords = async (req, res, next) => {
  try {
    const type = isPageType(req.query.type) ? req.query.type : null;
    const q = trimText(req.query.q || req.query.keyword, 100).toLowerCase();
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
    const where = { user_id: req.userId, status: 'active' };
    if (type) where.page_type = type;

    const pages = await WorkspacePage.findAll({
      where,
      order: [['pinned', 'DESC'], ['updatedAt', 'DESC']],
      limit: q ? 500 : limit
    });

    const blocks = pages.length
      ? await WorkspaceBlock.findAll({
        where: { page_id: { [Op.in]: pages.map((page) => page.id) } },
        order: [['position', 'ASC'], ['id', 'ASC']]
      })
      : [];
    const blocksByPage = new Map();
    blocks.forEach((block) => {
      if (!blocksByPage.has(block.page_id)) blocksByPage.set(block.page_id, []);
      blocksByPage.get(block.page_id).push(block);
    });

    let records = pages.map((page) => serializeRecord(page, blocksByPage.get(page.id) || []));
    if (q) {
      records = records.filter((record) => (
        String(record.title || '').toLowerCase().includes(q)
        || String(record.summary || '').toLowerCase().includes(q)
        || (blocksByPage.get(record.id) || []).some((block) => blockText(block).toLowerCase().includes(q))
      )).slice(0, limit);
    }

    const counts = await countsFor(req.userId);
    res.json({
      success: true,
      data: records,
      counts,
      total: records.length,
      message: '获取成功',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/workspace/records {page_type,title,content?,parent_id?,pinned?}
exports.createRecord = async (req, res, next) => {
  try {
    if (req.body.page_type !== undefined && !isPageType(req.body.page_type)) {
      return fail(res, 400, 'page_type 必须是 plan / note / memo');
    }
    const { page, plan } = await sequelize.transaction((transaction) => createRecordPage(req.userId, {
      page_type: req.body.page_type || 'memo',
      title: req.body.title,
      content: req.body.content,
      parent_id: req.body.parent_id,
      pinned: req.body.pinned
    }, transaction));
    const blocks = await loadBlocks(page.id);
    invalidateUserCache(req.userId);
    res.status(201).json({
      success: true,
      data: { ...serializeRecord(page, blocks), blocks: blocks.map(serialize), plan_id: plan?.id || null },
      message: '已创建',
      code: 201
    });
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    next(error);
  }
};

// GET /api/workspace/records/:id → 页 + blocks + 子页面
exports.getRecord = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page || page.status === 'archived') return fail(res, 404, '记录不存在');
    const [blocks, children] = await Promise.all([
      loadBlocks(page.id),
      WorkspacePage.findAll({
        where: { user_id: req.userId, parent_id: page.id, status: 'active' },
        order: [['pinned', 'DESC'], ['updatedAt', 'DESC']]
      })
    ]);
    res.json({
      success: true,
      data: {
        ...serializeRecord(page, blocks),
        page: serializeRecord(page, blocks),
        blocks: blocks.map(serialize),
        children: children.map((child) => serializeRecord(child))
      },
      message: '获取成功',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

// PUT /api/workspace/records/:id {title?,pinned?,parent_id?,content?/blocks?}
// content/blocks 为正文全量替换；增量块编辑走现有 editor 接口。
exports.updateRecord = async (req, res, next) => {
  try {
    let page = await getOwnedPage(req.params.id, req.userId);
    if (!page || page.status === 'archived') return fail(res, 404, '记录不存在');

    // 冲突不丢字：全量保存（标题/正文）带基线时在事务内锁行比对——
    // baseSyncToken 与当前指纹不一致，或 baseUpdatedAt 早于服务端
    // updatedAt → 409 + 对方版（data.server 含 blocks 与新 sync_token），
    // 客户端三选后带对方版基线（或 force）重发。不带基线（旧客户端）、
    // 只改 pinned/properties/parent_id、提交内容与服务端一致时不误报。
    const baseline = parseSaveBaseline(req.body);
    let conflict = null;

    await sequelize.transaction(async (transaction) => {
      const locked = await WorkspacePage.findOne({
        where: { id: page.id, user_id: req.userId },
        transaction,
        ...(transaction.LOCK ? { lock: transaction.LOCK.UPDATE } : {})
      });
      if (locked) page = locked;
      const currentBlocks = await loadBlocks(page.id, transaction);

      const wantsContent = req.body.title !== undefined
        || typeof req.body.content === 'string'
        || Array.isArray(req.body.blocks);
      if (!baseline.force && wantsContent
        && (baseline.baseSyncToken !== undefined || baseline.baseUpdatedAt !== undefined)) {
        const currentToken = recordSyncToken(page, currentBlocks);
        const stale = (baseline.baseSyncToken !== undefined
            && String(baseline.baseSyncToken) !== currentToken)
          || (baseline.baseSyncToken === undefined
            && isStaleUpdatedAt(baseline.baseUpdatedAt, page.updatedAt));
        if (stale) {
          const incomingTexts = Array.isArray(req.body.blocks)
            ? req.body.blocks.map((block) => blockText(block))
            : (typeof req.body.content === 'string' ? paragraphsOf(req.body.content) : null);
          const identical = (req.body.title === undefined
              || (trimText(req.body.title, 255) || '无标题') === page.title)
            && (incomingTexts === null
              || JSON.stringify(incomingTexts) === JSON.stringify(currentBlocks.map((block) => blockText(block))));
          if (!identical) {
            conflict = {
              server: {
                ...serializeRecord(page, currentBlocks),
                blocks: currentBlocks.map(serialize)
              },
              baseUpdatedAt: baseline.baseUpdatedAt,
              baseSyncToken: baseline.baseSyncToken
            };
            return;
          }
        }
      }

      if (wantsContent) {
        pushHistory(page, snapshotOf(page, currentBlocks, 'edit'));
      }
      if (req.body.title !== undefined) page.title = trimText(req.body.title, 255) || '无标题';
      if (req.body.pinned !== undefined) page.pinned = Boolean(req.body.pinned);
      if (req.body.icon !== undefined) page.icon = trimText(req.body.icon, 32) || null;
      if (req.body.properties && typeof req.body.properties === 'object') {
        const { _history: _ignored, ...safeProps } = req.body.properties;
        page.properties = { ...(page.properties || {}), ...safeProps };
      }
      if (req.body.parent_id !== undefined) {
        const parentId = posId(req.body.parent_id);
        if (parentId === page.id) throw httpError(400, '不能把页面挂到自己下面');
        if (parentId && !(await getOwnedPage(parentId, req.userId, transaction))) {
          throw httpError(404, '父页面不存在');
        }
        page.parent_id = parentId;
      }
      await page.save({ transaction });

      if (page.source_plan_id && req.body.title !== undefined) {
        await Plan.update({ title: page.title }, { where: { id: page.source_plan_id, user_id: req.userId }, transaction });
      }

      const hasContent = typeof req.body.content === 'string';
      const hasBlocks = Array.isArray(req.body.blocks);
      if (hasContent || hasBlocks) {
        const oldBlocks = await loadBlocks(page.id, transaction);
        const legacyIds = oldBlocks.map((block) => block.legacy_block_id).filter(Boolean);
        await WorkspaceBlock.destroy({ where: { page_id: page.id }, transaction });
        if (legacyIds.length) await PlanBlock.destroy({ where: { id: { [Op.in]: legacyIds } }, transaction });
        const items = hasBlocks
          ? req.body.blocks.slice(0, 500).map((block) => ({
            type: trimText(block?.type, 50) || 'text',
            text: blockText(block),
            content: block?.content && typeof block.content === 'object' ? block.content : undefined
          }))
          : paragraphsOf(req.body.content).map((line) => ({ type: 'text', text: line }));
        await appendBlocks(page, items.length ? items : [{ type: 'text', text: '' }], transaction);
      }
    });

    if (conflict) {
      return sendConflict(res, {
        code: 'RECORD_CONFLICT',
        message: '这条记录已被其他设备修改，请选择保留哪一版',
        ...conflict
      });
    }

    const blocks = await loadBlocks(page.id);
    invalidateUserCache(req.userId);
    res.json({
      success: true,
      data: { ...serializeRecord(page, blocks), blocks: blocks.map(serialize) },
      message: '已更新',
      code: 200
    });
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    next(error);
  }
};

// DELETE /api/workspace/records/:id（软删归档，含子页面；计划页同步归档 Plan 行）
exports.deleteRecord = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page) return fail(res, 404, '记录不存在');
    await sequelize.transaction(async (transaction) => {
      await WorkspacePage.update(
        { status: 'archived' },
        { where: { user_id: req.userId, [Op.or]: [{ id: page.id }, { parent_id: page.id }] }, transaction }
      );
      if (page.source_plan_id) {
        await Plan.update(
          { status: 'archived', archived_at: new Date() },
          { where: { id: page.source_plan_id, user_id: req.userId }, transaction }
        );
      }
    });
    invalidateUserCache(req.userId);
    res.json({ success: true, data: { id: page.id, status: 'archived' }, message: '已删除', code: 200 });
  } catch (error) {
    next(error);
  }
};

// 互转核心：只改 page_type 与双写关系，块内容不动
const convertRecordPage = async (userId, page, targetType, transaction) => {
  const fromType = isPageType(page.page_type) ? page.page_type : 'plan';
  if (fromType === targetType) return { page, plan: null, fromType };

  let plan = null;
  if (targetType === 'plan') {
    plan = await Plan.create({
      user_id: userId,
      title: page.title,
      status: 'not_started',
      priority: 'medium',
      type: 'project',
      custom_type_name: null,
      due_date: null
    }, { transaction });
    page.source_plan_id = plan.id;
    page.properties = {
      ...(page.properties || {}),
      status: plan.status,
      priority: plan.priority,
      type: plan.type,
      due_date: null
    };
    // 现有块补 legacy PlanBlock，计划编辑器才能看到原文
    const blocks = await loadBlocks(page.id, transaction);
    for (const block of blocks) {
      if (block.legacy_block_id) continue;
      const legacy = await PlanBlock.create({
        plan_id: plan.id,
        type: ['text', 'heading', 'todo', 'quote', 'callout', 'list'].includes(block.type) ? block.type : 'text',
        content: { text: blockText(block), html: '', ...(block.type === 'todo' ? { done: Boolean(block.content?.done) } : {}) },
        order: block.position
      }, { transaction });
      block.legacy_block_id = legacy.id;
      await block.save({ transaction });
    }
  } else if (fromType === 'plan' && page.source_plan_id) {
    // 计划沉淀为笔记/备忘：归档 Plan 行，页面与块保留
    await Plan.update(
      { status: 'archived', archived_at: new Date() },
      { where: { id: page.source_plan_id, user_id: userId }, transaction }
    );
    page.properties = { ...(page.properties || {}), converted_from_plan_id: page.source_plan_id };
    page.source_plan_id = null;
  }

  page.page_type = targetType;
  await page.save({ transaction });
  return { page, plan, fromType };
};

// POST /api/workspace/records/:id/convert {page_type}
exports.convertRecord = async (req, res, next) => {
  try {
    const targetType = req.body.page_type || req.body.type || req.body.destination;
    if (!isPageType(targetType)) return fail(res, 400, 'page_type 必须是 plan / note / memo');
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page || page.status === 'archived') return fail(res, 404, '记录不存在');
    const { plan, fromType } = await sequelize.transaction(
      (transaction) => convertRecordPage(req.userId, page, targetType, transaction)
    );
    const blocks = await loadBlocks(page.id);
    invalidateUserCache(req.userId);
    res.json({
      success: true,
      data: {
        ...serializeRecord(page, blocks),
        blocks: blocks.map(serialize),
        plan_id: plan?.id || page.source_plan_id || null,
        from_type: fromType
      },
      message: '已转换',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

// 收集归档核心：生成新页或追加到已有页，条目标记已整理（linked）
const archiveCaptureToRecord = async (userId, capture, destination, targetPageId, transaction) => {
  if (!isPageType(destination)) throw httpError(400, 'destination 必须是 plan / note / memo');
  const content = String(capture.content || '').trim();
  const firstLine = paragraphsOf(content)[0] || '未命名收集';
  const title = trimText(capture.metadata?.title, 120) || trimText(firstLine, 80);

  let page;
  let plan = null;
  let appended = false;
  const targetId = posId(targetPageId);
  if (targetId) {
    page = await getOwnedPage(targetId, userId, transaction);
    if (!page || page.status === 'archived') throw httpError(404, '目标页面不存在');
    await appendTextToPage(page, content, transaction);
    await page.save({ transaction }); // 刷新 updatedAt
    appended = true;
  } else {
    ({ page, plan } = await createRecordPage(userId, {
      page_type: destination,
      title,
      content
    }, transaction));
  }

  const linkedType = destination;
  const linkedId = destination === 'plan' && (plan?.id || page.source_plan_id)
    ? (plan?.id || page.source_plan_id)
    : page.id;
  await capture.update({
    status: 'linked',
    linked_type: linkedType,
    linked_id: linkedId,
    metadata: {
      ...(capture.metadata || {}),
      linkedTitle: page.title,
      archivedTo: destination,
      recordPageId: page.id,
      planId: plan?.id || page.source_plan_id || null,
      archivedAt: new Date().toISOString()
    }
  }, { transaction });

  return { page, plan, appended, linkedType, linkedId };
};

// POST /api/workspace/captures/:id/archive {destination, target_page_id?}
exports.archiveCapture = async (req, res, next) => {
  try {
    const destination = req.body.destination || req.body.page_type || req.body.type;
    if (!isPageType(destination)) return fail(res, 400, 'destination 必须是 plan / note / memo');
    const result = await sequelize.transaction(async (transaction) => {
      const capture = await QuickCapture.findOne({
        where: { id: req.params.id, user_id: req.userId },
        transaction
      });
      if (!capture) throw httpError(404, '收集项不存在');
      if (capture.status === 'linked' && capture.linked_id && !req.body.force) {
        return { capture, alreadyArchived: true };
      }
      const archived = await archiveCaptureToRecord(
        req.userId,
        capture,
        destination,
        req.body.target_page_id || req.body.targetPageId,
        transaction
      );
      return { capture, ...archived };
    });

    invalidateUserCache(req.userId);
    if (result.alreadyArchived) {
      return res.json({
        success: true,
        data: {
          capture: serialize(result.capture),
          already_archived: true,
          destination: result.capture.linked_type,
          record_page_id: result.capture.metadata?.recordPageId || null
        },
        message: '这条收集已经整理过了',
        code: 200
      });
    }
    const blocks = await loadBlocks(result.page.id);
    res.json({
      success: true,
      data: {
        capture: serialize(result.capture),
        record: serializeRecord(result.page, blocks),
        record_page_id: result.page.id,
        plan_id: result.plan?.id || result.page.source_plan_id || null,
        destination,
        appended: result.appended
      },
      message: '已归档到记录',
      code: 200
    });
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    next(error);
  }
};


// 批量归档：items=[{id,destination}]，目的地只收 plan/note/memo（其余目的地前端走单条动作）。
// 逐条事务、部分失败如实回报，不整批回滚已成功的。
exports.batchArchiveCaptures = async (req, res, next) => {
  try {
    const items = (Array.isArray(req.body.items) ? req.body.items : []).slice(0, 50)
      .map((i) => ({ id: posId(i?.id), destination: i?.destination }))
      .filter((i) => i.id && isPageType(i.destination));
    if (!items.length) return res.status(400).json({ success: false, error: '没有可归档的条目（目的地需为 plan/note/memo）', code: 400 });
    const done = [], failed = [];
    for (const item of items) {
      try {
        const result = await sequelize.transaction(async (transaction) => {
          const capture = await QuickCapture.findOne({ where: { id: item.id, user_id: req.userId }, transaction });
          if (!capture) throw httpError(404, '收集项不存在');
          if (capture.status === 'linked' && capture.linked_id) return { capture, alreadyArchived: true };
          const archived = await archiveCaptureToRecord(req.userId, capture, item.destination, null, transaction);
          return { capture, ...archived };
        });
        done.push({ id: item.id, destination: item.destination, already_archived: !!result.alreadyArchived, record_page_id: result.page?.id || result.capture.metadata?.recordPageId || null });
      } catch (e) { failed.push({ id: item.id, error: e.message }); }
    }
    invalidateUserCache(req.userId);
    res.json({ success: true, data: { done, failed, doneCount: done.length, failedCount: failed.length }, message: `已归档 ${done.length} 条${failed.length ? `，${failed.length} 条没成` : ''}`, code: 200 });
  } catch (e) { next(e); }
};

const dayKeyPlus = (days) => {
  const date = new Date(Date.now() + days * 86400000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(date);
};

// 笔记/备忘页 → 复习卡（带 source_page_id 回链原文）。
// 计划页不生成复习卡；不做规则自动生成——要么用户手动写问题+答案，要么 AI 生成。
const createReviewCardsFromPage = async (userId, page, { text, cards, generation_source: generationSource, ai } = {}, transaction) => {
  if ((page.page_type || 'plan') === 'plan') {
    throw httpError(400, '计划页不生成复习卡，把要记的内容沉淀到笔记或备忘再生成');
  }
  let normalized = (Array.isArray(cards) ? cards : []).slice(0, 20).map((card) => ({
    title: trimText(card?.title, 255) || trimText(page.title, 120),
    question: trimText(card?.question, 1000),
    answer: trimText(card?.answer, 2000),
    points: (Array.isArray(card?.points) ? card.points : []).slice(0, 8).map((p) => trimText(p, 200)).filter(Boolean)
  })).filter((card) => card.question && card.answer);

  if (!normalized.length && ai) {
    const blocks = await loadBlocks(page.id, transaction);
    const source = trimText(text, 8000)
      || blocks.map(blockText).filter(Boolean).join('\n');
    if (!source.trim()) throw httpError(400, '页面没有可生成复习卡的内容');
    let aiCards = [];
    try {
      const result = await generateJson(userId, {
        purpose: 'review_cards_from_page',
        prompt: `把下面内容做成复习卡，只输出JSON {"cards":[{"title":"标题","question":"自测题","answer":"参考答案","points":["要点"]}]}，最多 5 张。标题：${page.title}\n内容：${source}`,
        scene: 'review_cards'
      });
      aiCards = Array.isArray(result?.data?.cards) ? result.data.cards : [];
    } catch (_error) {
      aiCards = [];
    }
    normalized = aiCards.slice(0, 5).map((card) => ({
      title: trimText(card?.title, 255) || trimText(page.title, 120),
      question: trimText(card?.question, 1000),
      answer: trimText(card?.answer, 2000),
      points: (Array.isArray(card?.points) ? card.points : []).slice(0, 8).map((p) => trimText(p, 200)).filter(Boolean)
    })).filter((card) => card.question && card.answer);
    if (!normalized.length) {
      const error = httpError(400, 'AI 未生成复习卡：请先在 AI 设置里配置模型，或改手动新建');
      error.code = 'AI_NOT_CONFIGURED';
      throw error;
    }
    generationSource = 'ai';
  }

  if (!normalized.length) {
    throw httpError(400, '请手动填写问题和答案，或选择 AI 生成');
  }

  const nextDate = dayKeyPlus(1);
  const created = [];
  for (const card of normalized) {
    created.push(await ReviewCard.create({
      user_id: userId,
      capture_id: null,
      source_page_id: page.id,
      generation_source: ['ai', 'manual'].includes(generationSource) ? generationSource : 'manual',
      title: card.title,
      points: card.points,
      question: card.question,
      answer: card.answer || card.title,
      next_review_date: nextDate
    }, { transaction }));
  }
  return created;
};

// POST /api/workspace/records/:id/review-cards {text?, cards?}
exports.createRecordReviewCards = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page || page.status === 'archived') return fail(res, 404, '记录不存在');
    const created = await sequelize.transaction(
      (transaction) => createReviewCardsFromPage(req.userId, page, req.body || {}, transaction)
    );
    invalidateUserCache(req.userId);
    res.status(201).json({
      success: true,
      data: {
        cards: created.map(serialize),
        count: created.length,
        source_page_id: page.id,
        next_review_date: created[0]?.next_review_date || null
      },
      message: `已生成 ${created.length} 张复习卡`,
      code: 201
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code || error.statusCode });
    }
    next(error);
  }
};

const pagePlainText = async (page, selectedText) => {
  if (trimText(selectedText, 8000)) return trimText(selectedText, 8000);
  const blocks = await loadBlocks(page.id);
  return blocks.map(blockText).filter(Boolean).join('\n').slice(0, 8000);
};

// summarize_page：AI 总结（BYOK）落库为页首引用块；无模型时规则兜底（取首段要点）
const summarizePage = async (userId, page, { text } = {}) => {
  const source = await pagePlainText(page, text);
  if (!source.trim()) throw httpError(400, '页面没有可总结的内容');
  let summary = '';
  let sourceKind = 'rule';
  try {
    const result = await generateJson(userId, {
      purpose: 'summarize_page',
      prompt: `把下面内容总结成不超过 200 字的中文摘要，只输出JSON {"summary":"摘要"}。标题：${page.title}\n内容：${source}`,
      scene: 'summarize'
    });
    summary = trimText(result?.data?.summary, 1000);
    if (summary) sourceKind = result.source || 'ai';
  } catch (_error) {
    summary = '';
  }
  if (!summary) {
    summary = paragraphsOf(source).slice(0, 3).join('；').slice(0, 300);
    sourceKind = 'rule';
  }
  const block = await sequelize.transaction(async (transaction) => {
    // 页首插入：现有块 position 整体后移
    await WorkspaceBlock.increment('position', { by: 1, where: { page_id: page.id }, transaction });
    if (page.source_plan_id) {
      await PlanBlock.increment('order', { by: 1, where: { plan_id: page.source_plan_id }, transaction });
    }
    const [created] = await appendBlocksAtTop(page, summary, transaction);
    return created;
  });
  return { summary, source: sourceKind, block };
};

const appendBlocksAtTop = async (page, summary, transaction) => {
  let legacyBlockId = null;
  if (page.source_plan_id) {
    const legacy = await PlanBlock.create({
      plan_id: page.source_plan_id,
      type: 'quote',
      content: { text: `AI 摘要：${summary}`, html: '' },
      order: 1
    }, { transaction });
    legacyBlockId = legacy.id;
  }
  const block = await WorkspaceBlock.create({
    page_id: page.id,
    legacy_block_id: legacyBlockId,
    type: 'quote',
    content: { text: `AI 摘要：${summary}`, html: '', document: null, ai_summary: true },
    position: 1
  }, { transaction });
  return [block];
};

// POST /api/workspace/records/:id/ai/summarize {text?}
exports.summarizeRecord = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page || page.status === 'archived') return fail(res, 404, '记录不存在');
    const result = await summarizePage(req.userId, page, req.body || {});
    invalidateUserCache(req.userId);
    res.json({
      success: true,
      data: {
        action: 'summarize_page',
        summary: result.summary,
        source: result.source,
        block: serialize(result.block),
        record_page_id: page.id
      },
      message: '摘要已插入页首',
      code: 200
    });
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    next(error);
  }
};

// split_page_tasks：拆成待办块追加到当前页（或生成新计划页并回链来源）
const splitPageTasks = async (userId, page, { text, create_plan: createPlan } = {}) => {
  const source = await pagePlainText(page, text);
  if (!source.trim()) throw httpError(400, '页面没有可拆任务的内容');
  let tasks = [];
  let sourceKind = 'rule';
  try {
    const result = await generateJson(userId, {
      purpose: 'split_page_tasks',
      prompt: `把下面内容拆成可执行待办，只输出JSON {"tasks":["待办1","待办2"]}，最多 10 条，每条不超过 60 字。标题：${page.title}\n内容：${source}`,
      scene: 'split_tasks'
    });
    tasks = (Array.isArray(result?.data?.tasks) ? result.data.tasks : [])
      .map((task) => trimText(task, 120)).filter(Boolean).slice(0, 10);
    if (tasks.length) sourceKind = result.source || 'ai';
  } catch (_error) {
    tasks = [];
  }
  if (!tasks.length) {
    tasks = paragraphsOf(source)
      .map((line) => line.replace(/^[-*•\d.)、\s]+/, '').trim())
      .filter((line) => line.length >= 2)
      .slice(0, 10);
    sourceKind = 'rule';
  }
  if (!tasks.length) throw httpError(400, '没能拆出待办，补充一点内容再试');

  const result = await sequelize.transaction(async (transaction) => {
    if (createPlan) {
      const { page: planPage, plan } = await createRecordPage(userId, {
        page_type: 'plan',
        title: trimText(page.title, 200) || '拆出的计划',
        parent_id: page.page_type === 'plan' ? page.id : page.parent_id
      }, transaction);
      planPage.properties = { ...(planPage.properties || {}), source_page_id: page.id };
      await planPage.save({ transaction });
      const blocks = await appendBlocks(
        planPage,
        tasks.map((task) => ({ type: 'todo', content: { text: task, html: '', done: false } })),
        transaction
      );
      return { targetPage: planPage, plan, blocks };
    }
    const blocks = await appendBlocks(
      page,
      tasks.map((task) => ({ type: 'todo', content: { text: task, html: '', done: false } })),
      transaction
    );
    return { targetPage: page, plan: null, blocks };
  });
  return { tasks, source: sourceKind, ...result };
};

// POST /api/workspace/records/:id/ai/split-tasks {text?, create_plan?}
exports.splitRecordTasks = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page || page.status === 'archived') return fail(res, 404, '记录不存在');
    const result = await splitPageTasks(req.userId, page, req.body || {});
    invalidateUserCache(req.userId);
    res.json({
      success: true,
      data: {
        action: 'split_page_tasks',
        tasks: result.tasks,
        source: result.source,
        blocks: result.blocks.map(serialize),
        record_page_id: result.targetPage.id,
        plan_id: result.plan?.id || result.targetPage.source_plan_id || null,
        source_page_id: page.id
      },
      message: `已拆出 ${result.tasks.length} 条待办并落库`,
      code: 200
    });
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    next(error);
  }
};


// GET /api/workspace/records/:id/history → 版本列表（新→旧，含预览）
exports.listRecordHistory = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page) return fail(res, 404, '记录不存在');
    const history = Array.isArray(page.properties?._history) ? page.properties._history : [];
    const versions = [...history].reverse().map((v) => ({
      id: v.id, at: v.at, source: v.source, title: v.title,
      blockCount: (v.blocks || []).length,
      preview: (v.blocks || []).map((b) => b.text).filter(Boolean).join(' ').slice(0, 160)
    }));
    res.json({ success: true, data: { versions, current: { title: page.title, updatedAt: page.updatedAt } }, message: '获取成功', code: 200 });
  } catch (error) { next(error); }
};

// POST /api/workspace/records/:id/history/:versionId/rollback
exports.rollbackRecord = async (req, res, next) => {
  try {
    const page = await getOwnedPage(req.params.id, req.userId);
    if (!page || page.status === 'archived') return fail(res, 404, '记录不存在');
    const history = Array.isArray(page.properties?._history) ? page.properties._history : [];
    const version = history.find((v) => v.id === req.params.versionId);
    if (!version) return fail(res, 404, '该版本不存在');
    await sequelize.transaction(async (transaction) => {
      pushHistory(page, snapshotOf(page, await loadBlocks(page.id, transaction), 'before-rollback'));
      page.title = trimText(version.title, 255) || '无标题';
      await page.save({ transaction });
      if (page.source_plan_id) {
        await Plan.update({ title: page.title }, { where: { id: page.source_plan_id, user_id: req.userId }, transaction });
      }
      const oldBlocks = await loadBlocks(page.id, transaction);
      const legacyIds = oldBlocks.map((block) => block.legacy_block_id).filter(Boolean);
      await WorkspaceBlock.destroy({ where: { page_id: page.id }, transaction });
      if (legacyIds.length) await PlanBlock.destroy({ where: { id: { [Op.in]: legacyIds } }, transaction });
      const items = (version.blocks || []).slice(0, 500).map((block) => ({
        type: trimText(block?.type, 50) || 'text',
        text: block?.text || '',
        content: block?.content && typeof block.content === 'object' ? block.content : undefined
      }));
      await appendBlocks(page, items.length ? items : [{ type: 'text', text: '' }], transaction);
    });
    const blocks = await loadBlocks(page.id);
    invalidateUserCache(req.userId);
    res.json({
      success: true,
      data: { ...serializeRecord(page, blocks), blocks: blocks.map(serialize) },
      message: '已回滚到该版本（回滚前的版本也已留档）', code: 200
    });
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    next(error);
  }
};

exports._internals = {
  PAGE_TYPES,
  isPageType,
  createRecordPage,
  convertRecordPage,
  archiveCaptureToRecord,
  createReviewCardsFromPage,
  summarizePage,
  splitPageTasks,
  getOwnedPage,
  serializeRecord
};
