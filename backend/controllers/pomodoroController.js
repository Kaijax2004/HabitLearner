const { Op } = require('sequelize');
const { PomodoroPreference, PomodoroSession, ScheduleBlock, WorkspaceState } = require('../models');
const { invalidateUserCache } = require('../utils/cache');
const { success, created, badRequest, notFound } = require('../utils/response');
const { recordWorkspaceEvent } = require('../utils/workspaceOps');

const BEIJING_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const DEFAULT_FOCUS_DURATION_MINUTES = 20;

const DEFAULT_PREFERENCES = {
  focus_duration_minutes: DEFAULT_FOCUS_DURATION_MINUTES,
  short_break_duration_minutes: 5,
  long_break_duration_minutes: 5,
  pomodoros_per_cycle: 1,
  total_cycles: 1,
  default_task_title: '',
  auto_start_breaks: true,
  auto_start_focus: true,
  sound_enabled: true
};

const safeRecordEvent = async (payload) => {
  try {
    await recordWorkspaceEvent(payload);
  } catch (_error) {
    // Analytics logging must not interrupt the timer.
  }
};

const clampInt = (value, min, max, fallback) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.round(parsed), min), max);
};

const toDayKey = (value = new Date()) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return BEIJING_DATE_FORMATTER.format(date);
};

const createTimelineEvent = (type, label, extra = {}) => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  type,
  label,
  occurredAt: new Date().toISOString(),
  ...extra
});

const pushTimeline = (session, event) => {
  const timeline = Array.isArray(session.timeline) ? [...session.timeline] : [];
  timeline.push(event);
  session.timeline = timeline.slice(-160);
};

const getPhaseDurationSeconds = (session, phase = session.current_phase) => {
  if (phase === 'short_break') return session.short_break_duration_minutes * 60;
  if (phase === 'long_break') return session.short_break_duration_minutes * 60;
  return Number(session.focus_duration_minutes || DEFAULT_PREFERENCES.focus_duration_minutes) * 60;
};

const getPhaseLabel = (phase) => {
  if (phase === 'short_break' || phase === 'long_break') return '休息时间';
  return '专注';
};

const shouldAutoStartPhase = (session, phase) => {
  if (phase === 'focus') return Boolean(session.auto_start_focus);
  return Boolean(session.auto_start_breaks);
};

const applyElapsedSeconds = (session, phase, seconds) => {
  if (!seconds || seconds < 0) return;

  if (phase === 'focus') {
    session.total_focus_seconds = Number(session.total_focus_seconds || 0) + seconds;
  } else {
    session.total_break_seconds = Number(session.total_break_seconds || 0) + seconds;
  }
};

const getRunningPhaseElapsed = (session, now = new Date()) => {
  if (session.status !== 'running' || !session.phase_started_at) return 0;

  const phaseStart = new Date(session.phase_started_at);
  if (Number.isNaN(phaseStart.getTime())) return 0;

  // 只算当前运行段（phase_started_at 在每次 resume 时重置），并封顶到本段结束时刻
  const endsAt = session.phase_ends_at ? new Date(session.phase_ends_at).getTime() : now.getTime();
  const cappedNow = Math.min(now.getTime(), Number.isNaN(endsAt) ? now.getTime() : endsAt);
  return Math.max(0, Math.floor((cappedNow - phaseStart.getTime()) / 1000));
};

// 本段总时长（自然结束结算用）：phase_ends_at - phase_started_at，而非整段计划时长。
// 暂停过再恢复时整段计划时长会把已结算的暂停前时长重复计入。
const getSegmentSeconds = (session) => {
  if (!session.phase_started_at || !session.phase_ends_at) return getPhaseDurationSeconds(session);
  const segment = Math.round((new Date(session.phase_ends_at).getTime() - new Date(session.phase_started_at).getTime()) / 1000);
  return Math.max(0, Math.min(segment, getPhaseDurationSeconds(session)));
};

const getEffectiveFocusSeconds = (session, now = new Date()) => {
  const base = Number(session.total_focus_seconds || 0);
  if (session.status === 'running' && session.current_phase === 'focus') {
    return base + getRunningPhaseElapsed(session, now);
  }
  return base;
};

const getEffectiveBreakSeconds = (session, now = new Date()) => {
  const base = Number(session.total_break_seconds || 0);
  if (session.status === 'running' && session.current_phase !== 'focus') {
    return base + getRunningPhaseElapsed(session, now);
  }
  return base;
};

