// 引流级功能：一句话生成计划 / 导入转日程 / 语音速记拆分 / AI 复盘草稿 / 失控救援
// AI 有 key 走 AI，无 key 规则/模板兜底；预览与落库分离，用户确认才写库。
const { Op } = require('sequelize');
const { Habit, HabitCheckIn, Plan, PlanBlock, WorkspacePage, WorkspaceBlock, ScheduleBlock, QuickCapture, ReviewCard, ReviewEntry, PomodoroSession, WorkspaceState } = require('../models');
const { generateJson } = require('../utils/aiSupply');
const { focusMinutesOf } = require('../utils/statsCore');
const { invalidateUserCache } = require('../utils/cache');
const { isBacklogBlock, nextAction } = require('../utils/loopHelpers');

const { dayKey, addDays, tzHour } = require('../utils/time'); // 统一 Asia/Shanghai
const ok = (res, data, message = '成功') => res.json({ success: true, data, message, code: 200 });
const bad = (res, message) => res.status(400).json({ success: false, error: message, message, code: 400 });

async function tryAiJson(userId, prompt, maxTokens = 1200) {
  const r = await generateJson(userId, { purpose: 'killer', prompt, maxTokens });
  return r.data;
}
// 带供给信息的版本：提示文案必须与 BYOK 实际配置一致（已配置但生成失败 ≠ 未配置）
async function tryAiJsonFull(userId, prompt, maxTokens = 1200) {
  return generateJson(userId, { purpose: 'killer', prompt, maxTokens });
}

// 每日时间块总时长不得超过用户设定 minutesPerDay：超了等比缩放，
// 缩到 <5 分钟的尾部块直接丢弃；总时长恒 ≤ minutes（模板/AI/落库共用）。
function normalizeDailyTemplate(items, minutes) {
  const cap = Math.min(600, Math.max(10, Number(minutes) || 60));
  let list = (Array.isArray(items) ? items : [])
    .filter((t) => t && String(t.title || '').trim())
    .slice(0, 4)
    .map((t) => ({
      title: String(t.title).slice(0, 255),
      duration: Math.min(240, Math.max(5, Math.round(Number(t.duration) || 25))),
      slot: /^\d{2}:\d{2}$/.test(t.slot || '') ? t.slot : '20:00'
    }));
  if (!list.length) return list;
  let total = list.reduce((s, t) => s + t.duration, 0);
  if (total > cap) {
    list = list.map((t) => ({ ...t, duration: Math.floor(t.duration * cap / total) }));
    list = list.filter((t) => t.duration >= 5);
    if (!list.length) list = [{ title: String(items[0].title).slice(0, 255), duration: cap, slot: /^\d{2}:\d{2}$/.test(items[0].slot || '') ? items[0].slot : '20:00' }];
    total = list.reduce((s, t) => s + t.duration, 0);
    // 缩放取整的余量补给第一块，但绝不超 cap
    if (total < cap) list[0].duration += Math.min(cap - total, 240 - list[0].duration);
  }
  return list;
}
const dailyTotal = (list) => list.reduce((s, t) => s + t.duration, 0);

