// 日程块时间范围校验（scheduleBlockController / workspaceOps 共用）
const { isValidDayKey } = require('./time');

const timeToMinutes = (value) => {
  const text = String(value || '').trim();
  const m = text.match(/^(\d{2}):(\d{2})$/);
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
};
const isValidTime = (value) => timeToMinutes(value) !== null;

// 校验一组日程字段，返回 { error } 或规范化后的 { scheduled_date, start_time, duration_minutes }
// 只校验调用方实际传入的字段（partial=true 时未传字段用 fallback 参与跨天检查）
const validateScheduleRange = ({ scheduledDate, startTime, endTime, durationMinutes, fallback = {} } = {}) => {
  const date = scheduledDate !== undefined ? scheduledDate : fallback.scheduled_date;
  if (date !== undefined && date !== null && !isValidDayKey(String(date).slice(0, 10))) {
    return { error: 'scheduled_date 必须是 YYYY-MM-DD 日期' };
  }

  let start = startTime !== undefined ? startTime : fallback.start_time;
  if (startTime !== undefined && startTime !== null && startTime !== '' && !isValidTime(startTime)) {
    return { error: 'start_time 必须是 HH:mm（00:00-23:59）' };
  }
  if (start === '') start = null;

  let duration = durationMinutes !== undefined ? Number(durationMinutes) : fallback.duration_minutes;
  if (durationMinutes !== undefined && (!Number.isFinite(duration) || duration < 5 || duration > 480)) {
    return { error: 'duration_minutes 必须在 5-480 之间' };
  }
  if (duration === undefined || duration === null) duration = 60;
  duration = Math.round(duration);

  if (endTime !== undefined && endTime !== null && endTime !== '') {
    if (!isValidTime(endTime) && endTime !== '24:00') {
      return { error: 'end_time 必须是 HH:mm（00:00-24:00）' };
    }
    const startMin = timeToMinutes(start);
    if (startMin === null) return { error: '填写 end_time 时必须同时填写 start_time' };
    const endMin = endTime === '24:00' ? 1440 : timeToMinutes(endTime);
    if (endMin <= startMin) return { error: 'end_time 必须晚于 start_time' };
    duration = endMin - startMin;
    if (duration < 5 || duration > 480) return { error: '日程时长必须在 5-480 分钟之间' };
  }

  const startMin = timeToMinutes(start);
  if (startMin !== null && startMin + duration > 1440) {
    return { error: '日程块不能跨天：开始时间 + 时长需在当天 24:00 前结束' };
  }

  return {
    scheduled_date: date ? String(date).slice(0, 10) : date,
    start_time: start || null,
    duration_minutes: duration
  };
};

module.exports = { timeToMinutes, isValidTime, validateScheduleRange };
