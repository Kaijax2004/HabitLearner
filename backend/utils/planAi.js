const Logger = require('./logger');
const { requestChatCompletion } = require('./workspaceAiProviders');

const SUPPORTED_OUTLINE_TYPES = new Set(['heading', 'text', 'todo', 'list', 'table', 'callout', 'quote', 'code']);

const normalizeText = (value = '') => String(value || '')
  .replace(/\r/g, '')
  .replace(/[ \t]+\n/g, '\n')
  .replace(/\n{3,}/g, '\n\n')
  .replace(/[ \t]{2,}/g, ' ')
  .trim();

const safeJson = (value) => {
  try {
    return JSON.stringify(value);
  } catch {
    return '{}';
  }
};

const normalizePromptTemplate = (value = {}) => ({
  presetKey: normalizeText(value?.presetKey || ''),
  presetLabel: normalizeText(value?.presetLabel || ''),
  role: normalizeText(value?.role || ''),
  task: normalizeText(value?.task || ''),
  constraints: normalizeText(value?.constraints || ''),
  prohibitions: normalizeText(value?.prohibitions || '')
});

const compactLines = (value) => String(value || '')
  .split('\n')
  .map((line) => normalizeText(line))
  .filter(Boolean);

const mergePromptLines = (...parts) => parts.flatMap((part) => compactLines(part));

const buildPlanContextSummary = (payload = {}) => safeJson({
  title: payload.title || '',
  status: payload.status || '',
  priority: payload.priority || '',
  planType: payload.planType || '',
  dueDate: payload.dueDate || '',
  blocks: Array.isArray(payload.blocks)
    ? payload.blocks.slice(0, 24).map((block) => ({
        type: block.type,
        summary: normalizeText(block.summary || block.text || block.content?.text || '')
      }))
    : []
});

const buildStructuredPrompt = ({
  template = {},
  roleFallback = '',
  taskLines = [],
  constraintLines = [],
  prohibitionLines = [],
  contextLines = [],
  outputLines = []
}) => {
  const normalizedTemplate = normalizePromptTemplate(template);
  const sections = [
    '角色设定：',
    normalizedTemplate.role || roleFallback,
    '',
    '任务描述：',
    ...mergePromptLines(normalizedTemplate.task, taskLines),
    '',
    '格式与风格约束：',
    ...mergePromptLines(normalizedTemplate.constraints, constraintLines),
    '',
    '禁止项：',
    ...mergePromptLines(normalizedTemplate.prohibitions, prohibitionLines),
    '',
    '上下文：',
    ...mergePromptLines(contextLines),
    '',
    '输出要求：',
    ...mergePromptLines(outputLines)
  ];

  return sections.join('\n').replace(/\n{3,}/g, '\n\n').trim();
};

const stripLinePrefix = (value = '') => String(value || '').replace(/^\s*(?:[-*]|\d+[.)])\s*/, '').trim();

const normalizeListItems = (items) => {
  if (!Array.isArray(items)) return [];
  return items.map((item) => normalizeText(item)).filter(Boolean).slice(0, 8);
};