// ---------- 1. 一句话生成全套计划 ----------
function templatePlan(goal, totalDays, minutes) {
  const g = goal;
  let kind = 'generic';
  if (/英语|六级|四级|雅思|托福|口语|单词|日语|韩语/.test(g)) kind = 'language';
  else if (/考研|考公|考试|高考|中考|证书|刷题/.test(g)) kind = 'exam';
  else if (/减脂|减肥|健身|跑步|增肌|体重|运动/.test(g)) kind = 'fitness';
  else if (/编程|代码|前端|后端|算法|开发|Python|Java/i.test(g)) kind = 'coding';
  const T = {
    language: { habits: ['每日背单词', '每日听力/跟读'], daily: ['单词复习与新词', '听力精听+跟读', '阅读/真题训练'], cards: ['核心词汇复述', '听力错题复盘', '口语表达句型'] },
    exam: { habits: ['每日刷题', '每日错题复盘'], daily: ['知识点学习', '限时刷题', '错题整理复盘'], cards: ['高频考点复述', '错题解法复盘', '公式/框架默写'] },
    fitness: { habits: ['每日运动打卡', '饮食记录'], daily: ['热身+主训练', '有氧/拉伸', '饮食与体重记录'], cards: ['动作要点复述', '饮食原则复盘', '恢复与睡眠要点'] },
    coding: { habits: ['每日写代码', '每日算法一题'], daily: ['概念学习', '动手项目练习', '算法题+复盘'], cards: ['核心概念复述', '常见坑复盘', '代码模式默写'] },
    generic: { habits: [`每日推进：${g.slice(0, 20)}`, '每日复盘记录'], daily: ['核心任务推进', '学习与练习', '复盘与明日规划'], cards: ['关键要点复述', '常见问题复盘', '方法框架默写'] }
  }[kind];
  const weeksCount = Math.max(1, Math.ceil(totalDays / 7));
  const phases = ['打基础：建立节奏与最小闭环', '强化：增加强度与针对性训练', '冲刺：模拟实战与查漏补缺', '收尾：复盘总结与状态调整'];
  const weeks = Array.from({ length: weeksCount }, (_, i) => ({
    week: i + 1,
    focus: phases[Math.min(3, Math.floor(i / Math.max(1, weeksCount / 4)))],
    tasks: T.daily.map(t => `${t}（约${Math.max(5, Math.floor(minutes / T.daily.length))}分钟/次）`)
  }));
  const milestones = [0.25, 0.5, 0.75, 1].map((r, i) => ({
    day: Math.max(1, Math.round(totalDays * r)),
    title: ['完成第一阶段自测', '中期检验：对照目标查差距', '模拟实战/阶段成果展示', `达成目标：${g.slice(0, 40)}`][i]
  }));
  return {
    goal: g, totalDays, minutesPerDay: minutes, kind,
    habits: T.habits.map(name => ({ name, description: `为目标「${g}」服务，每天约${minutes}分钟投入的一部分`, frequency: 'daily', target: 1 })),
    weeks, milestones,
    dailyTemplate: normalizeDailyTemplate(T.daily.map((title, i) => ({ title, duration: Math.round(minutes / T.daily.length), slot: ['09:00', '14:00', '20:00'][i] || '20:00' })), minutes),
    reviewCards: T.cards.map(title => ({ title, points: [`围绕「${g}」的${title}`], question: `不看资料，复述：${title}的核心内容是什么？`, answer: '对照学习材料自查，答不出就标记没记住，系统会缩短复习间隔。' }))
  };
}

exports.goalPlanPreview = async (req, res, next) => {
  try {
    const goal = String(req.body.goal || '').trim();
    if (!goal) return bad(res, '请先写下你的目标');
    const totalDays = Math.min(365, Math.max(7, Number(req.body.days) || Number(req.body.weeks) * 7 || 90));
    const minutes = Math.min(600, Math.max(10, Number(req.body.minutesPerDay) || 60));
    const gen = await tryAiJsonFull(req.userId,
      `为目标生成可执行计划，只输出JSON：{"habits":[{"name":"","description":""}],"weeks":[{"week":1,"focus":"","tasks":[""]}],"milestones":[{"day":7,"title":""}],"dailyTemplate":[{"title":"","duration":20,"slot":"09:00"}],"reviewCards":[{"title":"","points":[""],"question":"","answer":""}]}。要求：habits 2个，weeks覆盖${Math.ceil(totalDays / 7)}周（可合并同类周但week递增），milestones 4个，dailyTemplate总时长不得超过${minutes}分钟，reviewCards 3张。目标：${goal}，期限${totalDays}天，每天${minutes}分钟。`);
    const ai = gen.data;
    const base = templatePlan(goal, totalDays, minutes);
    const source = ai?.habits?.length ? 'ai' : 'template';
    const preview = source === 'ai' ? { ...base, habits: ai.habits, weeks: ai.weeks?.length ? ai.weeks : base.weeks, milestones: ai.milestones?.length ? ai.milestones : base.milestones, dailyTemplate: ai.dailyTemplate?.length ? ai.dailyTemplate : base.dailyTemplate, reviewCards: ai.reviewCards?.length ? ai.reviewCards : base.reviewCards } : base;
    // AI 给的每日块可能超用户设定总时长，落预览前统一校验/截断
    preview.dailyTemplate = normalizeDailyTemplate(preview.dailyTemplate, minutes);
    preview.dailyTotalMinutes = dailyTotal(preview.dailyTemplate);
    const supply = gen.supply || null;
    const degraded = source === 'ai' ? null : (gen.degraded || null);
    // 提示与供给模式一致：只有真未配置才说「配置 AI 后更贴合」；已配置但失败/降级要说清原因
    const message = source === 'ai' ? 'AI 已生成计划预览'
      : supply?.byok || supply?.byokIssue || supply?.mode === 'managed'
        ? `已按模板生成计划预览（${degraded || 'AI 未返回可用结果，已降级模板'}）`
        : '已按模板生成计划预览（配置 AI 后更贴合）';
    ok(res, { preview, source, supply: supply ? { mode: supply.mode, label: supply.label, byok: supply.byok, byokIssue: supply.byokIssue } : null, degraded }, message);
  } catch (e) { next(e); }
};

