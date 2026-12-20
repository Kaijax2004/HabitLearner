// 语音热词纠错（v1.9.15）：SenseVoice 对英文 AI 专名常音译成中文
// （ChatGPT→查特GPT、Gemini→杰米尼、Kimi→基米），润色小模型也纠不回来。
// 双层纠错：转写后处理先纠一遍（原文上屏即正确），润色提示词带对照表、
// 润色后 postFix 再过一遍。英文专名保留原文大小写。
// 歧义音译（吉米/豆包/千问等本身是正常词）只在 AI 上下文里纠，防误伤。

// 无歧义：英文大小写/拼写规范化（词边界，大小写不敏感）
const ENGLISH_CANONICAL = [
  [/chat\s*gpt/gi, 'ChatGPT'], [/gpt[\s-]?([0-9])/gi, 'GPT-$1'],
  [/open\s*ai/gi, 'OpenAI'], [/(?<![a-z])gemini/gi, 'Gemini'], [/(?<![a-z])kimi/gi, 'Kimi'],
  [/(?<![a-z])claude/gi, 'Claude'], [/deep\s*seek/gi, 'DeepSeek'], [/(?<![a-z])qwen/gi, 'Qwen'],
  [/(?<![a-z])llama/gi, 'Llama'], [/(?<![a-z])mistral/gi, 'Mistral'], [/(?<![a-z])grok/gi, 'Grok'],
  [/(?<![a-z])copilot/gi, 'Copilot'], [/(?<![a-z])cursor/gi, 'Cursor'], [/(?<![a-z])github/gi, 'GitHub'],
  [/(?<![a-z])gitlab/gi, 'GitLab'], [/(?<![a-z])notion/gi, 'Notion'], [/(?<![a-z])obsidian/gi, 'Obsidian'],
  [/(?<![a-z])whisper/gi, 'Whisper'], [/(?<![a-z])sense\s*voice/gi, 'SenseVoice'],
  [/(?<![a-z])midjourney/gi, 'Midjourney'], [/stable\s*diffusion/gi, 'Stable Diffusion'],
  [/(?<![a-z])runway/gi, 'Runway'], [/(?<![a-z])sora/gi, 'Sora'], [/(?<![a-z])perplexity/gi, 'Perplexity'],
  [/(?<![a-z])anthropic/gi, 'Anthropic'], [/(?<![a-z])google/gi, 'Google'], [/microsoft/gi, 'Microsoft'],
  [/(?<![a-z])apple/gi, 'Apple'], [/iphone/gi, 'iPhone'], [/(?<![a-z])android/gi, 'Android'],
  [/(?<![a-z])windows/gi, 'Windows'], [/macos/gi, 'macOS'], [/(?<![a-z])linux/gi, 'Linux'],
  [/(?<![a-z])docker/gi, 'Docker'], [/kubernetes/gi, 'Kubernetes'], [/(?<![a-z])python/gi, 'Python'],
  [/javascript/gi, 'JavaScript'], [/typescript/gi, 'TypeScript'],
  [/vue\.?js/gi, 'Vue.js'], [/(?<![a-z])react/gi, 'React'], [/node\.?js/gi, 'Node.js'],
  [/(?<![a-z])api/gi, 'API'], [/(?<![a-z])ai(?![a-z])/gi, 'AI'], [/(?<![a-z])app(?![a-z])/gi, 'App'],
  [/(?<![a-z])token/gi, 'token'], [/(?<![a-z])prompt/gi, 'prompt'], [/(?<![a-z])agent/gi, 'Agent'],
  [/(?<![a-z])mcp(?![a-z])/gi, 'MCP'], [/(?<![a-z])rag(?![a-z])/gi, 'RAG'], [/(?<![a-z])llm(?![a-z])/gi, 'LLM']
];

