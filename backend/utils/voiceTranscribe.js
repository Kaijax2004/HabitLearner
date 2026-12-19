// 语音转写（语音速记 + 私聊语音转文字共用）
// 顺序（v1.8.5，零配置优先）：
//   1. 服务端免费转写：env VOICE_TRANSCRIBE_API_KEY 配置后启用
//      （默认硅基流动 SenseVoiceSmall，当前 0 元、中文优），按用户日限额防滥用；
//   2. 免费链路 429/402 等上游失败或日限额用完 → 降级用户 BYOK（已配置时）；
//   3. 未配服务端 key → 直接用用户 BYOK（原行为）；
//   4. 都没有 → 保持原配置指引，并提示管理员可配服务端免费 key。
// 音频只在内存里转发，绝不落盘、不写日志；Key 只进 Authorization 头，不回显。
const { resolveActiveProvider } = require('./workspaceAiProviders');
const { safeFetch } = require('./ssrf');
// safeFetch 透传 options 给 global fetch，body 为 FormData 可直接用；
// 同时保留 DNS 校验 + 重定向逐跳校验，防 SSRF（与聊天接口同一通道）。

const MAX_AUDIO_BYTES = 8 * 1024 * 1024; // 解码后上限，约 60 秒内录音
const NOT_CONFIGURED_HINT = '请到「AI 设置」配置默认供应商并填 API Key 后再用云端转写。推荐硅基流动（SenseVoice 有免费额度）、Groq 或 OpenAI 等支持语音转写的供应商；也可以先用输入法语音键输入。';
const UNSUPPORTED_HINT = '当前供应商不支持语音转写，或转写模型名不对。请到「AI 设置」给默认供应商填写「语音转写模型」（如硅基流动填 FunAudioLLM/SenseVoiceSmall、Groq 填 whisper-large-v3-turbo、OpenAI 填 whisper-1），或把默认供应商换成支持转写的（硅基流动 / Groq / OpenAI）。';
const ADMIN_FREE_HINT = '管理员也可在服务器 .env 配置 VOICE_TRANSCRIBE_API_KEY（硅基流动 SenseVoiceSmall 当前免费）开启服务端免费转写，用户零配置可用。';

const voiceError = (message, statusCode, code, hint) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  if (hint) error.hint = hint;
  return error;
};

// 转写模型选择：config.transcribeModel 优先；否则按 host 自动匹配
const pickTranscribeModel = (provider = {}) => {
  const configured = String(provider.config?.transcribeModel || provider.config?.transcribe_model || '').trim();
  if (configured) return configured.slice(0, 120);
  let host = '';
  try { host = new URL(String(provider.base_url || '')).hostname.toLowerCase(); } catch { /* 无 base_url 时走默认 */ }
  if (host.includes('siliconflow')) return 'FunAudioLLM/SenseVoiceSmall';
  if (host.includes('groq')) return 'whisper-large-v3-turbo';
  if (host.includes('openai.com')) return 'whisper-1';
  return 'whisper-1';
};

const buildTranscribeUrl = (baseUrl = '') => {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '')
    .replace(/\/(chat\/completions|responses|audio\/transcriptions)$/i, '');
  return `${base}/audio/transcriptions`;
};

const EXT_BY_MIME = {
  'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'audio/flac': 'flac', 'audio/aac': 'aac', 'audio/amr': 'amr', 'audio/opus': 'opus'
};
const filenameFor = (mimeType, filename) => {
  const clean = String(filename || '').replace(/[^\w.\-]/g, '').slice(-64);
  if (clean && /\.[a-z0-9]{2,5}$/i.test(clean)) return clean;
  return `voice.${EXT_BY_MIME[String(mimeType || '').toLowerCase()] || 'webm'}`;
};

// SenseVoice 等模型偶尔带 <|zh|><|NEUTRAL|> 之类标记，清掉再给用户
const cleanTranscript = (text) => String(text || '').replace(/<\|[^|]*\|>/g, '').trim();

