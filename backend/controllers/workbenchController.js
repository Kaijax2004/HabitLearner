// 超级个人工作台增量：晨间三件事提议 / 收集 AI 整理 / 复习卡 / 教练主动提示 / 成长轨迹+宠物联动
const { Op } = require('sequelize');
const { Habit, HabitCheckIn, QuickCapture, ReviewEntry, ScheduleBlock, PomodoroSession, WorkspaceState, ReviewCard, InterventionEvent } = require('../models');
const { streaksForCheckIns, checkInTotal, focusMinutesOf } = require('../utils/statsCore');
const { invalidateUserCache } = require('../utils/cache');
const { generateJson } = require('../utils/aiSupply');

const { dayKey, addDays, tzHour } = require('../utils/time'); // 统一 Asia/Shanghai
const ok = (res, data, message = '成功') => res.json({ success: true, data, message, code: 200 });

async function tryAiJson(userId, prompt, purpose = 'workbench') {
  const r = await generateJson(userId, { purpose, prompt, maxTokens: 600 });
  return r.data;
}

// 规则分类兜底
function ruleClassify(content, type) {
  const c = String(content || '');
  if (type === 'learning' || /学习|笔记|教程|文章|视频|单词|阅读|复习|知识点/.test(c)) return { category: 'learning', destination: 'review_card', reason: '学习类内容，建议生成复习卡沉淀' };
  if (type === 'habit' || /每天|坚持|习惯|打卡|早起|运动|跑步/.test(c)) return { category: 'habit', destination: 'habit', reason: '像长期习惯，建议转习惯备注/新建习惯' };
  if (type === 'task' || type === 'plan' || /完成|提交|做|写|准备|安排|截止|明天|今天/.test(c)) return { category: 'task', destination: 'plan', reason: '像待办任务，建议转计划排期' };
  if (/复盘|反思|总结|卡住|情绪/.test(c)) return { category: 'reflection', destination: 'review', reason: '像复盘素材，建议转复盘' };
  return { category: 'idea', destination: 'archive', reason: '暂时无明确行动，建议归档待孵化' };
}

