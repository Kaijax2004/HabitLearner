const { Op } = require('sequelize');
const { Plan, WorkspaceAiConversation } = require('../models');
const { normalizeOutlineBlocks } = require('../utils/planOutline');

const MAX_MESSAGES = 100;

const normalizePlanId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};


// 待确认动作随消息保存：所有 assistant_action 可回放，payload 限长防膨胀
const ALLOWED_ACTIONS = new Set(['create_habit','create_plan','fill_plan_outline','create_capture','save_review','complete_today_schedule_block','schedule_plan_block_today','start_focus_session','create_review_cards','classify_captures','rescue_habit','apply_review_adjustment','schedule_blocks','update_blocks','summarize_page','split_page_tasks']);
// 小安 v2 回执/提案卡随消息持久化（跨端一致）：只保留白名单字段，undo 描述符限长
const CARD_STATUSES = new Set(['done', 'pending', 'failed', 'undone', 'rejected', 'confirmed']);
const normalizeReceiptCard = (card) => {
  if (!card || !['receipt', 'proposal'].includes(card.type)) return null;
  const str = (v, n) => String(v || '').slice(0, n);
  const undo = card.undo && typeof card.undo === 'object' && JSON.stringify(card.undo).length <= 4000
    ? card.undo : null;
  const payload = card.payload && typeof card.payload === 'object' && JSON.stringify(card.payload).length <= 4000
    ? card.payload : undefined;
  const entity = card.entity && typeof card.entity === 'object' && JSON.stringify(card.entity).length <= 2000
    ? card.entity : undefined;
  return {
    id: str(card.id, 64),
    type: card.type,
    kind: str(card.kind, 40),
    action: str(card.action, 60) || undefined,
    tool: str(card.tool, 60) || undefined,
    label: str(card.label, 40),
    title: str(card.title, 160),
    summary: str(card.summary, 500),
    status: CARD_STATUSES.has(card.status) ? card.status : 'done',
    tier: ['A', 'B', 'C'].includes(card.tier) ? card.tier : undefined,
    needsReview: Boolean(card.needsReview) || undefined,
    providerLabel: str(card.providerLabel, 120) || undefined,
    undoable: Boolean(card.undoable && undo),
    undo,
    payload,
    entity,
    error: str(card.error, 300) || undefined,
    createdAt: card.createdAt || undefined
  };
};

const normalizeMessageActions = (actions) => {
  if (!Array.isArray(actions)) return undefined;
  const cards = actions.map(normalizeReceiptCard).filter(Boolean).slice(0, 6);
  const normalized = actions
    .filter((action) => action?.type === 'assistant_action' && ALLOWED_ACTIONS.has(action?.action))
    .slice(0, 4)
    .map((action) => {
      const payload = action.payload && typeof action.payload === 'object' ? { ...action.payload } : {};
      if (action.action === 'fill_plan_outline') {
        payload.blocks = normalizeOutlineBlocks(payload.blocks);
        if (!payload.blocks.length) return null;
      }
      if (JSON.stringify(payload).length > 12000) return null;
      return {
        type: 'assistant_action',
        action: action.action,
        label: String(action.label || '确认执行').slice(0, 24),
        title: String(action.title || '').slice(0, 120),
        reason: String(action.reason || '').slice(0, 220),
        preview: Array.isArray(action.preview) ? action.preview.slice(0, 8).map((l) => String(l).slice(0, 120)) : [],
        payload
      };
    })
    .filter(Boolean);
  const all = [...cards, ...normalized].slice(0, 8);
  return all.length ? all : undefined;
};

const normalizeRouting = (routing) => {
  if (!routing || typeof routing !== 'object') return null;
  const str = (v, n = 120) => (v ? String(v).slice(0, n) : null);
  return {
    scene: str(routing.scene, 40), mode: str(routing.mode, 40),
    model: str(routing.model), requestedModel: str(routing.requestedModel),
    providerName: str(routing.providerName), reason: str(routing.reason, 200),
    fallbackFrom: str(routing.fallbackFrom, 200),
    thinking: routing.thinking ?? null, webSearch: !!routing.webSearch,
    retried: !!routing.retried, elapsedMs: Number(routing.elapsedMs) || null
  };
};

const normalizeMessages = (messages) => {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter((message) => message && ['user', 'assistant', 'system'].includes(message.role))
    .map((message) => ({
      id: String(message.id || `${message.role}-${Date.now()}`),
      role: message.role,
      content: String(message.content || '').trim().slice(0, 12000),
      createdAt: message.createdAt || new Date().toISOString(),
      model: message.model ? String(message.model).slice(0, 120) : null,
      routing: normalizeRouting(message.routing),
      source: message.source ? String(message.source).slice(0, 40) : null,
      providerLabel: message.providerLabel ? String(message.providerLabel).slice(0, 120) : null,
      actions: normalizeMessageActions(message.actions)
    }))
    .filter((message) => message.content)
    .slice(-MAX_MESSAGES);
};

