// 新手问诊规则生成计划；预览与落库分离，用户确认才写库。
const { Op } = require('sequelize');
const { Habit, HabitCheckIn, Plan, PlanBlock, WorkspacePage, WorkspaceBlock, ScheduleBlock, QuickCapture, ReviewCard, ReviewEntry, PomodoroSession, WorkspaceState } = require('../models');
const { focusMinutesOf } = require('../utils/statsCore');
const { invalidateUserCache } = require('../utils/cache');
const { isBacklogBlock, nextAction } = require('../utils/loopHelpers');

const { dayKey, addDays, tzHour } = require('../utils/time'); // 统一 Asia/Shanghai
const ok = (res, data, message = '成功') => res.json({ success: true, data, message, code: 200 });
const bad = (res, message) => res.status(400).json({ success: false, error: message, message, code: 400 });


// 每日时间块总时长不得超过用户设定 minutesPerDay：超了等比缩放，
// 缩到 <5 分钟的尾部块直接丢弃；总时长恒 ≤ minutes（模板/落库共用）。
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
    const preview = templatePlan(goal, totalDays, minutes);
    preview.dailyTemplate = normalizeDailyTemplate(preview.dailyTemplate, minutes);
    preview.dailyTotalMinutes = dailyTotal(preview.dailyTemplate);
    ok(res, { preview, source: 'template', supply: null, degraded: null }, '已按规则生成计划预览');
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