exports.goalPlanConfirm = async (req, res, next) => {
  try {
    const p = req.body.preview;
    if (!p?.goal) return bad(res, '缺少计划预览，请先生成');
    const today = dayKey();
    // 防重复点确认/重试：同名计划今天已落库则直接返回已有，不再重复建时间块和复习卡
    const existingPlan = await Plan.findOne({
      where: { user_id: req.userId, title: String(p.goal).slice(0, 255), due_date: addDays(today, Number(p.totalDays) || 90) },
      order: [['createdAt', 'DESC']]
    }).catch(() => null);
    if (existingPlan && dayKey(existingPlan.createdAt) >= addDays(today, -1)) {
      const [habitCount, blockCount, cardCount] = await Promise.all([
        Habit.count({ where: { user_id: req.userId } }).catch(() => 0),
        ScheduleBlock.count({ where: { user_id: req.userId, plan_id: existingPlan.id } }).catch(() => 0),
        ReviewCard.count({ where: { user_id: req.userId } }).catch(() => 0)
      ]);
      return ok(res, {
        planId: existingPlan.id, alreadyCreated: true, habits: [], scheduledBlocks: blockCount,
        dailyTotalMinutes: dailyTotal(normalizeDailyTemplate(p.dailyTemplate, p.minutesPerDay)), reviewCards: cardCount,
        habitCount, nextAction: nextAction('morning', '去确认今天三件事', '/dashboard', '计划已经排好，今天先做第一块就行。')
      }, '这个计划今天已经创建过了，没有重复建');
    }
    const result = await Plan.sequelize.transaction(async (transaction) => {
      const plan = await Plan.create({ user_id: req.userId, title: String(p.goal).slice(0, 255), status: 'in_progress', priority: 'high', type: 'goal', due_date: addDays(today, Number(p.totalDays) || 90) }, { transaction });
      const page = await WorkspacePage.create({ user_id: req.userId, title: plan.title, source_plan_id: plan.id, properties: { status: plan.status, priority: plan.priority, type: plan.type, due_date: plan.due_date }, position: 1 }, { transaction });
      const lines = [
        `目标：${p.goal}（${p.totalDays}天，每天${p.minutesPerDay}分钟）`,
        ...(p.weeks || []).map(w => `第${w.week}周 ${w.focus}：${(w.tasks || []).join('；')}`),
        ...(p.milestones || []).map(m => `里程碑 第${m.day}天：${m.title}`)
      ];
      let order = 0;
      for (const line of lines) {
        order += 1;
        const legacy = await PlanBlock.create({ plan_id: plan.id, type: 'text', content: { text: line, html: '' }, order }, { transaction });
        await WorkspaceBlock.create({ page_id: page.id, legacy_block_id: legacy.id, type: 'text', content: { text: line, html: '', document: null }, position: order, version: 1 }, { transaction });
      }
      const habits = [];
      for (const h of (p.habits || []).slice(0, 4)) {
        const [habit, created] = await Habit.findOrCreate({ where: { user_id: req.userId, name: String(h.name).slice(0, 255) }, defaults: { description: h.description || '', frequency: 'daily', target: 1 }, transaction });
        habits.push({ id: habit.id, name: habit.name, created });
      }
      // 未来 7 天每日时间块先排好，之后由晨间提议滚动推进
      // 落库前再校验总时长（预览可能被改/AI 超时）：每日总和 ≤ 用户设定 minutesPerDay
      const dailyTemplate = normalizeDailyTemplate(p.dailyTemplate, p.minutesPerDay);
      const blocks = [];
      for (let d = 0; d < 7; d++) {
        for (const t of dailyTemplate) {
          blocks.push(await ScheduleBlock.create({ user_id: req.userId, source_type: 'manual', plan_id: plan.id, title: String(t.title).slice(0, 255), scheduled_date: addDays(today, d), start_time: /^\d{2}:\d{2}$/.test(t.slot || '') ? t.slot : '20:00', duration_minutes: Math.min(240, Math.max(5, Number(t.duration) || 25)), status: 'scheduled' }, { transaction }));
        }
      }
      const cards = [];
      for (const c of (p.reviewCards || []).slice(0, 6)) {
        cards.push(await ReviewCard.create({ user_id: req.userId, title: String(c.title).slice(0, 255), points: c.points || [], question: c.question || c.title, answer: c.answer || '', next_review_date: addDays(today, 1) }, { transaction }));
      }
      return { planId: plan.id, habits, scheduledBlocks: blocks.length, dailyTotalMinutes: dailyTotal(dailyTemplate), reviewCards: cards.length };
    });
    invalidateUserCache(req.userId);
    ok(res, { ...result, nextAction: nextAction('morning', '去确认今天三件事', '/dashboard', '习惯、未来 7 天时间块和复习卡都就绪，今天先做第一块。') }, '计划已落库：习惯、未来7天时间块、复习卡就绪');
  } catch (e) { next(e); }
};