const serializePreference = (record) => {
  const source = typeof record?.toJSON === 'function' ? record.toJSON() : (record || {});

  return {
    focusDurationMinutes: source.focus_duration_minutes ?? DEFAULT_PREFERENCES.focus_duration_minutes,
    shortBreakDurationMinutes: source.short_break_duration_minutes ?? DEFAULT_PREFERENCES.short_break_duration_minutes,
    totalCycles: source.total_cycles ?? DEFAULT_PREFERENCES.total_cycles,
    defaultTaskTitle: source.default_task_title ?? DEFAULT_PREFERENCES.default_task_title,
    autoStartBreaks: source.auto_start_breaks ?? DEFAULT_PREFERENCES.auto_start_breaks,
    autoStartFocus: source.auto_start_focus ?? DEFAULT_PREFERENCES.auto_start_focus,
    soundEnabled: source.sound_enabled ?? DEFAULT_PREFERENCES.sound_enabled
  };
};

const serializeSession = (record, now = new Date()) => {
  const session = typeof record?.toJSON === 'function' ? record.toJSON() : record;
  if (!session) return null;

  const remainingSeconds = session.status === 'running' && session.phase_ends_at
    ? Math.max(0, Math.ceil((new Date(session.phase_ends_at).getTime() - now.getTime()) / 1000))
    : Math.max(0, Number(session.remaining_seconds || 0));
  const totalFocusSeconds = getEffectiveFocusSeconds(session, now);
  const totalBreakSeconds = getEffectiveBreakSeconds(session, now);
  const currentPhaseDurationSeconds = getPhaseDurationSeconds(session, session.current_phase);
  const progressPercent = currentPhaseDurationSeconds > 0
    ? Math.min(100, Math.round(((currentPhaseDurationSeconds - remainingSeconds) / currentPhaseDurationSeconds) * 100))
    : 0;

  return {
    id: session.id,
    title: session.title,
    scheduleBlockId: session.schedule_block_id || null,
    status: session.status,
    currentPhase: session.current_phase,
    currentPhaseLabel: getPhaseLabel(session.current_phase),
    focusDurationMinutes: session.focus_duration_minutes,
    shortBreakDurationMinutes: session.short_break_duration_minutes,
    totalCycles: session.total_cycles,
    currentCycle: session.current_cycle,
    completedCycles: session.completed_cycles,
    currentPomodoro: session.current_pomodoro,
    completedPomodoros: session.completed_pomodoros,
    remainingSeconds,
    totalFocusSeconds,
    totalBreakSeconds,
    currentPhaseDurationSeconds,
    progressPercent,
    autoStartBreaks: session.auto_start_breaks,
    autoStartFocus: session.auto_start_focus,
    soundEnabled: session.sound_enabled,
    startedAt: session.started_at,
    phaseStartedAt: session.phase_started_at,
    phaseEndsAt: session.phase_ends_at,
    pausedAt: session.paused_at,
    endedAt: session.ended_at,
    lastAction: session.last_action,
    timeline: Array.isArray(session.timeline) ? session.timeline : [],
    createdAt: session.createdAt,
    updatedAt: session.updatedAt
  };
};

const normalizePreferencePayload = (payload = {}) => ({
  focus_duration_minutes: clampInt(payload.focusDurationMinutes, 1, 180, DEFAULT_PREFERENCES.focus_duration_minutes),
  short_break_duration_minutes: clampInt(payload.shortBreakDurationMinutes, 1, 60, DEFAULT_PREFERENCES.short_break_duration_minutes),
  long_break_duration_minutes: clampInt(payload.shortBreakDurationMinutes, 1, 60, DEFAULT_PREFERENCES.short_break_duration_minutes),
  pomodoros_per_cycle: 1,
  total_cycles: clampInt(payload.totalCycles, 1, 12, DEFAULT_PREFERENCES.total_cycles),
  default_task_title: String(payload.defaultTaskTitle || '').trim().slice(0, 255),
  auto_start_breaks: payload.autoStartBreaks !== undefined ? Boolean(payload.autoStartBreaks) : DEFAULT_PREFERENCES.auto_start_breaks,
  auto_start_focus: payload.autoStartFocus !== undefined ? Boolean(payload.autoStartFocus) : DEFAULT_PREFERENCES.auto_start_focus,
  sound_enabled: payload.soundEnabled !== undefined ? Boolean(payload.soundEnabled) : DEFAULT_PREFERENCES.sound_enabled
});

