// AI 常驻混合制·供给层
// 三层供给：规则常驻（零成本） / BYOK（用户自己的供应商 key） / 托管额度（预留，封顶+超额降级）
// 成本控制：结果缓存、生成攒批窗口、小模型优先配置、每日/每月次数封顶
const crypto = require('crypto');
const { WorkspaceAiProvider, AiQuota, AiGenerationCache } = require('../models');
const { requestChatCompletion, defaultAiStatus } = require('./workspaceAiProviders');

// 常驻扫描/攒批窗口按用户时区（默认 Asia/Shanghai，RESIDENT_TZ 可覆盖），不受服务器 TZ 影响
const TZ = process.env.RESIDENT_TZ || 'Asia/Shanghai';
const tzParts = (d = new Date()) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(d).map(p => [p.type, p.value]));
const dayKey = (d = new Date()) => { const p = tzParts(d); return `${p.year}-${p.month}-${p.day}`; };
const tzHour = (d = new Date()) => Number(tzParts(d).hour) % 24;
const periodKey = (d = new Date()) => dayKey(d).slice(0, 7);

// 攒批窗口：晨间 6-10 点、晚间 18-23 点；batch_only 开启时窗口外生成类请求降级规则
const BATCH_WINDOWS = [[6, 10], [18, 23]];
const inBatchWindow = (d = new Date()) => BATCH_WINDOWS.some(([a, b]) => tzHour(d) >= a && tzHour(d) < b);

async function getQuota(userId) {
  const [quota] = await AiQuota.findOrCreate({ where: { user_id: userId }, defaults: { period_key: periodKey(), daily_key: dayKey() } });
  let dirty = false;
  if (quota.period_key !== periodKey()) { quota.period_key = periodKey(); quota.used_count = 0; dirty = true; }
  if (quota.daily_key !== dayKey()) { quota.daily_key = dayKey(); quota.daily_used = 0; dirty = true; }
  if (dirty) await quota.save();
  return quota;
}

// 与实际调用 resolveActiveProvider 同一口径，否则会出现「供给显示 BYOK 已配置、
// 生成却走模板还提示去配置 AI」的矛盾：默认 active 优先；无默认时仅当恰好 1 个
// active 才用它（多个 active 无默认 = 调用层会报未配置，这里也判未配置并说明原因）。
async function byokProvider(userId) {
  const actives = await WorkspaceAiProvider.findAll({
    where: { user_id: userId, status: 'active' },
    order: [['is_default', 'DESC'], ['updatedAt', 'DESC']]
  }).catch(() => []);
  const picked = actives.find((p) => p.is_default) || (actives.length === 1 ? actives[0] : null);
  return { provider: picked, activeCount: actives.length, ambiguous: !picked && actives.length > 1 };
}

// 当前供给模式：byok > managed（开启且有额度） > rule
async function resolveSupply(userId) {
  const [{ provider, activeCount, ambiguous }, quota] = await Promise.all([byokProvider(userId), getQuota(userId)]);
  const hasByok = !!(provider && provider.encrypted_api_key);
  const managedRemaining = Math.max(0, quota.monthly_cap - quota.used_count);
  const dailyRemaining = Math.max(0, quota.daily_cap - quota.daily_used);
  const defaultAi = defaultAiStatus();
  let mode = 'rule';
  if (hasByok) mode = 'byok';
  else if (defaultAi.configured) mode = 'default';
  else if (quota.managed_enabled && managedRemaining > 0 && dailyRemaining > 0) mode = 'managed';
  return {
    mode,
    label: mode === 'byok' ? `BYOK · ${provider.name || provider.provider} / ${provider.model}` : mode === 'default' ? '小安 · LiteLLM 智能路由' : mode === 'managed' ? `托管额度 · 本月剩余 ${managedRemaining} 次` : '习知-规则 · 常驻免配置',
    defaultAi,
    byok: hasByok ? { provider: provider.provider, model: provider.model, name: provider.name } : null,
    // 已配供应商但不可用的原因（与「从未配置」区分，提示文案据此写，不误导用户去重复配置）
    byokIssue: hasByok ? null
      : ambiguous ? `已配置 ${activeCount} 个 AI 供应商但未设默认，请在 AI 设置里指定默认供应商`
      : provider ? '默认 AI 供应商未填写 API Key，请在 AI 设置里补上'
      : null,
    quota: {
      managedEnabled: !!quota.managed_enabled, monthlyCap: quota.monthly_cap, usedCount: quota.used_count,
      managedRemaining, dailyCap: quota.daily_cap, dailyUsed: quota.daily_used, dailyRemaining,
      smallModelFirst: !!quota.small_model_first, batchOnly: !!quota.batch_only, cacheEnabled: !!quota.cache_enabled,
      periodKey: quota.period_key
    },
    batch: { windows: BATCH_WINDOWS, inWindow: inBatchWindow() }
  };
}