const normalizeOutlineBlock = (block = {}, index = 0) => {
  let type = String(block.type || 'text').trim().toLowerCase();
  if (type === 'heading_1' || type === 'heading1') type = 'heading';
  if (type === 'bulleted_list' || type === 'numbered_list') type = 'list';
  if (!SUPPORTED_OUTLINE_TYPES.has(type)) type = 'text';

  const rawContent = block.content && typeof block.content === 'object' ? block.content : {};

  switch (type) {
    case 'heading':
      return {
        type,
        content: {
          text: normalizeText(rawContent.text || block.text || ''),
          level: Math.min(Math.max(Number(rawContent.level || block.level || 2), 1), 3)
        },
        order: index + 1
      };
    case 'todo':
      return {
        type,
        content: {
          text: normalizeText(rawContent.text || block.text || ''),
          done: false
        },
        order: index + 1
      };
    case 'list': {
      const items = normalizeListItems(rawContent.items || block.items);
      return {
        type,
        content: {
          listType: rawContent.listType === 'ordered' ? 'ordered' : 'unordered',
          items: items.length ? items : ['列出一个可执行项']
        },
        order: index + 1
      };
    }
    case 'table': {
      const headers = Array.isArray(rawContent.headers) && rawContent.headers.length
        ? rawContent.headers.map((item) => normalizeText(item)).filter(Boolean)
        : ['任务', '说明'];
      const rows = Array.isArray(rawContent.rows) && rawContent.rows.length
        ? rawContent.rows.slice(0, 8).map((row) => {
            const cells = Array.isArray(row) ? row : [];
            return Array.from({ length: headers.length }, (_, cellIndex) => normalizeText(cells[cellIndex] || ''));
          })
        : [['', '']];
      return { type, content: { headers, rows }, order: index + 1 };
    }
    case 'callout':
      return {
        type,
        content: {
          text: normalizeText(rawContent.text || block.text || ''),
          variant: ['info', 'success', 'warning', 'danger'].includes(rawContent.variant) ? rawContent.variant : 'info'
        },
        order: index + 1
      };
    case 'quote':
      return { type, content: { text: normalizeText(rawContent.text || block.text || '') }, order: index + 1 };
    case 'code':
      return {
        type,
        content: {
          lang: normalizeText(rawContent.lang || 'markdown') || 'markdown',
          code: normalizeText(rawContent.code || block.code || '')
        },
        order: index + 1
      };
    case 'text':
    default:
      return { type: 'text', content: { text: normalizeText(rawContent.text || block.text || '') }, order: index + 1 };
  }
};

const callProviderText = async ({
  userId,
  providerId,
  systemPrompt,
  userPrompt,
  maxTokens = 2000,
  temperature = 0.2,
  timeoutMs
}) => {
  if (!userId) {
    const error = new Error('缺少用户上下文，无法读取当前 Mentor-X 模型引擎配置。');
    error.statusCode = 401;
    throw error;
  }

  const result = await requestChatCompletion({
    userId,
    providerId,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ],
    maxTokens,
    temperature,
    timeoutMs
  });

  return {
    content: normalizeText(result.content),
    model: result.provider?.model || null,
    provider: result.provider || null
  };
};

const getProviderSource = (provider) => provider?.provider || 'ai_provider';

const polishPlanBlock = async (payload = {}) => {
  const text = normalizeText(payload.text);
  if (!text) {
    const error = new Error('需要提供要润色的文本。');
    error.statusCode = 400;
    throw error;
  }

  const template = normalizePromptTemplate(payload.promptTemplate);

  try {
    const { content, model, provider } = await callProviderText({
      userId: payload.userId,
      providerId: payload.providerId,
      systemPrompt: '你是一位严谨的中文计划编辑助手。只输出可直接粘贴回编辑器的正文，不要输出解释。',
      userPrompt: buildStructuredPrompt({
        template,
        roleFallback: '你是一位擅长把计划内容改写得更清晰、可执行、适合 Notion 风格编辑器的中文编辑助手。',
        taskLines: [
          `内容类型：${payload.blockType || 'text'}`,
          '目标受众：计划执行者、协作者或查看者。',
          `核心信息：${normalizeText(payload.instruction) || '保持原意，同时提升清晰度、可执行性和结构感。'}`,
          '当前文本：',
          text
        ],
        constraintLines: [
          '输出简体中文。',
          '只输出改写后的正文，不要加标题、前缀或解释。',
          '保持原文事实，不要擅自扩展不存在的信息。',
          '结果要更短、更清晰、更适合直接放入计划页。',
          '如果是改写任务，必须有可感知的表达优化，不能只做同义词替换。'
        ],
        prohibitionLines: [
          '不要输出与任务无关的内容。',
          '不要写“以下是改写结果”之类的说明。',
          '不要改变原文事实。',
          '不要写得空泛或广告腔。',
          '不要只做表面润色而不改善表达质量。'
        ],
        contextLines: [`计划上下文：${buildPlanContextSummary(payload)}`],
        outputLines: ['只输出正文。', '不要 Markdown 包装。', '不要列表式解释。']
      }),
      maxTokens: 2200,
      temperature: 0.2,
      timeoutMs: 32000
    });

    return {
      text: content,
      source: getProviderSource(provider),
      status: 'ready',
      model,
      provider
    };
  } catch (error) {
    Logger.warn('Plan AI polish failed', {
      providerId: payload.providerId || 'default',
      error: error.message,
      statusCode: error.statusCode,
      upstreamMessage: error.upstreamMessage
    });
    throw error;
  }
};

