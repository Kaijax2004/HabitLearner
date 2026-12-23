// 小安 v2 内置对话 API（设计 xiaoan-chat-persona-design-v2）
// - 会话/消息复用 workspace_ai_conversations（scope='xiaoan'，零迁移；pinned/source/pageRef 存 metadata）
// - 人设提示词 + 今日状态 + 页面引用注入；供应商走现有选择（requestChatCompletion）
// - 动作直落库（回执即确认）：assistant_action / MCP tool_call / smart_capture / insert_page_blocks
// - 删除类只提案卡，确认后执行；每张卡可撤销，状态回写消息 actions 跨端一致
const crypto = require('crypto');
const {
  Habit, HabitCheckIn, Plan, PlanBlock, PomodoroSession, QuickCapture,
  ScheduleBlock, WorkspaceAiConversation, WorkspaceBlock, WorkspacePage, WorkspaceState
} = require('../models');
const { requestChatCompletion, getAiSelection, defaultAiStatus } = require('../utils/workspaceAiProviders');
const { smartCapture, undoSmart, updateSmart, RULE_PROVIDER } = require('../utils/smartCaptureService');
const { normalizeOutlineBlocks, parseOutlineText, looksLikeOutline, isPlanOutlineIntent, deriveOutlineTitle, toEditorContent } = require('../utils/planOutline');
const { PROMPT_VERSION, buildXiaoanSystemPrompt, buildStatusLine, buildChips, parseEnvelope, sanitizeReply, trimText } = require('../utils/xiaoanPersona');
const { buildAssistantContext, normalizeAssistantActionPlan } = require('./workspaceAssistantController');
const { executeAssistantAction } = require('./workspaceAssistantActionController');
const { normalizeMessages } = require('./workspaceAiConversationController');
const { executeToolInternal, readToday, READ_TOOLS, WRITE_TOOLS } = require('./mcpController');
const { rollbackEventById } = require('./workspaceOpsController');
const { invalidateUserCache } = require('../utils/cache');

