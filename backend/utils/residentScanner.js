// AI 常驻·规则层扫描器：定时扫到期块/断连/未复盘/复习到期，生成干预事件队列（零模型成本）
// 生成类干预（晨间计划/晚间总结）只在攒批窗口产出事件，内容由规则拼装，BYOK/托管时可升级为模型生成
const { Op } = require('sequelize');
const { User, Habit, HabitCheckIn, ScheduleBlock, ReviewEntry, ReviewCard, InterventionEvent } = require('../models');
const { dayKey, inBatchWindow, tzHour } = require('./aiSupply');
const { tzMinute } = require('./time');
const crypto = require('crypto');

const addDays = (key, n) => { const d = new Date(key + 'T12:00:00'); d.setDate(d.getDate() + n); return dayKey(d); };

async function emit(userId, ev) {
  const today = dayKey();
  const dedupe_key = `${today}:${ev.type}:${ev.key || ''}`;
  const [row, created] = await InterventionEvent.findOrCreate({
    where: { user_id: userId, dedupe_key },
    defaults: { ...ev, user_id: userId, dedupe_key, event_date: today, source: ev.source || 'rule', expires_at: new Date(Date.now() + 36 * 3600000) }
  }).catch(() => [null, false]);
  // 已存在且仍 pending：刷新标题/建议/payload（如聚合习惯数、到期卡数变化），不留旧文案；
  // 已 dismissed/acked/done 的不复活（知道了真生效）
  if (row && !created && row.status === 'pending') {
    row.title = ev.title; row.suggestion = ev.suggestion; row.action = ev.action; row.payload = ev.payload || {};
    await row.save().catch(() => {});
  }
  return created ? row : null;
}