const ensurePreferences = async (userId) => {
  const [preference] = await PomodoroPreference.findOrCreate({
    where: { user_id: userId },
    defaults: {
      user_id: userId,
      ...DEFAULT_PREFERENCES
    }
  });

  return preference;
};

const activateNextPhase = (session, phase, startAt = new Date()) => {
  const durationSeconds = getPhaseDurationSeconds(session, phase);

  session.current_phase = phase;
  session.remaining_seconds = durationSeconds;
  session.paused_at = null;

  if (shouldAutoStartPhase(session, phase)) {
    session.status = 'running';
    session.phase_started_at = startAt;
    session.phase_ends_at = new Date(startAt.getTime() + durationSeconds * 1000);
    pushTimeline(session, createTimelineEvent('phase_started', `${getPhaseLabel(phase)}开始`, {
      phase,
      cycle: session.current_cycle,
      pomodoro: session.current_pomodoro
    }));
    return;
  }

  session.status = 'paused';
  session.phase_started_at = null;
  session.phase_ends_at = null;
  session.paused_at = startAt;
  pushTimeline(session, createTimelineEvent('phase_waiting', `${getPhaseLabel(phase)}待开始`, {
    phase,
    cycle: session.current_cycle,
    pomodoro: session.current_pomodoro
  }));
};

// skipped=true 为用户提前跳过本阶段：轮次推进与自然结束一致（专注段计一轮、
// 最后一轮跳过即整场完成），但时长只按调用方已结算的实际已跑秒数计，
// timeline/last_action 明确记 skipped，与自然完成可区分。
const settleCurrentPhase = (session, settledAt = new Date(), skipped = false) => {
  const finishedPhase = session.current_phase;

  pushTimeline(session, createTimelineEvent(
    skipped ? 'phase_skipped' : 'phase_completed',
    skipped ? `${getPhaseLabel(finishedPhase)}已跳过` : `${getPhaseLabel(finishedPhase)}结束`,
    {
      phase: finishedPhase,
      cycle: session.current_cycle,
      pomodoro: session.current_pomodoro,
      skipped
    }
  ));

  if (finishedPhase === 'focus') {
    session.completed_pomodoros = Number(session.completed_pomodoros || 0) + 1;
    session.completed_cycles = Number(session.completed_pomodoros || 0);

    if (Number(session.completed_pomodoros || 0) >= Number(session.total_cycles || 1)) {
      session.current_pomodoro = Number(session.completed_pomodoros || 0);
      session.current_cycle = Number(session.total_cycles || 1);
      session.status = 'completed';
      session.phase_started_at = null;
      session.phase_ends_at = null;
      session.paused_at = settledAt;
      session.ended_at = settledAt;
      session.last_action = skipped ? 'skipped_phase' : 'completed';
      pushTimeline(session, createTimelineEvent(
        'session_completed',
        skipped ? '跳过最后一轮专注，本轮结束' : '循环次数已完成'
      ));
      return;
    }

    session.current_pomodoro = Number(session.completed_pomodoros || 0) + 1;
    session.current_cycle = Math.min(
      Number(session.completed_pomodoros || 0) + 1,
      Number(session.total_cycles || 1)
    );
    session.last_action = skipped ? 'skipped_phase' : 'start_short_break';
    activateNextPhase(session, 'short_break', settledAt);
    return;
  }

  session.current_pomodoro = Number(session.completed_pomodoros || 0) + 1;
  session.current_cycle = Math.min(
    Number(session.completed_pomodoros || 0) + 1,
    Number(session.total_cycles || 1)
  );
  session.last_action = skipped ? 'skipped_phase' : 'start_focus';
  activateNextPhase(session, 'focus', settledAt);
};

