// 语音智能整理（v1.9.0，豆包输入法式）：说一堆，精简成文。
// 分级：自托管小模型润色（VOICE_POLISH_LLM_URL 配置时，默认档）→ 规则精简兜底
// → 用户自选 BYOK AI 润色 → 原文。小模型只做语音润色，不做对话/计划。
// 规则层只做确定性整理：去语气词/口头禅/重复、标点规范、长文分段、
// 常见同音错字纠正；保留原意，不增删事实。AI 润色失败自动回退规则结果。
const { requestChatCompletion } = require('./workspaceAiProviders');

// 语气词与口头禅：转写常无标点连写，按词本身删（避开实词搭配）
const FILLER_PATTERNS = [
  /(嗯+|呃+|额+|唉+|哎呀|哎哟)/g,
  /^啊+/g,
  /(就是说|然后呢|所以说|你知道吧|怎么说呢|对不对|对吧|是吧|好不好|我跟你说|让我想一想|让我想想|我想一想|等一下啊)/g,
  /(^|[，。！？、；：\s])(那个|这个|就是|反正|其实吧)(?=[，。！？、；：\s我你他她它这那就啊嗯])/g,
  /(^|[，。！？、；：\s])(啊+|哦+|噢+|哈+|嘛|啦|呀|哇)(?=[，。！？、；：\s]|$)/g,
  /([\u4e00-\u9fa5])啊(?=[，。！？、；：]|$)/g,
  /然后(?=[呢就我你他她记想去来把给跟和复背跑学写读做])/g,
  /啊(?=[要去来就得会能想])/g,
  /[呢吧](?=[。！？]|$)/g,
  /(^|[，。！？、；：\s])呢(?=[，。！？、；：\s]|$)/g
];

// 常见同音错字纠正；保留原意，不增删事实。AI 润色失败自动回退规则结果。
// 常见同音/形近错字（只收确定性高的）
const HOMOPHONE_FIXES = [
  [/帐号/g, '账号'], [/登陆(?=账号|系统|网站|页面|习知|软件|APP|App|app)/g, '登录'],
  [/以经/g, '已经'], [/因该/g, '应该'], [/在见/g, '再见'], [/做为/g, '作为'],
  [/必需品/g, '必需品'], [/必须品/g, '必需品'], [/按装/g, '安装'], [/布署/g, '部署'],
  [/部暑/g, '部署'], [/代吗/g, '代码'], [/程续/g, '程序'], [/软体/g, '软件'],
  [/记的/g, '记得'], [/忘机/g, '忘记'], [/开使/g, '开始'], [/结速/g, '结束'],
  [/计画/g, '计划'], [/规化/g, '规划'], [/目地/g, '目的'], [/希忘/g, '希望'],
  [/努利/g, '努力'], [/坚特/g, '坚持'], [/打做/g, '打算'], [/准被/g, '准备'],
  [/复盘一下下/g, '复盘一下'], [/收拾收拾/g, '收拾']
];

function rulePolish(input) {
  let text = String(input || '').trim();
  if (!text) return '';
  // 同音纠错
  for (const [pattern, replacement] of HOMOPHONE_FIXES) {
    text = text.replace(pattern, replacement);
  }
  // 去语气词/口头禅（多轮，删完可能露出新的）
  for (let round = 0; round < 3; round += 1) {
    const before = text;
    for (const pattern of FILLER_PATTERNS) {
      text = text.replace(pattern, (m, g1) => (pattern.source.startsWith('(^|') ? g1 : pattern.source.startsWith('([') ? g1 : ''));
    }
    if (text === before) break;
  }
  // 重复词组：连续重复的 2-6 字词组只留一次（我我我、然后然后、计划计划）
  text = text.replace(/([\u4e00-\u9fa5]{2,6})\1+/g, '$1');
  text = text.replace(/([\u4e00-\u9fa5])\1{2,}/g, '$1');
  // 结巴式单字重复：我我觉得 → 我觉得（保留合理叠词：看看、想想、试试等动词叠用）
  text = text.replace(/(^|[，。！？、；：\s])([\u4e00-\u9fa5])\2(?=[\u4e00-\u9fa5])/g,
    (m, prefix, ch) => ('看想试听走跑坐站读写作学练玩聊逛等找问说'.includes(ch) ? m : prefix + ch));
  // 标点规范：连续标点合并、句首残留标点清理、空格清理
  text = text
    .replace(/[，。！？、；：]{2,}/g, (m) => (m.includes('？') ? '？' : m.includes('！') ? '！' : '。'))
    .replace(/^[，。！？、；：\s]+/, '')
    .replace(/\s+([，。！？、；：])/g, '$1')
    .replace(/([，。！？、；：])\s+/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  // 长文分段：超过约 120 字且有多个句号时，按句意分段（每段约 2-3 句）
  if (text.length > 120 && !text.includes('\n')) {
    const sentences = text.split(/(?<=[。！？])/).filter(Boolean);
    if (sentences.length >= 4) {
      const paragraphs = [];
      for (let i = 0; i < sentences.length; i += 3) {
        paragraphs.push(sentences.slice(i, i + 3).join(''));
      }
      text = paragraphs.join('\n');
    }
  }
  // 句末补标点
  if (text && !/[。！？…」』）)]$/.test(text)) text += '。';
  return text;
}

