// AI Action 卡协议：统一校验/预览/追问表单/引用溯源，供聊天归一化与执行器共用。
const trimText = (v, max = 500) => String(v || '').replace(/\u0000/g, '').trim().slice(0, max);
const clampInt = (v, min, max, fb) => { const n = Number(v); return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), min), max) : fb; };
const posId = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const validTime = (v) => { const t = trimText(v, 5); if (!/^\d{2}:\d{2}$/.test(t)) return null; const [h, m] = t.split(':').map(Number); return h <= 23 && m <= 59 ? t : null; };
const validDate = (v) => { const t = trimText(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(t)) ? t : null; };

const ACTION_TYPES = [
  'create_habit', 'create_plan', 'fill_plan_outline', 'create_capture', 'save_review',
  'complete_today_schedule_block', 'schedule_plan_block_today', 'start_focus_session',
  'create_review_cards', 'classify_captures', 'rescue_habit', 'apply_review_adjustment',
  'schedule_blocks', 'update_blocks', 'summarize_page', 'split_page_tasks'
];
const ACTION_LABELS = {
  create_habit: '创建习惯', create_plan: '创建计划', fill_plan_outline: '一键填充到计划',
  create_capture: '加入收集', save_review: '保存复盘', complete_today_schedule_block: '完成今日块',
  schedule_plan_block_today: '安排到今天', start_focus_session: '开始专注',
  create_review_cards: '生成复习卡', classify_captures: '批量分类收集箱',
  rescue_habit: '习惯救援', apply_review_adjustment: '应用复盘调整',
  schedule_blocks: '批量排程', update_blocks: '批量改计划块',
  summarize_page: '总结当前页', split_page_tasks: '拆成待办'
};

const normalizeCards = (cards) => (Array.isArray(cards) ? cards : []).slice(0, 20).map((c) => ({
  title: trimText(c?.title, 255),
  question: trimText(c?.question, 1000),
  answer: trimText(c?.answer, 2000),
  points: (Array.isArray(c?.points) ? c.points : []).slice(0, 8).map((p) => trimText(p, 200)).filter(Boolean)
})).filter((c) => c.title && c.question);

const DESTINATIONS = new Set(['plan', 'note', 'memo', 'habit', 'review', 'archive', 'schedule']);
const normalizeClassifyItems = (items, captureIndex = null) => (Array.isArray(items) ? items : []).slice(0, 20).map((it) => {
  const captureId = posId(it?.captureId || it?.capture_id || it?.id);
  if (!captureId) return null;
  if (captureIndex && !captureIndex.has(captureId)) return null;
  const rawDestination = it?.destination === 'review_card' ? 'note' : it?.destination;
  const destination = DESTINATIONS.has(rawDestination) ? rawDestination : 'archive';
  return { captureId, destination, title: trimText(it?.title, 120), reason: trimText(it?.reason, 160) };
}).filter(Boolean);

const normalizeRescue = (payload = {}, habitIndex = null) => {
  const habitId = posId(payload.habitId || payload.habit_id);
  if (!habitId || (habitIndex && !habitIndex.has(habitId))) return null;
  const strategy = ['minimum', 'reschedule', 'pause'].includes(payload.strategy) ? payload.strategy : 'minimum';
  return {
    habitId, strategy,
    minimumText: trimText(payload.minimumText || payload.minimum_text, 200),
    reminderTime: validTime(payload.reminderTime || payload.reminder_time),
    target: payload.target !== undefined ? clampInt(payload.target, 1, 99, 1) : null
  };
};

const normalizeReviewAdjustment = (payload = {}) => {
  const adjustments = (Array.isArray(payload.adjustments) ? payload.adjustments : []).slice(0, 12).map((a) => ({
    kind: ['add_block', 'schedule_block', 'habit_intensity', 'create_habit'].includes(a?.kind) ? a.kind : null,
    title: trimText(a?.title || a?.name, 160),
    planId: posId(a?.planId || a?.plan_id),
    planBlockId: posId(a?.planBlockId || a?.plan_block_id),
    habitId: posId(a?.habitId || a?.habit_id),
    date: validDate(a?.date || a?.scheduledDate),
    startTime: validTime(a?.startTime || a?.start_time),
    durationMinutes: clampInt(a?.durationMinutes || a?.duration_minutes, 5, 480, 30),
    target: a?.target !== undefined ? clampInt(a.target, 1, 99, 1) : null,
    frequency: ['daily', 'weekly'].includes(a?.frequency) ? a.frequency : 'daily'
  })).filter((a) => a.kind && (a.title || a.planBlockId || a.habitId));
  const review = {
    type: ['daily', 'weekly'].includes(payload.review?.type || payload.type) ? (payload.review?.type || payload.type) : 'weekly',
    completed: trimText(payload.review?.completed || payload.completed, 1600),
    blocked: trimText(payload.review?.blocked || payload.blocked, 1600),
    nextStep: trimText(payload.review?.nextStep || payload.nextStep || payload.next_step, 1600),
    mood: trimText(payload.review?.mood || payload.mood, 80)
  };
  if (!adjustments.length && !review.completed && !review.nextStep) return null;
  return { review, adjustments };
};

const normalizeScheduleBlocks = (items, blockIndex = null) => (Array.isArray(items) ? items : []).slice(0, 20).map((it) => {
  const planBlockId = posId(it?.planBlockId || it?.plan_block_id);
  if (!planBlockId || (blockIndex && !blockIndex.has(planBlockId))) return null;
  return {
    planBlockId,
    date: validDate(it?.date || it?.scheduledDate || it?.scheduled_date),
    startTime: validTime(it?.startTime || it?.start_time),
    durationMinutes: clampInt(it?.durationMinutes || it?.duration_minutes, 5, 480, 30),
    title: trimText(it?.title, 160)
  };
}).filter(Boolean);