const normalizeSessionState = (session, now = new Date()) => {
  if (!session || session.status !== 'running' || !session.phase_ends_at) {
    return false;
  }

  let changed = false;
  const maxTransitions = 48;
  let transitions = 0;

  while (
    session.status === 'running' &&
    session.phase_ends_at &&
    new Date(session.phase_ends_at).getTime() <= now.getTime() &&
    transitions < maxTransitions
  ) {
    const phaseEnd = new Date(session.phase_ends_at);

    applyElapsedSeconds(session, session.current_phase, getSegmentSeconds(session));
    session.remaining_seconds = 0;
    session.phase_started_at = null;
    session.phase_ends_at = null;

    settleCurrentPhase(session, phaseEnd);

    changed = true;
    transitions += 1;
  }

  if (session.status === 'running' && session.phase_ends_at) {
    session.remaining_seconds = Math.max(0, Math.ceil((new Date(session.phase_ends_at).getTime() - now.getTime()) / 1000));
  }

  return changed;
};


// 专注完成结算同步关联计划块：自然结束（normalize 结算）与手动完成都走这里，
// 不再依赖前端弹窗/页面存活。仅 scheduled/in_progress -> completed，skipped 不覆盖，幂等。
// 取消/删除专注时把关联块从 in_progress 还原为 scheduled，否则它永远卡在「进行中」
const revertLinkedScheduleBlock = async (session) => {
  if (!session?.schedule_block_id) return false;
  try {
    const block = await ScheduleBlock.findOne({ where: { id: session.schedule_block_id, user_id: session.user_id } });
    if (!block || block.status !== 'in_progress') return false;
    block.status = 'scheduled';
    await block.save();
    invalidateUserCache(session.user_id);
    return true;
  } catch { return false; }
};

const syncLinkedScheduleBlock = async (session) => {
  if (!session?.schedule_block_id || session.status !== 'completed') return false;
  try {
    const block = await ScheduleBlock.findOne({ where: { id: session.schedule_block_id, user_id: session.user_id } });
    if (!block || !['scheduled', 'in_progress'].includes(block.status)) return false;
    block.status = 'completed';
    await block.save();
    invalidateUserCache(session.user_id);
    return true;
  } catch { return false; }
};

// 自然结束结算：到期阶段推进落库 + 完成时同步计划块
const settleIfExpired = async (session) => {
  const changed = normalizeSessionState(session, new Date());
  if (changed) {
    await session.save();
    await syncLinkedScheduleBlock(session);
    invalidateUserCache(session.user_id);
  }
  return changed;
};

const loadActiveSession = async (userId) => {
  const session = await PomodoroSession.findOne({
    where: {
      user_id: userId,
      status: {
        [Op.in]: ['running', 'paused']
      }
    },
    order: [['updatedAt', 'DESC']]
  });

  if (!session) return null;

  await settleIfExpired(session);
  return session;
};

const buildStats = (sessions = []) => {
  const now = new Date();
  const sessionSummaries = sessions.map((session) => serializeSession(session, now)).filter(Boolean);
  const dailyTrend = [];

  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(now);
    date.setDate(date.getDate() - offset);
    const key = toDayKey(date);
    const daySessions = sessionSummaries.filter((item) => toDayKey(item.startedAt || item.createdAt) === key);
    const focusSeconds = daySessions.reduce((sum, item) => sum + Number(item.totalFocusSeconds || 0), 0);
    const completedPomodoros = daySessions.reduce((sum, item) => sum + Number(item.completedPomodoros || 0), 0);
    const sessionCount = daySessions.length;

    dailyTrend.push({
      date: key,
      label: key.slice(5),
      focusSeconds,
      completedPomodoros,
      sessionCount
    });
  }

  const todayKey = toDayKey(now);
  const today = dailyTrend.find((item) => item.date === todayKey) || dailyTrend[dailyTrend.length - 1] || null;
  const weekFocusSeconds = dailyTrend.reduce((sum, item) => sum + item.focusSeconds, 0);
  const allFocusSeconds = sessionSummaries.reduce((sum, item) => sum + Number(item.totalFocusSeconds || 0), 0);
  const allCompletedPomodoros = sessionSummaries.reduce((sum, item) => sum + Number(item.completedPomodoros || 0), 0);
  const averageSessionFocusSeconds = sessionSummaries.length
    ? Math.round(allFocusSeconds / sessionSummaries.length)
    : 0;
  const longestSessionFocusSeconds = sessionSummaries.reduce((max, item) => Math.max(max, Number(item.totalFocusSeconds || 0)), 0);
  const bestDayCandidate = [...dailyTrend].sort((a, b) => b.focusSeconds - a.focusSeconds)[0] || null;
  const bestDay = bestDayCandidate && bestDayCandidate.focusSeconds > 0 ? bestDayCandidate : null;

  let streakDays = 0;
  for (let index = dailyTrend.length - 1; index >= 0; index -= 1) {
    if (dailyTrend[index].focusSeconds > 0) {
      streakDays += 1;
    } else if (streakDays > 0) {
      break;
    }
  }

  const activeFocusDays = dailyTrend.filter((item) => item.focusSeconds > 0).length;
  const focusConsistencyRate = dailyTrend.length
    ? Math.round((activeFocusDays / dailyTrend.length) * 100)
    : 0;

  return {
    todayFocusSeconds: today?.focusSeconds || 0,
    todayCompletedPomodoros: today?.completedPomodoros || 0,
    todaySessionCount: today?.sessionCount || 0,
    totalSessionCount: sessionSummaries.length,
    weekFocusSeconds,
    allFocusSeconds,
    allCompletedPomodoros,
    averageSessionFocusSeconds,
    completionRate: focusConsistencyRate,
    focusConsistencyRate,
    longestSessionFocusSeconds,
    streakDays,
    bestDay,
    dailyTrend
  };
};