const SOURCES = new Set(['today', 'widget', 'record', 'web-panel', 'chat']);
const PAGE_TYPE_LABEL = { plan: '计划', note: '笔记', memo: '备忘' };
const err = (message, statusCode = 400, code) => Object.assign(new Error(message), { statusCode, code });
const posId = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const cardId = () => `card-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
const dayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const nowText = () => new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false
}).format(new Date());

const serializeConversation = (conv, includeMessages = false) => {
  const data = conv.toJSON ? conv.toJSON() : conv;
  const meta = data.metadata || {};
  return {
    id: data.id,
    scope: data.scope,
    planId: data.plan_id,
    title: data.title,
    pinned: Boolean(meta.pinned),
    source: meta.source || (data.scope === 'plan' ? 'web-panel' : 'chat'),
    pageRef: meta.pageRef || null,
    messageCount: Array.isArray(data.messages) ? data.messages.length : 0,
    messages: includeMessages ? (Array.isArray(data.messages) ? data.messages : []) : undefined,
    providerId: data.provider_id,
    model: data.model,
    status: data.status,
    lastMessageAt: data.last_message_at,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt
  };
};

const findConversation = (id, userId) => WorkspaceAiConversation.findOne({ where: { id: posId(id) || 0, user_id: userId } });

/* ---------- 页面引用：服务端按 id 读真实页面，不信任客户端摘要 ---------- */
const blockText = (block) => {
  const c = block?.content || {};
  if (typeof c === 'string') return trimText(c, 300);
  return trimText(c.text || c.title || c.html?.replace(/<[^>]+>/g, ' ')
    || (Array.isArray(c.items) ? c.items.map((i) => i?.text || i).join('、') : ''), 300);
};

const resolvePageRef = async (userId, raw = {}) => {
  if (!raw || typeof raw !== 'object') return null;
  const pageId = posId(raw.pageId || raw.page_id || raw.recordPageId);
  const planId = posId(raw.planId || raw.plan_id);
  if (pageId) {
    const page = await WorkspacePage.findOne({ where: { id: pageId, user_id: userId } });
    if (page) {
      const blocks = await WorkspaceBlock.findAll({ where: { page_id: page.id }, order: [['position', 'ASC'], ['id', 'ASC']], limit: 60 });
      const texts = blocks.map(blockText).filter(Boolean);
      return {
        pageId: page.id,
        planId: page.source_plan_id || planId || null,
        pageType: page.page_type || 'plan',
        pageTypeLabel: PAGE_TYPE_LABEL[page.page_type] || '记录',
        title: page.title,
        blockCount: blocks.length,
        charCount: texts.join('').length,
        summary: texts.slice(0, 20).join('\n').slice(0, 1600),
        blocks: texts.slice(0, 40).map((text) => ({ type: 'text', text }))
      };
    }
  }
  if (planId) {
    const plan = await Plan.findOne({ where: { id: planId, user_id: userId } });
    if (plan) {
      const page = await WorkspacePage.findOne({ where: { user_id: userId, source_plan_id: plan.id, status: 'active' } });
      const blocks = await PlanBlock.findAll({ where: { plan_id: plan.id }, order: [['order', 'ASC'], ['id', 'ASC']], limit: 60 });
      const texts = blocks.map(blockText).filter(Boolean);
      return {
        pageId: page?.id || null,
        planId: plan.id,
        pageType: 'plan',
        pageTypeLabel: '计划',
        title: plan.title,
        blockCount: blocks.length,
        charCount: texts.join('').length,
        summary: texts.slice(0, 20).join('\n').slice(0, 1600),
        blocks: blocks.slice(0, 40).map((b) => ({ type: b.type, text: blockText(b) }))
      };
    }
  }
  // 客户端只带标题/类型（无 id）时保留弱引用，不落库到具体页
  if (raw.title || raw.pageType) {
    const pageType = ['plan', 'note', 'memo'].includes(raw.pageType) ? raw.pageType : 'note';
    return {
      pageId: null, planId: null, pageType, pageTypeLabel: PAGE_TYPE_LABEL[pageType],
      title: trimText(raw.title, 160), blockCount: Math.max(0, Number(raw.blockCount) || 0),
      charCount: Math.max(0, Number(raw.charCount) || 0),
      summary: trimText(raw.summary, 1200),
      blocks: Array.isArray(raw.blocks) ? raw.blocks.slice(0, 40).map((b) => ({ type: trimText(b?.type, 40), text: trimText(b?.text, 400) })) : []
    };
  }
  return null;
};

/* ---------- 动作执行：统一产出回执卡 ---------- */
const baseCard = (partial) => ({
  id: cardId(), type: 'receipt', status: 'done', createdAt: new Date().toISOString(), ...partial
});

const insertPageBlocks = async (userId, pageRef, payload = {}) => {
  const pageId = posId(payload.pageId || payload.page_id) || pageRef?.pageId;
  if (!pageId) throw err('没有当前页面，生成内容还没插入。先打开一篇记录再让我生成。');
  const page = await WorkspacePage.findOne({ where: { id: pageId, user_id: userId } });
  if (!page) throw err('当前页面不存在，生成内容还没插入。', 404);
  let blocks = normalizeOutlineBlocks(payload.blocks || payload.outline);
  if (!blocks.length && payload.outlineText) blocks = parseOutlineText(payload.outlineText);
  if (!blocks.length) throw err('这次没产出可插入的内容块，还没插入。');
  const last = await WorkspaceBlock.findOne({ where: { page_id: page.id }, order: [['position', 'DESC'], ['id', 'DESC']] });
  let position = (last?.position || 0) + 1;
  const created = [];
  for (const block of blocks) {
    // 块 id 由系统生成，模型给的 id 一律剥离（normalizeOutlineBlocks 已只留 type/text/level）
    const row = await WorkspaceBlock.create({
      page_id: page.id,
      type: block.type === 'heading' ? 'heading' : block.type,
      content: toEditorContent(block),
      position: position++
    });
    created.push(row.id);
  }
  invalidateUserCache(userId);
  return {
    summary: `已插入「${page.title}」（${created.length} 个块）`,
    entity: { pageId: page.id, pageType: page.page_type, blockIds: created },
    undo: { kind: 'page_blocks', pageId: page.id, blockIds: created }
  };
};

/* MCP 写撤销前快照（set_top3 / complete_task / check_in 需要旧值） */
const snapshotBeforeWrite = async (userId, tool, args = {}) => {
  try {
    if (tool === 'set_top3') {
      const state = await WorkspaceState.findOne({ where: { user_id: userId } });
      return { todayPriorities: state?.summary?.todayPriorities || null };
    }
    if (tool === 'complete_task' && posId(args.schedule_block_id)) {
      const block = await ScheduleBlock.findOne({ where: { id: posId(args.schedule_block_id), user_id: userId } });
      return block ? { scheduleBlockId: block.id, status: block.status } : null;
    }
  } catch (_e) { /* 快照失败不挡落库，撤销时按数据反推 */ }
  return null;
};

const executeOneAction = async (userId, action, { context, pageRef, providerLabel }) => {
  const type = trimText(action?.type, 40);
  try {
    if (type === 'proposal') {
      const payload = action.payload && typeof action.payload === 'object' ? action.payload : {};
      const kind = trimText(payload.kind, 40);
      if (!['delete_schedule_block', 'delete_capture', 'archive_record'].includes(kind) || !posId(payload.id)) {
        throw err('这类操作我只能提案，而且没定位到具体对象，先告诉我要处理哪一条。');
      }
      return {
        id: cardId(), type: 'proposal', kind, status: 'pending',
        label: trimText(action.label, 40) || '需要你确认',
        title: trimText(action.title, 160) || '高风险操作提案',
        summary: trimText(action.reason || action.summary, 400) || '点确认后才会执行，可撤销。',
        payload: { kind, id: posId(payload.id) },
        undoable: false, providerLabel, createdAt: new Date().toISOString()
      };
    }
    if (type === 'smart_capture') {
      const text = trimText(action.text || action.payload?.text || action.title, 2000);
      if (!text) throw err('没听清要安排什么，再说一次。');
      const r = await smartCapture(userId, { transcript: text, source: 'xiaoan', idempotencyKey: action.idempotencyKey || null });
      return baseCard({
        kind: 'smart_capture', action: 'smart_capture',
        label: r.tier === 'C' ? '已进收集箱待确认' : '已安排',
        title: trimText(r.extraction?.title, 160) || text.slice(0, 60),
        summary: r.receipt_text,
        tier: r.tier, needsReview: Boolean(r.needs_review),
        providerLabel: r.provider === RULE_PROVIDER ? RULE_PROVIDER : providerLabel,
        entity: { captureId: r.capture_id, linked: r.linked || null },
        undoable: true,
        undo: { kind: 'smart', captureId: r.capture_id }
      });
    }
    if (type === 'insert_page_blocks') {
      const payload = action.payload && typeof action.payload === 'object' ? action.payload : {};
      const result = await insertPageBlocks(userId, pageRef, payload);
      return baseCard({
        kind: 'insert_page_blocks', action: 'insert_page_blocks',
        label: '已插入当前页', title: trimText(action.title, 160) || pageRef?.title || '生成内容',
        summary: result.summary, entity: result.entity,
        undoable: true, undo: result.undo, providerLabel
      });
    }
    if (type === 'tool_call') {
      const tool = trimText(action.tool || action.action, 60);
      const args = action.args && typeof action.args === 'object' ? action.args
        : (action.payload && typeof action.payload === 'object' ? action.payload : {});
      if (!READ_TOOLS.includes(tool) && !WRITE_TOOLS.includes(tool)) throw err(`工具 ${tool || '(空)'} 不在小安工具层里。`);
      const prev = WRITE_TOOLS.includes(tool) ? await snapshotBeforeWrite(userId, tool, args) : null;
      const result = await executeToolInternal(userId, tool, args);
      const isRead = READ_TOOLS.includes(tool);
      return baseCard({
        kind: isRead ? 'tool_read' : 'tool_write', tool,
        label: isRead ? '已查询' : '已落库',
        title: trimText(action.title, 160) || tool,
        summary: trimText(result.summary, 500),
        entity: result.data && JSON.stringify(result.data).length <= 1800 ? result.data : undefined,
        undoable: !isRead,
        undo: isRead ? null : { kind: 'mcp', tool, data: result.data || {}, prev },
        providerLabel
      });
    }
    // assistant_action（也兼容模型把 type 写成动作名）
    const normalized = normalizeAssistantActionPlan(
      { reply: '', actions: [{ ...action, type: 'assistant_action' }] },
      context,
      pageRef ? { planId: pageRef.planId, planTitle: pageRef.title, blocks: pageRef.blocks } : null
    ).actions[0];
    if (!normalized || normalized.type !== 'assistant_action') {
      throw err('这个动作没通过校验（可能缺真实对象），还没落库。换个说法再试。');
    }
    const payload = { ...normalized.payload };
    if (normalized.action === 'fill_plan_outline' && !payload.planId && pageRef?.planId) payload.planId = pageRef.planId;
    if (['summarize_page', 'split_page_tasks'].includes(normalized.action) && !payload.pageId && pageRef?.pageId) payload.pageId = pageRef.pageId;
    if (normalized.action === 'create_review_cards' && !payload.sourcePageId && pageRef?.pageId) payload.sourcePageId = pageRef.pageId;
    const result = await executeAssistantAction(userId, normalized.action, payload, { source: 'xiaoan_chat' });
    return baseCard({
      kind: 'assistant_action', action: normalized.action,
      label: normalized.label || '已落库',
      title: normalized.title || trimText(action.title, 160),
      summary: trimText(result.message, 500),
      entity: result.entity && JSON.stringify(result.entity).length <= 1800 ? result.entity : undefined,
      undoable: Boolean(result.undoable && result.eventId),
      undo: result.eventId ? { kind: 'event', eventId: result.eventId } : null,
      providerLabel
    });
  } catch (error) {
    return baseCard({
      kind: type || 'unknown',
      action: trimText(action?.action, 60) || undefined,
      tool: trimText(action?.tool, 60) || undefined,
      label: '没落成',
      title: trimText(action?.title, 160) || '动作未执行',
      summary: '这次没落库，原文还在对话里。',
      status: 'failed',
      error: trimText(error.message, 300),
      undoable: false,
      providerLabel
    });
  }
};

/* ---------- 撤销 / 提案确认 ---------- */
const undoCard = async (userId, card) => {
  const undo = card.undo || {};
  if (undo.kind === 'event') {
    await rollbackEventById(userId, undo.eventId);
    return '已撤销这次落库';
  }
  if (undo.kind === 'smart') {
    const r = await undoSmart(userId, undo.captureId);
    return r.receipt_text || '已撤销，原文回到收集箱待处理';
  }
  if (undo.kind === 'page_blocks') {
    const page = await WorkspacePage.findOne({ where: { id: undo.pageId, user_id: userId } });
    if (!page) throw err('页面不存在，无法撤销插入。', 404);
    const ids = (undo.blockIds || []).map(posId).filter(Boolean);
    const deleted = ids.length ? await WorkspaceBlock.destroy({ where: { id: ids, page_id: page.id } }) : 0;
    invalidateUserCache(userId);
    return `已移除插入的 ${deleted} 个块`;
  }
  if (undo.kind === 'proposal_restore') {
    const snap = undo.snapshot || {};
    if (undo.proposalKind === 'delete_schedule_block' && snap.title) {
      await ScheduleBlock.create({
        user_id: userId, source_type: snap.source_type || 'manual', plan_id: snap.plan_id || null,
        plan_block_id: snap.plan_block_id || null, title: snap.title,
        scheduled_date: snap.scheduled_date, start_time: snap.start_time || null,
        duration_minutes: snap.duration_minutes || 60, status: snap.status || 'scheduled'
      });
      invalidateUserCache(userId);
      return '已恢复删除的日程';
    }
    if (undo.proposalKind === 'delete_capture' && snap.content) {
      await QuickCapture.create({
        user_id: userId, type: snap.type || 'idea', content: snap.content,
        status: snap.status || 'pending', metadata: snap.metadata || {}
      });
      invalidateUserCache(userId);
      return '已恢复删除的收集条目';
    }
    if (undo.proposalKind === 'archive_record') {
      await WorkspacePage.update({ status: 'active' }, { where: { id: undo.id, user_id: userId } });
      invalidateUserCache(userId);
      return '已恢复归档的记录';
    }
    throw err('这张卡的撤销信息不完整。');
  }
  if (undo.kind === 'mcp') {
    const { tool, data = {}, prev } = undo;
    if (tool === 'schedule_task' && data.id) {
      await ScheduleBlock.destroy({ where: { id: data.id, user_id: userId } });
    } else if (tool === 'create_capture' && (data.id || data.capture_id)) {
      // smart 安排的收集走 undoSmart 才能连业务对象一起撤
      if (data.capture_id) { const r = await undoSmart(userId, data.capture_id); return r.receipt_text || '已撤销'; }
      await QuickCapture.destroy({ where: { id: data.id, user_id: userId } });
    } else if (tool === 'create_record' && data.id) {
      await WorkspacePage.update({ status: 'archived' }, { where: { id: data.id, user_id: userId } });
      if (data.plan_id) await Plan.update({ status: 'archived' }, { where: { id: data.plan_id, user_id: userId } }).catch(() => {});
    } else if (tool === 'check_in_habit' && data.habitId && !data.alreadyDone) {
      const checkIn = await HabitCheckIn.findOne({ where: { habit_id: data.habitId, date: dayKey() } });
      if (checkIn) {
        checkIn.count = Math.max(0, checkIn.count - 1);
        if (checkIn.count <= 0) await checkIn.destroy(); else await checkIn.save();
      }
      const habit = await Habit.findOne({ where: { id: data.habitId, user_id: userId } });
      if (habit) {
        const all = await HabitCheckIn.findAll({ where: { habit_id: habit.id } });
        const dates = new Set(all.map((c) => String(c.date).slice(0, 10)));
        let streak = 0; let cursor = dayKey();
        const shift = (key, days) => { const d = new Date(`${key}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
        while (dates.has(cursor)) { streak += 1; cursor = shift(cursor, -1); }
        habit.streak = streak;
        await habit.save();
      }
    } else if (tool === 'complete_task' && data.id && !data.alreadyDone) {
      await ScheduleBlock.update(
        { status: prev?.status && prev.status !== 'completed' ? prev.status : 'scheduled' },
        { where: { id: data.id, user_id: userId } }
      );
    } else if (tool === 'set_top3') {
      const [state] = await WorkspaceState.findOrCreate({ where: { user_id: userId }, defaults: { summary: {} } });
      state.summary = { ...(state.summary || {}), todayPriorities: prev?.todayPriorities || null };
      await state.save();
    } else if (tool === 'log_focus' && data.id) {
      await PomodoroSession.destroy({ where: { id: data.id, user_id: userId } });
    } else {
      throw err('这张卡暂时不能撤销。');
    }
    invalidateUserCache(userId);
    return '已撤销';
  }
  throw err('这张卡暂时不能撤销。');
};

