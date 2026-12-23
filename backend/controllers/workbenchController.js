// 超级个人工作台增量：晨间三件事提议 / 收集 AI 整理 / 复习卡 / 教练主动提示 / 成长轨迹
const { Op } = require('sequelize');
const { Habit, HabitCheckIn, QuickCapture, ReviewEntry, ScheduleBlock, PomodoroSession, WorkspaceState, WorkspacePage, ReviewCard, InterventionEvent } = require('../models');
const { streaksForCheckIns, checkInTotal, focusMinutesOf } = require('../utils/statsCore');
const { invalidateUserCache } = require('../utils/cache');
const { generateJson } = require('../utils/aiSupply');
const { nextAction, parseBool } = require('../utils/loopHelpers');
const fsrs = require('../utils/fsrs');

const { dayKey, addDays, tzHour } = require('../utils/time'); // 统一 Asia/Shanghai
const ok = (res, data, message = '成功') => res.json({ success: true, data, message, code: 200 });

async function tryAiJson(userId, prompt, purpose = 'workbench') {
  const r = await generateJson(userId, { purpose, prompt, maxTokens: 600 });
  return r.data ? { ...r.data, providerName: r.routing?.providerName || '小安' } : r.data;
}

// 规则分类兜底
function ruleClassify(content, type) {
  const c = String(content || '');
  if (type === 'learning' || /学习|笔记|教程|文章|视频|单词|阅读|复习|知识点/.test(c)) return { category: 'learning', destination: 'note', reason: '学习类内容，建议先存笔记，再从笔记生成复习卡' };
  if (type === 'habit' || /每天|坚持|习惯|打卡|早起|运动|跑步/.test(c)) return { category: 'habit', destination: 'habit', reason: '像长期习惯，建议转习惯备注/新建习惯' };
  if (type === 'task' || type === 'plan' || /完成|提交|做|写|准备|安排|截止|明天|今天/.test(c)) return { category: 'task', destination: 'plan', reason: '像待办任务，建议转计划排期' };
  if (/复盘|反思|总结|卡住|情绪/.test(c)) return { category: 'reflection', destination: 'review', reason: '像复盘素材，建议转复盘' };
  if (/资料|链接|文章|https?:\/\//.test(c) && c.length > 60) return { category: 'note', destination: 'note', reason: '像要留的资料，建议存笔记' };
  return { category: 'idea', destination: 'memo', reason: '零碎想法，建议存备忘（不提醒、随时找得到）' };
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
    // 复盘回流：最近 3 天内最新一条带 next_step 的复盘都算（漏开一天/半夜写复盘不丢）；
    // 今天白天刚写的复盘是给明天的，不在今晚又冒出来
    const recentReviews = await ReviewEntry.findAll({
      where: { user_id: req.userId, type: 'daily', review_date: { [Op.between]: [addDays(today, -3), today] } },
      order: [['review_date', 'DESC'], ['updatedAt', 'DESC']]
    }).catch(() => []);
    const yReview = recentReviews.find((r) => String(r.next_step || '').trim()
      && (String(r.review_date).slice(0, 10) < today || tzHour() < 12));
    if (yReview?.next_step) {
      // 保存复盘时已自动排次日块：块在未来就不用今早重复提议；块已过期则带 id 拉回今天
      const linkedId = Number(yReview.summary_snapshot?.nextStepBlockId) || null;
      const linked = linkedId ? await ScheduleBlock.findOne({ where: { id: linkedId, user_id: req.userId } }).catch(() => null) : null;
      if (!linked || String(linked.scheduled_date).slice(0, 10) <= today) {
        candidates.push({
          title: yReview.next_step.slice(0, 80), source: 'yesterday_review',
          reason: String(yReview.review_date).slice(0, 10) === yesterday ? '昨日复盘的明天第一步' : '最近一次复盘定的第一步',
          ...(linked && ['scheduled', 'in_progress'].includes(linked.status) ? { scheduleBlockId: linked.id } : {})
        });
      }
    }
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
    const alerts = await coachAlerts(req.userId);
    let emptyState = null;
    if (!uniq.length) {
      const [habitCount, blockCount, captureCount] = await Promise.all([
        Habit.count({ where: { user_id: req.userId } }).catch(() => 0),
        ScheduleBlock.count({ where: { user_id: req.userId } }).catch(() => 0),
        QuickCapture.count({ where: { user_id: req.userId } }).catch(() => 0)
      ]);
      const isNewUser = habitCount === 0 && blockCount === 0 && captureCount === 0;
      emptyState = isNewUser
        ? { isNewUser: true, title: '欢迎来到习知，先做一件小事', description: '不用想完整计划：建一个 2 分钟能做完的习惯，或者直接确认下面这件小事排进今天。' }
        : { isNewUser: false, title: '今天暂时没有待推进的安排', description: '积压清零、习惯都打卡了。可以排一件明天的事，或去收集箱整理一条想法。' };
      if (isNewUser) uniq.push({ title: '写下今天最重要的一件事', source: 'starter', reason: '新手第一步，10 分钟就能做完' });
    }
    ok(res, {
      date: today, candidates: uniq, recommended: uniq, alerts, emptyState,
      nextAction: uniq.length
        ? nextAction('confirm_morning', '确认今天三件事', '/dashboard', '选好后会排进今天的时间线，照着做就行。')
        : nextAction('capture', '去收集箱记一条想法', '/captures', '想到什么先记下来，之后再整理成计划或复习卡。')
    });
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
    if (!items.length) return res.status(400).json({ success: false, error: '没有可确认的事项', message: '先选一件今天要做的事，再点确认', code: 400 });
    const blocks = [];
    let reused = 0; let skipped = 0;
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
          // 只把过期/今天的未完成块拉到今天；未来安排不提前、已完成/跳过的不复活
          if (!['scheduled', 'in_progress'].includes(b.status) || String(b.scheduled_date).slice(0, 10) > today) { skipped += 1; continue; }
          if (String(b.scheduled_date).slice(0, 10) !== today) { b.scheduled_date = today; await b.save(); }
          blocks.push(b); continue;
        }
      }
      const title = String(item.title).slice(0, 255);
      const existing = existingByTitle.get(title.trim());
      if (existing) { blocks.push(existing); reused += 1; continue; }
      const created = await ScheduleBlock.create({ user_id: req.userId, source_type: 'manual', title, scheduled_date: today, start_time: hour <= 21 ? `${String(hour++).padStart(2, '0')}:00` : null, duration_minutes: 25, status: 'scheduled' });
      existingByTitle.set(title.trim(), created);
      blocks.push(created);
    }
    const [state] = await WorkspaceState.findOrCreate({ where: { user_id: req.userId }, defaults: { summary: {} } });
    state.summary = { ...(state.summary || {}), todayPriorities: { date: today, items: blocks.map(b => ({ id: `schedule-${b.id}`, title: b.title, type: 'schedule_block', scheduleBlockId: b.id, status: b.status })), updatedAt: new Date().toISOString() } };
    await state.save();
    invalidateUserCache(req.userId);
    if (!blocks.length) return res.status(400).json({ success: false, error: '没有可确认的事项', message: '选的安排已经完成或在未来日期，今天不用动它', code: 400 });
    ok(res, {
      blocks: blocks.map(b => ({ id: b.id, title: b.title, start_time: b.start_time })), reused, skipped,
      nextAction: nextAction('focus', '开始第一块专注', '/focus', '不用等整点，现在开始 10 分钟也算数。')
    }, reused ? '晨间三件事已在今天（未重复建块）' : '晨间三件事已排入今天');
  } catch (e) { next(e); }
};

