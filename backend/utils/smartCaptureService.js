// 语音智能收集（阶段1，设计 voice-smart-capture-design-v1）：
// 转写文本 → 抽取意图/日期/时间/提醒 → A/B/C 分流落库 → 回执（撤销/改/编辑，无二次确认）。
// 模型复用 organize 同一条默认小安/BYOK 路径（aiSupply.generateJson），8 秒超时走习知-规则兜底。
// 调用方：POST /workbench/captures/voice-smart、MCP schedule_task 自然语言、MCP create_capture smart=true。
const crypto = require('crypto');
const { dayKey, addDays, diffDays, isValidDayKey, timeKey } = require('./time');
const { invalidateUserCache } = require('./cache');

const MODEL_TIMEOUT_MS = 8000;
const RULE_PROVIDER = '习知-规则';

/* ---------------- 中文数字 ---------------- */
const CN_DIGITS = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const parseCnNumber = (raw) => {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  if (s === '十') return 10;
  let m = s.match(/^十([一二三四五六七八九])$/);
  if (m) return 10 + CN_DIGITS[m[1]];
  m = s.match(/^([一二三四五六七八九])十([一二三四五六七八九])?$/);
  if (m) return CN_DIGITS[m[1]] * 10 + (m[2] ? CN_DIGITS[m[2]] : 0);
  if (/^[零一二两三四五六七八九]$/.test(s)) return CN_DIGITS[s];
  return null;
};
const NUM = '(\\d{1,3}|[零一二两三四五六七八九十]{1,3})';

/* ---------------- 规则抽取（纯函数，可单测） ---------------- */
const WEEKDAY = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };

function parseDateRule(text, today) {
  // 返回 { date, ambiguous, explicit } 或 null
  let m = text.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/)
    || text.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    const date = `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
    return isValidDayKey(date) ? { date, explicit: true } : null;
  }
  if (/大后天/.test(text)) return { date: addDays(today, 3), explicit: true };
  if (/后天/.test(text)) return { date: addDays(today, 2), explicit: true };
  if (/明天|明早|明晚/.test(text)) return { date: addDays(today, 1), explicit: true };
  if (/昨天|昨晚/.test(text)) return { date: addDays(today, -1), explicit: true, past: true };
  if (/今天|今晚|今早|今儿/.test(text)) return { date: today, explicit: true };
  m = text.match(/(下下周|下周|下个星期|本周|这周|这个星期|周|星期|礼拜)([一二三四五六日天])/);
  if (m) {
    const target = WEEKDAY[m[2]];
    const todayDow = new Date(`${today}T12:00:00Z`).getUTCDay();
    let delta = (target - todayDow + 7) % 7;
    let ambiguous = false;
    if (m[1].startsWith('下下')) delta += 14;
    else if (m[1].startsWith('下')) delta += 7;
    else if (delta === 0 && /(之前|以前)/.test(text)) { /* 今天就是周五：截止今天 */ }
    else if (target < todayDow) ambiguous = true; // 本周该日已过，按下周推断，标待核对
    // 周X推断一律标待核对（设计 B 档示例），除非明确本周/下周
    if (!/^(本周|这周|这个星期|下)/.test(m[1])) ambiguous = true;
    return { date: addDays(today, delta), explicit: false, ambiguous };
  }
  m = text.match(new RegExp(`${NUM}\\s*月\\s*${NUM}\\s*[日号]`));
  if (m) {
    const month = parseCnNumber(m[1]); const day = parseCnNumber(m[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      let date = `${today.slice(0, 4)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      let ambiguous = false;
      if (isValidDayKey(date) && date < today) { // 已过：按明年推断，标待核对
        date = `${Number(today.slice(0, 4)) + 1}-${date.slice(5)}`;
        ambiguous = true;
      }
      return isValidDayKey(date) ? { date, explicit: !ambiguous, ambiguous } : null;
    }
  }
  return null;
}