// ---------- 2. 截图/文件转日程（文本解析；图片需视觉模型时诚实提示） ----------
function parseScheduleText(text) {
  const today = dayKey();
  const items = [];
  const lines = String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  for (const line of lines.slice(0, 50)) {
    let date = today; let rest = line;
    const dm = line.match(/(20\d{2})[-/年](\d{1,2})[-/月](\d{1,2})日?/);
    const md = !dm && line.match(/(\d{1,2})月(\d{1,2})日/);
    if (dm) { date = `${dm[1]}-${String(dm[2]).padStart(2, '0')}-${String(dm[3]).padStart(2, '0')}`; rest = rest.replace(dm[0], ''); }
    else if (md) { date = `${today.slice(0, 4)}-${String(md[1]).padStart(2, '0')}-${String(md[2]).padStart(2, '0')}`; rest = rest.replace(md[0], ''); }
    else if (/明天/.test(line)) { date = addDays(today, 1); rest = rest.replace('明天', ''); }
    else if (/后天/.test(line)) { date = addDays(today, 2); rest = rest.replace('后天', ''); }
    const tm = rest.match(/(\d{1,2})[:：](\d{2})\s*[-~至到]?\s*(\d{1,2})?[:：]?(\d{2})?/);
    let start = null; let duration = 60;
    if (tm) {
      start = `${String(tm[1]).padStart(2, '0')}:${tm[2]}`;
      if (tm[3]) duration = Math.max(15, (Number(tm[3]) * 60 + Number(tm[4] || 0)) - (Number(tm[1]) * 60 + Number(tm[2])));
      rest = rest.replace(tm[0], '');
    } else {
      const hm = rest.match(/(上午|下午|晚上|早上)?\s*(\d{1,2})点(半)?/);
      if (hm) { let h = Number(hm[2]); if (/下午|晚上/.test(hm[1] || '') && h < 12) h += 12; start = `${String(h).padStart(2, '0')}:${hm[3] ? '30' : '00'}`; rest = rest.replace(hm[0], ''); }
    }
    const title = rest.replace(/^[\s,，、:：\-—]+|[\s,，、]+$/g, '').slice(0, 255) || line.slice(0, 255);
    items.push({ title, date, start_time: start, duration_minutes: duration });
  }
  return items;
}