const generatePlanQuestions = async (payload = {}) => {
  const template = normalizePromptTemplate(payload.promptTemplate);

  try {
    const { content, model, provider } = await callProviderText({
      userId: payload.userId,
      providerId: payload.providerId,
      systemPrompt: '你是一位严谨的计划澄清助手。只输出可直接用于计划页的简体中文文本。',
      userPrompt: buildStructuredPrompt({
        template,
        roleFallback: '你是一位擅长发现计划缺口、风险与下一步行动的中文计划教练。',
        taskLines: [
          '内容类型：澄清问题。',
          '目标受众：计划执行者、协作者或管理者。',
          '核心信息：根据当前计划内容，找出最值得补齐的关键信息缺口。',
          `计划上下文：${buildPlanContextSummary(payload)}`
        ],
        constraintLines: [
          '输出简体中文。',
          '第一行必须以 SUMMARY: 开头，后面跟一句简短总结。',
          '随后输出 3 到 5 个问题，每行一个，且每行都以 QUESTION: 开头。',
          '问题要聚焦目标、范围、截止时间、成功标准、风险和下一步行动。',
          '尽量具体，不要泛泛而谈。'
        ],
        prohibitionLines: [
          '不要输出与计划无关的问题。',
          '不要输出解释性段落。',
          '不要只问空泛问题。',
          '不要重复同一个维度。',
          '不要输出 SUMMARY / QUESTION 之外的格式。'
        ],
        outputLines: ['严格遵守 SUMMARY / QUESTION 的行格式。', '不要输出多余标题。']
      }),
      maxTokens: 2200,
      temperature: 0.2,
      timeoutMs: 32000
    });

    const lines = content.split('\n').map((line) => line.trim()).filter(Boolean);
    const summaryLine = lines.find((line) => /^summary\s*:/i.test(line));
    const questionLines = lines
      .filter((line) => /^question\s*:/i.test(line))
      .map((line) => stripLinePrefix(line.replace(/^question\s*:/i, '')))
      .filter(Boolean);
    const questions = normalizeListItems(questionLines).slice(0, 5);
    const summary = normalizeText(summaryLine?.replace(/^summary\s*:/i, ''));
    if (!summary || !questions.length) {
      const error = new Error('AI 返回内容格式不符合要求：缺少 SUMMARY 或 QUESTION。');
      error.statusCode = 502;
      error.code = 'AI_INVALID_RESPONSE';
      error.provider = provider;
      throw error;
    }

    return {
      summary,
      questions,
      source: getProviderSource(provider),
      status: 'ready',
      model,
      provider
    };
  } catch (error) {
    Logger.warn('Plan AI questions failed', {
      providerId: payload.providerId || 'default',
      error: error.message,
      statusCode: error.statusCode,
      upstreamMessage: error.upstreamMessage
    });
    throw error;
  }
};