const hashKey = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 64);

// 生成类统一入口：缓存 → 供给判定 → 攒批/封顶 → 调用 → 写缓存/扣额度
// 返回 { data, source: 'cache'|'byok'|'managed'|'rule', degraded?: string }，data 为解析后的 JSON 或 null（调用方规则兜底）
const SCENE_BY_PURPOSE = [/review/, 'review_cards', /summar/, 'summarize', /split/, 'split_tasks'];
async function generateJson(userId, { purpose, prompt, maxTokens = null, scene = null, cacheTtlDays = 7, force = false } = {}) {
  if (!scene) { scene = 'structured_json'; for (let i = 0; i < SCENE_BY_PURPOSE.length; i += 2) if (SCENE_BY_PURPOSE[i].test(purpose || '')) { scene = SCENE_BY_PURPOSE[i + 1]; break; } }
  const quota = await getQuota(userId);
  const cacheKey = hashKey(`${purpose}:${prompt}`);
  if (quota.cache_enabled) {
    const hit = await AiGenerationCache.findOne({ where: { user_id: userId, purpose, cache_key: cacheKey } }).catch(() => null);
    if (hit && (!hit.expires_at || new Date(hit.expires_at) > new Date())) {
      hit.hit_count += 1; await hit.save().catch(() => {});
      return { data: hit.result, source: 'cache' };
    }
  }
  const supply = await resolveSupply(userId);
  if (supply.mode === 'rule') return { data: null, source: 'rule', supply, degraded: supply.byokIssue || (supply.quota.managedEnabled ? '托管额度已用完，降级习知-规则' : '默认智能路由未就绪，习知-规则兜底') };
  if (quota.batch_only && !force && !inBatchWindow()) return { data: null, source: 'rule', supply, degraded: '攒批模式：生成类请求仅晨间/晚间窗口执行，已降级习知-规则' };
  if (quota.daily_used >= quota.daily_cap) return { data: null, source: 'rule', supply, degraded: '今日生成次数已达上限，降级习知-规则' };

  try {
    // 托管层暂与 BYOK 共用同一调用通道（平台 key 接入点预留：MANAGED_AI_* 环境变量，见 resolveSupply 说明）
    const r = await requestChatCompletion({ userId, messages: [{ role: 'user', content: prompt }], scene, maxTokens });
    const text = r.content || r.text || r.reply || '';
    const m = String(text).match(/\{[\s\S]*\}/);
    const data = m ? JSON.parse(m[0]) : null;
    if (!data) return { data: null, source: 'rule', supply, degraded: `已配置的 AI（${supply.label}）返回内容无法解析，已降级习知-规则` };
    quota.daily_used += 1;
    if (supply.mode === 'managed') quota.used_count += 1;
    await quota.save().catch(() => {});
    if (quota.cache_enabled) {
      await AiGenerationCache.upsert({
        user_id: userId, purpose, cache_key: cacheKey, result: data, source: supply.mode,
        expires_at: new Date(Date.now() + cacheTtlDays * 86400000)
      }).catch(() => {});
    }
    return { data, source: supply.mode, supply, model: r.model || null, routing: r.routing || null };
  } catch (e) {
    return { data: null, source: 'rule', supply, degraded: `已配置的 AI（${supply.label}）生成失败（${e.code || e.message || 'unknown'}），已降级习知-规则` };
  }
}

module.exports = { resolveSupply, generateJson, getQuota, inBatchWindow, BATCH_WINDOWS, dayKey, tzHour };