exports.importSchedulePreview = async (req, res, next) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) {
      if (req.body.hasImage) return bad(res, '图片识别需要视觉模型：当前未配置可用的视觉 AI，请把截图里的文字粘贴过来，或配置支持图片的 AI 后重试');
      return bad(res, '请粘贴课表/通知文字，或上传文本文件');
    }
    const ai = await tryAiJson(req.userId, `把下面文本里的日程事项提取为JSON：{"items":[{"title":"","date":"YYYY-MM-DD","start_time":"HH:MM或null","duration_minutes":60}]}。今天是${dayKey()}，相对日期换算成绝对日期。文本：\n${text.slice(0, 4000)}`);
    const source = ai?.items?.length ? 'ai' : 'rule';
    const items = source === 'ai' ? ai.items : parseScheduleText(text);
    if (!items.length) return bad(res, '没识别到日程事项，换个格式试试（每行一条，带日期时间）');
    ok(res, { items, source }, `识别到 ${items.length} 条日程，请确认`);
  } catch (e) { next(e); }
};

exports.importScheduleConfirm = async (req, res, next) => {
  try {
    const items = (Array.isArray(req.body.items) ? req.body.items : []).filter(i => i?.title).slice(0, 50);
    if (!items.length) return bad(res, '没有可导入的日程');
    const created = [];
    for (const i of items) {
      created.push(await ScheduleBlock.create({ user_id: req.userId, source_type: 'manual', title: String(i.title).slice(0, 255), scheduled_date: /^\d{4}-\d{2}-\d{2}$/.test(i.date || '') ? i.date : dayKey(), start_time: /^\d{2}:\d{2}$/.test(i.start_time || '') ? i.start_time : null, duration_minutes: Math.min(600, Math.max(5, Number(i.duration_minutes) || 60)), status: 'scheduled' }));
    }
    ok(res, { created: created.length, ids: created.map(b => b.id) }, `已导入 ${created.length} 条日程`);
  } catch (e) { next(e); }
};

// ---------- 3. 语音速记拆分 ----------
exports.voicePreview = async (req, res, next) => {
  try {
    const transcript = String(req.body.transcript || '').trim();
    if (!transcript) return bad(res, '没有识别到语音文字');
    const ai = await tryAiJson(req.userId, `把语音速记拆成JSON：{"captures":["收集/想法"],"todos":[{"title":"","when":"today|tomorrow"}]}。规则：带明天/今晚等时间意图的进todos，其余进captures。文本：${transcript.slice(0, 2000)}`);
    let source = ai ? 'ai' : 'rule';
    let captures = ai?.captures || []; let todos = ai?.todos || [];
    if (!ai) {
      const parts = transcript.split(/[。；;\n]|然后|还有|另外/).map(s => s.trim()).filter(Boolean);
      for (const part of parts) {
        if (/明天|后天|今晚|今天|待会|记得|要做|需要/.test(part)) todos.push({ title: part.replace(/^(记得|明天记得)/, ''), when: /明天|后天/.test(part) ? 'tomorrow' : 'today' });
        else captures.push(part);
      }
    }
    ok(res, { captures, todos, source }, `拆出 ${captures.length} 条收集、${todos.length} 条待办，请确认`);
  } catch (e) { next(e); }
};

exports.voiceConfirm = async (req, res, next) => {
  try {
    const captures = (Array.isArray(req.body.captures) ? req.body.captures : []).filter(Boolean).slice(0, 20);
    const todos = (Array.isArray(req.body.todos) ? req.body.todos : []).filter(t => t?.title).slice(0, 20);
    if (!captures.length && !todos.length) return bad(res, '没有可保存的内容');
    const today = dayKey();
    let capCount = 0; let todoCount = 0;
    for (const c of captures) { await QuickCapture.create({ user_id: req.userId, type: 'idea', content: String(c).slice(0, 2000), status: 'pending', metadata: { source: 'voice' } }); capCount++; }
    for (const t of todos) {
      await ScheduleBlock.create({ user_id: req.userId, source_type: 'manual', title: String(t.title).slice(0, 255), scheduled_date: t.when === 'tomorrow' ? addDays(today, 1) : today, start_time: '20:00', duration_minutes: 25, status: 'scheduled' });
      todoCount++;
    }
    ok(res, { captures: capCount, todos: todoCount }, `已保存 ${capCount} 条收集、${todoCount} 条待办`);
  } catch (e) { next(e); }
};