function parseTimeRule(text) {
  // 返回 { time, inferred } 或 { time:null }（早上/晚上无数字 = 不定时间）
  let m = text.match(/(上午|早上|早晨|凌晨|中午|下午|傍晚|晚上|晚)?\s*(\d{1,2})[:：](\d{2})/);
  if (m) {
    let h = Number(m[2]);
    if (/下午|傍晚|晚上|晚/.test(m[1] || '') && h < 12) h += 12;
    if (h <= 23 && Number(m[3]) <= 59) return { time: `${String(h).padStart(2, '0')}:${m[3]}` };
    return { time: null };
  }
  m = text.match(new RegExp(`(上午|早上|早晨|凌晨|中午|下午|傍晚|晚上|晚)?\\s*${NUM}\\s*点(?:\\s*${NUM}\\s*分?|\\s*(半))?`));
  if (m) {
    let h = parseCnNumber(m[2]);
    const minute = m[4] === '半' ? 30 : (parseCnNumber(m[3]) || 0);
    if (h === null || h > 24 || minute > 59) return { time: null };
    const period = m[1] || '';
    let inferred = false;
    if (/下午|傍晚|晚上|晚/.test(period) && h < 12) h += 12;
    else if (period === '中午' && h < 12) h += 12;
    else if (!period && h >= 1 && h <= 7) { h += 12; inferred = true; } // 裸「三点」按下午推断，标待核对
    if (h > 23) return { time: null };
    return { time: `${String(h).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, inferred };
  }
  if (/中午/.test(text)) return { time: '12:00', inferred: true };
  return { time: null };
}

function parseReminderRule(text) {
  let m = text.match(new RegExp(`提前\\s*${NUM}\\s*(分钟|分|小时)`));
  if (m) {
    const n = parseCnNumber(m[1]);
    if (n !== null) return m[2] === '小时' ? n * 60 : n;
  }
  m = text.match(new RegExp(`${NUM}\\s*(分钟|小时)\\s*(前|之前)\\s*提醒`));
  if (m) {
    const n = parseCnNumber(m[1]);
    if (n !== null) return m[2] === '小时' ? n * 60 : n;
  }
  if (/提醒/.test(text)) return 10; // 只说提醒我，默认提前 10 分钟
  return null; // 没说提醒就不提醒（「记得」不算）
}

function parseDurationRule(text) {
  const m = text.match(new RegExp(`(?:持续|开|用|花)?\\s*${NUM}\\s*(个)?\\s*(小时|分钟)`));
  if (m && !/提前/.test(text.slice(Math.max(0, m.index - 2), m.index + 2))) {
    const n = parseCnNumber(m[1]);
    if (n) return m[3] === '小时' ? n * 60 : n;
  }
  if (/半小时/.test(text)) return 30;
  return 60;
}

const cleanTitle = (text) => {
  let t = String(text || '');
  t = t.replace(/^(帮我|请|麻烦|你)?\s*(记一下|记下来|记录一下|提醒我|提醒一下)[，,：:\s]*/, '');
  // 把周报发了 → 发周报
  const ba = t.match(/把(.+?)(发了|交了|做了|写了|办了|处理了)/);
  if (ba && ba[1].length <= 12) {
    const verb = ba[2].replace(/了$/, '');
    t = t.replace(ba[0], `${verb}${ba[1]}`);
  }
  t = t
    .replace(/\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*[日号]?/g, '')
    .replace(new RegExp(`${NUM}\\s*月\\s*${NUM}\\s*[日号]`, 'g'), '')
    .replace(/(大后天|后天|明天|明早|明晚|昨天|昨晚|今天|今晚|今早|今儿)/g, '')
    .replace(/(下下周|下周|下个星期|本周|这周|这个星期|周|星期|礼拜)[一二三四五六日天](之前|以前)?/g, '')
    .replace(/(上午|早上|早晨|凌晨|中午|下午|傍晚|晚上|晚)?\s*\d{1,2}[:：]\d{2}/g, '')
    .replace(new RegExp(`(上午|早上|早晨|凌晨|中午|下午|傍晚|晚上|晚)?\\s*${NUM}\\s*点(\\s*${NUM}\\s*分?|\\s*半)?`, 'g'), '')
    .replace(new RegExp(`提前\\s*${NUM}\\s*(分钟|分|小时)\\s*(提醒我?|提醒一下)?`, 'g'), '')
    .replace(/(记得)?提醒我(一下)?/g, '')
    .replace(/^(晚上|早上|上午|下午|中午|记得|别忘了|别忘|\s)+/g, '')
    .replace(/[，,。；;、：:\s]+/g, ' ')
    .trim();
  return t.slice(0, 80);
};

const matchHabit = (name, habits) => {
  const wanted = String(name || '').trim();
  if (!wanted || !habits?.length) return { habit: null, ambiguous: false };
  const exact = habits.filter((h) => h.name === wanted);
  if (exact.length === 1) return { habit: exact[0], ambiguous: false };
  const fuzzy = habits.filter((h) => h.name.includes(wanted) || wanted.includes(h.name));
  if (fuzzy.length === 1) return { habit: fuzzy[0], ambiguous: false };
  return { habit: null, ambiguous: fuzzy.length > 1 };
};

function ruleExtract(text, { now = new Date(), habits = [] } = {}) {
  const content = String(text || '').trim();
  const today = dayKey(now);
  const base = {
    intent: 'capture', title: cleanTitle(content) || content.slice(0, 40), content,
    destination: null, date: null, time: null, duration_minutes: 60,
    reminder_minutes_before: null, habit_name: null, confidence: 0.5,
    ambiguities: [], reason: ''
  };
  if (!content) return { ...base, confidence: 0, reason: '空文本' };

  // 多任务：一句两个时间点/两个日期 → 阶段1不拆，进收集箱
  const timeHits = content.match(new RegExp(`(上午|下午|晚上|早上|中午)?\\s*${NUM}\\s*点`, 'g')) || [];
  const dateHits = content.match(/(今天|明天|后天|周[一二三四五六日天]|星期[一二三四五六日天])/g) || [];
  if (timeHits.length >= 2 || dateHits.length >= 2) {
    return { ...base, confidence: 0.4, ambiguities: ['multiple_tasks'], reason: '一句话多个任务，先整条收进收集箱，可手动拆' };
  }

  // 打卡：习惯名+完成词，或「跑完步了」这类动词完成式
  const doneWord = /(打卡|完成了|完成|做完了|做完|搞定了|结束了)/.test(content);
  const verbDone = content.match(/^(?:我)?(.{1,8}?)(?:完|好了|了)[。！!]?$/);
  if (doneWord || /完.{0,3}了$/.test(content)) {
    for (const h of habits) {
      if (content.includes(h.name)) {
        return { ...base, intent: 'check_in', title: h.name, habit_name: h.name, confidence: 0.9, reason: `匹配到习惯「${h.name}」的完成表达` };
      }
    }
    // 动词词干匹配：跑完步→跑步、学完习→学习
    const stem = content.replace(/^(我)?/, '').replace(/(打卡|完成了|完成|做完了|做完|搞定了|结束了|了|。|！|!)/g, '');
    const stemCandidates = [stem, stem.replace(/完/, ''), verbDone ? verbDone[1].replace(/完$/, '') : ''].filter(Boolean);
    for (const cand of stemCandidates) {
      const { habit, ambiguous } = matchHabit(cand, habits);
      if (habit) return { ...base, intent: 'check_in', title: habit.name, habit_name: habit.name, confidence: 0.88, reason: `匹配到习惯「${habit.name}」` };
      if (ambiguous) return { ...base, ambiguities: ['habit_unmatched'], confidence: 0.4, reason: '匹配到多个习惯，先收进收集箱' };
    }
    if (doneWord || /完/.test(content)) {
      return { ...base, intent: 'check_in', habit_name: stem || null, confidence: 0.5, ambiguities: ['habit_unmatched'], reason: '像打卡但没匹配到现有习惯' };
    }
  }

  const dateInfo = parseDateRule(content, today);
  const timeInfo = parseTimeRule(content);
  const reminder = parseReminderRule(content);
  const hasPeriodWord = /(晚上|早上|上午|下午|中午|傍晚)/.test(content);

  // 排程：有日期，或只有时段词+待办（晚上记得买牛奶→今天计划）
  if (dateInfo || (hasPeriodWord && !/记一下|备忘/.test(content))) {
    const date = dateInfo ? dateInfo.date : today;
    const ambiguities = [];
    if (dateInfo?.ambiguous) ambiguities.push('date_ambiguous');
    if (!timeInfo.time) ambiguities.push('time_missing');
    if (timeInfo.inferred) ambiguities.push('time_inferred');
    const past = date < today || (date === today && timeInfo.time && timeInfo.time <= timeKey(now));
    if (past) ambiguities.push('past_time');
    const confidence = past ? 0.4
      : dateInfo?.ambiguous || timeInfo.inferred ? 0.72
      : dateInfo ? 0.92 : 0.85;
    return {
      ...base, intent: 'schedule', date, time: timeInfo.time,
      duration_minutes: parseDurationRule(content),
      reminder_minutes_before: reminder,
      confidence, ambiguities,
      reason: dateInfo ? '抽到日期' + (timeInfo.time ? '和时间' : '，无具体时间进当天计划') : '时段词推断为今天计划'
    };
  }

  // 记录：明确去向
  if (/学习计划|计划[:：]/.test(content)) {
    const title = content.split(/[:：]/)[0].trim().slice(0, 40) || base.title;
    return { ...base, intent: 'record', destination: 'plan', title, confidence: 0.87, reason: '明确是计划内容' };
  }
  if (/笔记[:：]|记笔记/.test(content)) return { ...base, intent: 'record', destination: 'note', confidence: 0.87, reason: '明确是笔记' };
  if (/备忘[:：]|记一下|记下来|帮我记/.test(content)) {
    return { ...base, intent: 'record', destination: 'memo', confidence: 0.86, reason: '随手记，先落备忘可撤销' };
  }
  if (/复盘|反思/.test(content)) return { ...base, intent: 'record', destination: 'review', confidence: 0.7, reason: '像复盘素材' };

  return { ...base, confidence: 0.45, reason: '意图不明确，进收集箱待处理' };
}

/* ---------------- 模型抽取校验 + 分流 ---------------- */
function normalizeExtraction(raw, text, { now = new Date(), habits = [] } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const intent = ['schedule', 'record', 'check_in', 'capture'].includes(raw.intent) ? raw.intent : null;
  if (!intent) return null;
  const today = dayKey(now);
  const ambiguities = Array.isArray(raw.ambiguities)
    ? raw.ambiguities.filter((a) => ['date_missing', 'date_ambiguous', 'time_missing', 'time_inferred', 'habit_unmatched', 'multiple_tasks', 'past_time'].includes(a))
    : [];
  let date = isValidDayKey(String(raw.date || '')) ? String(raw.date) : null;
  let time = /^\d{2}:\d{2}$/.test(String(raw.time || '')) && Number(String(raw.time).slice(0, 2)) <= 23
    ? String(raw.time) : null;
  // 防编造提醒：原文没提「提醒」，模型给的提醒一律清掉
  let reminder = Number.isFinite(Number(raw.reminder_minutes_before)) && raw.reminder_minutes_before !== null
    ? Math.max(0, Math.min(10080, Math.round(Number(raw.reminder_minutes_before)))) : null;
  if (!/提醒/.test(text)) reminder = null;
  else if (reminder === null) reminder = 10;
  if (intent === 'schedule') {
    if (!date) { ambiguities.push('date_missing'); }
    if (!time && !ambiguities.includes('time_missing')) ambiguities.push('time_missing');
    if (date && (date < today || (date === today && time && time <= timeKey(now)))
      && !ambiguities.includes('past_time')) ambiguities.push('past_time');
  }
  const destination = ['plan', 'note', 'memo', 'habit', 'review', 'archive'].includes(raw.destination)
    ? raw.destination : null;
  return {
    intent,
    title: String(raw.title || '').trim().slice(0, 80) || cleanTitle(text) || String(text).slice(0, 40),
    content: String(text || '').trim(),
    destination, date, time,
    duration_minutes: Math.max(5, Math.min(480, Math.round(Number(raw.duration_minutes) || 60))),
    reminder_minutes_before: reminder,
    habit_name: raw.habit_name ? String(raw.habit_name).trim().slice(0, 60) : null,
    confidence: Math.max(0, Math.min(1, Number(raw.confidence) || 0.5)),
    ambiguities: [...new Set(ambiguities)],
    reason: String(raw.reason || '').slice(0, 120)
  };
}

function decideTier(extraction, { habits = [] } = {}) {
  const e = extraction;
  const amb = e.ambiguities || [];
  if (amb.includes('multiple_tasks') || amb.includes('past_time')) return 'C';
  if (e.intent === 'schedule') {
    if (!e.date || e.confidence < 0.6) return 'C';
    if (e.confidence >= 0.8 && !amb.includes('date_ambiguous') && !amb.includes('time_inferred')) return 'A';
    return 'B';
  }
  if (e.intent === 'check_in') {
    const { habit } = matchHabit(e.habit_name, habits);
    if (!habit) return 'C';
    if (e.confidence >= 0.8) return 'A';
    return e.confidence >= 0.6 ? 'B' : 'C';
  }
  if (e.intent === 'record') {
    if (!['plan', 'note', 'memo', 'review'].includes(e.destination)) return 'C';
    if (e.confidence >= 0.85) return 'A';
    return e.confidence >= 0.65 ? 'B' : 'C';
  }
  return 'C';
}

/* ---------------- 回执文案 ---------------- */
const dateLabel = (date, today) => {
  if (!date) return '';
  if (date === today) return `今天 ${date.slice(5)}`;
  if (date === addDays(today, 1)) return `明天 ${date.slice(5)}`;
  if (date === addDays(today, 2)) return `后天 ${date.slice(5)}`;
  return date;
};
function receiptText({ extraction: e, tier, today, alreadyDone, streak }) {
  const reviewTag = tier === 'B' ? '（待核对）' : '';
  if (e.intent === 'schedule' && tier !== 'C') {
    const when = `${dateLabel(e.date, today)}${e.time ? ` ${e.time}` : ''}`;
    const remind = e.time && e.reminder_minutes_before !== null && e.reminder_minutes_before !== undefined
      ? `，提前 ${e.reminder_minutes_before} 分钟提醒`
      : '（不提醒）';
    return e.time
      ? `已安排${reviewTag}：${when} ${e.title}${remind}`
      : `已放进${dateLabel(e.date, today)}计划${reviewTag}：${e.title}${remind}`;
  }
  if (e.intent === 'check_in' && tier !== 'C') {
    return alreadyDone
      ? `「${e.title}」今天已打满，不重复计数`
      : `已打卡：${e.title}${streak ? `，连续 ${streak} 天` : ''}`;
  }
  if (e.intent === 'record' && tier !== 'C') {
    const label = { plan: '计划', note: '笔记', memo: '备忘', review: '笔记' }[e.destination] || '记录';
    return `已存为${label}${reviewTag}：${e.title}`;
  }
  if ((e.ambiguities || []).includes('past_time')) return '时间已过，已收进收集箱，可改时间再安排';
  if ((e.ambiguities || []).includes('multiple_tasks')) return '一句话里有多个任务，已整条收进收集箱，可手动拆';
  if ((e.ambiguities || []).includes('habit_unmatched')) return '没匹配到现有习惯，已收进收集箱';
  return '已收进收集箱，待整理';
}

/* ---------------- DB 落库 ---------------- */
const loadModels = () => require('../models');

async function loadState(WorkspaceState, userId, transaction) {
  const [state] = await WorkspaceState.findOrCreate({
    where: { user_id: userId }, defaults: { summary: {} }, transaction
  });
  return state;
}
// 提醒与 MCP schedule_task 同一存储（WorkspaceState.summary.mcpReminders），
// ScheduleBlock 无提醒列；手机端按此注册本地通知（单渠道「习知提醒」）。
async function syncReminder(userId, entry, transaction) {
  const { WorkspaceState } = loadModels();
  const state = await loadState(WorkspaceState, userId, transaction);
  const list = (((state.summary || {}).mcpReminders) || [])
    .filter((r) => Number(r.scheduleBlockId) !== Number(entry.scheduleBlockId));
  if (entry.reminderMinutesBefore !== null && entry.reminderMinutesBefore !== undefined && entry.startTime) {
    list.push({ ...entry, createdAt: new Date().toISOString() });
  }
  state.summary = { ...(state.summary || {}), mcpReminders: list.slice(-100) };
  await state.save({ transaction });
}

async function extractWithModel(userId, text, { habits, today, now }) {
  const { generateJson } = require('./aiSupply');
  const prompt = [
    '把用户一句话抽取成结构化安排，只输出 JSON，不要解释。',
    `现在：${today} ${timeKey(now)}（Asia/Shanghai）。用户习惯：${habits.map((h) => h.name).join('、') || '无'}。`,
    'JSON 字段：{"intent":"schedule|record|check_in|capture","title":"事情本身，去掉指令词","destination":"plan|note|memo|habit|review|archive|null","date":"YYYY-MM-DD|null","time":"HH:mm|null","duration_minutes":60,"reminder_minutes_before":null,"habit_name":null,"confidence":0.9,"ambiguities":[],"reason":"一句话"}',
    '规则：有明确或可推断日期→schedule（无具体时间 time=null，只进当天计划）；计划/笔记/备忘内容→record 并给 destination；完成某习惯→check_in 且 habit_name 必须是上面习惯之一；意图不明→capture。',
    '不许编造用户没说的时间和提醒：没提提醒 reminder_minutes_before=null；只说提醒我没说提前量=10；说了提前X取X。下午三点=15:00，晚上八点=20:00，中午=12:00，早上/晚上无数字 time=null。',
    '一句话多个任务：intent=capture，ambiguities 含 multiple_tasks。日期靠推断（如周五）ambiguities 含 date_ambiguous。',
    `用户的话：${text}`
  ].join('\n');
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), MODEL_TIMEOUT_MS));
  const call = generateJson(userId, { purpose: 'voice_smart_capture', prompt, maxTokens: 500, force: true })
    .catch(() => null);
  const r = await Promise.race([call, timeout]);
  if (!r?.data) return null;
  const extraction = normalizeExtraction(r.data, text, { now, habits });
  if (!extraction) return null;
  const provider = r.routing?.providerName
    || (r.supply?.mode === 'byok' ? (r.supply.byok?.name || 'BYOK') : '小安');
  return { extraction, provider };
}

const inFlight = new Map(); // userId:idemKey → Promise，防连点并发重复落库

async function smartCapture(userId, {
  transcript, transcriptRaw = null, source = 'web', idempotencyKey = null,
  skipModel = false, now = new Date()
} = {}) {
  const text = String(transcript || '').trim().slice(0, 4000);
  if (!text) throw Object.assign(new Error('没听清，再说一次'), { statusCode: 400 });
  const lockKey = idempotencyKey ? `${userId}:${idempotencyKey}` : null;
  if (lockKey && inFlight.has(lockKey)) return inFlight.get(lockKey);
  const run = doSmartCapture(userId, { text, transcriptRaw, source, idempotencyKey, skipModel, now });
  if (lockKey) {
    inFlight.set(lockKey, run);
    run.finally(() => inFlight.delete(lockKey)).catch(() => {});
  }
  return run;
}

async function doSmartCapture(userId, { text, transcriptRaw, source, idempotencyKey, skipModel, now }) {
  const { sequelize, Habit, HabitCheckIn, QuickCapture, ScheduleBlock, WorkspaceState } = loadModels();
  const today = dayKey(now);

  // 幂等：同 key 直接回上次结果，不重复排程
  const idemHash = idempotencyKey
    ? crypto.createHash('sha256').update(`${userId}:voice_smart:${idempotencyKey}`).digest('hex').slice(0, 32)
    : null;
  if (idemHash) {
    const state = await loadState(WorkspaceState, userId);
    const hit = (state.summary?.smartCaptureIdem || {})[idemHash];
    if (hit) return { ...hit, idempotent_replay: true };
  }

  const habits = await Habit.findAll({ where: { user_id: userId }, limit: 100 });
  let extraction = null; let provider = RULE_PROVIDER;
  if (!skipModel) {
    const fromModel = await extractWithModel(userId, text, { habits, today, now }).catch(() => null);
    if (fromModel) { extraction = fromModel.extraction; provider = fromModel.provider; }
  }
  if (!extraction) extraction = ruleExtract(text, { now, habits });
  const tier = decideTier(extraction, { habits });
  const needsReview = tier === 'B';
  const typeByIntent = { schedule: 'task', record: extraction.destination === 'plan' ? 'plan' : 'idea', check_in: 'habit', capture: 'idea' };

  const result = await sequelize.transaction(async (transaction) => {
    const capture = await QuickCapture.create({
      user_id: userId,
      type: typeByIntent[extraction.intent] || 'idea',
      content: text,
      status: 'pending',
      metadata: {
        source: 'voice_smart',
        title: extraction.title,
        voice_smart: {
          transcript_raw: transcriptRaw || text,
          transcript_polished: text,
          extraction, tier, provider,
          needs_review: needsReview,
          source,
          idempotency_key: idempotencyKey || null,
          undone_at: null
        }
      }
    }, { transaction });

    let linked = null; let alreadyDone = false; let streak = null;
    if (tier !== 'C' && extraction.intent === 'schedule') {
      let duration = extraction.duration_minutes || 60;
      if (extraction.time) {
        const [h, m] = extraction.time.split(':').map(Number);
        duration = Math.max(5, Math.min(duration, 1440 - (h * 60 + m)));
      }
      const block = await ScheduleBlock.create({
        user_id: userId, source_type: 'quick_capture', title: extraction.title.slice(0, 255),
        scheduled_date: extraction.date, start_time: extraction.time,
        duration_minutes: duration, status: 'scheduled'
      }, { transaction });
      await syncReminder(userId, {
        scheduleBlockId: block.id, title: block.title, date: extraction.date,
        startTime: extraction.time, reminderMinutesBefore: extraction.reminder_minutes_before,
        source: 'voice_smart', captureId: capture.id
      }, transaction);
      linked = { type: 'schedule_block', id: block.id };
    } else if (tier !== 'C' && extraction.intent === 'check_in') {
      const { habit } = matchHabit(extraction.habit_name, habits);
      const target = Math.max(1, Number(habit.target) || 1);
      let checkIn = await HabitCheckIn.findOne({ where: { habit_id: habit.id, date: today }, transaction });
      const prevCount = checkIn ? checkIn.count : 0;
      let delta = 0;
      if (checkIn && checkIn.count >= target) alreadyDone = true;
      else if (checkIn) { checkIn.count += 1; delta = 1; await checkIn.save({ transaction }); }
      else { checkIn = await HabitCheckIn.create({ habit_id: habit.id, date: today, count: 1 }, { transaction }); delta = 1; }
      const all = await HabitCheckIn.findAll({ where: { habit_id: habit.id }, transaction });
      const dates = new Set(all.map((c) => String(c.date).slice(0, 10)));
      streak = 0; let cursor = today;
      while (dates.has(cursor)) { streak += 1; cursor = addDays(cursor, -1); }
      if (delta) { habit.streak = streak; habit.lastCompleted = new Date(); await habit.save({ transaction }); }
      else streak = habit.streak || streak;
      capture.metadata = {
        ...capture.metadata,
        voice_smart: { ...capture.metadata.voice_smart, checkin: { habit_id: habit.id, date: today, delta, prev_count: prevCount } }
      };
      linked = { type: 'habit_checkin', id: habit.id };
    } else if (tier !== 'C' && extraction.intent === 'record') {
      const destination = extraction.destination === 'review' ? 'note' : extraction.destination;
      const { _internals } = require('../controllers/recordsController');
      const archived = await _internals.archiveCaptureToRecord(userId, capture, destination, null, transaction);
      linked = { type: destination, id: archived.linkedId, page_id: archived.page.id };
      // archiveCaptureToRecord 已写 linked 与 metadata，补回 voice_smart 快照
      await capture.reload({ transaction });
    } else {
      // C 档：pending + 整理建议（规则），回执只说已收进收集箱
      const suggestion = extraction.intent === 'record' && extraction.destination
        ? extraction.destination
        : /学习|笔记|教程|文章|视频|单词|阅读|复习/.test(text) ? 'note'
        : /每天|坚持|习惯|打卡/.test(text) ? 'habit'
        : /完成|提交|做|写|准备|安排/.test(text) ? 'plan' : 'memo';
      capture.metadata = {
        ...capture.metadata,
        organize: { destination: suggestion, source: provider === RULE_PROVIDER ? 'rule' : 'ai', providerName: provider, at: new Date().toISOString() }
      };
    }

    if (linked && extraction.intent !== 'record') {
      capture.status = 'linked';
      capture.linked_type = linked.type;
      capture.linked_id = linked.id;
    }
    // 统一回写 voice_smart（record 路径 metadata 被 archive 合并过，以最新为准）
    capture.metadata = {
      ...(capture.metadata || {}),
      source: 'voice_smart',
      title: extraction.title,
      voice_smart: {
        ...(capture.metadata?.voice_smart || {}),
        transcript_raw: transcriptRaw || text,
        transcript_polished: text,
        extraction, tier, provider,
        needs_review: needsReview,
        source,
        idempotency_key: idempotencyKey || null,
        undone_at: null
      }
    };
    await capture.save({ transaction });

    return {
      capture_id: capture.id, tier, intent: extraction.intent,
      receipt_text: receiptText({ extraction, tier, today, alreadyDone, streak }),
      linked, extraction, provider, needs_review: needsReview,
      already_done: alreadyDone || undefined
    };
  });

  if (idemHash) {
    const state = await loadState(WorkspaceState, userId);
    const idem = { ...((state.summary || {}).smartCaptureIdem || {}), [idemHash]: { ...result, at: new Date().toISOString() } };
    const keys = Object.keys(idem).slice(-100);
    state.summary = { ...(state.summary || {}), smartCaptureIdem: Object.fromEntries(keys.map((k) => [k, idem[k]])) };
    await state.save().catch(() => {});
  }
  invalidateUserCache(userId);
  return result;
}

/* 撤销：删业务对象 + 取消提醒 + 条目回 pending（原文保留）。无二次确认，重复撤销幂等。 */
async function undoSmart(userId, captureId) {
  const { sequelize, Habit, HabitCheckIn, QuickCapture, ScheduleBlock, WorkspacePage, WorkspaceBlock, Plan } = loadModels();
  const out = await sequelize.transaction(async (transaction) => {
    const capture = await QuickCapture.findOne({ where: { id: captureId, user_id: userId }, transaction });
    if (!capture) throw Object.assign(new Error('收集条目不存在'), { statusCode: 404 });
    const vs = capture.metadata?.voice_smart;
    if (!vs) throw Object.assign(new Error('这条不是语音智能安排，不能这样撤销'), { statusCode: 400 });
    if (capture.status === 'pending' && vs.undone_at) {
      return { capture_id: capture.id, receipt_text: '已撤销，原文回到收集箱待处理', already_undone: true };
    }
    const linkedType = capture.linked_type; const linkedId = capture.linked_id;
    if (linkedType === 'schedule_block' && linkedId) {
      await ScheduleBlock.destroy({ where: { id: linkedId, user_id: userId }, transaction });
      await syncReminder(userId, { scheduleBlockId: linkedId, reminderMinutesBefore: null, startTime: null }, transaction);
    } else if (['plan', 'note', 'memo'].includes(linkedType)) {
      const pageId = capture.metadata?.recordPageId || (linkedType === 'plan' ? null : linkedId);
      const page = pageId
        ? await WorkspacePage.findOne({ where: { id: pageId, user_id: userId }, transaction })
        : await WorkspacePage.findOne({ where: { source_plan_id: linkedId, user_id: userId }, transaction });
      if (page) {
        await WorkspaceBlock.destroy({ where: { page_id: page.id }, transaction });
        const planId = page.source_plan_id;
        await page.destroy({ transaction });
        if (planId) await Plan.destroy({ where: { id: planId, user_id: userId }, transaction });
      } else if (linkedType === 'plan' && linkedId) {
        await Plan.destroy({ where: { id: linkedId, user_id: userId }, transaction });
      }
    } else if (linkedType === 'habit_checkin' && vs.checkin?.delta) {
      const { habit_id: habitId, date, delta } = vs.checkin;
      const checkIn = await HabitCheckIn.findOne({ where: { habit_id: habitId, date }, transaction });
      if (checkIn) {
        checkIn.count -= delta;
        if (checkIn.count <= 0) await checkIn.destroy({ transaction });
        else await checkIn.save({ transaction });
      }
      const habit = await Habit.findOne({ where: { id: habitId, user_id: userId }, transaction });
      if (habit) {
        const all = await HabitCheckIn.findAll({ where: { habit_id: habitId }, transaction });
        const dates = new Set(all.map((c) => String(c.date).slice(0, 10)));
        let streak = 0; let cursor = dayKey();
        while (dates.has(cursor)) { streak += 1; cursor = addDays(cursor, -1); }
        habit.streak = streak;
        await habit.save({ transaction });
      }
    }
    capture.status = 'pending';
    capture.linked_type = null;
    capture.linked_id = null;
    capture.metadata = {
      ...(capture.metadata || {}),
      voice_smart: { ...vs, needs_review: false, undone_at: new Date().toISOString() }
    };
    await capture.save({ transaction });
    return { capture_id: capture.id, receipt_text: '已撤销，原文回到收集箱待处理' };
  });
  invalidateUserCache(userId);
  return out;
}

/* 编辑回执：改标题/内容/日期/时间/是否提醒。无二次确认；编辑即确认，清除待核对。 */
async function updateSmart(userId, captureId, patch = {}) {
  const { sequelize, QuickCapture, ScheduleBlock, WorkspacePage, Plan } = loadModels();
  const out = await sequelize.transaction(async (transaction) => {
    const capture = await QuickCapture.findOne({ where: { id: captureId, user_id: userId }, transaction });
    if (!capture) throw Object.assign(new Error('收集条目不存在'), { statusCode: 404 });
    const vs = capture.metadata?.voice_smart;
    if (!vs) throw Object.assign(new Error('这条不是语音智能安排'), { statusCode: 400 });
    const extraction = { ...(vs.extraction || {}) };

    if (patch.confirm) {
      capture.metadata = { ...capture.metadata, voice_smart: { ...vs, needs_review: false } };
      await capture.save({ transaction });
      return { capture_id: capture.id, receipt_text: '已确认', extraction, needs_review: false };
    }

    const title = patch.title !== undefined ? String(patch.title).trim().slice(0, 80) : extraction.title;
    if (!title) throw Object.assign(new Error('标题不能为空'), { statusCode: 400 });
    if (patch.content !== undefined && String(patch.content).trim()) capture.content = String(patch.content).trim().slice(0, 4000);
    extraction.title = title;

    if (capture.linked_type === 'schedule_block' && capture.linked_id) {
      const block = await ScheduleBlock.findOne({ where: { id: capture.linked_id, user_id: userId }, transaction });
      if (!block) throw Object.assign(new Error('排程已不存在，可撤销后重新安排'), { statusCode: 404 });
      const date = patch.date !== undefined ? patch.date : String(block.scheduled_date).slice(0, 10);
      const time = patch.time !== undefined ? (patch.time || null) : block.start_time;
      if (!isValidDayKey(String(date || ''))) throw Object.assign(new Error('日期不合法'), { statusCode: 400 });
      if (time !== null && !/^\d{2}:\d{2}$/.test(time)) throw Object.assign(new Error('时间不合法'), { statusCode: 400 });
      let reminder = extraction.reminder_minutes_before ?? null;
      if (patch.reminder_enabled !== undefined) {
        reminder = patch.reminder_enabled
          ? Math.max(0, Math.min(10080, Math.round(Number(patch.reminder_minutes_before) || 10)))
          : null;
      } else if (patch.reminder_minutes_before !== undefined) {
        reminder = patch.reminder_minutes_before === null ? null
          : Math.max(0, Math.min(10080, Math.round(Number(patch.reminder_minutes_before) || 0)));
      }
      if (reminder !== null && !time) throw Object.assign(new Error('先定具体时间，才能设提醒'), { statusCode: 400 });
      block.title = title.slice(0, 255);
      block.scheduled_date = date;
      block.start_time = time;
      if (time) {
        const [h, m] = time.split(':').map(Number);
        block.duration_minutes = Math.max(5, Math.min(block.duration_minutes || 60, 1440 - (h * 60 + m)));
      }
      await block.save({ transaction });
      await syncReminder(userId, {
        scheduleBlockId: block.id, title: block.title, date, startTime: time,
        reminderMinutesBefore: reminder, source: 'voice_smart', captureId: capture.id
      }, transaction);
      extraction.date = date; extraction.time = time; extraction.reminder_minutes_before = reminder;
    } else if (['plan', 'note', 'memo'].includes(capture.linked_type)) {
      const pageId = capture.metadata?.recordPageId;
      const page = pageId ? await WorkspacePage.findOne({ where: { id: pageId, user_id: userId }, transaction }) : null;
      if (page) {
        page.title = title.slice(0, 255);
        await page.save({ transaction });
        if (page.source_plan_id) await Plan.update({ title: page.title }, { where: { id: page.source_plan_id, user_id: userId }, transaction });
      }
    }
    capture.metadata = {
      ...(capture.metadata || {}),
      title,
      voice_smart: { ...vs, extraction, needs_review: false, edited_at: new Date().toISOString() }
    };
    await capture.save({ transaction });
    const today = dayKey();
    return {
      capture_id: capture.id,
      receipt_text: receiptText({ extraction, tier: vs.tier === 'C' ? 'C' : 'A', today }),
      extraction, needs_review: false,
      linked: capture.linked_type ? { type: capture.linked_type, id: capture.linked_id } : null
    };
  });
  invalidateUserCache(userId);
  return out;
}

module.exports = {
  smartCapture, undoSmart, updateSmart,
  ruleExtract, normalizeExtraction, decideTier, receiptText, matchHabit,
  parseCnNumber, RULE_PROVIDER, MODEL_TIMEOUT_MS
};