const confirmProposal = async (userId, card) => {
  const { kind, id } = card.payload || {};
  if (kind === 'delete_schedule_block') {
    const block = await ScheduleBlock.findOne({ where: { id, user_id: userId } });
    if (!block) throw err('日程不存在，可能已经删了。', 404);
    const snapshot = block.toJSON();
    await block.destroy();
    invalidateUserCache(userId);
    return { summary: `已删除日程「${snapshot.title}」`, undo: { kind: 'proposal_restore', proposalKind: kind, id, snapshot } };
  }
  if (kind === 'delete_capture') {
    const capture = await QuickCapture.findOne({ where: { id, user_id: userId } });
    if (!capture) throw err('收集条目不存在，可能已经删了。', 404);
    const snapshot = capture.toJSON();
    await capture.destroy();
    invalidateUserCache(userId);
    return { summary: '已删除收集条目', undo: { kind: 'proposal_restore', proposalKind: kind, id, snapshot } };
  }
  if (kind === 'archive_record') {
    const page = await WorkspacePage.findOne({ where: { id, user_id: userId } });
    if (!page) throw err('记录不存在。', 404);
    await page.update({ status: 'archived' });
    invalidateUserCache(userId);
    return { summary: `已归档「${page.title}」`, undo: { kind: 'proposal_restore', proposalKind: kind, id } };
  }
  throw err('未知提案类型。');
};