// ---------- 4. AI 自动复盘草稿 ----------
exports.reviewDraft = async (req, res, next) => {
  try {
    const today = dayKey();
    const habits = await Habit.findAll({ where: { user_id: req.userId } });
    const checkIns = habits.length ? await HabitCheckIn.findAll({ where: { habit_id: { [Op.in]: habits.map(h => h.id) }, date: today } }) : [];
    const doneHabitNames = habits.filter(h => checkIns.some(c => c.habit_id === h.id)).map(h => h.name);
    const missedHabits = habits.filter(h => !checkIns.some(c => c.habit_id === h.id)).map(h => h.name);
    const completedBlocks = await ScheduleBlock.findAll({ where: { user_id: req.userId, scheduled_date: today, status: 'completed' } });
    const todayBlocks = await ScheduleBlock.findAll({ where: { user_id: req.userId, scheduled_date: { [Op.lte]: today }, status: { [Op.in]: ['scheduled', 'in_progress'] } }, order: [['scheduled_date', 'ASC'], ['start_time', 'ASC']] });
    // 未完成只算真积压（过期/今天时间窗已过）；今天还没到的安排不是「没做完」
    const pendingBlocks = todayBlocks.filter((b) => isBacklogBlock(b, today));
    const upcomingBlocks = todayBlocks.filter((b) => String(b.scheduled_date).slice(0, 10) === today && !isBacklogBlock(b, today));
    const focusSessions = await PomodoroSession.findAll({ where: { user_id: req.userId, started_at: { [Op.gte]: new Date(today + 'T00:00:00+08:00') } } }).catch(() => []);
    const facts = { doneHabits: doneHabitNames, missedHabits, completedBlocks: completedBlocks.map(b => b.title), pendingBlocks: pendingBlocks.map(b => b.title), upcomingBlocks: upcomingBlocks.map(b => b.title), focusMinutes: focusMinutesOf(focusSessions) };
    const ai = await tryAiJson(req.userId, `根据今日真实数据写复盘草稿，只输出JSON {"completed":"","blocked":"","next_step":"","mood":""}，语气真实简短，不编造数据。数据：${JSON.stringify(facts)}`);
    const source = ai?.completed ? 'ai' : 'rule';
    const draft = source === 'ai' ? ai : {
      completed: [doneHabitNames.length ? `打卡完成：${doneHabitNames.join('、')}` : '', completedBlocks.length ? `完成计划块：${completedBlocks.map(b => b.title).join('、')}` : '', facts.focusMinutes ? `专注 ${facts.focusMinutes} 分钟` : ''].filter(Boolean).join('；') || '今天还没有完成记录，先从最小版本开始。',
      blocked: [missedHabits.length ? `未打卡：${missedHabits.join('、')}` : '', pendingBlocks.length ? `未完成安排：${pendingBlocks.map(b => b.title).join('、')}` : ''].filter(Boolean).join('；'),
      next_step: pendingBlocks[0] ? `先推进「${pendingBlocks[0].title}」的最小版本（10分钟）` : (missedHabits[0] ? `重启习惯「${missedHabits[0]}」的2分钟版` : '保持节奏，排好明天三件事'),
      mood: ''
    };
    ok(res, { draft, facts, source, nextAction: nextAction('save_review', '改两句保存复盘', '/review', '保存后「明天第一步」会自动排进明天的安排。') }, '复盘草稿已生成，改完再保存');
  } catch (e) { next(e); }
};