async function transcribeWithProvider(provider, { buffer, mimeType = 'audio/webm', filename } = {}) {
  if (!provider?.base_url) {
    throw voiceError('默认 AI 供应商未填写 Base URL，无法云端转写。', 428, 'VOICE_AI_NOT_CONFIGURED', NOT_CONFIGURED_HINT);
  }
  if (!provider.apiKey) {
    throw voiceError('默认 AI 供应商未填写 API Key，无法云端转写。', 428, 'VOICE_AI_NOT_CONFIGURED', NOT_CONFIGURED_HINT);
  }
  const model = pickTranscribeModel(provider);
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimeType || 'audio/webm' }), filenameFor(mimeType, filename));
  form.append('model', model);
  form.append('language', 'zh');
  form.append('response_format', 'json');

  const config = provider.config || {};
  const headers = { ...(config.extraHeaders || {}) };
  headers[config.authHeader || 'Authorization'] = `${config.authPrefix ?? 'Bearer '}${provider.apiKey}`;

  const timeoutMs = Math.min(Math.max(Number(config.timeoutMs) || 0, 45000), 120000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await safeFetch(buildTranscribeUrl(provider.base_url), {
      method: 'POST', headers, body: form, signal: controller.signal
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw voiceError('云端转写超时，请缩短录音（60 秒内）后重试。', 504, 'VOICE_TRANSCRIBE_TIMEOUT');
    if (e?.code === 'AI_BASE_URL_BLOCKED' || e?.code === 'AI_BASE_URL_DNS_FAILED') throw e;
    throw voiceError('连接转写供应商失败，请检查 AI 设置里的 Base URL 后重试。', 502, 'VOICE_UPSTREAM_UNREACHABLE');
  } finally {
    clearTimeout(timer);
  }

  const raw = await response.text().catch(() => '');
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = { raw }; }

  if (!response.ok) {
    const upstream = String(data?.error?.message || data?.message || data?.raw || '').slice(0, 200);
    const withStatus = (err) => { err.upstreamStatus = response.status; return err; };
    if (response.status === 429 || response.status === 402) {
      throw withStatus(voiceError('转写服务额度/限流已达上限，请稍后再试。', 429, 'VOICE_UPSTREAM_QUOTA',
        '免费转写额度暂时用完，可稍后再试，或到「AI 设置」配置自己的供应商 Key（BYOK）继续转写。'));
    }
    if (response.status === 401 || response.status === 403) {
      throw withStatus(voiceError('转写供应商拒绝了请求（Key 无效或无转写权限）。', 502, 'VOICE_UPSTREAM_AUTH', '请到「AI 设置」检查默认供应商的 API Key 是否正确、是否有语音转写权限。'));
    }
    if (response.status === 413) {
      throw withStatus(voiceError('录音文件过大，请控制在 60 秒内再试。', 413, 'VOICE_AUDIO_TOO_LARGE'));
    }
    if (response.status === 404 || response.status === 400 || response.status === 422) {
      throw withStatus(voiceError(`供应商不支持当前转写请求（模型 ${model}）。${upstream ? `上游提示：${upstream}` : ''}`, 502, 'VOICE_TRANSCRIBE_UNSUPPORTED', UNSUPPORTED_HINT));
    }
    throw withStatus(voiceError(`云端转写失败（上游 ${response.status}）。${upstream ? `上游提示：${upstream}` : ''}`, 502, 'VOICE_UPSTREAM_ERROR', UNSUPPORTED_HINT));
  }

  const text = cleanTranscript(data?.text);
  if (!text) throw voiceError('没听清这段录音，请靠近麦克风再说一次。', 422, 'VOICE_EMPTY_RESULT');
  return { text, model, provider: provider.name || provider.provider || '' };
}

// 服务端免费转写 provider（env 配置，key 只在服务器 .env，不进仓库）
const serverFreeProvider = () => {
  const apiKey = String(process.env.VOICE_TRANSCRIBE_API_KEY || '').trim();
  if (!apiKey) return null;
  return {
    name: '服务端免费转写',
    provider: 'server-free',
    base_url: String(process.env.VOICE_TRANSCRIBE_BASE_URL || 'https://api.siliconflow.cn/v1').trim(),
    apiKey,
    config: {
      transcribeModel: String(process.env.VOICE_TRANSCRIBE_MODEL || 'FunAudioLLM/SenseVoiceSmall').trim()
    }
  };
};

