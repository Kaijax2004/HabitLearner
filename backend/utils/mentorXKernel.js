const trimText = (value, max = 240) => String(value || '').replace(/\u0000/g, '').trim().slice(0, max);

const clampConfidence = (value, fallback = 0.72) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.max(parsed, 0), 1);
};

const SIGNAL_LABELS = {
  today_schedule: '今日日程',
  incomplete_schedule: '未完成日程',
  pending_plan_blocks: '待安排计划块',
  focus_history: '今日专注',
  capture_backlog: '收集箱积压',
  review_missing: '今日复盘',
  memory_preference: '个人偏好',
  memory_pattern: '行为模式',
  memory_risk: '风险记忆',
  memory_assistant_style: '沟通偏好',
  memory_custom: '个人记忆',
  active_decisions: '决策原则',
  plan_context: '当前计划上下文'
};

const ACTION_CAPABILITIES = [
  {
    action: 'complete_today_schedule_block',
    label: '完成今日块',
    when: '用户明确要完成今日已有日程块，且上下文存在未完成 scheduleBlockId。',
    requiredPayload: ['scheduleBlockId'],
    signals: ['today_schedule', 'incomplete_schedule']
  },
  {
    action: 'schedule_plan_block_today',
    label: '安排到今天',
    when: '用户要把计划块落到今天执行，且上下文存在 planBlockId。',
    requiredPayload: ['planBlockId'],
    optionalPayload: ['startTime', 'durationMinutes'],
    signals: ['pending_plan_blocks', 'today_schedule']
  },
  {
    action: 'start_focus_session',
    label: '开始专注',
    when: '用户有明确任务或需要最小下一步，适合进入 5-180 分钟专注。',
    requiredPayload: ['title', 'durationMinutes'],
    optionalPayload: ['scheduleBlockId', 'planBlockId'],
    signals: ['focus_history', 'today_schedule', 'pending_plan_blocks']
  },
  {
    action: 'save_review',
    label: '保存复盘',
    when: '用户提供了完成、卡点、下一步或情绪信息，适合保存今日复盘。',
    requiredPayload: [],
    optionalPayload: ['type', 'completed', 'blocked', 'nextStep', 'mood'],
    signals: ['review_missing']
  },
  {
    action: 'create_capture',
    label: '加入收集',
    when: '用户只是想先记下一个想法、任务、学习材料或灵感。',
    requiredPayload: ['content'],
    optionalPayload: ['type'],
    signals: ['capture_backlog']
  },
  {
    action: 'create_plan',
    label: '创建计划',
    when: '用户明确要创建计划，且已经给出计划标题。',
    requiredPayload: ['title'],
    optionalPayload: ['priority', 'type'],
    signals: ['active_decisions']
  },
  {
    action: 'fill_plan_outline',
    label: '一键填充到计划',
    when: '用户要求制定计划/生成大纲/方案（如减脂、健身、学习计划），且信息足够产出大纲；或已生成大纲需要落到计划里。',
    requiredPayload: ['title', 'blocks'],
    optionalPayload: ['planId', 'summary', 'priority', 'type'],
    signals: ['plan_context', 'active_decisions']
  },
  {
    action: 'create_habit',
    label: '创建习惯',
    when: '用户明确要创建可重复习惯，且已经给出习惯名。',
    requiredPayload: ['name'],
    optionalPayload: ['frequency', 'target', 'reminderEnabled'],
    signals: ['memory_pattern']
  },
  { action: 'create_review_cards', label: '生成复习卡', when: '用户要把笔记/备忘内容变成复习卡（AI 生成卡片内容，计划页不生成）。', requiredPayload: ['cards'], optionalPayload: ['sourcePageId'], signals: ['pending_plan_blocks'] },
  { action: 'summarize_page', label: '总结当前页', when: '用户要总结笔记/计划页，摘要插入页首落库。', requiredPayload: ['pageId'], optionalPayload: ['text'], signals: [] },
  { action: 'split_page_tasks', label: '拆成待办', when: '用户要把笔记/备忘拆成可执行待办并落库。', requiredPayload: ['pageId'], optionalPayload: ['text', 'createPlan'], signals: [] },
  { action: 'classify_captures', label: '批量分类收集箱', when: '收集箱有积压，用户要整理收集箱；items 必须用真实 capture id，destination 为 plan/note/memo/habit/review/schedule/archive（笔记=要留的知识，备忘=零碎想法；收集不直接生成复习卡）。', requiredPayload: ['items'], optionalPayload: [], signals: ['capture_backlog'] },
  { action: 'rescue_habit', label: '习惯救援', when: '习惯断链/坚持不下去；strategy 为 minimum/reschedule/pause，habitId 必须真实。', requiredPayload: ['habitId', 'strategy'], optionalPayload: ['minimumText', 'reminderTime', 'target'], signals: ['memory_pattern'] },
  { action: 'apply_review_adjustment', label: '应用复盘调整', when: '周复盘/日复盘后要调整下周：adjustments 含 add_block/schedule_block/habit_intensity/create_habit，并带 review 草稿。', requiredPayload: ['adjustments'], optionalPayload: ['review'], signals: ['review_missing'] },
  { action: 'schedule_blocks', label: '批量排程', when: '多个待安排计划块要排到具体日期，items 用真实 planBlockId。', requiredPayload: ['items'], optionalPayload: [], signals: ['pending_plan_blocks'] },
  { action: 'update_blocks', label: '批量改计划块', when: '用户要改计划块文字或标记完成，items 用真实 planBlockId。', requiredPayload: ['items'], optionalPayload: [], signals: ['pending_plan_blocks'] }
];