/* ---------- 对话核心（普通 + SSE 准流式 + 重新生成共用） ---------- */
const historyForModel = (messages = []) => {
  const recent = messages.slice(-40); // 20 轮
  const kept = [];
  let total = 0;
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const content = trimText(recent[i].content, 2500);
    if (!content || !['user', 'assistant'].includes(recent[i].role)) continue;
    if (kept.length && total + content.length > 12000) break;
    kept.unshift({ role: recent[i].role, content });
    total += content.length;
  }
  const dropped = messages.length - kept.length;
  if (dropped > 0) {
    const summary = messages.slice(0, dropped).slice(-6)
      .map((m) => `${m.role === 'user' ? '用户' : '小安'}：${trimText(m.content, 60)}`).join('；').slice(0, 800);
    kept.unshift({ role: 'system', content: `较早对话摘要（共 ${dropped} 条，已裁剪）：${summary}` });
  }
  return kept;
};

const runChat = async (userId, input) => {
  const message = trimText(input.message, 4000);
  if (!message) throw err('请输入想让小安处理的问题。');
  const source = SOURCES.has(input.source) ? input.source : 'chat';
  const allowTodayContext = input.allowTodayContext !== false && input.allow_today_context !== false;

  let conversation = input.conversationId ? await findConversation(input.conversationId, userId) : null;
  if (input.conversationId && !conversation) throw err('对话不存在', 404, 'AI_CONVERSATION_NOT_FOUND');
  const pageRef = await resolvePageRef(userId, input.pageRef || input.context || conversation?.metadata?.pageRef || {});

  if (!conversation) {
    conversation = await WorkspaceAiConversation.create({
      user_id: userId,
      scope: 'xiaoan',
      plan_id: pageRef?.planId || null,
      title: message.slice(0, 40) || '新对话',
      messages: [],
      context_snapshot: pageRef ? { pageId: pageRef.pageId, planId: pageRef.planId, pageType: pageRef.pageType, planTitle: pageRef.title } : {},
      metadata: { source, pinned: false, pageRef: pageRef ? { pageId: pageRef.pageId, planId: pageRef.planId, pageType: pageRef.pageType, title: pageRef.title } : null }
    });
  }

  // 幂等：同一 clientMessageId 重发（离线补发/重试）直接回已有结果，不重复落库
  const existing = Array.isArray(conversation.messages) ? conversation.messages : [];
  if (input.clientMessageId) {
    const idx = existing.findIndex((m) => m.id === String(input.clientMessageId));
    if (idx >= 0 && existing[idx + 1]?.role === 'assistant') {
      const assistant = existing[idx + 1];
      return {
        conversation, reply: assistant.content, cards: assistant.actions || [],
        assistantMessage: assistant, providerLabel: assistant.providerLabel || null,
        model: assistant.model || null, idempotentReplay: true
      };
    }
  }

  const [context, today] = allowTodayContext
    ? await Promise.all([buildAssistantContext(userId), readToday(userId).catch(() => null)])
    : [{}, null];
  const todaySummary = today?.summary || '';
  const systemPrompt = buildXiaoanSystemPrompt({ nowText: nowText(), todaySummary, pageRef, allowTodayContext });
  const scene = isPlanOutlineIntent(message) ? 'plan' : 'chat';

  const callModel = (extraUserText) => requestChatCompletion({
    userId,
    providerId: input.providerId || input.provider_id || null,
    model: trimText(input.model, 120) || null,
    thinking: typeof input.thinking === 'boolean' ? input.thinking : null,
    webSearch: typeof input.webSearch === 'boolean' ? input.webSearch : null,
    scene,
    messages: [
      { role: 'system', content: systemPrompt },
      ...historyForModel(existing),
      {
        role: 'user',
        content: [
          `用户问题：${message}`,
          allowTodayContext && context && Object.keys(context).length
            ? `真实工作台上下文（真实 id 只能从这里取）：${JSON.stringify(context).slice(0, scene === 'plan' ? 9000 : 6000)}`
            : '',
          pageRef?.summary ? `当前页面内容：\n${pageRef.summary}` : '',
          extraUserText || ''
        ].filter(Boolean).join('\n\n')
      }
    ]
  });

  let remote;
  try {
    remote = await callModel();
  } catch (error) {
    if (error?.code === 'AI_NOT_CONFIGURED') throw err('尚未配置小安能力，请先在「我的 / 小安模型引擎」配置或启用默认小安。', 428, 'AI_NOT_CONFIGURED');
    throw error;
  }
  const actualModel = remote.model || remote.routing?.model || trimText(input.model, 120) || '已配置模型';
  const providerName = remote.routing?.providerName || remote.provider?.name || '小安';
  const providerLabel = `${providerName} · ${actualModel}${remote.routing?.fallbackFrom ? '（已降级）' : ''}`;

  let envelope = parseEnvelope(remote.content);
  let reply = sanitizeReply(envelope?.reply || envelope?.answer || remote.content);
  let rawActions = Array.isArray(envelope?.actions) ? envelope.actions.slice(0, 4) : [];

  // 大纲兜底：要大纲但模型只回文本大纲 → 解析成块直接插入（计划页 fill / 笔记备忘 insert）
  const hasInsertAction = rawActions.some((a) => ['fill_plan_outline', 'insert_page_blocks'].includes(a?.action || a?.type));
  if (!hasInsertAction && isPlanOutlineIntent(message) && looksLikeOutline(envelope?.reply || remote.content)) {
    const blocks = parseOutlineText(envelope?.reply || remote.content);
    if (blocks.length >= 3) {
      const title = pageRef?.title || deriveOutlineTitle(message, blocks);
      rawActions = [pageRef && pageRef.pageType !== 'plan'
        ? { type: 'insert_page_blocks', title, payload: { blocks } }
        : { type: 'assistant_action', action: 'fill_plan_outline', title, payload: { title, blocks } },
      ...rawActions].slice(0, 4);
    }
  }
  // 假报「正在插入」且没动作 → 强制重试一次结构化动作；仍无则诚实回执
  if (!rawActions.some((a) => ['fill_plan_outline', 'insert_page_blocks'].includes(a?.action || a?.type))
    && isPlanOutlineIntent(message) && /正在插入|正在填充|插入当前/.test(reply)) {
    try {
      const retry = await callModel('上一轮你只回了文本没给动作。立刻只返回 JSON 信封，actions 必须含 fill_plan_outline（计划页）或 insert_page_blocks（笔记/备忘），blocks 8-30 个，结合历史信息，禁止说正在插入。');
      const retryEnvelope = parseEnvelope(retry.content);
      const retryActions = Array.isArray(retryEnvelope?.actions) ? retryEnvelope.actions.slice(0, 4) : [];
      if (retryActions.some((a) => ['fill_plan_outline', 'insert_page_blocks'].includes(a?.action || a?.type))) {
        rawActions = retryActions;
        reply = sanitizeReply(retryEnvelope.reply) || reply;
      }
    } catch (_e) { /* 重试失败走诚实回执 */ }
  }

  const cards = [];
  for (const action of rawActions) {
    cards.push(await executeOneAction(userId, action, { context, pageRef, providerLabel }));
  }
  const failed = cards.filter((c) => c.status === 'failed');
  const inserted = cards.some((c) => c.status === 'done' && ['fill_plan_outline', 'insert_page_blocks'].includes(c.action));
  if (isPlanOutlineIntent(message) && !inserted && /正在插入|已插入|已填充/.test(reply)) {
    reply = '这次模型只回了说明、没产出可插入的大纲块，所以还没插入。你再说一次「生成后直接插入当前页」，我会重新生成并落库。';
  }
  if (failed.length && cards.length > failed.length) {
    reply = `${reply}\n（有 ${failed.length} 个动作没落成，见下方卡片。）`;
  } else if (failed.length && !reply) {
    reply = '这次没落成，原因在下方卡片里。';
  }
  if (!reply) reply = cards.length ? cards.map((c) => c.summary).join(' ') : '我看过了，这次没有需要落库的动作。';

  const userMessage = {
    id: String(input.clientMessageId || `user-${Date.now()}`),
    role: 'user', content: message, createdAt: new Date().toISOString(),
    model: trimText(input.model, 120) || null
  };
  const assistantMessage = {
    id: `assistant-${Date.now() + 1}`,
    role: 'assistant', content: reply, createdAt: new Date().toISOString(),
    model: actualModel, routing: remote.routing || null,
    source: 'provider', providerLabel, actions: cards
  };
  const nextMessages = normalizeMessages([...existing, userMessage, assistantMessage]);
  const currentTitle = trimText(conversation.title, 160);
  await conversation.update({
    title: currentTitle && currentTitle !== '新对话' ? currentTitle : message.slice(0, 40),
    messages: nextMessages,
    plan_id: pageRef?.planId || conversation.plan_id,
    context_snapshot: pageRef
      ? { pageId: pageRef.pageId, planId: pageRef.planId, pageType: pageRef.pageType, planTitle: pageRef.title, model: actualModel, capturedAt: new Date().toISOString() }
      : conversation.context_snapshot,
    metadata: {
      ...(conversation.metadata || {}),
      source: conversation.metadata?.source || source,
      pageRef: pageRef ? { pageId: pageRef.pageId, planId: pageRef.planId, pageType: pageRef.pageType, title: pageRef.title } : (conversation.metadata?.pageRef || null)
    },
    provider_id: posId(remote.provider?.id) || conversation.provider_id,
    model: actualModel,
    last_message_at: new Date()
  });

  return {
    conversation,
    reply,
    cards: nextMessages[nextMessages.length - 1]?.actions || cards,
    assistantMessage: nextMessages[nextMessages.length - 1] || assistantMessage,
    userMessage,
    provider: remote.provider || null,
    providerLabel,
    model: actualModel,
    routing: remote.routing || null,
    todaySummary,
    statusLine: today ? buildStatusLine(today) : '',
    chips: buildChips({ pageType: pageRef?.pageType || null, today: today || {} }),
    pageRef: pageRef ? { pageId: pageRef.pageId, planId: pageRef.planId, pageType: pageRef.pageType, title: pageRef.title, blockCount: pageRef.blockCount } : null
  };
};