// 按用户日限额（防共享免费 key 被滥用）：进程内计数，重启清零；
// VOICE_TRANSCRIBE_DAILY_LIMIT 默认 50 次/人/天（Asia/Shanghai），0 = 不限。
const freeUsageByDay = new Map();
const freeDailyLimit = () => {
  const n = parseInt(process.env.VOICE_TRANSCRIBE_DAILY_LIMIT, 10);
  return Number.isFinite(n) && n >= 0 ? n : 50;
};
const freeUsageKey = (userId) => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
  return `${userId}:${day}`;
};
const tryConsumeFreeQuota = (userId) => {
  const limit = freeDailyLimit();
  if (!limit) return true;
  const key = freeUsageKey(userId);
  const used = freeUsageByDay.get(key) || 0;
  if (used >= limit) return false;
  if (freeUsageByDay.size > 10000) {
    const today = key.split(':')[1];
    for (const k of freeUsageByDay.keys()) if (!k.endsWith(`:${today}`)) freeUsageByDay.delete(k);
  }
  freeUsageByDay.set(key, used + 1);
  return true;
};
const refundFreeQuota = (userId) => {
  const key = freeUsageKey(userId);
  const used = freeUsageByDay.get(key) || 0;
  if (used > 0) freeUsageByDay.set(key, used - 1);
};

// 免费链路失败时值得降级 BYOK 的情形：额度/限流/鉴权/模型不支持/上游故障/超时/连不上。
// 没听清（422 空结果）、文件过大（413）换供应商也没用，不降级。
const shouldFallbackToByok = (e) => {
  if ([401, 402, 403, 404, 429].includes(e?.upstreamStatus)) return true;
  if (e?.upstreamStatus >= 500) return true;
  return ['VOICE_TRANSCRIBE_TIMEOUT', 'VOICE_UPSTREAM_UNREACHABLE', 'VOICE_TRANSCRIBE_UNSUPPORTED'].includes(e?.code);
};

async function transcribeAudio(userId, audio) {
  let byok = null;
  try {
    byok = await resolveActiveProvider(userId);
  } catch (e) {
    if (e?.code !== 'AI_NOT_CONFIGURED') throw e;
  }
  const usableByok = byok?.base_url && byok?.apiKey ? byok : null;
  const free = serverFreeProvider();

  if (free) {
    if (tryConsumeFreeQuota(userId)) {
      try {
        const result = await transcribeWithProvider(free, audio);
        return { ...result, source: 'server-free' };
      } catch (e) {
        refundFreeQuota(userId);
        if (!usableByok || !shouldFallbackToByok(e)) throw e;
        // 免费失败（429/402 等）→ 降级 BYOK
      }
    } else if (!usableByok) {
      throw voiceError('今日免费转写次数已用完，请明天再试。', 429, 'VOICE_FREE_DAILY_LIMIT',
        '也可到「AI 设置」配置自己的供应商 Key（BYOK），不受免费日限额影响。');
    }
    // 日限额用完且有 BYOK → 走 BYOK
  }

  if (usableByok) {
    const result = await transcribeWithProvider(usableByok, audio);
    return { ...result, source: 'byok' };
  }
  if (byok) {
    // 配了供应商但缺 Base URL / Key：保持原指引（transcribeWithProvider 内抛）
    return transcribeWithProvider(byok, audio);
  }
  throw voiceError('尚未配置可用的 AI 供应商，云端转写不可用。', 428, 'VOICE_AI_NOT_CONFIGURED',
    `${NOT_CONFIGURED_HINT}${ADMIN_FREE_HINT}`);
}

module.exports = {
  transcribeAudio,
  MAX_AUDIO_BYTES,
  _internals: {
    pickTranscribeModel, buildTranscribeUrl, cleanTranscript, transcribeWithProvider, filenameFor,
    serverFreeProvider, shouldFallbackToByok,
    _resetFreeUsage: () => freeUsageByDay.clear()
  }
};