exports.organizeCapture = async (req, res, next) => {
  try {
    const cap = await QuickCapture.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!cap) return res.status(404).json({ success: false, error: '收集条目不存在', message: '这条收集找不到了，可能已被删除，刷新看看', code: 404 });
    let result = await tryAiJson(req.userId, `把这条收集分类，只输出JSON {"category":"learning|task|habit|reflection|note|idea","destination":"plan|note|memo|habit|review|archive","reason":"一句话"}。内容：${cap.content}`);
    const source = result?.destination ? 'ai' : 'rule';
    if (!result?.destination) result = ruleClassify(cap.content, cap.type);
    cap.metadata = { ...(cap.metadata || {}), organize: { ...result, source, at: new Date().toISOString() } };
    await cap.save();
    ok(res, { captureId: cap.id, ...result, source, nextAction: result.destination === 'plan' ? nextAction('plan', '转成计划排期', '/plan', '给它排个时间，比躺在收集箱里更容易做完。') : nextAction('capture', '继续整理收集箱', '/captures', '一条一条来，整理完就清爽了。') });
  } catch (e) { next(e); }
};


// 批量预选目的地：一次给多条收集出建议（小安优先、习知-规则兜底），前端一键确认归档。
exports.batchOrganizeCaptures = async (req, res, next) => {
  try {
    const ids = [...new Set((Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 50);
    if (!ids.length) return res.status(400).json({ success: false, error: '没有要整理的收集', code: 400 });
    const caps = await QuickCapture.findAll({ where: { id: { [Op.in]: ids }, user_id: req.userId, status: 'pending' } });
    const items = [];
    for (const cap of caps) {
      const saved = cap.metadata?.organize;
      if (saved?.destination && !req.body.refresh) { items.push({ captureId: cap.id, ...saved }); continue; }
      let result = await tryAiJson(req.userId, `把这条收集分类，只输出JSON {"category":"learning|task|habit|reflection|note|idea","destination":"plan|note|memo|habit|review|archive","reason":"一句话"}。内容：${cap.content}`).catch(() => null);
      const source = result?.destination ? 'ai' : 'rule';
      if (!result?.destination) result = ruleClassify(cap.content, cap.type);
      cap.metadata = { ...(cap.metadata || {}), organize: { ...result, source, at: new Date().toISOString() } };
      await cap.save();
      items.push({ captureId: cap.id, ...result, source });
    }
    ok(res, { items, count: items.length }, `已为 ${items.length} 条预选目的地，确认即可归档`);
  } catch (e) { next(e); }
};

// 手动建卡：无 AI 也能用，自己写问题+答案（明天首次到期）
exports.createManualReviewCard = async (req, res, next) => {
  try {
    const question = String(req.body.question || '').trim().slice(0, 1000);
    const answer = String(req.body.answer || '').trim().slice(0, 2000);
    if (!question || !answer) {
      return res.status(400).json({ success: false, error: '问题和答案都要填', message: '写一个问题和它的答案，就能建一张复习卡', code: 400 });
    }
    const title = String(req.body.title || question).trim().slice(0, 255);
    const points = (Array.isArray(req.body.points) ? req.body.points : []).slice(0, 8).map((point) => String(point).slice(0, 200)).filter(Boolean);
    const sourcePageId = Number(req.body.source_page_id || req.body.sourcePageId) || null;
    if (sourcePageId) {
      const page = await WorkspacePage.findOne({ where: { id: sourcePageId, user_id: req.userId }, attributes: ['id'] });
      if (!page) return res.status(404).json({ success: false, error: '来源页面不存在', code: 404 });
    }
    const created = await ReviewCard.create({
      user_id: req.userId,
      capture_id: Number(req.body.capture_id) || null,
      source_page_id: sourcePageId,
      generation_source: ['rule', 'ai', 'manual'].includes(req.body.generation_source) ? req.body.generation_source : 'manual',
      title, points, question, answer,
      next_review_date: addDays(dayKey(), 1)
    });
    ok(res, created.toJSON(), '复习卡已建，明天首次到期');
  } catch (e) { next(e); }
};

// 全部卡片（管理/编辑用，含未到期）
exports.listReviewCards = async (req, res, next) => {
  try {
    const cards = await ReviewCard.findAll({
      where: { user_id: req.userId },
      order: [['next_review_date', 'ASC'], ['id', 'DESC']],
      limit: Math.min(Math.max(Number(req.query.limit) || 100, 1), 500)
    });
    const sourcePageIds = [...new Set(cards.map((card) => card.source_page_id).filter(Boolean))];
    const sourcePages = sourcePageIds.length
      ? await WorkspacePage.findAll({ where: { id: { [Op.in]: sourcePageIds }, user_id: req.userId }, attributes: ['id', 'title', 'page_type'] })
      : [];
    const sourceById = new Map(sourcePages.map((page) => [page.id, page]));
    ok(res, {
      cards: cards.map((card) => {
        const page = card.source_page_id ? sourceById.get(card.source_page_id) : null;
        return {
          ...card.toJSON(),
          source: page
            ? { type: page.page_type || 'plan', page_id: page.id, title: page.title }
            : (card.capture_id ? { type: 'capture', capture_id: card.capture_id, title: '收集箱' } : null)
        };
      }),
      totalCount: cards.length
    });
  } catch (e) { next(e); }
};

exports.updateReviewCard = async (req, res, next) => {
  try {
    const card = await ReviewCard.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!card) return res.status(404).json({ success: false, error: '复习卡不存在', code: 404 });
    if (req.body.title !== undefined) card.title = String(req.body.title || card.title).trim().slice(0, 255) || card.title;
    if (req.body.question !== undefined) card.question = String(req.body.question || '').trim().slice(0, 1000) || card.question;
    if (req.body.answer !== undefined) card.answer = String(req.body.answer || '').trim().slice(0, 2000) || card.answer;
    if (Array.isArray(req.body.points)) card.points = req.body.points.slice(0, 8).map((point) => String(point).slice(0, 200)).filter(Boolean);
    await card.save();
    ok(res, card.toJSON(), '复习卡已更新');
  } catch (e) { next(e); }
};

exports.deleteReviewCard = async (req, res, next) => {
  try {
    const card = await ReviewCard.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!card) return res.status(404).json({ success: false, error: '复习卡不存在', code: 404 });
    await card.destroy();
    ok(res, { id: card.id }, '复习卡已删除');
  } catch (e) { next(e); }
};

