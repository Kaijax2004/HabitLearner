// 新手默认数据：注册/社交首登时幂等播种，让小白打开就有第一步可做，
// 而不是面对全空页面。只播种一次（summary.starterSeededAt 标记），
// 用户删掉示例习惯/安排后绝不复活；已有数据的老用户不塞示例。
const { WorkspaceState, PomodoroPreference, Habit, ScheduleBlock } = require('../models');
const { todayKey, tzHour } = require('./time');
const { nextAction } = require('./loopHelpers');

const WELCOME_NEXT_ACTION = nextAction(
  'onboarding', '先花 1 分钟完成新手引导', '/onboarding',
  '跟着 7 天启动营走：建第一个 2 分钟习惯、确认今天三件事、完成一次专注。'
);

async function ensureNewUserDefaults(userId, { seedStarter = false } = {}) {
  const [state] = await WorkspaceState.findOrCreate({
    where: { user_id: userId }, defaults: { user_id: userId, summary: {} }
  });
  await PomodoroPreference.findOrCreate({ where: { user_id: userId }, defaults: { user_id: userId } }).catch(() => null);

  const summary = { ...(state.summary || {}) };
  let dirty = false;
  if (!summary.onboarding) {
    summary.onboarding = { startedAt: null, completedDays: [], seededAt: new Date().toISOString() };
    dirty = true;
  }
  if (!summary.petGrowth) {
    summary.petGrowth = { xp: 0, feeds: 0, lastFeedDate: null };
    dirty = true;
  }

  let seeded = false;
  if (seedStarter && !summary.starterSeededAt) {
    const [habitCount, blockCount] = await Promise.all([
      Habit.count({ where: { user_id: userId } }).catch(() => 1),
      ScheduleBlock.count({ where: { user_id: userId } }).catch(() => 1)
    ]);
    if (habitCount === 0 && blockCount === 0) {
      await Habit.create({
        user_id: userId, name: '每天复盘 3 分钟',
        description: '示例习惯：睡前写一句今天完成了什么、明天第一步是什么。可以改名或删除。',
        frequency: 'daily', target: 1
      }).catch(() => null);
      const hour = tzHour() + 1;
      await ScheduleBlock.create({
        user_id: userId, source_type: 'manual', title: '写下今天最重要的一件事',
        scheduled_date: todayKey(),
        start_time: hour >= 9 && hour <= 21 ? `${String(hour).padStart(2, '0')}:00` : null,
        duration_minutes: 10, status: 'scheduled'
      }).catch(() => null);
      seeded = true;
    }
    summary.starterSeededAt = new Date().toISOString();
    dirty = true;
  }
  if (dirty) { state.summary = summary; await state.save().catch(() => {}); }
  return { seeded, nextAction: WELCOME_NEXT_ACTION };
}

module.exports = { ensureNewUserDefaults, WELCOME_NEXT_ACTION };
