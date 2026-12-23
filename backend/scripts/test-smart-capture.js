// 语音智能收集阶段1 验证：7 条话术规则路径 + 撤销 + 幂等 + 编辑提醒 + MCP 兼容。
// 用法：DB_DIALECT=sqlite DB_STORAGE=/tmp/smart-capture-test.sqlite node scripts/test-smart-capture.js
// 默认 AI env 置空 → 模型路径快速降级习知-规则，不调真实模型、不碰线上库。
process.env.DEFAULT_AI_BASE_URL = '';
process.env.DEFAULT_AI_API_KEY = '';
const assert = require('assert');

const NOW = new Date('2026-12-23T13:49:00+08:00'); // 周三
let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`  ok ${name}`); };

(async () => {
  const models = require('../models');
  const { sequelize, User, Habit, HabitCheckIn, QuickCapture, ScheduleBlock, WorkspaceState, WorkspacePage, Plan } = models;
  await sequelize.sync({ force: true });
  const user = await User.create({ username: 'smart-test' });
  const habit = await Habit.create({ user_id: user.id, name: '跑步', target: 1 });
  const svc = require('../utils/smartCaptureService');
  const run = (transcript, extra = {}) => svc.smartCapture(user.id, {
    transcript, source: 'web', skipModel: true, now: NOW, ...extra
  });

  console.log('7 条话术（规则路径）');
  const r1 = await run('明天下午三点开会，提前十分钟提醒我', { idempotencyKey: 'k1' });
  check('1 明天下午三点开会提前10分钟', () => {
    assert.strictEqual(r1.tier, 'A'); assert.strictEqual(r1.intent, 'schedule');
    assert.strictEqual(r1.extraction.date, '2026-12-24');
    assert.strictEqual(r1.extraction.time, '15:00');
    assert.strictEqual(r1.extraction.reminder_minutes_before, 10);
    assert.strictEqual(r1.provider, '习知-规则');
    assert.ok(r1.receipt_text.includes('提前 10 分钟提醒'));
  });
  const block1 = await ScheduleBlock.findByPk(r1.linked.id);
  const state1 = await WorkspaceState.findOne({ where: { user_id: user.id } });
  check('1 落库 ScheduleBlock + 提醒登记', () => {
    assert.strictEqual(block1.title, '开会');
    assert.strictEqual(String(block1.scheduled_date).slice(0, 10), '2026-12-24');
    assert.strictEqual(block1.start_time, '15:00');
    const rem = (state1.summary.mcpReminders || []).find((x) => x.scheduleBlockId === block1.id);
    assert.ok(rem && rem.reminderMinutesBefore === 10);
  });

  const r1b = await run('明天下午三点开会，提前十分钟提醒我', { idempotencyKey: 'k1' });
  check('幂等：同 key 重放不重复排程', async () => {});
  assert.strictEqual(r1b.capture_id, r1.capture_id);
  assert.strictEqual(r1b.idempotent_replay, true);
  assert.strictEqual(await ScheduleBlock.count({ where: { user_id: user.id, title: '开会' } }), 1);
  console.log('  ok 幂等计数');

  const r2 = await run('2027年1月5号上午九点交材料');
  check('2 指定日期无提醒', () => {
    assert.strictEqual(r2.tier, 'A');
    assert.strictEqual(r2.extraction.date, '2027-01-05');
    assert.strictEqual(r2.extraction.time, '09:00');
    assert.strictEqual(r2.extraction.reminder_minutes_before, null);
  });

  const r3 = await run('晚上记得买牛奶');
  check('3 晚上买牛奶进今天计划不提醒', () => {
    assert.strictEqual(r3.tier, 'A');
    assert.strictEqual(r3.extraction.date, '2026-12-23');
    assert.strictEqual(r3.extraction.time, null);
    assert.strictEqual(r3.extraction.reminder_minutes_before, null);
    assert.strictEqual(r3.extraction.title, '买牛奶');
  });

  const r4 = await run('帮我记一下，护照在抽屉第二层');
  check('4 记一下落备忘', async () => {});
  assert.strictEqual(r4.tier, 'A'); assert.strictEqual(r4.intent, 'record');
  assert.strictEqual(r4.extraction.destination, 'memo');
  const memoPage = await WorkspacePage.findByPk(r4.linked.page_id);
  assert.ok(memoPage && memoPage.page_type === 'memo');
  console.log('  ok 4 备忘页已建');

  const r5 = await run('我跑完步了');
  assert.strictEqual(r5.tier, 'A'); assert.strictEqual(r5.intent, 'check_in');
  const ci = await HabitCheckIn.findOne({ where: { habit_id: habit.id, date: '2026-12-23' } });
  assert.ok(ci && ci.count === 1);
  console.log('  ok 5 跑完步打卡');
  const r5b = await run('我跑完步了');
  assert.strictEqual(r5b.already_done, true);
  assert.strictEqual((await HabitCheckIn.findByPk(ci.id)).count, 1);
  console.log('  ok 5 重复打卡不重复计数');

  const r6 = await run('学习计划：先看完第三章再做题');
  assert.strictEqual(r6.tier, 'A'); assert.strictEqual(r6.extraction.destination, 'plan');
  assert.ok(await Plan.findByPk(r6.linked.id));
  console.log('  ok 6 学习计划落计划');

  const r7 = await run('周五之前把周报发了');
  check('7 周五之前发周报 B档待核对', () => {
    assert.strictEqual(r7.tier, 'B'); assert.strictEqual(r7.needs_review, true);
    assert.strictEqual(r7.extraction.date, '2026-12-25');
    assert.strictEqual(r7.extraction.time, null);
    assert.strictEqual(r7.extraction.title, '发周报');
  });

  console.log('异常分流');
  const rPast = await run('昨天三点开会');
  assert.strictEqual(rPast.tier, 'C');
  assert.ok(rPast.receipt_text.includes('时间已过'));
  const rMulti = await run('明天下午三点开会，晚上八点健身');
  assert.strictEqual(rMulti.tier, 'C');
  assert.ok(rMulti.extraction.ambiguities.includes('multiple_tasks'));
  const rHabitMiss = await svc.smartCapture(user.id, { transcript: '我游泳完了', skipModel: true, now: NOW });
  assert.strictEqual(rHabitMiss.tier, 'C');
  console.log('  ok 过去时间/多任务/习惯未匹配进收集箱');

  console.log('编辑（改时间/提醒开关，无二次确认）');
  const edited = await svc.updateSmart(user.id, r2.capture_id, {
    date: '2027-01-06', time: '10:00', reminder_enabled: true, reminder_minutes_before: 30, title: '交材料（改）'
  });
  assert.strictEqual(edited.extraction.reminder_minutes_before, 30);
  const block2 = await ScheduleBlock.findByPk(r2.linked.id);
  assert.strictEqual(String(block2.scheduled_date).slice(0, 10), '2027-01-06');
  assert.strictEqual(block2.start_time, '10:00');
  const edited2 = await svc.updateSmart(user.id, r2.capture_id, { reminder_enabled: false });
  assert.strictEqual(edited2.extraction.reminder_minutes_before, null);
  const state2 = await WorkspaceState.findOne({ where: { user_id: user.id } });
  assert.ok(!(state2.summary.mcpReminders || []).some((x) => x.scheduleBlockId === block2.id));
  console.log('  ok 改时间+开提醒+关提醒同步');
  await assert.rejects(
    () => svc.updateSmart(user.id, r3.capture_id, { reminder_enabled: true }),
    /先定具体时间/
  );
  console.log('  ok 无时间开提醒被拦');

  console.log('撤销');
  await svc.undoSmart(user.id, r1.capture_id);
  assert.strictEqual(await ScheduleBlock.findByPk(r1.linked.id), null);
  const cap1 = await QuickCapture.findByPk(r1.capture_id);
  assert.strictEqual(cap1.status, 'pending');
  assert.ok(cap1.content.includes('开会'));
  const state3 = await WorkspaceState.findOne({ where: { user_id: user.id } });
  assert.ok(!(state3.summary.mcpReminders || []).some((x) => x.scheduleBlockId === r1.linked.id));
  const undoAgain = await svc.undoSmart(user.id, r1.capture_id);
  assert.strictEqual(undoAgain.already_undone, true);
  console.log('  ok 撤销排程+提醒取消+回pending+重复撤销幂等');

  await svc.undoSmart(user.id, r5.capture_id);
  assert.strictEqual(await HabitCheckIn.findOne({ where: { habit_id: habit.id, date: '2026-12-23' } }), null);
  console.log('  ok 撤销打卡');
  await svc.undoSmart(user.id, r4.capture_id);
  assert.strictEqual(await WorkspacePage.findByPk(r4.linked.page_id), null);
  console.log('  ok 撤销备忘页');

  console.log('MCP 兼容（模型未配置→规则兜底）');
  const mcp = require('../controllers/mcpController');
  assert.strictEqual(mcp.XIAOAI_TOOLS.length, 12);
  const m1 = await mcp.executeWrite(user.id, 'schedule_task', { title: '明天下午三点开会，提前十分钟提醒我' });
  assert.ok(m1.summary.includes('15:00') || m1.summary.includes('开会'), m1.summary);
  assert.strictEqual(m1.data.startTime, '15:00');
  assert.strictEqual(m1.data.reminderMinutesBefore, 10);
  console.log('  ok schedule_task 自然语言:', m1.summary);
  const before = await QuickCapture.count({ where: { user_id: user.id, status: 'pending' } });
  const m2 = await mcp.executeWrite(user.id, 'create_capture', { content: '明天下午三点开会' });
  assert.ok(m2.data.id);
  assert.strictEqual(await QuickCapture.count({ where: { user_id: user.id, status: 'pending' } }), before + 1);
  console.log('  ok create_capture 默认只收集不变');
  const m3 = await mcp.executeWrite(user.id, 'create_capture', { content: '后天上午十点交周报，提醒我', smart: true });
  assert.strictEqual(m3.data.intent, 'schedule');
  assert.ok(m3.summary.includes('10:00'), m3.summary);
  console.log('  ok create_capture smart=true:', m3.summary);
  const m4 = await mcp.executeWrite(user.id, 'schedule_task', { title: '结构化会议', date: '2026-12-26', time: '09:00' });
  assert.strictEqual(m4.data.date, '2026-12-26');
  console.log('  ok schedule_task 结构化不变');

  console.log(`\n全部通过（${passed} 组命名断言 + 内联断言）`);
  await sequelize.close();
  process.exit(0);
})().catch(async (e) => {
  console.error('FAILED:', e);
  process.exit(1);
});