/* ---------- HTTP ---------- */
const sendError = (res, error) => res.status(error.statusCode || 500).json({
  success: false,
  error: error.message || '小安暂时没处理成功',
  code: error.code || error.statusCode || 500,
  data: error.code === 'AI_NOT_CONFIGURED' ? { setupRequired: true, setupPath: '/profile/ai-providers' } : null
});

exports.status = async (req, res, next) => {
  try {
    const pageType = ['plan', 'note', 'memo'].includes(req.query.pageType) ? req.query.pageType : null;
    const [today, selection] = await Promise.all([
      readToday(req.userId).catch(() => null),
      getAiSelection(req.userId).catch(() => null)
    ]);
    res.json({
      success: true,
      data: {
        statusLine: today ? buildStatusLine(today) : '',
        chips: buildChips({ pageType, today: today || {} }),
        today: today ? { summary: today.summary, ...today.data } : null,
        selection,
        defaultAi: defaultAiStatus(),
        promptVersion: PROMPT_VERSION
      },
      message: '小安状态获取成功',
      code: 200
    });
  } catch (error) { next(error); }
};

exports.listConversations = async (req, res, next) => {
  try {
    const { Op } = require('sequelize');
    const where = { user_id: req.userId, status: 'active' };
    where.scope = req.query.includePlan === '1' ? { [Op.in]: ['xiaoan', 'plan'] } : 'xiaoan';
    const q = trimText(req.query.q, 80);
    const conversations = await WorkspaceAiConversation.findAll({
      where,
      order: [['last_message_at', 'DESC'], ['updatedAt', 'DESC']],
      limit: Math.min(Math.max(Number(req.query.limit) || 50, 1), 100)
    });
    const filtered = q
      ? conversations.filter((c) => c.title?.includes(q)
        || (Array.isArray(c.messages) && c.messages.some((m) => String(m.content || '').includes(q))))
      : conversations;
    const sorted = filtered.sort((a, b) => Number(Boolean(b.metadata?.pinned)) - Number(Boolean(a.metadata?.pinned)));
    res.json({
      success: true,
      data: { conversations: sorted.map((c) => serializeConversation(c)) },
      message: '小安对话列表获取成功',
      code: 200
    });
  } catch (error) { next(error); }
};

