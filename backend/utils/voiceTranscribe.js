// 语音转写（语音速记 + 私聊语音转文字共用，v1.9.0 自托管默认）
// 不做转写链、不做付费兜底：默认全走自托管 SenseVoice（录音不出服务器）；
// 用户想自己换 AI 时，在「AI 设置」把转写来源切成自己的供应商（BYOK）。
// 转写后过智能整理层（规则精简默认 / BYOK AI 润色自选 / 原文）。
// 音频只在内存里处理，绝不落盘、不写日志；Key 只进 Authorization 头，不回显。
const { resolveActiveProvider } = require('./workspaceAiProviders');
const { transcribeSelfHosted } = require('./selfHostedAsr');
const { polishTranscript, warmupPolish } = require('./voicePolish');
const { correctHotwords } = require('./voiceHotwords');
const { safeFetch } = require('./ssrf');
// safeFetch 透传 options 给 global fetch，body 为 FormData 可直接用；
// 同时保留 DNS 校验 + 重定向逐跳校验，防 SSRF（与聊天接口同一通道）。

const MAX_AUDIO_BYTES = 8 * 1024 * 1024; // 解码后上限，约 60 秒内录音
const NOT_CONFIGURED_HINT = '你已把转写来源切成自己的 AI，但默认供应商还没配好。请到「AI 设置」配置默认供应商并填 API Key，或把转写来源切回自托管（默认，零配置）。';
const UNSUPPORTED_HINT = '当前供应商不支持语音转写，或转写模型名不对。请到「AI 设置」给默认供应商填写「语音转写模型」（如硅基流动填 FunAudioLLM/SenseVoiceSmall、Groq 填 whisper-large-v3-turbo、OpenAI 填 whisper-1），或把默认供应商换成支持转写的（硅基流动 / Groq / OpenAI）。';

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
        '你的 AI 供应商额度/限流已达上限，可稍后再试，或到「AI 设置」把转写来源切回自托管（默认）。'));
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

// 用户转写偏好存默认供应商 config：voiceTranscribeSource 'self'（默认）| 'byok'，
// voicePolish 'rule'（默认）| 'ai' | 'off'。没配供应商 = 自托管 + 规则精简。
const voicePreferences = (provider) => {
  const config = provider?.config || {};
  return {
    source: config.voiceTranscribeSource === 'byok' ? 'byok' : 'self',
    polish: ['ai', 'off'].includes(config.voicePolish) ? config.voicePolish : 'rule'
  };
};

async function transcribeAudio(userId, audio, onStage, scene = 'memo') {
  const stage = (name, extra) => { try { onStage && onStage(name, extra); } catch { /* 阶段提示失败不影响转写 */ } };
  let byok = null;
  try {
    byok = await resolveActiveProvider(userId);
  } catch (e) {
    if (e?.code !== 'AI_NOT_CONFIGURED') throw e;
  }
  const prefs = voicePreferences(byok);
  let result;
  stage('transcribing', { done: 0, total: 1 });
  if (prefs.polish === 'rule') warmupPolish(); // 与转写并行预热润色模型
  if (prefs.source === 'byok') {
    if (!byok) {
      throw voiceError('尚未配置可用的 AI 供应商，转写不可用。', 428, 'VOICE_AI_NOT_CONFIGURED', NOT_CONFIGURED_HINT);
    }
    result = { ...(await transcribeWithProvider(byok, audio)), source: 'byok' };
  } else {
    result = { ...(await transcribeSelfHosted(audio, (done, total) => stage('transcribing', { done, total }))), source: 'self-hosted' };
  }
  // 热词纠错先行：AI 专名音译误识纠回原文，上屏即正确（v1.9.15）
  result = { ...result, text: correctHotwords(result.text) };
  // 转写一完成先把原文推给前端上屏，润色再逐字替换，用户不用干等整段
  stage('transcribed', { rawText: result.text });
  stage('polishing', { mode: prefs.polish });
  const polished = await polishTranscript(userId, result.text, prefs.polish, scene,
    (partial) => stage('polishing', { mode: prefs.polish, delta: partial }));
  stage('done', {});
  return { ...result, ...polished };
}

module.exports = {
  transcribeAudio,
  MAX_AUDIO_BYTES,
  _internals: {
    pickTranscribeModel, buildTranscribeUrl, cleanTranscript, transcribeWithProvider, filenameFor,
    voicePreferences
  }
};
