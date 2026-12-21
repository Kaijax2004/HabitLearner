const { Plan, PlanBlock } = require('../models');
const { requestChatCompletion } = require('../utils/workspaceAiProviders');

const INTENTS = new Set(['continue', 'rewrite', 'summarize', 'todo', 'outline', 'questions', 'custom']);

const normalizeText = (value = '', limit = 12000) => String(value || '')
  .replace(/\r/g, '')
  .replace(/\u0000/g, '')
  .trim()
  .slice(0, limit);

const buildIntentInstruction = (intent) => ({
  continue: '基于当前内容继续写下去，保持原有语气和结构，不重复已有内容。',
  rewrite: '在不改变事实和原意的前提下改写当前内容，让表达更清晰、自然、简洁。',
  summarize: '提炼当前内容的核心信息，输出可以直接放回文档的简洁总结。',
  todo: '把当前内容拆成清晰、可执行的待办事项，每行一项。',
  outline: '把当前内容整理成适合计划编辑器的标题、正文和待办层级。',
  questions: '找出当前内容中最值得补充的目标、范围、风险、完成标准和下一步问题。',
  custom: '按照用户的具体要求处理当前内容。'
}[intent] || '按照用户的具体要求处理当前内容。');

const sanitizeContext = (context = {}) => ({
  scope: ['selection', 'block', 'plan'].includes(context.scope) ? context.scope : 'block',
  planId: context.planId ? Number(context.planId) : null,
  blockId: context.blockId ? Number(context.blockId) : null,
  blockType: normalizeText(context.blockType || 'text', 50),
  selectedText: normalizeText(context.selectedText || '', 8000),
  blockText: normalizeText(context.blockText || '', 10000),
  planTitle: normalizeText(context.planTitle || '', 255),
  blocks: Array.isArray(context.blocks)
    ? context.blocks.slice(0, 40).map((block) => ({
        type: normalizeText(block?.type || 'text', 50),
        summary: normalizeText(block?.summary || block?.text || block?.content?.text || '', 500)
      }))
    : []
});

const buildContextPrompt = (context) => JSON.stringify({
  scope: context.scope,
  planTitle: context.planTitle,
  blockType: context.blockType,
  selectedText: context.selectedText,
  blockText: context.blockText,
  blocks: context.blocks
});

const parseJsonValue = (content = '') => {
  const source = String(content || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(source);
  } catch (_error) {
    return null;
  }
};

const normalizeBlock = (block, index, fallbackType = 'text') => {
  const type = ['heading', 'text', 'todo', 'callout', 'quote'].includes(block?.type)
    ? block.type
    : fallbackType;
  const content = block?.content && typeof block.content === 'object' ? block.content : {};

  if (type === 'heading') {
    return {
      type,
      content: {
        text: normalizeText(content.text || block.text || '', 1000),
        level: Math.min(3, Math.max(1, Number(content.level || block.level || 2)))
      }
    };
  }

  if (type === 'todo') {
    return {
      type,
      content: {
        text: normalizeText(content.text || block.text || '', 1000),
        done: false
      }
    };
  }

  return {
    type,
    content: {
      ...content,
      text: normalizeText(content.text || block.text || '', 2000)
    }
  };
};

const normalizeBlocksResult = (content, intent) => {
  const parsed = parseJsonValue(content);
  const rawBlocks = Array.isArray(parsed?.blocks)
    ? parsed.blocks
    : Array.isArray(parsed)
      ? parsed
      : [];

  if (rawBlocks.length) {
    return rawBlocks.slice(0, 40).map((block, index) => normalizeBlock(block, index, intent === 'todo' ? 'todo' : 'text'));
  }

  return String(content || '')
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*]|\d+[.)]|#+)\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 40)
    .map((line, index) => normalizeBlock({
      type: intent === 'todo' ? 'todo' : (/^#+/.test(String(content).split('\n')[index] || '') ? 'heading' : 'text'),
      text: line,
      level: 2
    }, index, intent === 'todo' ? 'todo' : 'text'));
};

