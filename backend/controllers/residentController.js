// AI 常驻混合制接口：干预事件队列 / 供给模式与额度开关
const { Op } = require('sequelize');
const { InterventionEvent, AiGenerationCache, Habit, ScheduleBlock, ReviewCard, ReviewEntry } = require('../models');
const { resolveSupply, getQuota, dayKey } = require('../utils/aiSupply');
const { scanUser } = require('../utils/residentScanner');
const { nextAction } = require('../utils/loopHelpers');
const ok = (res, data, message = '成功') => res.json({ success: true, data, message, code: 200 });

// 过滤失效干预：习惯已删/计划块已删或已完成跳过/复习卡已清/复盘已写 的不再展示，
// 并落库标 dismissed 清理，避免每次打开都重复算。聚合事件按剩余习惯重写标题。
async function pruneStale(userId, events) {
  if (!events.length) return events;
  const [habits, blocks, dueCards, review] = await Promise.all([
    Habit.findAll({ where: { user_id: userId }, attributes: ['id', 'name'] }).catch(() => []),
    ScheduleBlock.findAll({ where: { user_id: userId }, attributes: ['id', 'status'] }).catch(() => []),
    ReviewCard.count({ where: { user_id: userId, next_review_date: { [Op.lte]: dayKey() } } }).catch(() => 0),
    ReviewEntry.findOne({ where: { user_id: userId, review_date: dayKey(), type: 'daily' } }).catch(() => null)
  ]);
  const habitById = new Map(habits.map((h) => [Number(h.id), h.name]));
  const blockStatus = new Map(blocks.map((b) => [Number(b.id), b.status]));
  const hasReview = !!(review && (review.completed || review.blocked || review.next_step));
  const alive = [];
  for (const ev of events) {
    const p = ev.payload || {};
    let stale = false;
    if (p.habitId && !habitById.has(Number(p.habitId))) stale = true;
    if (Array.isArray(p.habitIds) && p.habitIds.length) {
      const remaining = p.habitIds.filter((id) => habitById.has(Number(id)));
      if (!remaining.length) stale = true;
      else if (remaining.length !== p.habitIds.length) {
        // 部分习惯已删：按剩余习惯重写标题，不再提及已删习惯
        ev.title = `${remaining.length} 个习惯需要重启：${remaining.slice(0, 3).map((id) => habitById.get(Number(id))).join('、')}${remaining.length > 3 ? ' 等' : ''}`;
        ev.payload = { ...p, habitIds: remaining, habits: remaining.map((id) => ({ id: Number(id), name: habitById.get(Number(id)) })) };
        await ev.save().catch(() => {});
      }
    }
    if (p.scheduleBlockId) {
      const st = blockStatus.get(Number(p.scheduleBlockId));
      if (!st || st === 'completed' || st === 'skipped') stale = true;
    }
    if (Array.isArray(p.blockIds) && p.blockIds.length) {
      const remaining = p.blockIds.filter((id) => ['scheduled', 'in_progress'].includes(blockStatus.get(Number(id))));
      if (!remaining.length) stale = true;
    }
    if (ev.type === 'review_cards_due' && dueCards === 0) stale = true;
    if (ev.type === 'evening_review' && hasReview) stale = true;
    if (stale) { ev.status = 'dismissed'; await ev.save().catch(() => {}); continue; }
    alive.push(ev);
  }
  return alive;
}

// 同一件事只展示一条（type+habitId/blockId/标题去重），总数封顶 5 防刷屏
function dedupeAndCap(events, cap = 5) {
  const seen = new Set(); const out = [];
  // 聚合条覆盖其包含的单条习惯干预（旧版本遗留的单条 pending 不再与聚合重复展示）
  const aggregatedHabitIds = new Set();
  for (const ev of events) {
    if (ev.type === 'habit_attention' && Array.isArray(ev.payload?.habitIds)) {
      ev.payload.habitIds.forEach((id) => aggregatedHabitIds.add(Number(id)));
    }
  }
  for (const ev of events) {
    if (ev.type !== 'habit_attention' && ev.payload?.habitId && aggregatedHabitIds.has(Number(ev.payload.habitId))) continue;
    const p = ev.payload || {};
    const key = p.habitId ? `${ev.type}:habit:${p.habitId}`
      : p.scheduleBlockId ? `${ev.type}:block:${p.scheduleBlockId}`
      : `${ev.type}:${ev.title}`;
    if (seen.has(key)) continue;
    seen.add(key); out.push(ev);
    if (out.length >= cap) break;
  }
  return out;
}

