'use strict';

// AI 计划大纲 → 计划块 的共享规范化工具。
// 聊天动作 fill_plan_outline、对话历史回放、纯文本大纲兜底解析共用同一套规则，
// 保证 AI 无论返回结构化 blocks 还是 Markdown 文本，都能一键填充落库。

const OUTLINE_BLOCK_TYPES = new Set(['heading', 'text', 'todo', 'callout', 'list', 'quote']);
const MAX_OUTLINE_BLOCKS = 40;
const MAX_BLOCK_TEXT = 500;

const trimText = (value, max = MAX_BLOCK_TEXT) => String(value || '')
  .replace(/\u0000/g, '')
  .replace(/\*\*(.+?)\*\*/g, '$1')
  .replace(/`([^`]+)`/g, '$1')
  .trim()
  .slice(0, max);

const normalizeBlockType = (value) => {
  let type = String(value || 'text').trim().toLowerCase();
  if (['heading1', 'heading_1', 'heading2', 'heading_2', 'heading3', 'heading_3', 'title'].includes(type)) type = 'heading';
  if (['bulleted_list', 'numbered_list', 'bullet', 'checklist'].includes(type)) type = 'list';
  if (['task', 'checkbox', 'action'].includes(type)) type = 'todo';
  return OUTLINE_BLOCK_TYPES.has(type) ? type : 'text';
};

const blockTextOf = (block = {}) => {
  const content = block.content && typeof block.content === 'object' ? block.content : {};
  return trimText(
    block.text || block.title || block.summary || content.text || content.title || content.value || ''
  );
};

const normalizeOutlineBlock = (block) => {
  if (!block || typeof block !== 'object') {
    const text = trimText(block);
    return text ? { type: 'text', text } : null;
  }
  const type = normalizeBlockType(block.type);
  const content = block.content && typeof block.content === 'object' ? block.content : {};

  if (type === 'list') {
    const rawItems = Array.isArray(block.items) ? block.items : (Array.isArray(content.items) ? content.items : []);
    const items = rawItems
      .map((item) => trimText(typeof item === 'object' ? (item?.text || item?.title) : item, 200))
      .filter(Boolean)
      .slice(0, 12);
    if (items.length) return { type, items };
    const text = blockTextOf(block);
    return text ? { type: 'todo', text } : null;
  }

  const text = blockTextOf(block);
  if (!text) return null;
  if (type === 'heading') {
    const level = Math.min(Math.max(Number(block.level || content.level || 2) || 2, 1), 3);
    return { type, text, level };
  }
  return { type, text };
};

// 接受 AI 的多种大纲形状：blocks 数组 / sections[{title,items}] / outline 同义字段
const normalizeOutlineBlocks = (input) => {
  let source = [];
  if (Array.isArray(input)) source = input;
  else if (input && typeof input === 'object') {
    source = input.blocks || input.outline || input.sections || input.items || [];
  }
  if (!Array.isArray(source)) return [];

  const blocks = [];
  for (const item of source) {
    if (blocks.length >= MAX_OUTLINE_BLOCKS) break;
    // sections 形状：{ title/heading, items/steps/todos: [...] }
    const sectionItems = item && typeof item === 'object'
      ? (item.items || item.steps || item.todos || item.tasks)
      : null;
    if (Array.isArray(sectionItems) && sectionItems.length && !item.type) {
      const heading = normalizeOutlineBlock({ type: 'heading', text: item.title || item.heading || item.name, level: 2 });
      if (heading) blocks.push(heading);
      for (const sub of sectionItems) {
        if (blocks.length >= MAX_OUTLINE_BLOCKS) break;
        const normalized = normalizeOutlineBlock(
          typeof sub === 'object' ? { type: 'todo', ...sub } : { type: 'todo', text: sub }
        );
        if (normalized) blocks.push(normalized);
      }
      const note = trimText(item.note || item.description || item.summary);
      if (note && blocks.length < MAX_OUTLINE_BLOCKS) blocks.push({ type: 'text', text: note });
      continue;
    }
    const normalized = normalizeOutlineBlock(item);
    if (normalized) blocks.push(normalized);
  }
  return blocks.slice(0, MAX_OUTLINE_BLOCKS);
};

// 纯文本 / Markdown 大纲兜底解析：模型没按 JSON 返回时也能生成可填充块
const parseOutlineText = (rawText) => {
  const lines = String(rawText || '')
    .split('\n')
    .map((line) => line.replace(/\r/g, '').trimEnd())
    .filter((line) => line.trim());
  const blocks = [];

  for (const rawLine of lines) {
    if (blocks.length >= MAX_OUTLINE_BLOCKS) break;
    const line = rawLine.trim();
    if (/^```/.test(line) || /^-{3,}$/.test(line)) continue;

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      blocks.push({ type: 'heading', text: trimText(heading[2], 200), level: heading[1].length });
      continue;
    }
    // 「第一阶段：」「第1周：」「阶段一、」等中文阶段标题
    const stage = line.match(/^((?:第[一二三四五六七八九十\d]+(?:阶段|周|天|步|部分))|(?:阶段[一二三四五六七八九十\d]+))\s*[：:、.．]?\s*(.*)$/);
    if (stage && line.length <= 60) {
      blocks.push({ type: 'heading', text: trimText(line.replace(/[：:]$/, ''), 200), level: 2 });
      continue;
    }
    const todo = line.match(/^(?:[-*•]\s*)?\[[ xX]\]\s*(.+)$/);
    if (todo) {
      blocks.push({ type: 'todo', text: trimText(todo[1]) });
      continue;
    }
    const bullet = line.match(/^[-*•]\s+(.+)$/);
    if (bullet) {
      blocks.push({ type: 'todo', text: trimText(bullet[1]) });
      continue;
    }
    const numbered = line.match(/^\d+[.)、]\s*(.+)$/);
    if (numbered) {
      // 编号行短且像小节标题 → heading；否则当待办
      const text = trimText(numbered[1]);
      if (text.length <= 24 && /[：:]$/.test(text)) {
        blocks.push({ type: 'heading', text: text.replace(/[：:]$/, ''), level: 2 });
      } else {
        blocks.push({ type: 'todo', text });
      }
      continue;
    }
    const labeled = line.match(/^(HEADING1|HEADING2|TEXT|TODO|CALLOUT)\s*:\s*(.+)$/i);
    if (labeled) {
      const kind = labeled[1].toUpperCase();
      if (kind.startsWith('HEADING')) blocks.push({ type: 'heading', text: trimText(labeled[2], 200), level: kind === 'HEADING1' ? 1 : 2 });
      else if (kind === 'TODO') blocks.push({ type: 'todo', text: trimText(labeled[2]) });
      else if (kind === 'CALLOUT') blocks.push({ type: 'callout', text: trimText(labeled[2]) });
      else blocks.push({ type: 'text', text: trimText(labeled[2]) });
      continue;
    }
    blocks.push({ type: 'text', text: trimText(line) });
  }
  return blocks.filter((block) => block.text || block.items?.length);
};