const generatePlanOutline = async (payload = {}) => {
  const template = normalizePromptTemplate(payload.promptTemplate);

  try {
    const { content, model, provider } = await callProviderText({
      userId: payload.userId,
      providerId: payload.providerId,
      systemPrompt: '你是一位擅长生成结构化计划大纲的中文编辑助手。只输出可直接插入块编辑器的文本。',
      userPrompt: buildStructuredPrompt({
        template,
        roleFallback: '你是一位擅长把模糊需求整理成可执行计划大纲的中文结构化编辑助手。',
        taskLines: [
          '内容类型：计划大纲。',
          '目标受众：计划执行者、协作者或查看者。',
          `核心信息：${normalizeText(payload.prompt || '根据当前计划内容生成一个适合直接插入编辑器的大纲。')}`,
          `计划上下文：${buildPlanContextSummary(payload)}`
        ],
        constraintLines: [
          '输出简体中文。',
          '第一行必须是 TITLE: <标题建议>。',
          '第二行必须是 SUMMARY: <一句简短摘要>。',
          '之后每一行只能使用以下格式之一：HEADING1、HEADING2、TEXT、TODO、CALLOUT。',
          '内容要简洁、具体、可执行。',
          '适合直接插入块编辑器，不要额外包装。'
        ],
        prohibitionLines: [
          '不要输出与计划无关的解释。',
          '不要输出空泛口号。',
          '不要把多个块合并成一段。',
          '不要缺失标题或摘要行。',
          '不要偏离当前计划主题。'
        ],
        outputLines: ['严格遵守行级格式。', '不要添加 Markdown 标题符号。', '不要添加列表说明。']
      }),
      maxTokens: 2600,
      temperature: 0.25,
      timeoutMs: 50000
    });

    const lines = content.split('\n').map((line) => line.trim()).filter(Boolean);
    const titleLine = lines.find((line) => /^title\s*:/i.test(line));
    const summaryLine = lines.find((line) => /^summary\s*:/i.test(line));

    const blocks = lines.reduce((result, line) => {
      const heading1 = line.match(/^heading1\s*:\s*(.+)$/i);
      if (heading1) {
        result.push(normalizeOutlineBlock({ type: 'heading', content: { text: heading1[1], level: 1 } }, result.length));
        return result;
      }

      const heading2 = line.match(/^heading2\s*:\s*(.+)$/i);
      if (heading2) {
        result.push(normalizeOutlineBlock({ type: 'heading', content: { text: heading2[1], level: 2 } }, result.length));
        return result;
      }

      const textLine = line.match(/^text\s*:\s*(.+)$/i);
      if (textLine) {
        result.push(normalizeOutlineBlock({ type: 'text', content: { text: textLine[1] } }, result.length));
        return result;
      }

      const todoLine = line.match(/^todo\s*:\s*(.+)$/i);
      if (todoLine) {
        result.push(normalizeOutlineBlock({ type: 'todo', content: { text: todoLine[1] } }, result.length));
        return result;
      }

      const calloutLine = line.match(/^callout\s*:\s*(.+)$/i);
      if (calloutLine) {
        result.push(normalizeOutlineBlock({ type: 'callout', content: { text: calloutLine[1], variant: 'info' } }, result.length));
      }

      return result;
    }, []);
    if (!blocks.length) {
      const error = new Error('AI 返回内容格式不符合要求：没有可插入的大纲块。');
      error.statusCode = 502;
      error.code = 'AI_INVALID_RESPONSE';
      error.provider = provider;
      throw error;
    }

    return {
      titleSuggestion: normalizeText(titleLine?.replace(/^title\s*:/i, '')),
      summary: normalizeText(summaryLine?.replace(/^summary\s*:/i, '')),
      blocks,
      source: getProviderSource(provider),
      status: 'ready',
      model,
      provider
    };
  } catch (error) {
    Logger.warn('Plan AI outline failed', {
      providerId: payload.providerId || 'default',
      error: error.message,
      statusCode: error.statusCode,
      upstreamMessage: error.upstreamMessage
    });
    throw error;
  }
};

module.exports = {
  polishPlanBlock,
  generatePlanQuestions,
  generatePlanOutline
};