const normalizeSignals = (signals = []) => (
  Array.isArray(signals)
    ? [...new Set(signals.map((item) => trimText(item, 40)).filter(Boolean))].slice(0, 6)
    : []
);

const summarizeContext = (context = {}) => {
  const schedules = Array.isArray(context.plans?.schedules) ? context.plans.schedules : [];
  const pendingBlocks = Array.isArray(context.plans?.pendingBlocks) ? context.plans.pendingBlocks : [];
  const incompleteSchedules = schedules.filter((item) => !['completed', 'skipped'].includes(item.status));
  return {
    date: context.date || '',
    habitProgress: `${Number(context.habits?.completed || 0)}/${Number(context.habits?.total || 0)}`,
    focusMinutes: Number(context.focus?.focusMinutes || 0),
    scheduleCount: schedules.length,
    incompleteScheduleCount: incompleteSchedules.length,
    pendingPlanBlockCount: pendingBlocks.length,
    pendingCaptures: Number(context.captures?.pending || 0),
    reviewCompleted: Boolean(context.review?.completed)
  };
};

const buildMemorySignals = (context = {}) => {
  const memories = Array.isArray(context.memories) ? context.memories : [];
  const typePriority = {
    risk: 1,
    preference: 2,
    pattern: 3,
    assistant_style: 4,
    custom: 5
  };

  return memories
    .slice()
    .sort((a, b) => (typePriority[a.type] || 9) - (typePriority[b.type] || 9))
    .slice(0, 8)
    .map((memory) => ({
      id: memory.id,
      type: memory.type || 'custom',
      signal: `memory_${memory.type || 'custom'}`,
      title: trimText(memory.title, 120),
      content: trimText(memory.content, 260),
      confidence: clampConfidence(memory.confidence, 0.6)
    }));
};

const buildDecisionSignals = (context = {}) => {
  const decisions = Array.isArray(context.decisions) ? context.decisions : [];
  return decisions
    .filter((decision) => ['active', 'reviewing'].includes(decision.status || 'active'))
    .slice(0, 6)
    .map((decision) => ({
      id: decision.id,
      signal: 'active_decisions',
      title: trimText(decision.title, 140),
      decision: trimText(decision.decision, 320),
      status: decision.status || 'active'
    }));
};

const buildWorkflowSignals = (context = {}, planContext = null) => {
  const summary = summarizeContext(context);
  const signals = [];
  const schedules = Array.isArray(context.plans?.schedules) ? context.plans.schedules : [];
  const pendingBlocks = Array.isArray(context.plans?.pendingBlocks) ? context.plans.pendingBlocks : [];

  if (schedules.length) {
    signals.push({
      key: 'today_schedule',
      label: SIGNAL_LABELS.today_schedule,
      weight: 0.84,
      detail: `今天有 ${schedules.length} 个日程块，已完成 ${Number(context.plans?.completedSchedules || 0)} 个。`
    });
  }

  if (summary.incompleteScheduleCount) {
    const first = schedules.find((item) => !['completed', 'skipped'].includes(item.status));
    signals.push({
      key: 'incomplete_schedule',
      label: SIGNAL_LABELS.incomplete_schedule,
      weight: 0.92,
      detail: first ? `最靠前的未完成日程是「${trimText(first.title, 80)}」。` : '今天还有未完成日程。'
    });
  }

  if (pendingBlocks.length) {
    signals.push({
      key: 'pending_plan_blocks',
      label: SIGNAL_LABELS.pending_plan_blocks,
      weight: 0.78,
      detail: `还有 ${pendingBlocks.length} 个计划块可安排到今天。`
    });
  }

  signals.push({
    key: 'focus_history',
    label: SIGNAL_LABELS.focus_history,
    weight: summary.focusMinutes > 0 ? 0.58 : 0.76,
    detail: summary.focusMinutes > 0
      ? `今天已专注 ${summary.focusMinutes} 分钟，可以继续收口。`
      : '今天还没有有效专注记录，适合先启动一个短专注。'
  });

  if (summary.pendingCaptures) {
    signals.push({
      key: 'capture_backlog',
      label: SIGNAL_LABELS.capture_backlog,
      weight: summary.pendingCaptures >= 6 ? 0.86 : 0.66,
      detail: `收集箱还有 ${summary.pendingCaptures} 条待处理。`
    });
  }

  if (!summary.reviewCompleted) {
    signals.push({
      key: 'review_missing',
      label: SIGNAL_LABELS.review_missing,
      weight: 0.52,
      detail: '今天还没有完成日复盘，可以在收尾时沉淀下一步。'
    });
  }

  if (planContext?.planId) {
    signals.push({
      key: 'plan_context',
      label: SIGNAL_LABELS.plan_context,
      weight: 0.74,
      detail: `当前正在处理计划「${trimText(planContext.planTitle || `#${planContext.planId}`, 120)}」。`
    });
  }

  return signals.sort((a, b) => b.weight - a.weight).slice(0, 10);
};

