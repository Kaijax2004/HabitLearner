// 闭环共享口径：积压判定 / 下一步建议 / 布尔解析。
// 救援、复盘草稿、周报共用，避免各算各的把未来安排当积压。
const { todayKey, tzHour, tzMinute } = require('./time');

const nowMinutes = () => tzHour() * 60 + tzMinute();

const startMinutesOf = (block) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(block?.start_time || ''));
  if (!m) return null;
  const h = Number(m[1]); const min = Number(m[2]);
  return h <= 23 && min <= 59 ? h * 60 + min : null;
};

const blockDate = (block) => String(block?.scheduled_date || '').slice(0, 10);

// 真积压：
// - 昨天及更早仍未完成（scheduled/in_progress）；
// - 今天已排了时间且整段时间窗已过、仍未开始（scheduled）。
// 今天还没到的、正在进行的、未来日期的、无固定时间的今日待办，都不是积压。
function isBacklogBlock(block, today = todayKey(), nowMin = nowMinutes()) {
  if (!block || !['scheduled', 'in_progress'].includes(block.status)) return false;
  const date = blockDate(block);
  if (!date || date > today) return false;
  if (date < today) return true;
  if (block.status !== 'scheduled') return false; // 正在做，不救援打断
  const start = startMinutesOf(block);
  if (start === null) return false;
  return start + Math.max(5, Number(block.duration_minutes) || 25) <= nowMin;
}

// 周报完成率分母：已到期该做的块（过去日期 / 已完成跳过 / 今天时间窗已过）。
// 未来块不进分母，否则一生成 7 天计划完成率就被未来安排稀释。
function isDueBlock(block, today = todayKey(), nowMin = nowMinutes()) {
  if (!block) return false;
  if (['completed', 'skipped'].includes(block.status)) return true;
  const date = blockDate(block);
  if (!date) return false;
  if (date < today) return true;
  if (date > today) return false;
  const start = startMinutesOf(block);
  if (start === null) return false;
  return start + Math.max(5, Number(block.duration_minutes) || 25) <= nowMin;
}

// 每步给小白一个明确下一步：{ type, title, description, path }
const nextAction = (type, title, path, description = '') => ({ type, title, description, path });

// 严格布尔：字符串 "false"/"0" 不能被 !! 误判为 true
function parseBool(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  return fallback;
}

module.exports = { isBacklogBlock, isDueBlock, startMinutesOf, nowMinutes, nextAction, parseBool };