const respondError = (res, error) => {
  const status = error?.statusCode || error?.status || 500;
  const detailMessage = error?.upstreamMessage || error?.message || '模型引擎服务暂时不可用，请稍后重试。';
  return res.status(status).json({
    success: false,
    error: detailMessage,
    code: error?.code || status,
    ...(error?.message && error.message !== detailMessage ? { message: error.message } : {}),
    ...(error?.provider || error?.requestDebug || error?.upstreamMessage ? {
    data: {
      provider: error.provider || null,
      request: error.requestDebug || null,
      upstreamMessage: error.upstreamMessage || null,
      statusCode: status
    }
    } : {})
  });
};

const validateContextOwnership = async (userId, context) => {
  if (context.planId) {
    const plan = await Plan.findOne({ where: { id: context.planId, user_id: userId } });
    if (!plan) {
      const error = new Error('计划不存在或无权访问。');
      error.statusCode = 404;
      error.code = 'PLAN_NOT_FOUND';
      throw error;
    }
  }

  if (context.blockId) {
    const where = { id: context.blockId };
    if (context.planId) where.plan_id = context.planId;
    const block = await PlanBlock.findOne({ where });
    if (!block) {
      const error = new Error('计划块不存在或无权访问。');
      error.statusCode = 404;
      error.code = 'PLAN_BLOCK_NOT_FOUND';
      throw error;
    }

    if (!context.planId) {
      const ownerPlan = await Plan.findOne({
        where: { id: block.plan_id, user_id: userId },
        attributes: ['id']
      });
      if (!ownerPlan) {
        const error = new Error('计划块不存在或无权访问。');
        error.statusCode = 404;
        error.code = 'PLAN_BLOCK_NOT_FOUND';
        throw error;
      }
    }
  }
};

const run = async (req, res) => {
  try {
    const context = sanitizeContext(req.body.context);
    await validateContextOwnership(req.userId, context);

    const intent = INTENTS.has(req.body.intent) ? req.body.intent : 'custom';
    const prompt = normalizeText(req.body.prompt || '', 4000);
    const outputMode = req.body.outputMode === 'blocks' || ['todo', 'outline'].includes(intent) ? 'blocks' : 'text';

    if (!prompt && !context.selectedText && !context.blockText) {
      return res.status(400).json({ success: false, error: '请输入任务或提供可处理的内容。', code: 400 });
    }

    const systemPrompt = [
      '你是一个嵌入个人工作台的上下文编辑助手。',
      '只处理用户提供的内容和要求，不伪造事实，不声称执行了未执行的操作。',
      outputMode === 'blocks'
        ? '\n输出要求：只返回 JSON，格式为 {"blocks":[{"type":"heading|text|todo|callout|quote","content":{...}}]}。不要返回 Markdown 代码围栏。'
        : '\n输出要求：只返回可直接预览和写回编辑器的正文，不要解释你做了什么。'
    ].filter(Boolean).join('\n');

    const userPrompt = [
      `处理意图：${buildIntentInstruction(intent)}`,
      prompt ? `用户补充要求：${prompt}` : '',
      `上下文：${buildContextPrompt(context)}`
    ].filter(Boolean).join('\n\n');

    const result = await requestChatCompletion({
      userId: req.userId,
      providerId: req.body.providerId || req.body.provider_id || null,
      model: String(req.body.model || req.body.selectedModel || '').trim() || null,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      // 结构化专用预算：排版 blocks 3200 / 改写 2600 / 总结 1200（场景表）
      scene: outputMode === 'blocks' ? 'format_blocks' : intent === 'rewrite' ? 'rewrite' : intent === 'summarize' ? 'summarize' : 'structured'
    });

    const data = {
      kind: outputMode,
      text: outputMode === 'text' ? result.content : '',
      blocks: outputMode === 'blocks' ? normalizeBlocksResult(result.content, intent) : [],
      source: 'provider',
      model: result.model || result.provider?.model || null,
      routing: result.routing || null,
      provider: result.provider || null
    };

    return res.json({
      success: true,
      data,
      message: 'AI 结果已生成'
    });
  } catch (error) {
    return respondError(res, error);
  }
};

module.exports = { run };