exports.dueReviewCards = async (req, res, next) => {
  try {
    const cards = await ReviewCard.findAll({ where: { user_id: req.userId, next_review_date: { [Op.lte]: dayKey() } }, order: [['next_review_date', 'ASC']], limit: 20 });
    const [dueCount, total, nextCard] = await Promise.all([
      ReviewCard.count({ where: { user_id: req.userId, next_review_date: { [Op.lte]: dayKey() } } }),
      ReviewCard.count({ where: { user_id: req.userId } }),
      ReviewCard.findOne({ where: { user_id: req.userId, next_review_date: { [Op.gt]: dayKey() } }, order: [['next_review_date', 'ASC']] }).catch(() => null)
    ]);
    const sourcePageIds = [...new Set(cards.map((card) => card.source_page_id).filter(Boolean))];
    const sourcePages = sourcePageIds.length
      ? await WorkspacePage.findAll({ where: { id: { [Op.in]: sourcePageIds }, user_id: req.userId }, attributes: ['id', 'title', 'page_type'] })
      : [];
    const sourceById = new Map(sourcePages.map((page) => [page.id, page]));
    const cardsWithSource = cards.map((card) => {
      const page = card.source_page_id ? sourceById.get(card.source_page_id) : null;
      return {
        ...card.toJSON(),
        source: page
          ? { type: page.page_type || 'plan', page_id: page.id, title: page.title }
          : (card.capture_id ? { type: 'capture', capture_id: card.capture_id, title: '收集箱' } : null)
      };
    });
    ok(res, {
      cards: cardsWithSource, dueCount, totalCount: total,
      nextDueDate: nextCard ? String(nextCard.next_review_date).slice(0, 10) : null,
      emptyState: dueCount ? null : {
        title: total ? '今天没有到期的复习卡' : '还没有复习卡',
        description: total ? (nextCard ? `下一张 ${String(nextCard.next_review_date).slice(0, 10)} 到期，今天可以安心做别的。` : '卡片都复习完了。') : '把一条学习内容放进收集箱，就能生成第一张复习卡。'
      },
      nextAction: dueCount
        ? nextAction('review_cards', `复习到期的 ${dueCount} 张卡`, '/review-cards', '先自己回想再看答案，答对间隔自动拉长。')
        : nextAction('capture', '去收集一条学习内容', '/captures', '记下来生成复习卡，明天开始复习。')
    }, dueCount ? `有 ${dueCount} 张复习卡到期` : '今天没有到期的复习卡');
  } catch (e) { next(e); }
};