const buildActionManifest = (workflowSignals = [], memorySignals = [], decisionSignals = []) => {
  const signalKeys = new Set(workflowSignals.map((item) => item.key));
  const memorySignalKeys = new Set(memorySignals.map((item) => item.signal));
  const hasActiveDecisions = decisionSignals.length > 0;
  return ACTION_CAPABILITIES.map((item) => ({
    action: item.action,
    label: item.label,
    when: item.when,
    requiredPayload: item.requiredPayload || [],
    optionalPayload: item.optionalPayload || [],
    sourceSignals: normalizeSignals((item.signals || []).filter((signal) => (
      signalKeys.has(signal) ||
      memorySignalKeys.has(signal) ||
      (signal === 'active_decisions' && hasActiveDecisions)
    )))
  }));
};

const buildStructuredAssistantInstructions = () => [
  '输出必须是一个 JSON 对象，不能使用 Markdown 代码围栏，不能输出 JSON 之外的任何文字。',
  'JSON 格式：{"reply":"给用户看的中文回复","actions":[{"type":"assistant_action|start_flow|navigate|open_quick_capture","action":"动作名","label":"按钮短文案","title":"动作标题","payload":{},"reason":"为什么建议做","confidence":0.0,"sourceSignals":["today_schedule"]}]}',
  'reply 用简体中文，1 到 4 句，不能声称已经替用户写入、完成、保存、创建或删除。',
  'actions 是用户确认后才执行的候选动作，最多 4 个；如果信息不足就返回 start_flow 或 navigate，不要编造 id。',
  '每个动作必须包含 reason、confidence、sourceSignals；sourceSignals 只能来自 Mentor-X 内核给出的信号 key。',
  'assistant_action.action 只能来自动作能力清单；涉及今日日程、计划块、收集记录时，payload 必须使用真实上下文里已有的 id。',
  'start_focus_session 可以只给 title 和 durationMinutes；如果和某个日程/计划块有关，再带 scheduleBlockId 或 planBlockId。',
  'schedule_plan_block_today 默认只安排到今天，payload 可选 startTime(HH:mm) 和 durationMinutes。',
  'navigate 的 payload 只允许给站内路径，例如 /dashboard、/focus、/review、/profile/ai-providers。',
  '用户要求制定计划/生成大纲/方案时：信息明显不足先在 reply 里追问关键信息且 actions 返回 []；信息足够或用户要求直接生成时，必须返回 fill_plan_outline 动作，把完整大纲放进 payload.blocks（数组，每项 {type:"heading|text|todo|callout",text:"...",level:2}，阶段用 heading、行动项用 todo，8 到 30 个块），payload.title 为计划名，payload.summary 一句话摘要；reply 只写简短说明和大纲要点，不要只把大纲写在 reply 里让用户自己复制。',
  '当前计划上下文存在时 fill_plan_outline 不要编造 planId，后端会自动填充当前计划；没有当前计划时后端会新建计划。',
  '收集箱积压时优先给 classify_captures 批量卡（一次确认全部分类），不要逐条建议。习惯断链给 rescue_habit（最小版优先）。复盘后给 apply_review_adjustment 把调整落库，不要只写建议。学习内容先归档笔记，复习卡从笔记/备忘手动或 AI 生成。多个块排程用 schedule_blocks。',
  '计划生成强制流程：信息不足只追问缺失项（身高体重/目标周期/可投入时间等），信息足够必须产出 fill_plan_outline，不要自由发挥长文。',
  '如果用户只是问信息，可以 actions 返回 []。'
].join('\n');