const sendConflict = (res, message, data = null) => res.status(409).json({
  success: false,
  error: message,
  message,
  data,
  code: 409,
  timestamp: new Date().toISOString()
});


// 白噪音收藏/预设双端同步：存 WorkspaceState.summary.ambient（JSON，无新列，线上免迁移）。
// PUT merge=true 时与服务端合并（首次同步不丢任一端本地数据）；否则以客户端为准（删除能生效）。
const sanitizeAmbient = (input = {}) => ({
  favorites: [...new Set((Array.isArray(input.favorites) ? input.favorites : []).map(String).filter(Boolean))].slice(0, 200),
  presets: (Array.isArray(input.presets) ? input.presets : []).slice(0, 50).map((p) => ({
    id: String(p?.id || `preset-${Date.now()}`).slice(0, 80),
    name: String(p?.name || '未命名预设').slice(0, 60),
    masterVolume: clampInt(p?.masterVolume, 0, 100, 72),
    tracks: (Array.isArray(p?.tracks) ? p.tracks : []).slice(0, 12).map((t) => ({
      id: String(t?.soundId || t?.id || '').slice(0, 80),
      soundId: String(t?.soundId || t?.id || '').slice(0, 80),
      volume: clampInt(t?.volume, 0, 100, 60)
    })).filter((t) => t.id),
    createdAt: p?.createdAt || new Date().toISOString(),
    updatedAt: p?.updatedAt || new Date().toISOString()
  })).filter((p) => p.tracks.length)
});
exports.getAmbientSync = async (req, res, next) => {
  try {
    const [state] = await WorkspaceState.findOrCreate({ where: { user_id: req.userId }, defaults: { summary: {} } });
    const ambient = sanitizeAmbient(state.summary?.ambient || {});
    success(res, { ...ambient, updatedAt: state.summary?.ambient?.updatedAt || null });
  } catch (e) { next(e); }
};
exports.updateAmbientSync = async (req, res, next) => {
  try {
    const [state] = await WorkspaceState.findOrCreate({ where: { user_id: req.userId }, defaults: { summary: {} } });
    const incoming = sanitizeAmbient(req.body || {});
    let nextAmbient = incoming;
    if (req.body?.merge) {
      const current = sanitizeAmbient(state.summary?.ambient || {});
      const presetMap = new Map(current.presets.map((p) => [p.id, p]));
      incoming.presets.forEach((p) => presetMap.set(p.id, p));
      nextAmbient = {
        favorites: [...new Set([...current.favorites, ...incoming.favorites])].slice(0, 200),
        presets: [...presetMap.values()].slice(0, 50)
      };
    }
    const updatedAt = new Date().toISOString();
    state.summary = { ...(state.summary || {}), ambient: { ...nextAmbient, updatedAt } };
    await state.save();
    success(res, { ...nextAmbient, updatedAt }, '白噪音收藏与预设已同步');
  } catch (e) { next(e); }
};

exports.getPreferences = async (req, res, next) => {
  try {
    const preference = await ensurePreferences(req.userId);
    return success(res, serializePreference(preference), '获取成功');
  } catch (error) {
    next(error);
  }
};