// 无歧义中文音译 → 英文专名（这些写法日常几乎不出现）
const PHONETIC_FIXES = [
  [/(查特|柴特|恰特|茶特|查得)\s*(GPT|吉皮提|基皮提|鸡皮提)/gi, 'ChatGPT'],
  [/(杰米尼|吉米尼|盖米尼|杰迷你|季米尼|杰米妮)/g, 'Gemini'],
  [/(克劳德|克洛德|克劳得|可劳德)/g, 'Claude'],
  [/(迪普西克|迪普斯克|地普西克|深度求索(?=模型|大模型|AI|人工智能))/g, 'DeepSeek'],
  [/(欧派|奥派|open\s*爱)/gi, 'OpenAI'],
  [/(格罗克|哥罗克)/g, 'Grok'],
  [/(拉玛|腊马)(?=模型|大模型)/g, 'Llama'],
  [/(米斯特拉尔|密斯特拉)/g, 'Mistral'],
  [/(扣派洛特|科派洛特|copilot)/gi, 'Copilot'],
  [/(克瑟|科瑟|卡瑟)(?=编辑器|写代码|编程|AI)/g, 'Cursor'],
  [/(吉特哈勃|基特哈布|给特哈勃)/g, 'GitHub'],
  [/(诺申|诺迅|脑申)/g, 'Notion'],
  [/(奥布西迪恩|黑曜石笔记)/g, 'Obsidian'],
  [/(惠斯珀|威斯珀|维斯珀)/g, 'Whisper'],
  [/(森斯沃伊斯|声思语音)/g, 'SenseVoice'],
  [/(米德乔尼|米德旅程)/g, 'Midjourney'],
  [/(索拉|梭拉)(?=视频|模型|生成)/g, 'Sora'],
  [/(珀普莱克西蒂| perplexity)/gi, 'Perplexity'],
  [/(安思罗匹克|安特罗匹克)/g, 'Anthropic'],
  [/(通义千问|千问大模型)/g, '通义千问'],
  [/(文心一言|文心大模型)/g, '文心一言'],
  [/(讯飞星火|星火大模型)/g, '讯飞星火'],
  [/(混元大模型|腾讯混元)/g, '腾讯混元'],
  [/(智谱清言|清言大模型)/g, '智谱清言'],
  [/(月之暗面)/g, '月之暗面']
];

// 歧义音译：仅当上下文出现 AI 相关词时纠正
const AI_CONTEXT_RE = /(AI|人工智能|大模型|模型|聊天|对话|问|用|打开|软件|App|APP|app|助手|生成|写|代码|编程|翻译|搜索|智能|语音|转写|润色|GPT|Gemini|Kimi|Claude|DeepSeek|ChatGPT|豆包|千问|文心|星火|混元|清言|元宝|扣子|通义)/;
const AMBIGUOUS_FIXES = [
  [/(基米|奇米|吉米|积米|鸡米)/g, 'Kimi'],
  [/(都包|兜包|斗包)/g, '豆包'],
  [/(千文|前问)/g, '千问'],
  [/(缘宝|圆宝)/g, '元宝'],
  [/(口子|寇子)/g, '扣子']
];

function correctHotwords(input) {
  let text = String(input || '');
  if (!text) return text;
  for (const [pattern, replacement] of PHONETIC_FIXES) text = text.replace(pattern, replacement);
  if (AI_CONTEXT_RE.test(text)) {
    for (const [pattern, replacement] of AMBIGUOUS_FIXES) text = text.replace(pattern, replacement);
  }
  for (const [pattern, replacement] of ENGLISH_CANONICAL) text = text.replace(pattern, replacement);
  // 中英之间补空格（ChatGPT和Gemini → ChatGPT 和 Gemini），标点旁不补
  text = text
    .replace(/([\u4e00-\u9fa5])([A-Za-z])/g, '$1 $2')
    .replace(/([A-Za-z0-9])([\u4e00-\u9fa5])/g, '$1 $2')
    .replace(/\s+([，。！？、；：])/g, '$1')
    .replace(/([，。！？、；：])\s+/g, '$1');
  return text;
}

// 润色提示词对照表：让小模型在润色时也按此纠（双层第二层）
const HOTWORD_HINT_EXTRA = 'AI专名纠正（音译误识按上下文纠回英文原文并保留大小写）：查特GPT/恰特吉皮提→ChatGPT、杰米尼/吉米尼→Gemini、基米/奇米→Kimi（AI语境）、克劳德→Claude、迪普西克→DeepSeek、通义千问、豆包、文心一言、讯飞星火、腾讯混元、智谱清言、月之暗面、OpenAI、Grok、Llama、Copilot、Cursor、GitHub、Notion、Whisper、SenseVoice、Midjourney、Sora、Perplexity、Anthropic。英文词一律保留原文大小写（如 ChatGPT、Gemini、Kimi、API、AI），不要译成中文、不要改小写。';

module.exports = { correctHotwords, HOTWORD_HINT_EXTRA };