async function scanUser(userId) {
  const today = dayKey(); const now = new Date(); const created = [];
  const push = async (ev) => { const r = await emit(userId, ev); if (r) created.push(r); };

  // 1. 到期/过期时间块
  const overdue = await ScheduleBlock.findAll({ where: { user_id: userId, status: { [Op.in]: ['scheduled', 'in_progress'] }, scheduled_date: { [Op.lt]: today } }, order: [['scheduled_date', 'ASC']], limit: 5 }).catch(() => []);
  const overdueTotal = overdue.length
    ? await ScheduleBlock.count({ where: { user_id: userId, status: { [Op.in]: ['scheduled', 'in_progress'] }, scheduled_date: { [Op.lt]: today } } }).catch(() => overdue.length)
    : 0;
  if (overdue.length) await push({ type: 'block_overdue', key: 'all', title: `${overdueTotal} 个安排已过期未完成`, suggestion: '一键失控救援：压缩、顺延或降级为最小版本', action: 'rescue', payload: { blockIds: overdue.map(b => b.id), titles: overdue.map(b => b.title) } });
  const dueToday = await ScheduleBlock.findAll({ where: { user_id: userId, status: 'scheduled', scheduled_date: today }, order: [['start_time', 'ASC']] }).catch(() => []);
  for (const b of dueToday) {
    if (!b.start_time) continue;
    const [h, m] = String(b.start_time).split(':').map(Number);
    const diffMin = (h || 0) * 60 + (m || 0) - (tzHour(now) * 60 + tzMinute(now));
    if (diffMin <= 15 && diffMin >= -30) await push({ type: 'block_due', key: String(b.id), title: `「${b.title}」${diffMin > 0 ? `${diffMin} 分钟后开始` : '已到开始时间'}`, suggestion: '直接开始专注，标题和时长已备好', action: 'start_focus', payload: { scheduleBlockId: b.id, title: b.title, duration: b.duration_minutes || 25 } });
  }

  // 2. 习惯断连/未开始：只扫现存习惯；多条聚合为一条，避免 10+ 条刷屏
  const habits = await Habit.findAll({ where: { user_id: userId } }).catch(() => []);
  const habitIssues = [];
  for (const h of habits) {
    const last = await HabitCheckIn.findOne({ where: { habit_id: h.id }, order: [['date', 'DESC']] }).catch(() => null);
    if (!last) { habitIssues.push({ id: h.id, name: h.name, kind: 'never' }); continue; }
    const gap = Math.round((new Date(today) - new Date(String(last.date).slice(0, 10))) / 86400000);
    if (gap >= 2) habitIssues.push({ id: h.id, name: h.name, kind: 'break', gapDays: gap });
  }
  // 聚合 key 按习惯集合 hash：忽略后集合不变不重提，新习惯加入可再提一条
  if (habitIssues.length > 2) {
    await push({ type: 'habit_attention', key: crypto.createHash('sha1').update(habitIssues.map((i) => i.id).sort((a, b) => a - b).join(',')).digest('hex').slice(0, 12), title: `${habitIssues.length} 个习惯需要重启：${habitIssues.slice(0, 3).map((i) => i.name).join('、')}${habitIssues.length > 3 ? ' 等' : ''}`, suggestion: '别全补，今天先挑一个做 2 分钟最小版本', action: 'check_habit', payload: { habitIds: habitIssues.map((i) => i.id), habits: habitIssues.map((i) => ({ id: i.id, name: i.name })) } });
  } else {
    for (const i of habitIssues) {
      if (i.kind === 'never') await push({ type: 'habit_never', key: String(i.id), title: `「${i.name}」还没开始过`, suggestion: '先做最小版本：2 分钟版，做了就算数', action: 'check_habit', payload: { habitId: i.id } });
      else await push({ type: 'habit_break', key: String(i.id), title: `「${i.name}」已断连 ${i.gapDays} 天`, suggestion: '别补全量，今天只做最小版本（2 分钟）重启连续', action: 'check_habit', payload: { habitId: i.id, gapDays: i.gapDays } });
    }
  }

  // 3. 复习卡到期
  const dueCards = await ReviewCard.count({ where: { user_id: userId, next_review_date: { [Op.lte]: today } } }).catch(() => 0);
  if (dueCards > 0) await push({ type: 'review_cards_due', key: 'all', title: `${dueCards} 张复习卡到期`, suggestion: '按遗忘曲线复习，答对自动拉长间隔', action: 'review_cards', payload: { count: dueCards } });

  // 4. 晚间未复盘（18 点后）
  const review = await ReviewEntry.findOne({ where: { user_id: userId, review_date: today, type: 'daily' } }).catch(() => null);
  const hasReview = review && (review.completed || review.blocked || review.next_step);
  if (!hasReview && tzHour(now) >= 18) await push({ type: 'evening_review', key: 'all', title: '今晚还没复盘收口', suggestion: '可用 AI 草稿（规则拼装今日事实），改两句保存即可', action: 'open_review', payload: {} });

  // 5. 攒批窗口事件：晨间计划 / 晚间总结（规则拼装，零成本；供给为 byok/managed 时前端可一键升级生成）
  if (inBatchWindow(now) && tzHour(now) < 12) {
    // 与晨间提议同口径：最近 3 天最新一条带 next_step 的复盘
    const recentReviews = await ReviewEntry.findAll({ where: { user_id: userId, type: 'daily', review_date: { [Op.between]: [addDays(today, -3), addDays(today, -1)] } }, order: [['review_date', 'DESC'], ['updatedAt', 'DESC']] }).catch(() => []);
    const yReview = recentReviews.find((r) => String(r.next_step || '').trim()) || null;
    await push({ type: 'morning_plan', key: 'all', title: '晨间计划已备好', suggestion: yReview?.next_step ? `先做昨日定的第一步：${String(yReview.next_step).slice(0, 60)}` : '确认今日三件事，排入时间线', action: 'morning', payload: { nextStep: yReview?.next_step || null } });
  }
  if (inBatchWindow(now) && tzHour(now) >= 18) {
    const doneBlocks = await ScheduleBlock.count({ where: { user_id: userId, status: 'completed', scheduled_date: today } }).catch(() => 0);
    await push({ type: 'evening_summary', key: 'all', title: `今日小结：完成 ${doneBlocks} 个安排`, suggestion: hasReview ? '复盘已收口，明天第一步已排好' : '写一句明天第一步，明天直接开干', action: 'open_review', payload: { doneBlocks } });
  }
  return created;
}

async function scanAllUsers() {
  const users = await User.findAll({ attributes: ['id'], limit: 500 }).catch(() => []);
  let total = 0;
  for (const u of users) { const c = await scanUser(u.id).catch(() => []); total += c.length; }
  return total;
}

let timer = null;
function startResidentScanner() {
  const minutes = Math.max(1, Number(process.env.RESIDENT_SCAN_MINUTES) || 15);
  if (timer) return timer;
  const run = () => scanAllUsers().catch(() => {});
  setTimeout(run, 15000); // 启动后先扫一轮
  timer = setInterval(run, minutes * 60000);
  if (timer.unref) timer.unref();
  return timer;
}

module.exports = { scanUser, scanAllUsers, startResidentScanner };