exports.answerReviewCard = async (req, res, next) => {
  try {
    const card = await ReviewCard.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!card) return res.status(404).json({ success: false, error: '复习卡不存在', message: '这张复习卡找不到了，可能已被删除，刷新看看', code: 404 });
    const grade = fsrs.normalizeGrade(req.body || {});
    const correct = grade !== 'again';
    // 没到期的卡不能提前刷：重复答会把间隔越拉越长、正确率失真
    if (String(card.next_review_date).slice(0, 10) > dayKey()) {
      return res.status(400).json({ success: false, error: '复习卡未到期', message: `这张卡 ${String(card.next_review_date).slice(0, 10)} 才到期，到期再复习效果最好`, code: 400 });
    }
    // FSRS-lite：按等级 + 实际间隔 + 历史难度/稳定度调间隔（旧 correct 布尔兼容映射）
    const today = dayKey();
    const lastDate = card.last_review_date ? String(card.last_review_date).slice(0, 10) : null;
    const elapsedDays = lastDate ? Math.max(0, Math.round((new Date(today) - new Date(lastDate)) / 86400000)) : 0;
    const scheduled = fsrs.schedule(card, grade, elapsedDays);
    card.review_count += 1; if (correct) card.correct_count += 1;
    card.interval_days = scheduled.interval_days;
    card.ease = scheduled.ease;
    card.stability = scheduled.stability;
    card.difficulty = scheduled.difficulty;
    card.lapses = scheduled.lapses;
    card.last_review_date = today;
    card.review_history = [...(Array.isArray(card.review_history) ? card.review_history : []),
      { date: today, grade, elapsedDays, interval_days: scheduled.interval_days, stability: scheduled.stability, difficulty: scheduled.difficulty }].slice(-50);
    card.next_review_date = addDays(today, card.interval_days);
    await card.save();
    // 错题回流：答错自动在明日排一块 15 分钟补强（同卡同日只排一块，重复答不堆块）
    let reinforcement = null;
    if (!correct) {
      const tomorrow = addDays(dayKey(), 1);
      const title = `补强复习：${String(card.title || card.question || '复习卡').slice(0, 80)}`;
      const existing = await ScheduleBlock.findOne({ where: { user_id: req.userId, scheduled_date: tomorrow, title, status: 'scheduled' } });
      reinforcement = existing || await ScheduleBlock.create({
        user_id: req.userId, source_type: 'manual', title,
        scheduled_date: tomorrow, duration_minutes: 15, status: 'scheduled'
      });
      invalidateUserCache(req.userId);
    }
    const remainingDue = await ReviewCard.count({ where: { user_id: req.userId, next_review_date: { [Op.lte]: dayKey() } } }).catch(() => 0);
    ok(res, {
      ...card.toJSON(), remainingDue,
      scheduling: { grade, stability: card.stability, difficulty: card.difficulty, lapses: card.lapses, interval_days: card.interval_days },
      reinforcement: reinforcement ? { id: reinforcement.id, title: reinforcement.title, scheduled_date: String(reinforcement.scheduled_date).slice(0, 10), duration_minutes: reinforcement.duration_minutes } : null,
      accuracy: card.review_count ? Math.round(card.correct_count / card.review_count * 100) : 0,
      nextAction: remainingDue
        ? nextAction('review_cards', `继续复习剩下的 ${remainingDue} 张`, '/review-cards', '一口气清完，今天就不用惦记了。')
        : nextAction('focus', '复习清零，去专注一块', '/focus', '或者写一句复盘收口今天。')
    }, correct ? `记住了，下次 ${card.next_review_date} 再复习` : '没记住也没关系，已在明日排好 15 分钟补强块');
  } catch (e) { next(e); }
};