// 回复文本是否像一份可填充的大纲（至少 3 个结构行，避免把普通聊天误判成大纲）
const looksLikeOutline = (rawText) => {
  const lines = String(rawText || '').split('\n').map((line) => line.trim()).filter(Boolean);
  const structured = lines.filter((line) => (
    /^#{1,3}\s+/.test(line)
    || /^[-*•]\s+/.test(line)
    || /^\d+[.)、]\s*/.test(line)
    || /^第[一二三四五六七八九十\d]+(阶段|周|天|步)/.test(line)
  )).length;
  return structured >= 3;
};

const PLAN_OUTLINE_INTENT = /(制定|生成|做|写|给我|帮我).{0,12}(计划|大纲|方案)|计划大纲|减脂计划|健身计划|学习计划|复习计划|训练计划|饮食计划|行动计划|填充|填入|填到|填进|写入计划|放到计划里|大纲/;

// 用户确认填充意图：「确认直接填入新计划吧」「直接填进去」「就这样执行」等。
// 这类话不是新生成请求，而是对上一轮大纲的确认，必须直接落库，不能再回文本。
const CONFIRM_FILL_INTENT = /(确认|直接|就这样|好的?|行|可以|没问题|ok|OK).{0,12}(填|写入|落库|执行|填充|插入|加到|加进|追加|放到|放进)|填入|填进去|直接填|确认填充|确认执行|插入(到|进)?(当前)?计划|加到(当前)?计划|追加到(当前)?计划|放到(当前)?计划/;
const isConfirmFillIntent = (message) => CONFIRM_FILL_INTENT.test(String(message || '').trim());

const isPlanOutlineIntent = (message) => PLAN_OUTLINE_INTENT.test(String(message || ''));

const deriveOutlineTitle = (message, blocks = []) => {
  const firstHeading = blocks.find((block) => block.type === 'heading' && block.text);
  if (firstHeading) return trimText(firstHeading.text, 60);
  const text = String(message || '');
  const named = text.match(/([\u4e00-\u9fa5A-Za-z0-9]{2,16}(?:计划|方案|大纲))/);
  if (named) return named[1];
  return 'AI 生成计划';
};

// 规范化块 → 编辑器落库 content 形状（与 PlanEditor migrateBlockContent / planAi 对齐）
const toEditorContent = (block) => {
  switch (block.type) {
    case 'heading':
      return { text: block.text, level: block.level || 2 };
    case 'todo':
      return { text: block.text, done: false };
    case 'callout':
      return { text: block.text, variant: 'info' };
    case 'list':
      return { listType: 'unordered', items: [...(block.items || [])] };
    case 'quote':
      return { text: block.text };
    default:
      return { text: block.text };
  }
};

module.exports = {
  MAX_OUTLINE_BLOCKS,
  normalizeOutlineBlocks,
  parseOutlineText,
  looksLikeOutline,
  isPlanOutlineIntent,
  isConfirmFillIntent,
  deriveOutlineTitle,
  toEditorContent,
  trimText
};