// ---------- 5. 失控救援 ----------
exports.rescuePreview = async (req, res, next) => {
  try {
    const today = dayKey();
    const candidates = await ScheduleBlock.findAll({ where: { user_id: req.userId, status: { [Op.in]: ['scheduled', 'in_progress'] }, scheduled_date: { [Op.lte]: today } }, order: [['scheduled_date', 'ASC'], ['start_time', 'ASC']], limit: 100 });
    // 只救援真积压：今天还没到的、正在专注的、未来日期的都不动（旧版把今晚的安排也顺延走）
    const blocks = candidates.filter((b) => isBacklogBlock(b, today)).slice(0, 20);
    if (!blocks.length) return ok(res, { proposals: [], nextAction: nextAction('focus', '状态很好，开始下一块专注', '/focus', '没有积压，按今天的安排往前走就行。') }, '今天没有积压安排，状态很好');
    const hour = tzHour();
    const proposals = blocks.map((b, i) => {
      const overdue = String(b.scheduled_date).slice(0, 10) < today;
      // 策略：前 2 条压缩成最小版今晚做，其余顺延明天；深夜全部顺延
      if (i < 2 && hour < 21) return { blockId: b.id, title: b.title, action: 'compress', from: `${String(b.scheduled_date).slice(0, 10)} ${b.start_time || ''} ${b.duration_minutes}分钟`, to: `今天 ${Math.min(21, hour + 1 + i)}:00 · 最小版10分钟`, newDate: today, newStart: `${String(Math.min(21, hour + 1 + i)).padStart(2, '0')}:00`, newDuration: 10, reason: overdue ? '过期积压，先用最小版重启' : '压缩成最小版，做了就算数' };
      return { blockId: b.id, title: b.title, action: 'defer', from: `${String(b.scheduled_date).slice(0, 10)} ${b.start_time || ''} ${b.duration_minutes}分钟`, to: `明天 ${b.start_time || '20:00'} · ${Math.min(b.duration_minutes, 25)}分钟`, newDate: addDays(today, 1), newStart: b.start_time || '20:00', newDuration: Math.min(b.duration_minutes, 25), reason: '今天负荷已满，顺延并封顶25分钟' };
    });
    ok(res, { proposals, nextAction: nextAction('rescue_confirm', '确认救援方案', '/dashboard', '确认后积压会压缩成最小版或顺延到明天，不会动你未来的安排。') }, `发现 ${proposals.length} 条积压，已生成救援方案`);
  } catch (e) { next(e); }
};

exports.rescueConfirm = async (req, res, next) => {
  try {
    const proposals = (Array.isArray(req.body.proposals) ? req.body.proposals : []).filter(p => p?.blockId).slice(0, 20);
    if (!proposals.length) return bad(res, '没有可执行的救援方案');
    let applied = 0; let skipped = 0;
    const seenIds = new Set();
    for (const p of proposals) {
      if (seenIds.has(Number(p.blockId))) { skipped += 1; continue; } // 同一块重复提交只算一次
      seenIds.add(Number(p.blockId));
      const b = await ScheduleBlock.findOne({ where: { id: p.blockId, user_id: req.userId } });
      // 只救援真积压：未来安排、已完成/已跳过的不动；新日期不能排回过去再变积压
      if (!b || !isBacklogBlock(b)) { skipped += 1; continue; }
      const wanted = /^\d{4}-\d{2}-\d{2}$/.test(p.newDate || '') ? p.newDate : dayKey();
      b.scheduled_date = wanted < dayKey() ? dayKey() : wanted;
      b.start_time = /^\d{2}:\d{2}$/.test(p.newStart || '') ? p.newStart : '20:00';
      b.duration_minutes = Math.min(240, Math.max(5, Number(p.newDuration) || 10));
      b.status = 'scheduled';
      await b.save(); applied++;
    }
    // 记录救援次数供成长周报统计（存 WorkspaceState.summary.rescueLog，保留最近 100 条）
    if (applied > 0) {
      try {
        const [state] = await WorkspaceState.findOrCreate({ where: { user_id: req.userId }, defaults: { summary: {} } });
        const log = Array.isArray(state.summary?.rescueLog) ? state.summary.rescueLog : [];
        log.push({ date: dayKey(), applied, at: new Date().toISOString() });
        state.summary = { ...(state.summary || {}), rescueLog: log.slice(-100) };
        await state.save();
      } catch {}
    }
    invalidateUserCache(req.userId);
    ok(res, { applied, skipped, nextAction: nextAction('focus', '开始救援后的第一块', '/focus', '先做 10 分钟最小版，做了就算重启成功。') }, applied ? `救援完成：${applied} 条安排已重新排程` : '没有需要救援的积压，安排保持不变');
  } catch (e) { next(e); }
};