// 教练提示：与干预队列同一件事只出现一次——今日已在干预队列(pending)或已被
// 知道了/忽略/完成(dismissed/acked/done)的，不再以 alerts 形式重复刷出来；
// 习惯类多条聚合为一条，总数封顶 3。习惯只查现存习惯，已删习惯不会被提及。
async function coachAlerts(userId) {
  const today = dayKey(); const alerts = [];
  const habits = await Habit.findAll({ where: { user_id: userId } });
  const habitIssues = [];
  for (const h of habits) {
    const last = await HabitCheckIn.findOne({ where: { habit_id: h.id }, order: [['date', 'DESC']] });
    if (!last) { habitIssues.push({ type: 'habit_never', habitId: h.id, name: h.name, title: `「${h.name}」还没开始过`, suggestion: '先做最小版本：2 分钟版，做了就算数', action: 'check_habit' }); continue; }
    const gap = Math.round((new Date(today) - new Date(String(last.date).slice(0, 10))) / 86400000);
    if (gap >= 2) habitIssues.push({ type: 'habit_break', habitId: h.id, name: h.name, gapDays: gap, title: `「${h.name}」已断连 ${gap} 天`, suggestion: '别补全量，今天只做最小版本（2 分钟）重启连续', action: 'check_habit' });
  }
  // 今日干预队列已覆盖（pending 展示中或已忽略）的习惯不再重复提示；新出现的习惯仍可提示
  const todaysEvents = await InterventionEvent.findAll({ where: { user_id: userId, event_date: today } }).catch(() => []);
  const coveredHabitIds = new Set();
  for (const ev of todaysEvents) {
    if (ev.payload?.habitId) coveredHabitIds.add(Number(ev.payload.habitId));
    if (Array.isArray(ev.payload?.habitIds)) ev.payload.habitIds.forEach((id) => coveredHabitIds.add(Number(id)));
  }
  const freshIssues = habitIssues.filter((i) => !coveredHabitIds.has(Number(i.habitId)));
  habitIssues.length = 0; habitIssues.push(...freshIssues);
  if (habitIssues.length > 2) {
    alerts.push({ type: 'habit_attention', habitIds: habitIssues.map((i) => i.habitId), title: `${habitIssues.length} 个习惯需要重启：${habitIssues.slice(0, 3).map((i) => i.name).join('、')}${habitIssues.length > 3 ? ' 等' : ''}`, suggestion: '别全补，今天先挑一个做 2 分钟最小版本', action: 'check_habit' });
  } else {
    alerts.push(...habitIssues.map(({ name, ...rest }) => rest));
  }
  const hour = tzHour();
  const review = await ReviewEntry.findOne({ where: { user_id: userId, review_date: today, type: 'daily' } });
  const hasReview = review && (review.completed || review.blocked || review.next_step);
  if (!hasReview && hour >= 18) alerts.push({ type: 'evening_review', title: '今晚还没复盘收口', suggestion: '花 3 分钟写明天第一步，明天直接开干', action: 'open_review' });
  const dueCards = await ReviewCard.count({ where: { user_id: userId, next_review_date: { [Op.lte]: today } } }).catch(() => 0);
  if (dueCards > 0) alerts.push({ type: 'review_cards_due', count: dueCards, title: `${dueCards} 张复习卡到期`, suggestion: '按遗忘曲线复习，答对自动拉长间隔', action: 'review_cards' });

  const coveredKeys = new Set(todaysEvents.map((ev) => `${ev.type}:all`));
  const seen = new Set();
  return alerts.filter((a) => {
    const key = a.habitId ? `${a.type}:${a.habitId}` : `${a.type}:all`;
    if (seen.has(key)) return false;
    if (!a.habitId && a.type !== 'habit_attention' && coveredKeys.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 3);
}

exports.getMorning = async (req, res, next) => {
  try {
    const today = dayKey(); const yesterday = addDays(today, -1);
    const candidates = [];
    const yReview = await ReviewEntry.findOne({ where: { user_id: req.userId, review_date: yesterday, type: 'daily' }, order: [['updatedAt', 'DESC']] });
    if (yReview?.next_step) candidates.push({ title: yReview.next_step.slice(0, 80), source: 'yesterday_review', reason: '昨日复盘的明天第一步' });
    const pendingBlocks = await ScheduleBlock.findAll({ where: { user_id: req.userId, status: 'scheduled', scheduled_date: { [Op.lt]: today } }, order: [['scheduled_date', 'ASC']], limit: 3 }).catch(() => []);
    pendingBlocks.forEach(b => candidates.push({ title: b.title, source: 'overdue_block', reason: '过期未完成的安排', scheduleBlockId: b.id }));
    const habits = await Habit.findAll({ where: { user_id: req.userId } });
    for (const h of habits) {
      const done = await HabitCheckIn.findOne({ where: { habit_id: h.id, date: today } });
      if (!done) candidates.push({ title: `完成习惯：${h.name}`, source: 'habit', reason: '今日未打卡', habitId: h.id });
      if (candidates.length >= 3) break;
    }
    const captures = await QuickCapture.findAll({ where: { user_id: req.userId, status: 'pending' }, order: [['createdAt', 'DESC']], limit: 3 });
    captures.forEach(c => candidates.push({ title: String(c.content).slice(0, 60), source: 'capture', reason: '收集箱待处理', captureId: c.id }));
    const seen = new Set(); const uniq = candidates.filter(c => !seen.has(c.title) && seen.add(c.title)).slice(0, 3); // 晨间提议限 3 件
    ok(res, { date: today, candidates: uniq, recommended: uniq, alerts: await coachAlerts(req.userId) });
  } catch (e) { next(e); }
};

exports.confirmMorning = async (req, res, next) => {
  try {
    const today = dayKey();
    // 请求内先按标题/scheduleBlockId 去重
    const seenKeys = new Set();
    const items = (Array.isArray(req.body.items) ? req.body.items : [])
      .filter(i => i?.title)
      .filter(i => {
        const key = i.scheduleBlockId ? `id:${i.scheduleBlockId}` : `title:${String(i.title).trim()}`;
        if (seenKeys.has(key)) return false;
        seenKeys.add(key);
        return true;
      }).slice(0, 3); // 先去重再限 3 件
    if (!items.length) return res.status(400).json({ success: false, error: '没有可确认的事项', code: 400 });
    const blocks = [];
    let reused = 0;
    let hour = Math.max(9, tzHour() + 1);
    // 防重复确认建块：今天已有同名未跳过块时直接复用（重复点确认/重试不产生副本）
    const existingToday = await ScheduleBlock.findAll({
      where: { user_id: req.userId, scheduled_date: today, status: { [Op.ne]: 'skipped' } }
    });
    const existingByTitle = new Map(existingToday.map(b => [String(b.title).trim(), b]));
    for (const item of items) {
      if (item.scheduleBlockId) {
        const b = await ScheduleBlock.findOne({ where: { id: item.scheduleBlockId, user_id: req.userId } });
        if (b) {
          if (String(b.scheduled_date).slice(0, 10) !== today) { b.scheduled_date = today; await b.save(); }
          blocks.push(b); continue;
        }
      }
      const title = String(item.title).slice(0, 255);
      const existing = existingByTitle.get(title.trim());
      if (existing) { blocks.push(existing); reused += 1; continue; }
      const created = await ScheduleBlock.create({ user_id: req.userId, source_type: 'manual', title, scheduled_date: today, start_time: `${String(Math.min(hour++, 21)).padStart(2, '0')}:00`, duration_minutes: 25, status: 'scheduled' });
      existingByTitle.set(title.trim(), created);
      blocks.push(created);
    }
    const [state] = await WorkspaceState.findOrCreate({ where: { user_id: req.userId }, defaults: { summary: {} } });
    state.summary = { ...(state.summary || {}), todayPriorities: { date: today, items: blocks.map(b => ({ id: `schedule-${b.id}`, title: b.title, type: 'schedule_block', scheduleBlockId: b.id, status: b.status })), updatedAt: new Date().toISOString() } };
    await state.save();
    invalidateUserCache(req.userId);
    ok(res, { blocks: blocks.map(b => ({ id: b.id, title: b.title, start_time: b.start_time })), reused }, reused ? '晨间三件事已在今天（未重复建块）' : '晨间三件事已排入今天');
  } catch (e) { next(e); }
};

exports.organizeCapture = async (req, res, next) => {
  try {
    const cap = await QuickCapture.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!cap) return res.status(404).json({ success: false, error: '收集条目不存在', code: 404 });
    let result = await tryAiJson(req.userId, `把这条收集分类，只输出JSON {"category":"learning|task|habit|reflection|idea","destination":"review_card|plan|habit|review|archive","reason":"一句话"}。内容：${cap.content}`);
    const source = result?.destination ? 'ai' : 'rule';
    if (!result?.destination) result = ruleClassify(cap.content, cap.type);
    cap.metadata = { ...(cap.metadata || {}), organize: { ...result, source, at: new Date().toISOString() } };
    await cap.save();
    ok(res, { captureId: cap.id, ...result, source });
  } catch (e) { next(e); }
};

exports.createReviewCard = async (req, res, next) => {
  try {
    const cap = await QuickCapture.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!cap) return res.status(404).json({ success: false, error: '收集条目不存在', code: 404 });
    const existing = await ReviewCard.findOne({ where: { user_id: req.userId, capture_id: cap.id } });
    if (existing) return ok(res, existing, '复习卡已存在');
    let card = await tryAiJson(req.userId, `把学习内容做成复习卡，只输出JSON {"title":"标题","points":["要点1","要点2"],"question":"自测题","answer":"参考答案"}。内容：${cap.content}`);
    const source = card?.question ? 'ai' : 'rule';
    if (!card?.question) {
      const sentences = String(cap.content).split(/[。；;\n]/).map(s => s.trim()).filter(Boolean);
      card = { title: sentences[0]?.slice(0, 40) || '学习复习卡', points: sentences.slice(0, 4), question: `复述要点：${sentences[0]?.slice(0, 60) || cap.content.slice(0, 60)}`, answer: cap.content.slice(0, 500) };
    }
    const created = await ReviewCard.create({ user_id: req.userId, capture_id: cap.id, title: String(card.title).slice(0, 255), points: card.points || [], question: card.question, answer: card.answer, next_review_date: addDays(dayKey(), 1) });
    ok(res, { ...created.toJSON(), source }, '复习卡已生成，明天首次复习');
  } catch (e) { next(e); }
};