const AI_POLISH_PROMPT = `你是语音输入整理助手。把用户口述转写整理成精简成文，像智能输入法一样：
1. 去掉语气词、口头禅、重复和自我修正的废话；
2. 精简冗余表达，但保留全部事实、数字、时间和原意，不添加原文没有的信息；
3. 纠正同音错字，补齐标点，长内容合理分段，条目化内容可用序号；
4. 只输出整理后的文字，不要解释、不要引号包裹。`;

// 润色结果缓存：相同口述重复出现（私聊转文字、重试）直接命中，省一次小模型推理
const polishCache = new Map();
const POLISH_CACHE_MAX = 200;
function cacheGet(key) {
  const hit = polishCache.get(key);
  if (hit) { polishCache.delete(key); polishCache.set(key, hit); }
  return hit;
}
function cacheSet(key, value) {
  polishCache.set(key, value);
  if (polishCache.size > POLISH_CACHE_MAX) polishCache.delete(polishCache.keys().next().value);
}

// 自托管小模型润色（llama.cpp OpenAI 兼容接口，内网容器 hl-voice-llm）
async function selfHostedPolish(text) {
  const base = String(process.env.VOICE_POLISH_LLM_URL || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('自托管润色未配置');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.VOICE_POLISH_LLM_MODEL || 'qwen3.5-2b',
        messages: [
          { role: 'system', content: AI_POLISH_PROMPT },
          { role: 'user', content: text }
        ],
        temperature: 0,
        // Qwen3.5 思考模式默认开：润色短任务开思考会耗尽 token 空返回（实测 63s），必须关
        enable_thinking: false,
        chat_template_kwargs: { enable_thinking: false },
        // 系统提示词走 llama.cpp prompt cache，重复请求免重算 prefill
        cache_prompt: true,
        // 输出只会比原文短：上限收紧，防模型啰嗦拖时长
        max_tokens: Math.min(900, Math.max(120, Math.ceil(text.length * 1.3) + 40))
      }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`自托管润色上游 ${response.status}`);
    const data = await response.json();
    const polished = String(data?.choices?.[0]?.message?.content || '')
      .replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    if (!polished) throw new Error('自托管润色无返回');
    return polished;
  } finally {
    clearTimeout(timer);
  }
}


// 预热：转写进行时并行把系统提示词喂进 llama.cpp prompt cache，
// 润色正式请求免算 prefill（与转写并行，不增加总时长）
let lastWarmAt = 0;
function warmupPolish() {
  const base = String(process.env.VOICE_POLISH_LLM_URL || '').trim().replace(/\/+$/, '');
  if (!base || Date.now() - lastWarmAt < 60000) return;
  lastWarmAt = Date.now();
  fetch(`${base}/chat/completions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.VOICE_POLISH_LLM_MODEL || 'qwen3.5-2b',
      messages: [{ role: 'system', content: AI_POLISH_PROMPT }, { role: 'user', content: '好' }],
      temperature: 0, max_tokens: 1, cache_prompt: true,
      enable_thinking: false, chat_template_kwargs: { enable_thinking: false }
    })
  }).catch(() => {});
}

async function aiPolish(userId, text) {
  const result = await requestChatCompletion({
    userId,
    messages: [
      { role: 'system', content: AI_POLISH_PROMPT },
      { role: 'user', content: text }
    ],
    temperature: 0.2,
    maxTokens: Math.min(2000, Math.max(300, text.length * 2)),
    timeoutMs: 30000
  });
  const polished = String(result?.content || '').trim();
  if (!polished) throw new Error('AI 润色无返回');
  return polished;
}

// mode: 'rule'（默认）| 'ai' | 'off'。返回 { text, rawText, polishedText, polishMode }
async function polishTranscript(userId, rawText, mode = 'rule') {
  const raw = String(rawText || '').trim();
  if (!raw || mode === 'off') {
    return { text: raw, rawText: raw, polishedText: raw, polishMode: 'off' };
  }
  const ruled = rulePolish(raw);
  if (mode === 'rule' && process.env.VOICE_POLISH_LLM_URL) {
    const cached = cacheGet(raw);
    if (cached) return { text: cached, rawText: raw, polishedText: cached, polishMode: 'self-llm-cache' };
    try {
      const polished = await selfHostedPolish(raw);
      cacheSet(raw, polished);
      return { text: polished, rawText: raw, polishedText: polished, polishMode: 'self-llm' };
    } catch {
      return { text: ruled, rawText: raw, polishedText: ruled, polishMode: 'rule' };
    }
  }
  if (mode === 'ai') {
    try {
      const polished = await aiPolish(userId, raw);
      return { text: polished, rawText: raw, polishedText: polished, polishMode: 'ai' };
    } catch {
      // AI 润色失败（未配 BYOK/上游故障）回退规则结果，不阻断转写
      return { text: ruled, rawText: raw, polishedText: ruled, polishMode: 'rule' };
    }
  }
  return { text: ruled, rawText: raw, polishedText: ruled, polishMode: 'rule' };
}

module.exports = { rulePolish, polishTranscript, warmupPolish, _internals: { aiPolish } };
