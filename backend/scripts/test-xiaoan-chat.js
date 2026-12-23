// 小安 v2 对话 API 验证：人设/上下文注入、动作直落库、回执撤销、提案确认、幂等、JSON 防漏。
// 用法：DB_DIALECT=sqlite DB_STORAGE=/tmp/xiaoan-test.sqlite JWT_SECRET=test node scripts/test-xiaoan-chat.js
// 供应商 stub（不调真实模型）；smartCapture 走规则路径（默认 AI env 置空）。
process.env.DEFAULT_AI_BASE_URL = '';
process.env.DEFAULT_AI_API_KEY = '';
const assert = require('assert');

let passed = 0;
const check = (name, cond) => {
  assert.ok(cond, name);
  passed += 1;
  console.log(`  ok ${name}`);
};

// 在 require 控制器前 stub 供应商层（控制器解构捕获）
const providers = require('../utils/workspaceAiProviders');
let nextReply = '';
let lastSystemPrompt = '';
providers.requestChatCompletion = async ({ messages }) => {
  lastSystemPrompt = messages[0]?.content || '';
  return {
    content: nextReply,
    model: 'stub-model',
    provider: { id: null, name: '小安' },
    routing: { providerName: '小安', model: 'stub-model' }
  };
};

(async () => {
  const models = require('../models');
  const { sequelize, User, Habit, ScheduleBlock, WorkspacePage, WorkspaceBlock, Plan, PlanBlock } = models;
  await sequelize.sync({ force: true });
  const user = await User.create({ username: 'xiaoan-test' });
  await Habit.create({ user_id: user.id, name: '跑步', target: 1 });
  const note = await WorkspacePage.create({ user_id: user.id, title: '读书笔记', page_type: 'note', status: 'active' });
  await WorkspaceBlock.create({ page_id: note.id, type: 'text', content: { text: '原文第一段' }, position: 1 });

  const xiaoan = require('../controllers/xiaoanController');
  const { runChat, undoCard, confirmProposal } = xiaoan._internals;
  const persona = require('../utils/xiaoanPersona');

  console.log('人设/规则层');
  check('statusLine 规则生成', persona.buildStatusLine({ data: { habits: [{ name: '跑步', doneToday: false }], schedule: [] } }).includes('跑步'));
  check('chips 按页型', persona.buildChips({ pageType: 'note' })[0].label === '续写'
    && persona.buildChips({ pageType: 'plan' })[0].label === '生成大纲');
  check('sanitizeReply 防 JSON 外露', persona.sanitizeReply('{"reply":"好","actions":[{"payload":{}}]}') === '好');

  console.log('对话落库：smart_capture + tool_call + insert_page_blocks');
  nextReply = JSON.stringify({
    reply: '已安排，也插入笔记了。',
    actions: [
      { type: 'smart_capture', text: '明天下午三点开会提前十分钟提醒我' },
      { type: 'tool_call', tool: 'check_in_habit', args: { habit_name: '跑步' } },
      {
        type: 'insert_page_blocks', title: '要点',
        payload: { blocks: [{ type: 'heading', text: '要点', level: 2 }, { type: 'todo', text: '复述一遍' }] }
      }
    ]
  });
  const r1 = await runChat(user.id, {
    message: '明天下午三点开会提前十分钟提醒我，跑步打卡，再把要点插入笔记',
    source: 'web-panel',
    pageRef: { pageId: note.id, pageType: 'note', title: '读书笔记' },
    clientMessageId: 'msg-1'
  });
  check('系统提示词含人设+今日状态+页面引用', lastSystemPrompt.includes('你是小安')
    && lastSystemPrompt.includes('今日状态') && lastSystemPrompt.includes('读书笔记'));
  check('三张回执卡 done', r1.cards.length === 3 && r1.cards.every((c) => c.status === 'done'));
  check('供应商标识', r1.providerLabel.includes('小安') && r1.providerLabel.includes('stub-model'));
  const meeting = await ScheduleBlock.findOne({ where: { user_id: user.id, title: '开会' } });
  check('smart 安排落库 15:00', meeting && meeting.start_time === '15:00');
  check('笔记插入 2 块', (await WorkspaceBlock.count({ where: { page_id: note.id } })) === 3);
  check('会话 scope=xiaoan 持久化', r1.conversation.scope === 'xiaoan'
    && (await models.WorkspaceAiConversation.findByPk(r1.conversation.id)).messages.length === 2);

  console.log('幂等重发不重复落库');
  const r1b = await runChat(user.id, { message: '重复发送', conversationId: r1.conversation.id, clientMessageId: 'msg-1' });
  check('idempotentReplay', r1b.idempotentReplay === true);
  check('开会仍只有一条', (await ScheduleBlock.count({ where: { user_id: user.id, title: '开会' } })) === 1);

  console.log('回执撤销');
  const insertCard = r1.cards.find((c) => c.action === 'insert_page_blocks');
  await undoCard(user.id, insertCard);
  check('撤销插入移除块', (await WorkspaceBlock.count({ where: { page_id: note.id } })) === 1);
  const smartCard = r1.cards.find((c) => c.kind === 'smart_capture');
  await undoCard(user.id, smartCard);
  check('撤销 smart 删排程', !(await ScheduleBlock.findOne({ where: { user_id: user.id, title: '开会' } })));
  const checkinCard = r1.cards.find((c) => c.tool === 'check_in_habit');
  await undoCard(user.id, checkinCard);
  check('撤销打卡', (await models.HabitCheckIn.count()) === 0);

  console.log('计划大纲直插入 + assistant_action 撤销（event）');
  const plan = await Plan.create({ user_id: user.id, title: '减脂计划', status: 'not_started' });
  nextReply = JSON.stringify({
    reply: '大纲已插入当前计划。',
    actions: [{
      type: 'assistant_action', action: 'fill_plan_outline', title: '减脂计划',
      payload: {
        title: '减脂计划',
        blocks: [
          { type: 'heading', text: '第一周', level: 2 },
          { type: 'todo', text: '每天快走30分钟' },
          { type: 'todo', text: '晚餐七分饱' }
        ]
      }
    }]
  });
  const r2 = await runChat(user.id, {
    message: '生成三周减脂计划大纲直接插入',
    conversationId: r1.conversation.id,
    pageRef: { planId: plan.id, pageType: 'plan', title: '减脂计划' }
  });
  check('fill 卡 done 且可撤销', r2.cards[0].status === 'done' && r2.cards[0].undoable === true);
  check('计划块落库', (await PlanBlock.count({ where: { plan_id: plan.id } })) >= 3);
  await undoCard(user.id, r2.cards[0]);
  check('撤销大纲移除块', (await PlanBlock.count({ where: { plan_id: plan.id } })) === 0);

  console.log('提案卡：删除只提案，确认后执行且可恢复');
  const block = await ScheduleBlock.create({
    user_id: user.id, title: '待删日程', scheduled_date: '2026-12-25', start_time: '10:00', status: 'scheduled'
  });
  nextReply = JSON.stringify({
    reply: '删除需要你确认。',
    actions: [{ type: 'proposal', title: '删除日程「待删日程」', reason: '点确认后删除，可恢复', payload: { kind: 'delete_schedule_block', id: block.id } }]
  });
  const r3 = await runChat(user.id, { message: '删掉待删日程', conversationId: r1.conversation.id });
  check('提案 pending 未执行', r3.cards[0].status === 'pending'
    && Boolean(await ScheduleBlock.findByPk(block.id)));
  const confirmed = await confirmProposal(user.id, r3.cards[0]);
  check('确认后删除', !(await ScheduleBlock.findByPk(block.id)));
  await undoCard(user.id, { ...r3.cards[0], undo: confirmed.undo });
  check('撤销恢复日程', Boolean(await ScheduleBlock.findOne({ where: { user_id: user.id, title: '待删日程' } })));

  console.log('诚实回执：假报正在插入被纠正');
  nextReply = JSON.stringify({ reply: '正在插入当前计划页，请稍候。', actions: [] });
  const r4 = await runChat(user.id, {
    message: '生成计划大纲插入当前计划',
    conversationId: r1.conversation.id,
    pageRef: { planId: plan.id, pageType: 'plan', title: '减脂计划' }
  });
  check('不假报插入', r4.reply.includes('还没插入'));

  console.log('关闭今日状态注入');
  nextReply = JSON.stringify({ reply: '好。', actions: [] });
  await runChat(user.id, { message: '你好', conversationId: r1.conversation.id, allowTodayContext: false });
  check('提示词不含今日数据', lastSystemPrompt.includes('已关闭') && !lastSystemPrompt.includes('习惯已打卡'));

  console.log(`\n全部通过（${passed} 项）`);
  await sequelize.close();
})().catch(async (error) => {
  console.error('测试失败:', error);
  process.exit(1);
});