const normalizeUpdateBlocks = (items, blockIndex = null) => (Array.isArray(items) ? items : []).slice(0, 20).map((it) => {
  const planBlockId = posId(it?.planBlockId || it?.plan_block_id);
  if (!planBlockId || (blockIndex && !blockIndex.has(planBlockId))) return null;
  const out = { planBlockId };
  if (it?.text !== undefined) out.text = trimText(it.text, 1000);
  if (it?.done !== undefined) out.done = Boolean(it.done);
  if (!out.text && out.done === undefined) return null;
  return out;
}).filter(Boolean);

// 预览行：Action 卡确认前给用户看的 diff 摘要
const buildPreview = (action, payload = {}) => {
  const lines = [];
  if (action === 'fill_plan_outline') (payload.blocks || []).slice(0, 6).forEach((b) => lines.push(`${b.type === 'heading' ? '▸' : b.type === 'todo' ? '☐' : '·'} ${trimText(b.text || b.title, 60)}`));
  else if (action === 'create_review_cards') (payload.cards || []).slice(0, 6).forEach((c) => lines.push(`卡：${c.title}`));
  else if (action === 'classify_captures') (payload.items || []).slice(0, 8).forEach((i) => lines.push(`#${i.captureId} → ${i.destination}${i.title ? `「${i.title}」` : ''}`));
  else if (action === 'summarize_page') lines.push(`总结页面 #${payload.pageId || payload.page_id || ''} 并插入页首`);
  else if (action === 'split_page_tasks') lines.push(`把页面 #${payload.pageId || payload.page_id || ''} 拆成待办落库`);
  else if (action === 'rescue_habit') lines.push(`策略：${{ minimum: '最小版', reschedule: '改提醒时间', pause: '暂停提醒' }[payload.strategy] || payload.strategy}${payload.minimumText ? ` · ${payload.minimumText}` : ''}${payload.reminderTime ? ` · ${payload.reminderTime}` : ''}`);
  else if (action === 'apply_review_adjustment') (payload.adjustments || []).slice(0, 8).forEach((a) => lines.push(`${a.kind}：${a.title || a.planBlockId || a.habitId}`));
  else if (action === 'schedule_blocks') (payload.items || []).slice(0, 8).forEach((i) => lines.push(`块#${i.planBlockId} → ${i.date || '今天'} ${i.startTime || ''} ${i.durationMinutes}分钟`));
  else if (action === 'update_blocks') (payload.items || []).slice(0, 8).forEach((i) => lines.push(`块#${i.planBlockId}${i.text ? ` 改为「${trimText(i.text, 40)}」` : ''}${i.done !== undefined ? (i.done ? ' 标记完成' : ' 取消完成') : ''}`));
  else if (payload.name || payload.title || payload.content) lines.push(trimText(payload.name || payload.title || payload.content, 80));
  return lines.filter(Boolean);
};

// 计划生成强制流程：缺信息时给表单字段（前端渲染，提交后拼回对话）
const planFlowFields = (message = '') => {
  const m = String(message);
  if (/减脂|减肥|健身|增肌|体重/.test(m)) return [
    { key: 'heightWeight', label: '身高/体重', placeholder: '如 175cm / 80kg' },
    { key: 'ageSex', label: '年龄/性别', placeholder: '如 28岁 男' },
    { key: 'goal', label: '目标与周期', placeholder: '如 3个月减到70kg' },
    { key: 'limits', label: '饮食禁忌/伤病', placeholder: '无则填无' },
    { key: 'time', label: '每周可投入', placeholder: '如 每周4天，每天1小时' }
  ];
  if (/考研|考公|考试|学习|英语|四六级|编程/.test(m)) return [
    { key: 'level', label: '当前基础', placeholder: '如 英语四级刚过' },
    { key: 'goal', label: '目标与截止日', placeholder: '如 12月考研英语70+' },
    { key: 'time', label: '每天可投入', placeholder: '如 每天2小时' },
    { key: 'limits', label: '薄弱项/限制', placeholder: '如 阅读弱，周末没空' }
  ];
  return [
    { key: 'goal', label: '目标与周期', placeholder: '想达成什么、多久' },
    { key: 'level', label: '当前基础', placeholder: '现在到哪一步了' },
    { key: 'time', label: '可投入时间', placeholder: '如 每天30分钟' },
    { key: 'limits', label: '限制条件', placeholder: '无则填无' }
  ];
};

// 引用溯源：只引用真实上下文数字
const buildCitations = (context = {}) => {
  const cites = [];
  const h = context.habits || {}; const f = context.focus || {}; const p = context.plans || {}; const c = context.captures || {};
  if (h.total) cites.push({ label: `今日习惯 ${h.completed || 0}/${h.total}`, to: '/dashboard' });
  if (f.focusMinutes) cites.push({ label: `今日专注 ${f.focusMinutes} 分钟`, to: '/focus' });
  if ((p.schedules || []).length) cites.push({ label: `今日安排 ${p.schedules.length} 块，已完成 ${p.completedSchedules || 0}`, to: '/dashboard' });
  if (c.pending) cites.push({ label: `收集箱待处理 ${c.pending} 条`, to: '/captures' });
  if (context.review?.next_step) cites.push({ label: `上次复盘下一步：${trimText(context.review.next_step, 40)}`, to: '/review' });
  return cites.slice(0, 4);
};

module.exports = {
  ACTION_TYPES, ACTION_LABELS, trimText, clampInt, posId, validTime, validDate,
  normalizeCards, normalizeClassifyItems, normalizeRescue, normalizeReviewAdjustment,
  normalizeScheduleBlocks, normalizeUpdateBlocks, buildPreview, planFlowFields, buildCitations
};