exports.createConversation = async (req, res, next) => {
  try {
    const pageRef = await resolvePageRef(req.userId, req.body.pageRef || req.body.context || {});
    const conversation = await WorkspaceAiConversation.create({
      user_id: req.userId,
      scope: 'xiaoan',
      plan_id: pageRef?.planId || null,
      title: trimText(req.body.title, 160) || '新对话',
      messages: [],
      context_snapshot: pageRef ? { pageId: pageRef.pageId, planId: pageRef.planId, pageType: pageRef.pageType, planTitle: pageRef.title } : {},
      metadata: {
        source: SOURCES.has(req.body.source) ? req.body.source : 'chat',
        pinned: Boolean(req.body.pinned),
        pageRef: pageRef ? { pageId: pageRef.pageId, planId: pageRef.planId, pageType: pageRef.pageType, title: pageRef.title } : null
      }
    });
    res.status(201).json({
      success: true,
      data: { conversation: serializeConversation(conversation, true) },
      message: '小安对话已创建',
      code: 201
    });
  } catch (error) { next(error); }
};

exports.getConversation = async (req, res, next) => {
  try {
    const conversation = await findConversation(req.params.id, req.userId);
    if (!conversation) return sendError(res, err('对话不存在', 404, 'AI_CONVERSATION_NOT_FOUND'));
    return res.json({
      success: true,
      data: { conversation: serializeConversation(conversation, true) },
      message: '小安对话获取成功',
      code: 200
    });
  } catch (error) { return next(error); }
};