exports.getCoach = async (req, res, next) => {
  try {
    const alerts = await coachAlerts(req.userId);
    ok(res, {
      alerts,
      emptyState: alerts.length ? null : { title: '现在没有需要提醒的事', description: '习惯、复习、复盘都在轨道上。' },
      nextAction: alerts.length
        ? nextAction(alerts[0].action || 'dashboard', alerts[0].title, '/dashboard', alerts[0].suggestion || '')
        : nextAction('focus', '开始一块专注', '/focus', '状态不错，趁现在推进最重要的一件事。')
    }, alerts.length ? `有 ${alerts.length} 条提醒` : '一切正常，没有提醒');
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
    // 连续天数从真实打卡日期算：currentStreak=当前连续（断连归零），
    // maxStreak/longestStreak=历史最长连续——与洞察 longestStreak 同一口径，不再用缓存 streak 字段
    let currentStreak = 0; let longestStreak = 0;
    for (const h of habits) {
      const st = streaksForCheckIns(checkIns.filter(c => c.habit_id === h.id));
      currentStreak = Math.max(currentStreak, st.currentStreak);
      longestStreak = Math.max(longestStreak, st.longestStreak);
    }
    // 成长值由真实行为折算：打卡/专注/完成块/复盘
    const totalXp = totalCheckIns * 10 + focusMinutes + completedBlocks * 15 + reviews * 5;
    ok(res, {
      totalCheckIns, activeDays, habitCount: habits.length,
      currentStreak, longestStreak, maxStreak: longestStreak,
      focusMinutes, completedBlocks, reviews,
      reviewCards: cards.length, cardAccuracy: cardReviews ? Math.round(cardCorrect / cardReviews * 100) : null,
      growth: { xp: totalXp, level: Math.floor(totalXp / 100) + 1, levelProgress: totalXp % 100 },
      nextAction: habits.length === 0
        ? nextAction('habit', '建第一个 2 分钟习惯', '/habit/create', '小到不可能失败的那种，比如每天复盘 3 分钟。')
        : totalCheckIns === 0
          ? nextAction('check_habit', '完成第一次打卡', '/dashboard', '做了最小版本就打卡，先让连续天数动起来。')
          : focusMinutes === 0
            ? nextAction('focus', '完成第一次专注', '/focus', '10 分钟也算，先体验一次结算同步。')
            : nextAction('weekly_report', '看看成长周报', '/weekly-report', '回顾这周的坚持和专注，给下周定个小目标。'),
      generatedAt: new Date().toISOString()
    });
  } catch (e) { next(e); }
};