exports.listInterventions = async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    // 打开驾驶舱时顺手扫一轮（规则层零成本），保证队列新鲜；
    // 已 dismissed 的事件 dedupe_key 占位，扫描不会同日重建（知道了真生效）
    await scanUser(req.userId).catch(() => []);
    const events = await InterventionEvent.findAll({
      where: { user_id: req.userId, status: 'pending', event_date: dayKey() },
      order: [['createdAt', 'DESC']], limit: 50
    });
    // 今日已忽略聚合条 -> 其覆盖的单条习惯干预一并清理，不在忽略后冒出来
    const dismissedAgg = await InterventionEvent.findAll({
      where: { user_id: req.userId, event_date: dayKey(), type: 'habit_attention', status: { [Op.ne]: 'pending' } }
    }).catch(() => []);
    const dismissedHabitIds = new Set(dismissedAgg.flatMap((e) => (e.payload?.habitIds || []).map(Number)));
    let pending = events;
    if (dismissedHabitIds.size) {
      pending = [];
      for (const ev of events) {
        if (ev.payload?.habitId && dismissedHabitIds.has(Number(ev.payload.habitId))) {
          ev.status = 'dismissed'; await ev.save().catch(() => {}); continue;
        }
        pending.push(ev);
      }
    }
    const alive = dedupeAndCap(await pruneStale(req.userId, pending));
    ok(res, {
      events: alive, supply: await resolveSupply(req.userId),
      emptyState: alive.length ? null : { title: '现在没有需要处理的事', description: '到期、断连、未复盘都会在这里提醒你，没消息就是一切正常。' },
      nextAction: alive.length
        ? nextAction(alive[0].action || 'dashboard', alive[0].title, '/dashboard', alive[0].suggestion || '')
        : nextAction('focus', '开始一块专注', '/focus', '趁状态好，推进今天最重要的一件事。')
    }, alive.length ? `有 ${alive.length} 条待处理提醒` : '一切正常，没有提醒');
  } catch (e) { next(e); }
};

exports.scanNow = async (req, res, next) => {
  try { const created = await scanUser(req.userId); ok(res, { created: created.length }, `扫描完成，新增 ${created.length} 条干预`); }
  catch (e) { next(e); }
};

exports.updateIntervention = async (req, res, next) => {
  try {
    const ev = await InterventionEvent.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!ev) return res.status(404).json({ success: false, error: '干预事件不存在', message: '这条提醒找不到了，可能已经处理过，刷新看看', code: 404 });
    const status = ['acked', 'dismissed', 'done'].includes(req.body.status) ? req.body.status : 'acked';
    ev.status = status; await ev.save();
    // 忽略聚合条 = 忽略其覆盖的全部单条习惯干预（知道了真生效，不逐条冒出来）
    if (ev.type === 'habit_attention' && Array.isArray(ev.payload?.habitIds) && ev.payload.habitIds.length) {
      const covered = new Set(ev.payload.habitIds.map(Number));
      const siblings = await InterventionEvent.findAll({
        where: { user_id: req.userId, status: 'pending', event_date: ev.event_date }
      }).catch(() => []);
      for (const sib of siblings) {
        if (sib.payload?.habitId && covered.has(Number(sib.payload.habitId))) {
          sib.status = status; await sib.save().catch(() => {});
        }
      }
    }
    ok(res, ev);
  } catch (e) { next(e); }
};

exports.getAiSupply = async (req, res, next) => {
  try {
    const supply = await resolveSupply(req.userId);
    const cacheCount = await AiGenerationCache.count({ where: { user_id: req.userId } }).catch(() => 0);
    const cacheHits = await AiGenerationCache.sum('hit_count', { where: { user_id: req.userId } }).catch(() => 0) || 0;
    ok(res, { ...supply, cache: { entries: cacheCount, hits: cacheHits } });
  } catch (e) { next(e); }
};

// 托管额度/成本控制开关（预留，不接支付；managed_enabled 仅为数据结构与开关）
exports.updateAiSupply = async (req, res, next) => {
  try {
    const quota = await getQuota(req.userId);
    const b = req.body || {};
    if (typeof b.managedEnabled === 'boolean') quota.managed_enabled = b.managedEnabled;
    if (Number.isFinite(b.monthlyCap)) quota.monthly_cap = Math.max(0, Math.min(10000, Math.round(b.monthlyCap)));
    if (Number.isFinite(b.dailyCap)) quota.daily_cap = Math.max(0, Math.min(500, Math.round(b.dailyCap)));
    if (typeof b.smallModelFirst === 'boolean') quota.small_model_first = b.smallModelFirst;
    if (typeof b.batchOnly === 'boolean') quota.batch_only = b.batchOnly;
    if (typeof b.cacheEnabled === 'boolean') quota.cache_enabled = b.cacheEnabled;
    await quota.save();
    ok(res, await resolveSupply(req.userId), '供给设置已保存');
  } catch (e) { next(e); }
};