exports.updateConversation = async (req, res, next) => {
  try {
    const conversation = await findConversation(req.params.id, req.userId);
    if (!conversation) return sendError(res, err('对话不存在', 404, 'AI_CONVERSATION_NOT_FOUND'));
    const updates = {};
    if (req.body.title !== undefined) updates.title = trimText(req.body.title, 160) || '新对话';
    if (req.body.status === 'archived' || req.body.status === 'active') updates.status = req.body.status;
    if (req.body.pinned !== undefined) {
      updates.metadata = { ...(conversation.metadata || {}), pinned: Boolean(req.body.pinned) };
    }
    await conversation.update(updates);
    return res.json({
      success: true,
      data: { conversation: serializeConversation(conversation, true) },
      message: '小安对话已更新',
      code: 200
    });
  } catch (error) { return next(error); }
};

exports.removeConversation = async (req, res, next) => {
  try {
    const conversation = await findConversation(req.params.id, req.userId);
    if (!conversation) return sendError(res, err('对话不存在', 404, 'AI_CONVERSATION_NOT_FOUND'));
    await conversation.destroy();
    return res.json({
      success: true,
      data: { deletedId: Number(req.params.id) },
      message: '小安对话已删除',
      code: 200
    });
  } catch (error) { return next(error); }
};

exports.clearConversations = async (req, res, next) => {
  try {
    const deleted = await WorkspaceAiConversation.destroy({ where: { user_id: req.userId, scope: 'xiaoan' } });
    res.json({ success: true, data: { deleted }, message: '小安对话已清空', code: 200 });
  } catch (error) { next(error); }
};

const chatPayload = (result) => ({
  conversationId: result.conversation.id,
  conversation: serializeConversation(result.conversation),
  reply: result.reply,
  message: result.assistantMessage,
  userMessage: result.userMessage || null,
  cards: result.cards,
  provider: result.provider || null,
  providerLabel: result.providerLabel,
  model: result.model,
  routing: result.routing || null,
  todaySummary: result.todaySummary || '',
  statusLine: result.statusLine || '',
  chips: result.chips || [],
  pageRef: result.pageRef || null,
  promptVersion: PROMPT_VERSION,
  idempotentReplay: Boolean(result.idempotentReplay)
});

/* 发送：默认 JSON；?stream=1 或 Accept: text/event-stream 走 SSE 准流式
   （供应商层暂无真流式：meta 先行，模型返回后 reply 分片 delta，再 cards/done） */