exports.updatePreferences = async (req, res, next) => {
  try {
    const preference = await ensurePreferences(req.userId);
    await preference.update(normalizePreferencePayload(req.body));
    return success(res, serializePreference(preference), '偏好设置已更新');
  } catch (error) {
    next(error);
  }
};

exports.getDashboard = async (req, res, next) => {
  try {
    const [preference, activeSession, recentSessionsRaw] = await Promise.all([
      ensurePreferences(req.userId),
      loadActiveSession(req.userId),
      PomodoroSession.findAll({
        where: { user_id: req.userId },
        order: [['createdAt', 'DESC']],
        limit: 120
      })
    ]);

    const stats = buildStats(recentSessionsRaw);
    const recentSessions = recentSessionsRaw
      .filter((item) => String(activeSession?.id || '') !== String(item.id))
      .slice(0, 12)
      .map((item) => serializeSession(item))
      .filter(Boolean);

    return success(res, {
      preferences: serializePreference(preference),
      activeSession: serializeSession(activeSession),
      stats,
      recentSessions
    }, '获取成功');
  } catch (error) {
    next(error);
  }
};

exports.listSessions = async (req, res, next) => {
  try {
    const records = await PomodoroSession.findAll({
      where: { user_id: req.userId },
      order: [['createdAt', 'DESC']],
      limit: clampInt(req.query.limit, 1, 100, 20)
    });

    return success(res, records.map((item) => serializeSession(item)), '获取成功');
  } catch (error) {
    next(error);
  }
};

exports.createSession = async (req, res, next) => {
  try {
    const activeSession = await loadActiveSession(req.userId);

    if (activeSession && ['running', 'paused'].includes(activeSession.status)) {
      return sendConflict(res, '当前已有进行中的番茄钟', {
        activeSession: serializeSession(activeSession)
      });
    }

    const preference = await ensurePreferences(req.userId);
    const mergedConfig = {
      ...serializePreference(preference),
      ...req.body
    };

    const focusDurationMinutes = clampInt(mergedConfig.focusDurationMinutes, 1, 180, DEFAULT_PREFERENCES.focus_duration_minutes);
    const shortBreakDurationMinutes = clampInt(mergedConfig.shortBreakDurationMinutes, 1, 60, DEFAULT_PREFERENCES.short_break_duration_minutes);
    const totalCycles = clampInt(mergedConfig.totalCycles, 1, 12, DEFAULT_PREFERENCES.total_cycles);
    const title = String(mergedConfig.title || mergedConfig.defaultTaskTitle || '今日专注任务').trim().slice(0, 255) || '今日专注任务';
    const now = new Date();
    // 关联计划块（可选）：校验归属，完成结算时后端同步其状态
    let linkedBlock = null;
    const linkedId = Number(req.body.scheduleBlockId || req.body.schedule_block_id);
    if (Number.isInteger(linkedId) && linkedId > 0) {
      linkedBlock = await ScheduleBlock.findOne({ where: { id: linkedId, user_id: req.userId } });
      if (!linkedBlock) return badRequest(res, '关联的计划块不存在');
      if (!['scheduled', 'in_progress'].includes(linkedBlock.status)) {
        return badRequest(res, linkedBlock.status === 'completed'
          ? '这个安排已经完成了，换一块还没做的来专注吧'
          : '这个安排已被跳过，先把它恢复成待做再开始专注');
      }
    }

    const session = await PomodoroSession.create({
      user_id: req.userId,
      title: (req.body.title ? title : (linkedBlock?.title || title)),
      schedule_block_id: linkedBlock ? linkedBlock.id : null,
      status: 'running',
      current_phase: 'focus',
      focus_duration_minutes: focusDurationMinutes,
      short_break_duration_minutes: shortBreakDurationMinutes,
      long_break_duration_minutes: shortBreakDurationMinutes,
      pomodoros_per_cycle: 1,
      total_cycles: totalCycles,
      current_pomodoro: 1,
      current_cycle: 1,
      remaining_seconds: focusDurationMinutes * 60,
      total_focus_seconds: 0,
      total_break_seconds: 0,
      auto_start_breaks: mergedConfig.autoStartBreaks !== undefined ? Boolean(mergedConfig.autoStartBreaks) : preference.auto_start_breaks,
      auto_start_focus: mergedConfig.autoStartFocus !== undefined ? Boolean(mergedConfig.autoStartFocus) : preference.auto_start_focus,
      sound_enabled: mergedConfig.soundEnabled !== undefined ? Boolean(mergedConfig.soundEnabled) : preference.sound_enabled,
      started_at: now,
      phase_started_at: now,
      phase_ends_at: new Date(now.getTime() + focusDurationMinutes * 60 * 1000),
      last_action: 'started',
      timeline: [
        createTimelineEvent('session_created', '番茄钟已创建', { title }),
        createTimelineEvent('phase_started', '专注开始', { phase: 'focus', cycle: 1, pomodoro: 1 })
      ]
    });

    if (linkedBlock && linkedBlock.status === 'scheduled') {
      linkedBlock.status = 'in_progress';
      await linkedBlock.save().catch(() => {});
    }
    invalidateUserCache(req.userId);
    await safeRecordEvent({
      userId: req.userId,
      clientMutationId: req.body.clientMutationId,
      eventType: 'workspace.pomodoro.create',
      entityType: 'pomodoro_session',
      entityId: session.id,
      action: 'focus_start',
      after: serializeSession(session),
      payload: req.body,
      metadata: { source: 'pomodoro_api' }
    });

    return created(res, serializeSession(session), '番茄钟已启动');
  } catch (error) {
    next(error);
  }
};

