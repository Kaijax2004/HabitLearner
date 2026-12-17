// 统一业务时区：Asia/Shanghai（APP_TZ 可覆盖，但默认与产品约定一致）。
// 所有“今天/本周/几点”的判定都走这里，不受服务器 TZ 影响。
const APP_TZ = process.env.APP_TZ || 'Asia/Shanghai';

const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TZ,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  weekday: 'short'
});

const tzParts = (value = new Date()) => {
  const date = value instanceof Date ? value : new Date(value);
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  return Object.fromEntries(formatter.formatToParts(safe).map((p) => [p.type, p.value]));
};

const dayKey = (value = new Date()) => {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const p = tzParts(value);
  return `${p.year}-${p.month}-${p.day}`;
};
const todayKey = () => dayKey(new Date());
const tzHour = (value = new Date()) => Number(tzParts(value).hour) % 24;
const tzMinute = (value = new Date()) => Number(tzParts(value).minute);
const timeKey = (value = new Date()) => {
  const p = tzParts(value);
  return `${String(Number(p.hour) % 24).padStart(2, '0')}:${p.minute}`;
};

const isValidDayKey = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const [y, m, d] = String(value).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

// 纯日期运算用 UTC 正午锚点，避免 DST/本地时区串日（上海无 DST，但保持通用）
const addDays = (key, n) => {
  const base = isValidDayKey(key) ? key : todayKey();
  const dt = new Date(`${base}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + Number(n || 0));
  return dt.toISOString().slice(0, 10);
};
const diffDays = (fromKey, toKey) => Math.round(
  (new Date(`${toKey}T12:00:00Z`) - new Date(`${fromKey}T12:00:00Z`)) / 86400000
);

// 上海时区某日的起止时刻（UTC Date）。上海固定 UTC+8；若 APP_TZ 改成带 DST 的时区，
// 这里的 +08:00 锚点需同步调整——产品约定即 Asia/Shanghai，故直接写明。
const dayStartUtc = (key) => new Date(`${key}T00:00:00+08:00`);
const dayEndUtc = (key) => new Date(`${key}T23:59:59.999+08:00`);

// 周一为一周开始
const weekRange = (key = todayKey()) => {
  const base = isValidDayKey(key) ? key : todayKey();
  const dow = new Date(`${base}T12:00:00Z`).getUTCDay(); // 0=周日
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  const startDate = addDays(base, mondayOffset);
  return { startDate, endDate: addDays(startDate, 6) };
};

module.exports = {
  APP_TZ, tzParts, dayKey, todayKey, tzHour, tzMinute, timeKey,
  isValidDayKey, addDays, diffDays, dayStartUtc, dayEndUtc, weekRange
};