const normalizeContext = (context) => {
  if (!context || typeof context !== 'object') return {};
  return {
    planId: normalizePlanId(context.planId),
    planTitle: String(context.planTitle || '').trim().slice(0, 255),
    blockCount: Math.max(0, Number(context.blockCount || 0)),
    blocks: Array.isArray(context.blocks)
      ? context.blocks.slice(0, 40).map((block) => ({
          type: String(block?.type || '').slice(0, 40),
          text: String(block?.text || block?.summary || '').trim().slice(0, 500)
        }))
      : [],
    model: context.model ? String(context.model).slice(0, 120) : null,
    capturedAt: context.capturedAt || new Date().toISOString()
  };
};

const serializeConversation = (conversation, includeMessages = false) => {
  const data = conversation.toJSON();
  return {
    id: data.id,
    scope: data.scope,
    planId: data.plan_id,
    title: data.title,
    messageCount: Array.isArray(data.messages) ? data.messages.length : 0,
    messages: includeMessages ? (Array.isArray(data.messages) ? data.messages : []) : undefined,
    context: data.context_snapshot || {},
    providerId: data.provider_id,
    model: data.model,
    status: data.status,
    lastMessageAt: data.last_message_at,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt
  };
};

const findConversation = (id, userId) => WorkspaceAiConversation.findOne({
  where: { id: Number(id), user_id: userId, scope: 'plan' }
});

const verifyPlan = async (planId, userId) => {
  if (!planId) return true;
  return Boolean(await Plan.findOne({ where: { id: planId, user_id: userId } }));
};

exports.list = async (req, res, next) => {
  try {
    const planId = normalizePlanId(req.query.planId || req.query.plan_id);
    const where = { user_id: req.userId, scope: 'plan', status: 'active' };
    if (planId) where.plan_id = planId;

    const conversations = await WorkspaceAiConversation.findAll({
      where,
      order: [
        ['last_message_at', 'DESC'],
        ['updatedAt', 'DESC']
      ],
      limit: 50
    });

    return res.json({
      success: true,
      data: { conversations: conversations.map((item) => serializeConversation(item)) },
      message: 'AI 对话列表获取成功'
    });
  } catch (error) {
    return next(error);
  }
};

exports.get = async (req, res, next) => {
  try {
    const conversation = await findConversation(req.params.id, req.userId);
    if (!conversation) {
      return res.status(404).json({ success: false, error: 'AI 对话不存在', code: 'AI_CONVERSATION_NOT_FOUND' });
    }

    return res.json({
      success: true,
      data: { conversation: serializeConversation(conversation, true) },
      message: 'AI 对话获取成功'
    });
  } catch (error) {
    return next(error);
  }
};

exports.create = async (req, res, next) => {
  try {
    const planId = normalizePlanId(req.body.planId || req.body.plan_id);
    if (!(await verifyPlan(planId, req.userId))) {
      return res.status(404).json({ success: false, error: '计划不存在', code: 404 });
    }

    const conversation = await WorkspaceAiConversation.create({
      user_id: req.userId,
      scope: 'plan',
      plan_id: planId,
      title: String(req.body.title || '新对话').trim().slice(0, 160) || '新对话',
      messages: normalizeMessages(req.body.messages),
      context_snapshot: normalizeContext(req.body.context),
      provider_id: Number(req.body.providerId) || null,
      model: String(req.body.model || '').trim().slice(0, 120) || null,
      metadata: {}
    });

    return res.status(201).json({
      success: true,
      data: { conversation: serializeConversation(conversation, true) },
      message: 'AI 对话已创建'
    });
  } catch (error) {
    return next(error);
  }
};

exports.update = async (req, res, next) => {
  try {
    const conversation = await findConversation(req.params.id, req.userId);
    if (!conversation) {
      return res.status(404).json({ success: false, error: 'AI 对话不存在', code: 'AI_CONVERSATION_NOT_FOUND' });
    }

    const updates = {};
    if (req.body.title !== undefined) {
      updates.title = String(req.body.title || '新对话').trim().slice(0, 160) || '新对话';
    }
    if (req.body.messages !== undefined) updates.messages = normalizeMessages(req.body.messages);
    if (req.body.context !== undefined) updates.context_snapshot = normalizeContext(req.body.context);
    if (req.body.providerId !== undefined) updates.provider_id = Number(req.body.providerId) || null;
    if (req.body.model !== undefined) updates.model = String(req.body.model || '').trim().slice(0, 120) || null;
    if (req.body.status === 'archived') updates.status = 'archived';
    if (updates.messages) updates.last_message_at = new Date();

    await conversation.update(updates);

    return res.json({
      success: true,
      data: { conversation: serializeConversation(conversation, true) },
      message: 'AI 对话已更新'
    });
  } catch (error) {
    return next(error);
  }
};

exports.remove = async (req, res, next) => {
  try {
    const conversation = await findConversation(req.params.id, req.userId);
    if (!conversation) {
      return res.status(404).json({ success: false, error: 'AI 对话不存在', code: 'AI_CONVERSATION_NOT_FOUND' });
    }

    await conversation.destroy();
    return res.json({
      success: true,
      data: { deletedId: Number(req.params.id) },
      message: 'AI 对话已删除'
    });
  } catch (error) {
    return next(error);
  }
};

module.exports.normalizeMessages = normalizeMessages;
module.exports.normalizeContext = normalizeContext;
module.exports.findConversation = findConversation;
