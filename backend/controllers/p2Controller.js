// P2：全域搜索 / 对外只读 API + MCP（写操作提案确认闸）/ PWA 推送订阅
const crypto = require('crypto');
const { Op } = require('sequelize');
const {
  Habit, QuickCapture, ReviewCard, WorkspaceBlock, WorkspacePage, WorkspaceState
} = require('../models');
const { invalidateUserCache } = require('../utils/cache');

const trimText = (v, n = 255) => String(v || '').replace(/\u0000/g, '').trim().slice(0, n);
const fail = (res, status, error) => res.status(status).json({ success: false, error, code: status });
const ok = (res, data, message = '获取成功', status = 200) => res.status(status).json({ success: true, data, message, code: status });

const blockText = (block) => {
  const c = block?.content;
  if (!c) return '';
  if (typeof c === 'string') return c;
  if (c.text || c.title || c.value) return String(c.text || c.title || c.value);
  if (c.html) return String(c.html).replace(/<[^>]+>/g, ' ');
  return '';
};
const snippet = (text, q) => {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  const i = s.toLowerCase().indexOf(q);
  if (i < 0) return s.slice(0, 120);
  return `${i > 40 ? '…' : ''}${s.slice(Math.max(0, i - 40), i + q.length + 80)}${s.length > i + q.length + 80 ? '…' : ''}`;
};