exports.dueReviewCards = async (req, res, next) => {
  try {
    const cards = await ReviewCard.findAll({ where: { user_id: req.userId, next_review_date: { [Op.lte]: dayKey() } }, order: [['next_review_date', 'ASC']], limit: 20 });
    const total = await ReviewCard.count({ where: { user_id: req.userId } });
    ok(res, { cards, dueCount: cards.length, totalCount: total });
  } catch (e) { next(e); }
};

exports.answerReviewCard = async (req, res, next) => {
  try {
    const card = await ReviewCard.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!card) return res.status(404).json({ success: false, error: '复习卡不存在', code: 404 });
    const correct = !!req.body.correct;
    card.review_count += 1; if (correct) card.correct_count += 1;
    // SM-2 简化：答对间隔 ×ease，答错重置 1 天
    card.interval_days = correct ? Math.max(1, Math.round(card.interval_days * card.ease)) : 1;
    card.ease = Math.max(1.3, Math.min(2.8, card.ease + (correct ? 0.1 : -0.2)));
    card.next_review_date = addDays(dayKey(), card.interval_days);
    await card.save();
    ok(res, { ...card.toJSON(), accuracy: card.review_count ? Math.round(card.correct_count / card.review_count * 100) : 0 });
  } catch (e) { next(e); }
};