exports.sessionAction = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { action, title } = req.body || {};

    if (!action) {
      return badRequest(res, 'action 不能为空');
    }

    const session = await PomodoroSession.findOne({
      where: { id, user_id: req.userId }
    });

    if (!session) {
      return notFound(res, '番茄钟不存在');
    }

    const normalized = await settleIfExpired(session);

    const now = new Date();

    if (action === 'rename') {
      session.title = String(title || '').trim().slice(0, 255) || session.title;
      session.last_action = 'renamed';
      pushTimeline(session, createTimelineEvent('session_renamed', '任务标题已更新', { title: session.title }));
      await session.save();
      return success(res, serializeSession(session), '任务标题已更新');
    }

    if (action === 'pause') {
      if (session.status !== 'running' || !session.phase_started_at || !session.phase_ends_at) {
        return badRequest(res, '当前状态无法暂停');
      }

      const remainingSeconds = Math.max(0, Math.ceil((new Date(session.phase_ends_at).getTime() - now.getTime()) / 1000));
      // 只结算本段已跑时长；用“计划时长-剩余”会在多次暂停/恢复时重复计时
      const elapsedSeconds = getRunningPhaseElapsed(session, now);

      applyElapsedSeconds(session, session.current_phase, elapsedSeconds);
      session.remaining_seconds = remainingSeconds;
      session.status = 'paused';
      session.phase_started_at = null;
      session.phase_ends_at = null;
      session.paused_at = now;
      session.last_action = 'paused';
      pushTimeline(session, createTimelineEvent('session_paused', `${getPhaseLabel(session.current_phase)}已暂停`, {
        remainingSeconds
      }));
      await session.save();
      return success(res, serializeSession(session), '已暂停');
    }

    if (action === 'resume') {
      if (session.status !== 'paused') {
        return badRequest(res, '当前状态无法继续');
      }

      const remainingSeconds = Math.max(1, Number(session.remaining_seconds || getPhaseDurationSeconds(session)));
      session.status = 'running';
      session.phase_started_at = now;
      session.phase_ends_at = new Date(now.getTime() + remainingSeconds * 1000);
      session.paused_at = null;
      session.last_action = 'resumed';
      pushTimeline(session, createTimelineEvent('session_resumed', `${getPhaseLabel(session.current_phase)}继续`, {
        remainingSeconds
      }));
      await session.save();
      return success(res, serializeSession(session), '已继续');
    }

    if (action === 'advance') {
      // 入口处 normalize 已把到期阶段结算（完成/休息/待开始），此时直接成功，避免误报无法推进
      if (normalized) {
        return success(res, serializeSession(session), session.status === 'completed' ? '本轮专注已完成' : '阶段已切换');
      }
      if (session.status === 'completed') {
        return success(res, serializeSession(session), '本轮专注已完成');
      }
      if (session.status !== 'running' || !session.phase_ends_at) {
        return badRequest(res, '当前状态无法推进阶段');
      }

      if (new Date(session.phase_ends_at).getTime() > now.getTime()) {
        return badRequest(res, '当前阶段尚未结束');
      }

      const changed = await settleIfExpired(session);
      if (!changed) {
        return badRequest(res, '当前阶段无需推进');
      }
      return success(res, serializeSession(session), '阶段已切换');
    }

    if (action === 'skip' || action === 'skip_phase') {
      // 未到点提前跳过当前阶段（专注/休息均可，运行/暂停均可）。
      // 入口 normalize 已把到期阶段自然结算时直接成功，不再连跳新阶段。
      if (normalized) {
        return success(res, serializeSession(session), session.status === 'completed' ? '本轮专注已完成' : '阶段已切换');
      }
      if (session.status === 'completed') {
        return success(res, serializeSession(session), '已完成');
      }
      if (!['running', 'paused'].includes(session.status)) {
        return badRequest(res, '当前状态无法跳过阶段');
      }

      // 只结算本段实际已跑时长（暂停态已在 pause 时结算，不重复计）；
      // 未跑完的剩余时长不计入 total_focus/break_seconds。
      if (session.status === 'running' && session.phase_started_at) {
        applyElapsedSeconds(session, session.current_phase, getRunningPhaseElapsed(session, now));
      }
      session.remaining_seconds = 0;
      session.phase_started_at = null;
      session.phase_ends_at = null;
      settleCurrentPhase(session, now, true);
      await session.save();
      if (session.status === 'completed') await syncLinkedScheduleBlock(session);
      invalidateUserCache(req.userId);
      return success(
        res,
        serializeSession(session),
        session.status === 'completed' ? '已跳过最后一轮专注，本轮完成' : '已跳过当前阶段'
      );
    }

    if (action === 'cancel' || action === 'complete') {
      // 幂等：已完成/已取消再点 complete/cancel 不重复结算、不重复计番茄
      if (session.status === 'completed' || session.status === 'cancelled') {
        return success(res, serializeSession(session), session.status === 'completed' ? '已完成' : '已取消');
      }

      if (session.status === 'running' && session.phase_started_at) {
        const remainingSeconds = session.phase_ends_at
          ? Math.max(0, Math.ceil((new Date(session.phase_ends_at).getTime() - now.getTime()) / 1000))
          : 0;
        const elapsedSeconds = getRunningPhaseElapsed(session, now);

        applyElapsedSeconds(session, session.current_phase, elapsedSeconds);
        session.remaining_seconds = remainingSeconds;
      }

      if (action === 'complete') {
        // 手动完成与自然结束统计一致：专注段完成计 1 个番茄（封顶 total_cycles）；
        // 休息段手动完成不重复计（该番茄已在专注段结算时计过）
        if (session.current_phase === 'focus') {
          session.completed_pomodoros = Math.min(
            Number(session.total_cycles || 1),
            Number(session.completed_pomodoros || 0) + 1
          );
          session.completed_cycles = Number(session.completed_pomodoros || 0);
          session.current_pomodoro = Number(session.completed_pomodoros || 0);
          session.current_cycle = Math.min(
            Number(session.completed_pomodoros || 0),
            Number(session.total_cycles || 1)
          );
        }
        session.remaining_seconds = 0;
      }

      session.status = action === 'complete' ? 'completed' : 'cancelled';
      session.phase_started_at = null;
      session.phase_ends_at = null;
      session.paused_at = now;
      session.ended_at = now;
      session.last_action = action;
      pushTimeline(session, createTimelineEvent(
        action === 'complete' ? 'session_completed' : 'session_cancelled',
        action === 'complete' ? '番茄钟已完成' : '番茄钟已取消'
      ));
      await session.save();
      if (action === 'complete') await syncLinkedScheduleBlock(session);
      else await revertLinkedScheduleBlock(session);
      invalidateUserCache(req.userId);
      return success(res, serializeSession(session), action === 'complete' ? '已完成' : '已取消');
    }

    return badRequest(res, '不支持的 action');
  } catch (error) {
    next(error);
  }
};

exports.deleteSession = async (req, res, next) => {
  try {
    const { id } = req.params;
    const session = await PomodoroSession.findOne({
      where: { id, user_id: req.userId }
    });

    if (!session) {
      return notFound(res, '番茄钟记录不存在');
    }

    const wasActive = ['running', 'paused'].includes(session.status);
    await session.destroy();
    if (wasActive) await revertLinkedScheduleBlock(session);
    invalidateUserCache(req.userId);
    return success(res, { id: Number(id) }, '记录已删除');
  } catch (error) {
    next(error);
  }
};