const formatKernelBrief = ({ contextSummary, memorySignals, decisionSignals, workflowSignals, actionManifest }) => JSON.stringify({
  contextSummary,
  workflowSignals,
  memorySignals,
  decisionSignals,
  actionManifest
});

const buildMentorXKernel = ({ context = {}, planContext = null } = {}) => {
  const contextSummary = summarizeContext(context);
  const memorySignals = buildMemorySignals(context);
  const decisionSignals = buildDecisionSignals(context);
  const workflowSignals = buildWorkflowSignals(context, planContext);
  const actionManifest = buildActionManifest(workflowSignals, memorySignals, decisionSignals);
  const kernelBrief = {
    contextSummary,
    memorySignals,
    decisionSignals,
    workflowSignals,
    actionManifest
  };

  const systemPrompt = [
    '你是 Mentor-X，习知 HabitLearner 里的个人工作流智能体。',
    'Mentor-X 不替代模型；外部模型只是推理引擎，Mentor-X 负责 Prompt 工程、真实上下文、个人记忆、决策规则、工作流编排和确认执行网关。',
    '你的目标是把用户当前状态转化为“现在最该做什么”和“可确认执行动作”，而不是泛泛聊天。',
    '你必须基于真实工作台上下文回答，不要编造完成记录、数据、日程、计划、收集或复盘。',
    '你可以提出建议、草稿和待确认动作，但不能声称已经替用户写入、完成、保存、创建、改期、归档或删除。',
    '当用户意图涉及写入或状态变更时，必须返回结构化 action，由用户确认后再通过后端执行。',
    '优先遵守 active/reviewing 决策原则；优先考虑高置信个人记忆；发现信息不足时给最小澄清或 start_flow。',
    '回复使用简体中文，温和、克制、可执行，少寒暄、少解释、少比喻，控制在 1 到 4 句。',
    `结构化输出规则：\n${buildStructuredAssistantInstructions()}`
  ].filter(Boolean).join('\n');

  return {
    agent: {
      name: 'Mentor-X',
      role: 'personal_workflow_agent',
      engine: 'external_model_provider',
      layers: ['prompt', 'context', 'memory', 'decision', 'workflow', 'execution_gateway']
    },
    systemPrompt,
    kernelBrief,
    contextSummary,
    memorySignals,
    decisionSignals,
    workflowSignals,
    actionManifest,
    kernelText: formatKernelBrief(kernelBrief)
  };
};

const inferActionSignals = (action = {}, kernel = {}) => {
  const explicit = normalizeSignals(action.sourceSignals || action.source_signals);
  if (explicit.length) return explicit;

  const manifest = Array.isArray(kernel.actionManifest)
    ? kernel.actionManifest.find((item) => item.action === action.action)
    : null;
  const workflowKeys = new Set((kernel.workflowSignals || []).map((item) => item.key));
  const decisionSignals = (kernel.decisionSignals || []).length ? ['active_decisions'] : [];
  const memorySignals = (kernel.memorySignals || []).slice(0, 2).map((item) => item.signal).filter(Boolean);
  const manifestSignals = (manifest?.sourceSignals || []).filter((signal) => workflowKeys.has(signal) || signal === 'active_decisions' || signal.startsWith('memory_'));
  return normalizeSignals([...manifestSignals, ...decisionSignals, ...memorySignals]).slice(0, 4);
};

const createDefaultReason = (action = {}, sourceSignals = []) => {
  if (action.reason) return trimText(action.reason, 220);
  const labels = sourceSignals.map((signal) => SIGNAL_LABELS[signal] || signal).slice(0, 3);
  if (labels.length) return `基于${labels.join('、')}，这是当前更小且可确认的一步。`;
  if (action.type === 'navigate') return '打开对应页面比在当前对话里继续猜测更稳。';
  if (action.type === 'start_flow') return '信息还不完整，先补最少必要信息再执行。';
  return '这是当前可确认执行的下一步。';
};

const enrichMentorXActionPlan = (actionPlan = {}, kernel = {}) => {
  const actions = Array.isArray(actionPlan.actions) ? actionPlan.actions : [];
  const enrichedActions = actions.map((action) => {
    const sourceSignals = inferActionSignals(action, kernel);
    return {
      ...action,
      reason: createDefaultReason(action, sourceSignals),
      confidence: clampConfidence(action.confidence, sourceSignals.length ? 0.76 : 0.68),
      sourceSignals
    };
  });

  return {
    ...actionPlan,
    source: actionPlan.source === 'ai_unstructured' ? 'mentor_x_unstructured' : 'mentor_x',
    actions: enrichedActions
  };
};

module.exports = {
  ACTION_CAPABILITIES,
  SIGNAL_LABELS,
  buildMentorXKernel,
  buildStructuredAssistantInstructions,
  enrichMentorXActionPlan,
  normalizeSignals,
  summarizeContext
};