exports.getCoach = async (req, res, next) => { try { ok(res, { alerts: await coachAlerts(req.userId) }); } catch (e) { next(e); } };

async function petGrowth(userId) {
  const [state] = await WorkspaceState.findOrCreate({ where: { user_id: userId }, defaults: { summary: {} } });
  const pet = state.summary?.petGrowth || { xp: 0, feeds: 0, lastFeedDate: null };
  return { state, pet };
}
exports.feedPet = async (req, res, next) => {
  try {
    const { state, pet } = await petGrowth(req.userId);
    // 固定 +10，忽略客户端传入的 xp（防刷成长值）
    const xpGain = 10;
    pet.xp = (pet.xp || 0) + xpGain; pet.feeds = (pet.feeds || 0) + 1; pet.lastFeedDate = dayKey();
    state.summary = { ...(state.summary || {}), petGrowth: pet }; await state.save();
    ok(res, { pet: { ...pet, level: Math.floor(pet.xp / 100) + 1 }, xpGain }, '宠物吃饱了，成长值+10');
  } catch (e) { next(e); }
};

exports.getGrowth = async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store'); // 成长轨迹实时算，不走缓存（完成块/打卡后立即同步）
    const habits = await Habit.findAll({ where: { user_id: req.userId } });
    const habitIds = habits.map(h => h.id);
    const checkIns = habitIds.length ? await HabitCheckIn.findAll({ where: { habit_id: { [Op.in]: habitIds } } }) : [];
    const totalCheckIns = checkInTotal(checkIns);
    const activeDays = new Set(checkIns.filter(c => Number(c.count) > 0).map(c => String(c.date).slice(0, 10))).size;
    // 专注含运行中段已跑时长，与洞察/周报同一口径（statsCore）
    const sessions = await PomodoroSession.findAll({ where: { user_id: req.userId }, attributes: ['status', 'current_phase', 'total_focus_seconds', 'phase_started_at', 'phase_ends_at'] });
    const focusMinutes = focusMinutesOf(sessions);
    const completedBlocks = await ScheduleBlock.count({ where: { user_id: req.userId, status: 'completed' } });
    const reviews = await ReviewEntry.count({ where: { user_id: req.userId } });
    const cards = await ReviewCard.findAll({ where: { user_id: req.userId } });
    const cardReviews = cards.reduce((s, c) => s + c.review_count, 0);
    const cardCorrect = cards.reduce((s, c) => s + c.correct_count, 0);
    const { pet } = await petGrowth(req.userId);
    // 连续天数从真实打卡日期算：currentStreak=当前连续（断连归零），
    // maxStreak/longestStreak=历史最长连续——与洞察 longestStreak 同一口径，不再用缓存 streak 字段
    let currentStreak = 0; let longestStreak = 0;
    for (const h of habits) {
      const st = streaksForCheckIns(checkIns.filter(c => c.habit_id === h.id));
      currentStreak = Math.max(currentStreak, st.currentStreak);
      longestStreak = Math.max(longestStreak, st.longestStreak);
    }
    // 成长值与真实行为联动：打卡/专注/完成块都喂宠物（历史行为折算 + 主动喂养）
    const behaviorXp = totalCheckIns * 10 + focusMinutes + completedBlocks * 15 + reviews * 5;
    const totalXp = behaviorXp + (pet.xp || 0);
    ok(res, {
      totalCheckIns, activeDays, habitCount: habits.length,
      currentStreak, longestStreak, maxStreak: longestStreak,
      focusMinutes, completedBlocks, reviews,
      reviewCards: cards.length, cardAccuracy: cardReviews ? Math.round(cardCorrect / cardReviews * 100) : null,
      pet: { ...pet, xp: totalXp, level: Math.floor(totalXp / 100) + 1, levelProgress: totalXp % 100 },
      generatedAt: new Date().toISOString()
    });
  } catch (e) { next(e); }
};