/* ---------- 全域搜索：记录 / 收集 / 复习 / 习惯 ---------- */
const globalSearch = async (userId, rawQ, limit = 30) => {
  const q = trimText(rawQ, 100).toLowerCase();
  if (!q) return { query: '', groups: { records: [], captures: [], reviewCards: [], habits: [] }, total: 0 };
  const per = Math.min(Math.max(limit, 1), 50);
  const [pages, captures, cards, habits] = await Promise.all([
    WorkspacePage.findAll({ where: { user_id: userId, status: 'active' }, order: [['updatedAt', 'DESC']], limit: 500 }),
    QuickCapture.findAll({ where: { user_id: userId }, order: [['createdAt', 'DESC']], limit: 500 }),
    ReviewCard.findAll({ where: { user_id: userId }, order: [['next_review_date', 'ASC']], limit: 500 }),
    Habit.findAll({ where: { user_id: userId }, limit: 200 })
  ]);
  const blocks = pages.length
    ? await WorkspaceBlock.findAll({ where: { page_id: { [Op.in]: pages.map((p) => p.id) } }, order: [['position', 'ASC']] })
    : [];
  const blocksByPage = new Map();
  blocks.forEach((b) => {
    if (!blocksByPage.has(b.page_id)) blocksByPage.set(b.page_id, []);
    blocksByPage.get(b.page_id).push(b);
  });

  const records = pages.map((page) => {
    const body = (blocksByPage.get(page.id) || []).map(blockText).join(' ');
    const titleHit = page.title.toLowerCase().includes(q);
    const bodyHit = body.toLowerCase().includes(q);
    if (!titleHit && !bodyHit) return null;
    return {
      type: 'record', id: page.id, page_type: page.page_type || 'plan',
      title: page.title, snippet: snippet(bodyHit ? body : page.title, q),
      updatedAt: page.updatedAt, score: titleHit ? 2 : 1
    };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, per);

  const captureHits = captures
    .filter((c) => String(c.content || '').toLowerCase().includes(q))
    .slice(0, per)
    .map((c) => ({ type: 'capture', id: c.id, status: c.status, title: snippet(c.content, q), snippet: snippet(c.content, q), createdAt: c.createdAt }));

  const cardHits = cards
    .filter((c) => `${c.title} ${c.question} ${c.answer}`.toLowerCase().includes(q))
    .slice(0, per)
    .map((c) => ({
      type: 'review_card', id: c.id, title: c.title,
      snippet: snippet(c.question, q), next_review_date: String(c.next_review_date).slice(0, 10),
      source_page_id: c.source_page_id || null
    }));

  const habitHits = habits
    .filter((h) => `${h.name} ${h.description || ''} ${h.category || ''}`.toLowerCase().includes(q))
    .slice(0, per)
    .map((h) => ({ type: 'habit', id: h.id, title: h.name, snippet: snippet(h.description || h.category || '', q), icon: h.icon || null }));

  const groups = { records, captures: captureHits, reviewCards: cardHits, habits: habitHits };
  return { query: rawQ, groups, total: records.length + captureHits.length + cardHits.length + habitHits.length };
};

exports.globalSearch = globalSearch;
exports.search = async (req, res, next) => {
  try {
    const data = await globalSearch(req.userId, req.query.q || req.query.keyword || '', Number(req.query.limit) || 30);
    ok(res, data, data.total ? `找到 ${data.total} 条` : '没有找到相关内容');
  } catch (e) { next(e); }
};

/* ---------- 对外 API 令牌（只读 + 写提案） ----------
   令牌格式 hl_<userId>_<随机>，库里只存 sha256 哈希，存 WorkspaceState.summary.apiTokens。
   写操作不直写：生成提案，用户在应用内确认后才落库（确认闸）。 */
const loadState = async (userId) => {
  const [state] = await WorkspaceState.findOrCreate({ where: { user_id: userId }, defaults: { summary: {} } });
  return state;
};
const saveSummary = async (state, patch) => {
  state.summary = { ...(state.summary || {}), ...patch };
  await state.save();
};
const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
const publicToken = (t) => ({ id: t.id, name: t.name, scope: t.scope, client: t.client || 'generic', createdAt: t.createdAt, lastUsedAt: t.lastUsedAt || null });

exports.listApiTokens = async (req, res, next) => {
  try {
    const state = await loadState(req.userId);
    const summary = state.summary || {};
    ok(res, {
      tokens: (summary.apiTokens || []).map(publicToken),
      proposals: (summary.apiProposals || []).filter((p) => p.status === 'pending'),
      mcpEndpoint: '/mcp',
      audit: (summary.mcpAudit || []).slice(-20).reverse(),
      openApiBase: '/api/open/v1'
    });
  } catch (e) { next(e); }
};

exports.createApiToken = async (req, res, next) => {
  try {
    const state = await loadState(req.userId);
    const tokens = [...((state.summary || {}).apiTokens || [])];
    if (tokens.length >= 10) return fail(res, 400, '令牌最多 10 个，先吊销不用的');
    const raw = `hl_${req.userId}_${crypto.randomBytes(24).toString('base64url')}`;
    const client = req.body?.client === 'xiaoai' ? 'xiaoai' : 'generic';
    const entry = {
      id: crypto.randomUUID(),
      name: trimText(req.body?.name, 60) || (client === 'xiaoai' ? '超级小爱' : '外部 AI'),
      // xiaoai：12 工具子集 + 低风险写授权直达；generic：全量工具，写走提案闸
      scope: client === 'xiaoai' ? 'xiaoai' : 'read+propose',
      client, hash: hashToken(raw), createdAt: new Date().toISOString(), lastUsedAt: null
    };
    tokens.push(entry);
    await saveSummary(state, { apiTokens: tokens });
    // 明文只回这一次
    ok(res, { ...publicToken(entry), token: raw }, '令牌已创建，只显示这一次，请妥善保存', 201);
  } catch (e) { next(e); }
};

exports.deleteApiToken = async (req, res, next) => {
  try {
    const state = await loadState(req.userId);
    const tokens = ((state.summary || {}).apiTokens || []).filter((t) => t.id !== req.params.id);
    await saveSummary(state, { apiTokens: tokens });
    ok(res, { id: req.params.id }, '令牌已吊销');
  } catch (e) { next(e); }
};

// 提案确认闸：确认才真正落库
exports.decideProposal = async (req, res, next) => {
  try {
    const state = await loadState(req.userId);
    const proposals = [...(((state.summary || {}).apiProposals) || [])];
    const proposal = proposals.find((p) => p.id === req.params.id && p.status === 'pending');
    if (!proposal) return fail(res, 404, '提案不存在或已处理');
    const approve = req.body?.approve !== false && req.params.action !== 'reject';
    let created = null;
    if (approve) {
      const { executeWrite, WRITE_TOOLS } = require('./mcpController');
      const kind = proposal.kind === 'capture' ? 'create_capture' : proposal.kind;
      if (!WRITE_TOOLS.includes(kind)) return fail(res, 400, '该提案类型不支持执行');
      const result = await executeWrite(req.userId, kind, proposal.payload || {});
      created = result.data;
      proposal.resultSummary = result.summary;
    }
    proposal.status = approve ? 'approved' : 'rejected';
    proposal.decidedAt = new Date().toISOString();
    await saveSummary(state, { apiProposals: proposals.slice(-50) });
    ok(res, { proposal, createdId: created?.id || null, result: created }, approve ? '已确认并执行' : '已拒绝该提案');
  } catch (e) { next(e); }
};

/* ---------- 对外只读 API / MCP 鉴权 ---------- */
const authApiToken = async (req, res, next) => {
  try {
    const header = String(req.headers.authorization || '');
    const token = (header.startsWith('Bearer ') ? header.slice(7).trim() : header.trim())
      || trimText(req.query?.token, 200) || trimText(req.headers['x-api-key'], 200);
    const match = /^hl_(\d+)_/.exec(token);
    if (!match) return fail(res, 401, '需要有效的 API 令牌（Bearer hl_…）');
    const userId = Number(match[1]);
    const state = await WorkspaceState.findOne({ where: { user_id: userId } });
    const entry = ((state?.summary || {}).apiTokens || []).find((t) => t.hash === hashToken(token));
    if (!entry) return fail(res, 401, '令牌无效或已吊销');
    req.apiUserId = userId;
    req.apiToken = entry;
    entry.lastUsedAt = new Date().toISOString();
    await saveSummary(state, { apiTokens: state.summary.apiTokens });
    return next();
  } catch (e) { return next(e); }
};
exports.authApiToken = authApiToken;

const readHabits = async (userId) => (await Habit.findAll({ where: { user_id: userId }, limit: 100 }))
  .map((h) => ({ id: h.id, name: h.name, description: h.description || '', category: h.category || null }));
const readCaptures = async (userId) => (await QuickCapture.findAll({
  where: { user_id: userId, status: 'pending' }, order: [['createdAt', 'DESC']], limit: 100
})).map((c) => ({ id: c.id, content: c.content, type: c.type, createdAt: c.createdAt }));
const readDueCards = async (userId) => {
  const today = new Date().toISOString().slice(0, 10);
  return (await ReviewCard.findAll({
    where: { user_id: userId, next_review_date: { [Op.lte]: today } }, order: [['next_review_date', 'ASC']], limit: 100
  })).map((c) => ({ id: c.id, title: c.title, question: c.question, next_review_date: String(c.next_review_date).slice(0, 10) }));
};
const readRecords = async (userId) => (await WorkspacePage.findAll({
  where: { user_id: userId, status: 'active' }, order: [['updatedAt', 'DESC']], limit: 100
})).map((p) => ({ id: p.id, title: p.title, page_type: p.page_type || 'plan', updatedAt: p.updatedAt }));

const proposeCapture = async (userId, tokenName, content) => {
  const text = trimText(content, 4000);
  if (!text) { const e = new Error('content 不能为空'); e.statusCode = 400; throw e; }
  const state = await loadState(userId);
  const proposals = [...(((state.summary || {}).apiProposals) || [])];
  const proposal = {
    id: crypto.randomUUID(), kind: 'capture', status: 'pending',
    payload: { content: text }, tokenName: tokenName || null, createdAt: new Date().toISOString()
  };
  proposals.push(proposal);
  await saveSummary(state, { apiProposals: proposals.slice(-50) });
  return proposal;
};

exports.openSearch = async (req, res, next) => {
  try { ok(res, await globalSearch(req.apiUserId, req.query.q || '', 20)); } catch (e) { next(e); }
};
exports.openList = (kind) => async (req, res, next) => {
  try {
    const readers = { habits: readHabits, captures: readCaptures, 'review-cards/due': readDueCards, records: readRecords };
    ok(res, await readers[kind](req.apiUserId));
  } catch (e) { next(e); }
};
exports.openProposeCapture = async (req, res, next) => {
  try {
    const proposal = await proposeCapture(req.apiUserId, req.apiToken?.name, req.body?.content);
    ok(res, { proposal, note: '写操作需用户在习知内确认后才落库' }, '已生成提案，等待用户确认', 202);
  } catch (e) {
    if (e.statusCode) return fail(res, e.statusCode, e.message);
    return next(e);
  }
};

/* ---------- MCP 入口在 mcpController（小爱 12 工具 + 提案闸） ---------- */
exports.mcp = (req, res, next) => require('./mcpController').mcp(req, res, next);

/* ---------- PWA 推送订阅（VAPID 未配置时如实回报，订阅先存） ---------- */
exports.pushStatus = async (req, res, next) => {
  try {
    const state = await loadState(req.userId);
    const subs = ((state.summary || {}).pushSubscriptions) || [];
    ok(res, {
      vapidConfigured: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
      vapidPublicKey: process.env.VAPID_PUBLIC_KEY || null,
      subscriptionCount: subs.length
    });
  } catch (e) { next(e); }
};
exports.savePushSubscription = async (req, res, next) => {
  try {
    const sub = req.body?.subscription;
    if (!sub?.endpoint) return fail(res, 400, 'subscription.endpoint 必填');
    const state = await loadState(req.userId);
    const subs = (((state.summary || {}).pushSubscriptions) || []).filter((s) => s.endpoint !== sub.endpoint);
    subs.push({ endpoint: String(sub.endpoint).slice(0, 1000), keys: sub.keys || {}, createdAt: new Date().toISOString() });
    await saveSummary(state, { pushSubscriptions: subs.slice(-10) });
    ok(res, { subscriptionCount: subs.length }, '推送订阅已保存');
  } catch (e) { next(e); }
};