// 语音智能收集（阶段1）：说完就落、回执即确认，撤销/改时间/编辑内容无二次确认
const smartCaptureService = require('../utils/smartCaptureService');
const smartFail = (res, e) => res.status(e.statusCode || 500).json({
  success: false, error: e.message || '智能安排失败', message: e.message || '智能安排失败，原文可先收进收集箱', code: e.statusCode || 500
});
exports.voiceSmartCapture = async (req, res, next) => {
  try {
    const data = await smartCaptureService.smartCapture(req.userId, {
      transcript: req.body.transcript || req.body.content || req.body.text,
      transcriptRaw: req.body.transcript_raw || req.body.transcriptRaw || null,
      source: ['mobile', 'web', 'widget'].includes(req.body.source) ? req.body.source : 'web',
      idempotencyKey: req.body.idempotency_key || req.body.idempotencyKey || null
    });
    ok(res, data, data.receipt_text);
  } catch (e) { if (e.statusCode) return smartFail(res, e); next(e); }
};
exports.undoSmartCapture = async (req, res, next) => {
  try {
    const data = await smartCaptureService.undoSmart(req.userId, Number(req.params.id));
    ok(res, data, data.receipt_text);
  } catch (e) { if (e.statusCode) return smartFail(res, e); next(e); }
};
exports.updateSmartCapture = async (req, res, next) => {
  try {
    const data = await smartCaptureService.updateSmart(req.userId, Number(req.params.id), req.body || {});
    ok(res, data, data.receipt_text);
  } catch (e) { if (e.statusCode) return smartFail(res, e); next(e); }
};