exports.sendMessage = async (req, res, next) => {
  const wantsStream = req.query.stream === '1' || String(req.headers.accept || '').includes('text/event-stream');
  const input = { ...req.body, conversationId: req.params.id || req.body.conversationId || req.body.conversation_id };
  if (!wantsStream) {
    try {
      const result = await runChat(req.userId, input);
      return res.json({ success: true, data: chatPayload(result), message: '小安已回复', code: 200 });
    } catch (error) {
      if (error.statusCode) return sendError(res, error);
      return next(error);
    }
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  const send = (event, data) => { if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  let closed = false;
  req.on('close', () => { closed = true; });
  send('meta', { conversationId: posId(input.conversationId), promptVersion: PROMPT_VERSION });
  const heartbeat = setInterval(() => send('ping', { at: Date.now() }), 15000);
  try {
    const result = await runChat(req.userId, input);
    clearInterval(heartbeat);
    if (!closed) {
      const reply = String(result.reply || '');
      for (let i = 0; i < reply.length; i += 24) send('delta', { text: reply.slice(i, i + 24) });
      send('cards', { cards: result.cards });
      send('done', chatPayload(result));
    }
  } catch (error) {
    clearInterval(heartbeat);
    send('error', { error: error.message || '小安暂时没处理成功', code: error.code || error.statusCode || 500 });
  } finally {
    clearInterval(heartbeat);
    if (!res.writableEnded) res.end();
  }
  return undefined;
};

exports.regenerate = async (req, res, next) => {
  try {
    const conversation = await findConversation(req.params.id, req.userId);
    if (!conversation) return sendError(res, err('对话不存在', 404, 'AI_CONVERSATION_NOT_FOUND'));
    const messages = Array.isArray(conversation.messages) ? [...conversation.messages] : [];
    // 只重生成最后一条：去掉尾部 assistant（其卡片动作已落库的不自动撤销，卡片随消息移除前如实提示）
    let removedCards = [];
    while (messages.length && messages[messages.length - 1].role === 'assistant') {
      removedCards = messages.pop().actions || [];
      break;
    }
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return sendError(res, err('还没有可重新生成的消息。'));
    const withoutLastUser = messages.slice(0, messages.lastIndexOf(lastUser));
    await conversation.update({ messages: normalizeMessages(withoutLastUser) });
    const result = await runChat(req.userId, {
      ...req.body,
      conversationId: conversation.id,
      message: lastUser.content,
      pageRef: req.body.pageRef || conversation.metadata?.pageRef || undefined
    });
    return res.json({
      success: true,
      data: { ...chatPayload(result), removedCards },
      message: '已重新生成（上一条已落库的动作未自动撤销，可在旧卡片撤销后重做）',
      code: 200
    });
  } catch (error) {
    if (error.statusCode) return sendError(res, error);
    return next(error);
  }
};

/* 卡片操作：undo / confirm / reject / edit，状态回写消息 */
const findCard = async (userId, conversationId, cardIdValue) => {
  const conversation = await findConversation(conversationId, userId);
  if (!conversation) throw err('对话不存在', 404, 'AI_CONVERSATION_NOT_FOUND');
  const messages = Array.isArray(conversation.messages) ? conversation.messages : [];
  for (const message of messages) {
    const card = (message.actions || []).find((a) => a.id === cardIdValue);
    if (card) return { conversation, messages, message, card };
  }
  throw err('卡片不存在', 404, 'XIAOAN_CARD_NOT_FOUND');
};

const persistCard = async ({ conversation, messages }) => {
  await conversation.update({ messages: normalizeMessages(messages), last_message_at: new Date() });
};

exports.undoCardAction = async (req, res, next) => {
  try {
    const found = await findCard(req.userId, req.params.id, req.params.cardId);
    if (found.card.status === 'undone') {
      return res.json({ success: true, data: { card: found.card, alreadyUndone: true }, message: '已经撤销过了', code: 200 });
    }
    if (!found.card.undoable || !found.card.undo) return sendError(res, err('这张卡暂时不能撤销。'));
    const message = await undoCard(req.userId, found.card);
    found.card.status = 'undone';
    found.card.summary = message;
    await persistCard(found);
    const saved = (normalizeMessages(found.messages).flatMap((m) => m.actions || [])).find((a) => a.id === found.card.id) || found.card;
    return res.json({ success: true, data: { card: saved }, message, code: 200 });
  } catch (error) {
    if (error.statusCode) return sendError(res, error);
    return next(error);
  }
};

exports.decideProposal = async (req, res, next) => {
  try {
    const found = await findCard(req.userId, req.params.id, req.params.cardId);
    if (found.card.type !== 'proposal') return sendError(res, err('这张卡不是提案。'));
    if (found.card.status !== 'pending') {
      return res.json({ success: true, data: { card: found.card }, message: '提案已处理', code: 200 });
    }
    if (req.params.decision === 'reject') {
      found.card.status = 'rejected';
      found.card.summary = '已取消，没有执行。';
      await persistCard(found);
      return res.json({ success: true, data: { card: found.card }, message: '已取消提案', code: 200 });
    }
    const result = await confirmProposal(req.userId, found.card);
    found.card.status = 'confirmed';
    found.card.summary = result.summary;
    found.card.undo = result.undo;
    found.card.undoable = true;
    await persistCard(found);
    const saved = (normalizeMessages(found.messages).flatMap((m) => m.actions || [])).find((a) => a.id === found.card.id) || found.card;
    return res.json({ success: true, data: { card: saved }, message: result.summary, code: 200 });
  } catch (error) {
    if (error.statusCode) return sendError(res, error);
    return next(error);
  }
};

/* 编辑回执：smart 卡走 updateSmart（改标题/日期/时间/提醒开关）；MCP 排程卡改日程块字段 */
exports.editCardAction = async (req, res, next) => {
  try {
    const found = await findCard(req.userId, req.params.id, req.params.cardId);
    const patch = req.body || {};
    let summary = '';
    if (found.card.kind === 'smart_capture' && found.card.undo?.captureId) {
      const r = await updateSmart(req.userId, found.card.undo.captureId, {
        title: patch.title,
        content: patch.content,
        date: patch.date,
        time: patch.time,
        reminder_enabled: patch.reminderEnabled ?? patch.reminder_enabled,
        reminder_minutes_before: patch.reminderMinutesBefore ?? patch.reminder_minutes_before,
        confirm: patch.confirm
      });
      summary = r.receipt_text;
      found.card.needsReview = Boolean(r.needs_review);
      if (r.extraction?.title) found.card.title = r.extraction.title;
    } else if (found.card.tool === 'schedule_task' && found.card.undo?.data?.id) {
      const block = await ScheduleBlock.findOne({ where: { id: found.card.undo.data.id, user_id: req.userId } });
      if (!block) return sendError(res, err('排程已不存在，可撤销后重新安排', 404));
      if (patch.title !== undefined) block.title = trimText(patch.title, 255) || block.title;
      if (patch.date !== undefined) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(patch.date))) return sendError(res, err('日期不合法'));
        block.scheduled_date = patch.date;
      }
      if (patch.time !== undefined) {
        if (patch.time && !/^\d{2}:\d{2}$/.test(String(patch.time))) return sendError(res, err('时间不合法'));
        block.start_time = patch.time || null;
      }
      await block.save();
      invalidateUserCache(req.userId);
      found.card.title = block.title;
      summary = `已改：${String(block.scheduled_date).slice(0, 10)}${block.start_time ? ` ${block.start_time}` : ''}「${block.title}」`;
    } else {
      return sendError(res, err('这张卡不支持编辑，可撤销后重新安排。'));
    }
    found.card.summary = summary;
    found.card.status = 'done';
    await persistCard(found);
    const saved = (normalizeMessages(found.messages).flatMap((m) => m.actions || [])).find((a) => a.id === found.card.id) || found.card;
    return res.json({ success: true, data: { card: saved }, message: summary, code: 200 });
  } catch (error) {
    if (error.statusCode) return sendError(res, error);
    return next(error);
  }
};

exports._internals = { runChat, executeOneAction, undoCard, confirmProposal, resolvePageRef, serializeConversation, insertPageBlocks };
