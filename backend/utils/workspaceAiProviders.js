const { WorkspaceAiProvider, WorkspaceState } = require('../models');
const { encryptSecret, decryptSecret } = require('./secretBox');
const { validatePublicHttpUrl, safeFetch } = require('./ssrf');
// 所有上游请求走 safeFetch：发请求前 DNS 校验 + 重定向逐跳校验，防 SSRF/DNS rebinding
const fetch = safeFetch;

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_TIMEOUT_MS = Math.max(Number(process.env.AI_PROVIDER_TIMEOUT_MS || 15000), 8000);
const AI_NOT_CONFIGURED_CODE = 'AI_NOT_CONFIGURED';

// 温度/maxTokens/单次超时/总时限 场景表（方案§2+附录）：调用方传 scene 即可，
// 显式 temperature/maxTokens/timeoutMs 仍可覆盖；结构化任务专用大预算，不走聊天 900 截断。
// timeoutMs=单次尝试上限，totalTimeoutMs=含重试/降级/退避在内的整轮总时限。
const AI_SCENES = {
  chat:            { temperature: 0.35, maxTokens: 900,  timeoutMs: 45000, totalTimeoutMs: 60000, taskTier: 'medium' },
  plan:            { temperature: 0.2,  maxTokens: 2200, timeoutMs: 50000, totalTimeoutMs: 90000, taskTier: 'large' },
  structured:      { temperature: 0.25, maxTokens: 2600, timeoutMs: 50000, totalTimeoutMs: 75000, taskTier: 'medium' },
  review_cards:    { temperature: 0.2,  maxTokens: 2400, timeoutMs: 40000, totalTimeoutMs: 60000, taskTier: 'large' },
  rewrite:         { temperature: 0.3,  maxTokens: 2600, timeoutMs: 50000, totalTimeoutMs: 75000, taskTier: 'medium' },
  format_blocks:   { temperature: 0.25, maxTokens: 3200, timeoutMs: 50000, totalTimeoutMs: 75000, taskTier: 'medium' },
  summarize:       { temperature: 0.2,  maxTokens: 1200, timeoutMs: 35000, totalTimeoutMs: 50000, taskTier: 'small' },
  split_tasks:     { temperature: 0.2,  maxTokens: 1600, timeoutMs: 35000, totalTimeoutMs: 50000, taskTier: 'small' },
  structured_json: { temperature: 0.25, maxTokens: 2400, timeoutMs: 40000, totalTimeoutMs: 60000, taskTier: 'medium' },
  polish:          { temperature: 0.3,  maxTokens: 800,  timeoutMs: 30000, totalTimeoutMs: 40000, taskTier: 'small' },
  test:            { temperature: 0,    maxTokens: 1024, timeoutMs: 30000, totalTimeoutMs: 45000, taskTier: 'medium' }
};
const resolveAiScene = (scene, overrides = {}) => {
  const base = AI_SCENES[scene] || AI_SCENES.chat;
  return {
    scene: AI_SCENES[scene] ? scene : 'chat',
    temperature: overrides.temperature ?? base.temperature,
    // 调用方给了更大的 maxTokens（如按文本长度估算）时取大者，场景值作下限防截断
    maxTokens: Math.max(Number(overrides.maxTokens) || 0, base.maxTokens),
    timeoutMs: overrides.timeoutMs ?? base.timeoutMs,
    totalTimeoutMs: overrides.totalTimeoutMs ?? base.totalTimeoutMs,
    taskTier: overrides.taskTier || base.taskTier
  };
};
// 瞬时错误：429/5xx/超时/网络抖动 → 同候选退避重试 1 次再降级下一候选。
// 空响应/不可读有专用兜底，不在此重试；401/402/400 等配置类错误重试无意义。
const isTransientAiError = (error) => {
  if (!error || ['AI_EMPTY_RESPONSE', 'AI_UNREADABLE_RESPONSE', 'AI_TOTAL_TIMEOUT', AI_NOT_CONFIGURED_CODE].includes(error.code)) return false;
  const status = Number(error.upstreamStatus || error.statusCode || error.status || 0);
  if (status === 429 || status >= 500) return true;
  return /timeout|timed out|aborted|fetch failed|network|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket/i.test(String(error.upstreamMessage || error.message || ''));
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const PROVIDER_TYPES = [
  { value: 'openai_compatible', label: '官方 API', description: '使用官方 API Key，作为 小安 的模型引擎。' },
  { value: 'custom', label: '纯 API / 中转 API', description: '自定义 Base URL、模型和上游协议。' },
  { value: 'agnes', label: 'Agnes 媒体供应商', description: '用户自行配置 Agnes Key 后，可用于生图和生视频。' }
];

const PROTOCOLS = [
  { value: 'openai_responses', label: 'Responses API', endpointPath: '/responses' },
  { value: 'openai_chat', label: 'Chat Completions', endpointPath: '/chat/completions' }
];

const MODEL_LIST_PATH = '/models';
const CHAT_ENDPOINT_SUFFIX = '/chat/completions';
const RESPONSES_ENDPOINT_SUFFIX = '/responses';

const MODEL_PRESETS = {
  openai_compatible: ['gpt-4.1-mini', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4o'],
  custom: ['deepseek-chat', 'qwen-plus', 'glm-4-flash', 'custom-chat-model'],
  agnes: ['agnes-2.0-flash', 'agnes-2.0-pro', 'agnes-3.0-flash']
};

const ACCESS_MODES = [
  { value: 'official_api', label: '官方 API', description: '填写官方 API Key，默认 Base URL 为官方地址。' },
  { value: 'pure_api', label: '纯 API / 中转 API', description: '填写中转或兼容供应商 Base URL 与 Key。' }
];

const CONFIG_PROFILES = [
  {
    value: 'official-openai-responses',
    label: '官方 API / Responses API',
    provider: 'openai_compatible',
    protocol: 'openai_responses',
    accessMode: 'official_api',
    base_url: DEFAULT_OPENAI_BASE_URL,
    endpointPath: '/responses',
    authHeader: 'Authorization',
    authPrefix: 'Bearer '
  },
  {
    value: 'official-openai-chat',
    label: '官方 API / Chat Completions',
    provider: 'openai_compatible',
    protocol: 'openai_chat',
    accessMode: 'official_api',
    base_url: DEFAULT_OPENAI_BASE_URL,
    endpointPath: '/chat/completions',
    authHeader: 'Authorization',
    authPrefix: 'Bearer '
  },
  {
    value: 'pure-api-chat',
    label: '纯 API / Chat Completions',
    provider: 'custom',
    protocol: 'openai_chat',
    accessMode: 'pure_api',
    base_url: '',
    endpointPath: '/chat/completions',
    authHeader: 'Authorization',
    authPrefix: 'Bearer '
  },
  {
    value: 'pure-api-responses',
    label: '纯 API / Responses API',
    provider: 'custom',
    protocol: 'openai_responses',
    accessMode: 'pure_api',
    base_url: '',
    endpointPath: '/responses',
    authHeader: 'Authorization',
    authPrefix: 'Bearer '
  }
];

const createAiNotConfiguredError = () => {
  const error = new Error('尚未配置 小安 模型引擎。');
  error.statusCode = 428;
  error.code = AI_NOT_CONFIGURED_CODE;
  return error;
};

const createProviderNotFoundError = () => {
  const error = new Error('小安 模型引擎配置不存在或已停用。');
  error.statusCode = 404;
  error.code = 'AI_PROVIDER_NOT_FOUND';
  return error;
};

const SECRET_KEY_RE = /api[_-]?key|authorization|secret|token|password|credential/i;
// config 可能被前端塞入 apiKey 等敏感字段：回显与落库前一律剥离（明文只存 api_key 列）
const stripConfigSecrets = (value) => {
  if (Array.isArray(value)) return value.map(stripConfigSecrets);
  if (value && typeof value === 'object') {
    const out = {};
    Object.entries(value).forEach(([k, v]) => { if (!SECRET_KEY_RE.test(k)) out[k] = stripConfigSecrets(v); });
    return out;
  }
  return value;
};

const sanitizeProvider = (provider) => {
  const json = typeof provider?.toJSON === 'function' ? provider.toJSON() : provider;
  if (!json) return null;
  return {
    id: json.id,
    name: json.name,
    provider: json.provider,
    protocol: json.protocol,
    accessMode: json.config?.accessMode || json.config?.access_mode || (json.provider === 'openai_compatible' ? 'official_api' : 'pure_api'),
    base_url: json.internal ? '' : json.base_url,
    model: json.model,
    visionModel: json.visionModel || null,
    is_official_default: Boolean(json.internal || json.is_official_default),
    is_free: Boolean(json.internal || json.is_free),
    config: stripConfigSecrets(json.config || {}),
    is_default: Boolean(json.is_default),
    status: json.status || 'active',
    has_api_key: Boolean(json.encrypted_api_key || json.apiKey),
    last_tested_at: json.last_tested_at || null,
    last_error: json.last_error || '',
    createdAt: json.createdAt,
    updatedAt: json.updatedAt
  };
};

const normalizeProtocol = (value) => {
  if (value === 'openai_responses') return 'openai_responses';
  return 'openai_chat';
};

const normalizeAccessMode = (body = {}, provider = 'custom') => {
  const source = body.config && typeof body.config === 'object' ? body.config : {};
  const value = body.accessMode || body.access_mode || source.accessMode || source.access_mode;
  if (value === 'official_api' || value === 'pure_api') return value;
  return provider === 'openai_compatible' ? 'official_api' : 'pure_api';
};

const normalizeProviderType = (body = {}) => {
  if (['openai_compatible', 'custom', 'agnes'].includes(body.provider)) return body.provider;
  const accessMode = body.accessMode || body.access_mode || body.config?.accessMode || body.config?.access_mode;
  return accessMode === 'official_api' ? 'openai_compatible' : 'custom';
};

const normalizeConfig = (body = {}, provider = 'custom', protocol = 'openai_chat') => {
  const source = body.config && typeof body.config === 'object' ? body.config : body;
  const accessMode = normalizeAccessMode(body, provider);
  const defaultProfile = accessMode === 'official_api'
    ? (protocol === 'openai_responses' ? 'official-openai-responses' : 'official-openai-chat')
    : (protocol === 'openai_responses' ? 'pure-api-responses' : 'pure-api-chat');
  const endpointPath = String(body.endpointPath || body.endpoint_path || source.endpointPath || source.endpoint_path || (protocol === 'openai_responses' ? '/responses' : '/chat/completions')).trim() || '/chat/completions';
  const authHeader = String(body.authHeader || body.auth_header || source.authHeader || source.auth_header || 'Authorization').trim() || 'Authorization';
  const authPrefix = body.authPrefix ?? body.auth_prefix ?? source.authPrefix ?? source.auth_prefix ?? 'Bearer ';
  const timeoutMs = Math.max(Number(body.timeoutMs || body.timeout_ms || source.timeoutMs || source.timeout_ms || DEFAULT_TIMEOUT_MS), 3000);
  const responsePath = protocol === 'openai_responses'
    ? 'output_text'
    : 'choices.0.message.content';

  return {
    ...stripConfigSecrets(source),
    accessMode,
    profile: String(body.configProfile || body.config_profile || source.profile || defaultProfile).trim(),
    endpointPath: endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`,
    authHeader,
    authPrefix: String(authPrefix),
    responsePath: String(source.responsePath || source.response_path || responsePath),
    timeoutMs,
    modelsPath: String(body.modelsPath || body.models_path || source.modelsPath || source.models_path || MODEL_LIST_PATH).trim() || MODEL_LIST_PATH,
    extraHeaders: source.extraHeaders && typeof source.extraHeaders === 'object' ? stripConfigSecrets(source.extraHeaders) : {},
    extraBody: source.extraBody && typeof source.extraBody === 'object' ? source.extraBody : {},
    userAgent: String(body.userAgent || body.user_agent || source.userAgent || '').trim(),
    // 语音转写模型（可选，留空按供应商自动选）；仅当请求带了该字段才写，
    // 避免不带此字段的旧客户端保存时把它清掉。空字符串 = 明确清空（恢复自动）。
    ...(hasOwn(source, 'transcribeModel') || hasOwn(body, 'transcribeModel')
      ? { transcribeModel: String(source.transcribeModel ?? body.transcribeModel ?? '').trim().slice(0, 120) }
      : {})
  };
};

const normalizeProviderPayload = (body = {}) => {
  const draft = normalizeProviderDraft(body);

  return {
    ...draft,
    model: String(body.model || body.selectedModel || draft.model || body.defaultModel || '').trim().slice(0, 120)
  };
};

const normalizeProviderDraft = (body = {}) => {
  const provider = normalizeProviderType(body);
  const protocol = normalizeProtocol(body.protocol || body.upstreamProtocol || body.upstream_protocol);
  const config = normalizeConfig(body, provider, protocol);
  const defaultName = provider === 'openai_compatible' ? '官方 API' : provider === 'agnes' ? 'Agnes 供应商' : '纯 API 供应商';
  const baseUrl = body.base_url || body.baseUrl || (config.accessMode === 'official_api' ? DEFAULT_OPENAI_BASE_URL : '');

  return {
    name: String(body.name || defaultName).trim().slice(0, 100),
    provider,
    protocol,
    base_url: removeKnownEndpointSuffix(baseUrl),
    model: String(body.model || body.selectedModel || body.defaultModel || '').trim().slice(0, 120),
    config,
    is_default: Boolean(body.is_default ?? body.isDefault),
    status: body.status === 'disabled' ? 'disabled' : 'active',
    apiKey: String(body.apiKey || body.api_key || '').trim()
  };
};

const hasOwn = (source, key) => Object.prototype.hasOwnProperty.call(source || {}, key);

const removeKnownEndpointSuffix = (baseUrl = '') => {
  const normalized = String(baseUrl || '').trim().replace(/\/+$/, '');
  const lower = normalized.toLowerCase();

  if (lower.endsWith(CHAT_ENDPOINT_SUFFIX)) {
    return normalized.slice(0, -CHAT_ENDPOINT_SUFFIX.length).replace(/\/+$/, '');
  }
  if (lower.endsWith(RESPONSES_ENDPOINT_SUFFIX)) {
    return normalized.slice(0, -RESPONSES_ENDPOINT_SUFFIX.length).replace(/\/+$/, '');
  }

  return normalized;
};

const buildEndpointUrl = (baseUrl = '', endpointPath = '') => {
  const endpoint = String(endpointPath || '').trim();
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const baseWithoutEndpoint = removeKnownEndpointSuffix(baseUrl);
  return `${baseWithoutEndpoint}${normalizedEndpoint}`;
};

const sanitizeUrlForClient = (url = '') => String(url || '').replace(/([?&]key=)[^&]+/gi, '$1[REDACTED]');

const buildRequestDebug = (request = {}, provider = {}) => ({
  providerId: provider?.id || null,
  provider: provider?.provider || '',
  protocol: normalizeProtocol(provider?.protocol),
  base_url: removeKnownEndpointSuffix(provider?.base_url || ''),
  endpointPath: request.endpointPath || '',
  requestUrl: sanitizeUrlForClient(request.url || ''),
  model: provider?.model || ''
});

const attachRequestDebug = (error, request, provider) => {
  if (error && typeof error === 'object') {
    error.requestDebug = buildRequestDebug(request, provider);
  }
  return error;
};

const providerCatalog = () => ({
  accessModes: ACCESS_MODES,
  providerTypes: PROVIDER_TYPES,
  protocols: PROTOCOLS,
  modelPresets: MODEL_PRESETS,
  configProfiles: CONFIG_PROFILES,
  routing: { modes: [{value:'manual',label:'手动选模型'},{value:'auto',label:'自动智能路由'}], costTiers: [{value:'low',label:'省钱'},{value:'medium',label:'均衡'},{value:'high',label:'质量'}], reasoningEfforts: [{value:'auto',label:'自动'},{value:'low',label:'低'},{value:'medium',label:'中'},{value:'high',label:'高'}] },
  defaultAi: defaultAiStatus(),
  defaults: {
    officialBaseUrl: DEFAULT_OPENAI_BASE_URL,
    officialModel: MODEL_PRESETS.openai_compatible[0],
    pureApiModel: MODEL_PRESETS.custom[0]
  }
});

const classifyModel = (id = '', meta = {}) => {
  const name = String(id || '').toLowerCase();
  const modalities = JSON.stringify(meta.architecture || meta.modalities || meta.capabilities || '').toLowerCase();
  const vision = /vision|image/.test(modalities) || /(^|[-_/])(v|vl|vision)([-_/]|$)|4v|4\.6v|gpt-4o|gemini|qwen.*vl|glm-.*v/.test(name);
  const reasoning = /reasoning|thinking/.test(modalities) || /(^|[-_/])(r1|o1|o3|o4)([-_/]|$)|reasoner|thinking|gpt-5|deepseek-r/.test(name);
  const small = /flash|mini|nano|lite|small|haiku|turbo|7b|8b|9b|14b/.test(name);
  const large = /pro|max|opus|ultra|large|405b|235b|671b|gpt-5|o3|o4/.test(name);
  const pricing = meta.pricing || {};
  const rawPrice = Number(pricing.prompt ?? pricing.input ?? meta.price?.prompt ?? meta.input_price);
  const price = Number.isFinite(rawPrice) ? rawPrice : null;
  const contextLength = Number(meta.context_length || meta.contextLength || meta.max_context || 0) || null;
  return { vision, reasoning, tools: /tool/.test(modalities), tier: small ? 'small' : large ? 'large' : 'medium', price, priceEstimated: price === null, contextLength };
};
const defaultAiProvider = () => {
  const base_url = String(process.env.DEFAULT_AI_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = String(process.env.DEFAULT_AI_API_KEY || '').trim();
  if (!base_url || !apiKey) return null;
  return { id: 'default-litellm', name: '小安', provider: 'custom', protocol: 'openai_chat', base_url,
    model: process.env.DEFAULT_AI_MODEL || 'xiaoan-default', visionModel: process.env.DEFAULT_AI_VISION_MODEL || 'xiaoan-vision',
    apiKey, internal: true, is_default: false, status: 'active',
    config: normalizeConfig({ routing: { mode: 'auto', costTier: 'medium', reasoningEffort: 'auto', enabledModels: [process.env.DEFAULT_AI_MODEL || 'xiaoan-default', process.env.DEFAULT_AI_VISION_MODEL || 'xiaoan-vision'] } }, 'custom', 'openai_chat') };
};
const defaultAiStatus = () => { const d = defaultAiProvider(); return d ? { configured: true, name: d.name, model: d.model, visionModel: d.visionModel, mode: 'litellm-smart-routing' } : { configured: false, name: '小安', model: 'xiaoan-default', visionModel: 'xiaoan-vision', mode: 'litellm-smart-routing' }; };
// 默认供应商与 BYOK 同列表公开：不暴露内网 Base/Key；无 BYOK 默认时它就是默认项。
const publicDefaultAiProvider = (isDefault = false) => {
  const d = defaultAiProvider();
  if (!d) return null;
  return { ...sanitizeProvider(d), is_default: Boolean(isDefault), accessMode: 'pure_api', has_api_key: true };
};
const isDefaultAiProviderId = (id) => ['default-litellm', 'official-default'].includes(String(id || '').trim());
const getAiSelection = async (userId) => {
  const state = userId ? await WorkspaceState.findOne({ where: { user_id: userId } }).catch(() => null) : null;
  const sel = state?.summary?.aiSelection || {};
  return { currentProviderId: sel.currentProviderId || null, defaultModelMode: sel.defaultModelMode === 'manual' ? 'manual' : 'auto', defaultModel: String(sel.defaultModel || '').trim() };
};
const saveAiSelection = async (userId, patch = {}) => {
  const [state] = await WorkspaceState.findOrCreate({ where: { user_id: userId }, defaults: { summary: {} } });
  const prev = state.summary?.aiSelection || {};
  const next = { ...prev, ...patch };
  await state.update({ summary: { ...(state.summary || {}), aiSelection: next } });
  return next;
};
let litellmModelsCache = { at: 0, models: [] };
const listDefaultAiModels = async () => {
  if (Date.now() - litellmModelsCache.at < 300000 && litellmModelsCache.models.length) return litellmModelsCache.models;
  const d = defaultAiProvider(); if (!d) return [];
  try { const r = await requestProviderModels(d); litellmModelsCache = { at: Date.now(), models: r.models.map((m) => m.id) }; } catch { /* 回落 xiaoan-default */ }
  return litellmModelsCache.models;
};
const messagesNeedVision = (messages = []) => JSON.stringify(messages).includes('image_url') || JSON.stringify(messages).includes('"type":"image"');
const resolveEffort = (effort, taskTier) => effort && effort !== 'auto' ? effort : taskTier === 'small' ? 'low' : taskTier === 'large' ? 'high' : 'medium';

const resolveActiveProvider = async (userId, explicitProviderId = null) => {
  if (!userId) throw createAiNotConfiguredError();

  let providerRecord = null;
  const normalizedProviderId = String(explicitProviderId || '').trim();

  if (isDefaultAiProviderId(normalizedProviderId)) {
    const fallback = defaultAiProvider();
    if (!fallback) throw createAiNotConfiguredError();
    return fallback;
  }
  if (normalizedProviderId) {
    const numericProviderId = Number(normalizedProviderId);
    if (!Number.isInteger(numericProviderId) || numericProviderId <= 0) {
      throw createProviderNotFoundError();
    }
    providerRecord = await WorkspaceAiProvider.findOne({
      where: {
        id: numericProviderId,
        user_id: userId,
        status: 'active'
      }
    });
  }

  if (!providerRecord) {
    providerRecord = await WorkspaceAiProvider.findOne({
      where: {
        user_id: userId,
        status: 'active',
        is_default: true
      },
      order: [['updatedAt', 'DESC']]
    });
  }

  if (!providerRecord) {
    const activeProviders = await WorkspaceAiProvider.findAll({
      where: {
        user_id: userId,
        status: 'active'
      },
      order: [['updatedAt', 'DESC']],
      limit: 2
    });

    if (activeProviders.length === 1) {
      providerRecord = activeProviders[0];
    }
  }

  if (!providerRecord) {
    const fallback = defaultAiProvider();
    if (fallback) return fallback;
    throw createAiNotConfiguredError();
  }

  const plain = providerRecord.toJSON();
  return {
    id: plain.id,
    name: plain.name,
    provider: plain.provider,
    protocol: normalizeProtocol(plain.protocol),
    base_url: plain.base_url,
    model: plain.model,
    apiKey: decryptSecret(plain.encrypted_api_key),
    config: normalizeConfig(plain.config || {}, plain.provider, plain.protocol),
    is_default: plain.is_default,
    status: plain.status
  };
};

const readPath = (source, path) => String(path || '')
  .split('.')
  .filter(Boolean)
  .reduce((value, key) => {
    if (value === undefined || value === null) return undefined;
    if (/^\d+$/.test(key)) return Array.isArray(value) ? value[Number(key)] : undefined;
    return value[key];
  }, source);

const readJsonResponse = async (response) => {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
};

const readResponsesText = (data) => {
  if (typeof data?.output_text === 'string') return data.output_text;
  if (Array.isArray(data?.output)) {
    return data.output.flatMap((item) => {
      if (typeof item?.text === 'string') return item.text;
      if (typeof item?.content === 'string') return item.content;
      if (!Array.isArray(item?.content)) return [];
      return item.content.map((part) => (
        part?.text ||
        part?.content ||
        part?.value ||
        part?.output_text ||
        part?.input_text ||
        ''
      )).filter(Boolean);
    }).join('\n').trim();
  }
  return '';
};

const readAnyProviderText = (data, request = {}) => {
  const configured = readPath(data, request.responsePath);
  if (typeof configured === 'string' && configured.trim()) return configured;
  if (typeof data?.output_text === 'string' && data.output_text.trim()) return data.output_text;
  if (typeof data?.text === 'string' && data.text.trim()) return data.text;
  if (typeof data?.message === 'string' && data.message.trim()) return data.message;
  if (typeof data?.content === 'string' && data.content.trim()) return data.content;
  if (typeof data?.choices?.[0]?.message?.content === 'string') return data.choices[0].message.content;
  if (Array.isArray(data?.choices?.[0]?.message?.content)) {
    return data.choices[0].message.content.map((part) => part?.text || part?.content || part?.value || '').filter(Boolean).join('\n').trim();
  }
  if (typeof data?.choices?.[0]?.text === 'string') return data.choices[0].text;
  return readResponsesText(data);
};


// 推理模型（DeepSeek V4/R1、o 系列、QwQ 等）会先消耗 reasoning token，
// 预算太小会出现「请求成功但正文为空」，统一抬到下限。
const REASONING_MODEL_PATTERN = /(xiaoan-(default|vision)|qwen3|deepseek[-_/]?(r1|v4)|(^|[-_/])(o1|o3|o4)([-_/]|$)|qwq|reasoning|thinking|[-_/]r1([-_/]|$))/i;
const REASONING_MIN_TOKENS = 2048;
const isReasoningModel = (model = '') => REASONING_MODEL_PATTERN.test(String(model || ''));
const effectiveMaxTokens = (model, maxTokens) => {
  const requested = Number(maxTokens) || 1000;
  return isReasoningModel(model) ? Math.max(requested, REASONING_MIN_TOKENS) : requested;
};

const protocolLabel = (protocol) => (protocol === 'openai_responses' ? 'Responses API' : 'Chat Completions');

// 空响应诊断：区分协议不支持 / 推理吃满预算 / 被截断，给用户可执行的改法
const diagnoseEmptyResponse = (data = {}) => {
  const incompleteReason = data?.incomplete_details?.reason || '';
  const finishReason = data?.choices?.[0]?.finish_reason || '';
  const hasReasoningOnly = Boolean(
    data?.choices?.[0]?.message?.reasoning_content ||
    (Array.isArray(data?.output) && data.output.length && data.output.every((item) => item?.type === 'reasoning'))
  );
  const truncated = incompleteReason === 'max_output_tokens' || finishReason === 'length' || data?.status === 'incomplete';
  return {
    status: data?.status || null,
    incompleteReason: incompleteReason || null,
    finishReason: finishReason || null,
    hasReasoningOnly,
    truncated,
    usage: data?.usage || null,
    topLevelKeys: data && typeof data === 'object' ? Object.keys(data).slice(0, 12) : []
  };
};

const buildEmptyResponseHint = (provider, diagnosis = {}) => {
  const base = removeKnownEndpointSuffix(provider?.base_url || '');
  const model = provider?.model || '当前模型';
  if (diagnosis.truncated || diagnosis.hasReasoningOnly) {
    return `模型「${model}」把输出预算用在了推理上，正文还没生成就被截断。已自动把推理模型预算下限抬到 ${REASONING_MIN_TOKENS} token；若仍为空，请换非推理模型或联系供应商确认该模型的最大输出限制。`;
  }
  if (provider?.protocol === 'openai_responses') {
    return `模型「${model}」经 Responses API（${base}/responses）返回了空正文，该模型或中转大概率不支持 Responses API。请把「上游协议」改为 Chat Completions（Base URL 保持 ${base} 不变，端点会自动变为 /chat/completions），模型名保持不变，保存后重新测试。`;
  }
  return `模型「${model}」经 Chat Completions（${base}/chat/completions）返回了空正文。请依次检查：1) 模型名是否与供应商模型列表完全一致；2) Base URL 是否只填到 /v1；3) API Key 是否有该模型权限。若供应商要求 Responses API，再把「上游协议」切换为 Responses API 后重新测试。`;
};

const looksUnreadable = (value = '') => {
  const text = String(value || '');
  if (!text) return false;
  const replacementCount = (text.match(/\uFFFD/g) || []).length;
  return replacementCount >= 3 || replacementCount / Math.max(text.length, 1) > 0.02;
};

const mapProviderError = (error, provider) => {
  if (error?.code === AI_NOT_CONFIGURED_CODE) return error;

  const message = String(error?.message || error || '').trim();
  const statusCode = Number(error?.statusCode || error?.status || 0);
  const mapped = new Error(message || '小安 模型引擎暂时不可用，请稍后重试。');
  mapped.statusCode = statusCode || 502;
  mapped.code = error?.code || mapped.statusCode;
  mapped.provider = sanitizeProvider(provider);
  mapped.upstreamMessage = message;

  if (/rate limit|too many requests|请求频繁|频繁/i.test(message)) {
    mapped.message = '小安 模型引擎请求过于频繁，请稍后再试，或切换到自己的 API Key。';
    mapped.statusCode = statusCode || 429;
  } else if (/quota|balance|billing|insufficient/i.test(message)) {
    mapped.message = '当前 API Key 额度不足或账户不可用，请检查供应商余额与模型权限。';
    mapped.statusCode = statusCode || 402;
  } else if (/unauthorized|invalid api key|forbidden|401|403/i.test(message)) {
    mapped.message = 'API Key 无效或无权访问该模型，请检查 Key、模型名和供应商权限。';
    mapped.statusCode = statusCode || 401;
  } else if (/timeout|aborted|timed out/i.test(message)) {
    mapped.message = '小安 模型引擎请求超时，请稍后重试，或切换更稳定的供应商。';
    mapped.statusCode = statusCode || 504;
  } else if (/fetch failed|network|ECONN|ENOTFOUND|socket/i.test(message)) {
    mapped.message = '小安 模型引擎暂时不可达，请检查后端网络、Base URL 或供应商状态。';
    mapped.statusCode = statusCode || 502;
  }

  mapped.code = error?.code || mapped.statusCode;
  return mapped;
};

const buildProviderRequest = (provider, messages, temperature, maxTokens, reasoningEffort = 'medium', sessionOpts = {}) => {
  const config = normalizeConfig(provider.config || {}, provider.provider, provider.protocol);
  const isResponses = provider.protocol === 'openai_responses';
  const body = isResponses
    ? {
        ...(config.extraBody || {}),
        model: provider.model,
        input: messages,
        temperature,
        max_output_tokens: maxTokens
      }
    : {
        ...(config.extraBody || {}),
        model: provider.model,
        messages,
        temperature,
        max_tokens: maxTokens
      };


  const cls = classifyModel(provider.model);
  const hybridThinking = provider.internal || /glm|qwen|deepseek/.test(String(provider.model).toLowerCase());
  if (!isResponses && hybridThinking) {
    // 默认免费池含 Qwen3 等混合思考模型：非高强度直接关思考，避免推理吃光预算正文为空。
    // LiteLLM drop_params 会丢弃各上游不支持的字段；三套写法分别覆盖硅基/百炼、智谱、模板参数。
    const enableThinking = sessionOpts.thinking != null ? !!sessionOpts.thinking : reasoningEffort === 'high';
    body.enable_thinking = enableThinking;
    body.chat_template_kwargs = { enable_thinking: enableThinking };
    body.thinking = { type: enableThinking ? 'enabled' : 'disabled' };
  } else if (cls.reasoning || config.reasoningSupported) {
    if (isResponses) body.reasoning = { effort: reasoningEffort };
    else body.reasoning_effort = reasoningEffort;
  }
  if (sessionOpts.webSearch) {
    // 会话级联网：Responses 用 web_search 工具；Chat 兼容口径带 enable_search/search 参数，
    // LiteLLM drop_params 与不支持的上游会忽略，回复标注里会说明已请求联网。
    if (isResponses) body.tools = [...(body.tools || []), { type: 'web_search' }];
    else { body.enable_search = true; body.web_search = true; }
  }
  const headers = {
    'Content-Type': 'application/json',
    ...(config.extraHeaders || {})
  };
  if (config.userAgent) headers['User-Agent'] = config.userAgent;
  headers[config.authHeader || 'Authorization'] = `${config.authPrefix ?? 'Bearer '}${provider.apiKey}`;

  return {
    url: buildEndpointUrl(provider.base_url, config.endpointPath || (isResponses ? RESPONSES_ENDPOINT_SUFFIX : CHAT_ENDPOINT_SUFFIX)),
    endpointPath: config.endpointPath || (isResponses ? RESPONSES_ENDPOINT_SUFFIX : CHAT_ENDPOINT_SUFFIX),
    headers,
    body,
    timeoutMs: config.timeoutMs || DEFAULT_TIMEOUT_MS,
    responsePath: config.responsePath || (isResponses ? 'output_text' : 'choices.0.message.content')
  };
};

const buildProviderModelRequest = (provider) => {
  const config = normalizeConfig(provider.config || {}, provider.provider, provider.protocol);
  const headers = {
    Accept: 'application/json',
    ...(config.extraHeaders || {})
  };

  if (config.userAgent) headers['User-Agent'] = config.userAgent;
  headers[config.authHeader || 'Authorization'] = `${config.authPrefix ?? 'Bearer '}${provider.apiKey}`;

  return {
    url: buildEndpointUrl(provider.base_url, config.modelsPath || MODEL_LIST_PATH),
    endpointPath: config.modelsPath || MODEL_LIST_PATH,
    headers,
    timeoutMs: config.timeoutMs || DEFAULT_TIMEOUT_MS
  };
};

const normalizeModelList = (data) => {
  const rawList = Array.isArray(data?.data)
    ? data.data
    : Array.isArray(data?.models)
      ? data.models
      : Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data)
          ? data
          : [];

  return rawList.map((item) => {
    if (typeof item === 'string') {
      const id = String(item).trim();
      return id ? { id, name: id, owned_by: '', created: null, supports_responses: null, supports_chat: null } : null;
    }

    const id = String(item?.id || item?.name || item?.model || item?.value || '').trim();
    if (!id) return null;

    return {
      id,
      name: String(item?.name || item?.display_name || item?.id || id).trim(),
      owned_by: String(item?.owned_by || item?.owner || item?.provider || '').trim(),
      created: item?.created || item?.createdAt || null,
      supports_responses: typeof (item?.supports_responses ?? item?.supportsResponses ?? item?.capabilities?.responses) === 'boolean'
        ? (item?.supports_responses ?? item?.supportsResponses ?? item?.capabilities?.responses) : null,
      supports_chat: typeof (item?.supports_chat ?? item?.supportsChat ?? item?.capabilities?.chat) === 'boolean'
        ? (item?.supports_chat ?? item?.supportsChat ?? item?.capabilities?.chat) : null
    };
  }).filter(Boolean);
};

const attemptChatCompletion = async (requestProvider, messages, temperature, maxTokens, timeoutMs, reasoningEffort = 'medium', sessionOpts = {}) => {
  const request = buildProviderRequest(requestProvider, messages, temperature, maxTokens, reasoningEffort, sessionOpts);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || request.timeoutMs || DEFAULT_TIMEOUT_MS);
  try {
    const doFetch = requestProvider.internal ? globalThis.fetch : fetch;
    const response = await doFetch(request.url, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: controller.signal
    });
    const data = await readJsonResponse(response);
    if (!response.ok) {
      const err = attachRequestDebug(mapProviderError({
        message: data?.error?.message || data?.message || data?.raw || `AI 请求失败，状态码 ${response.status}`,
        statusCode: response.status
      }, requestProvider), request, requestProvider);
      err.upstreamStatus = response.status;
      const retryAfterSec = Number(response.headers?.get?.('retry-after'));
      if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) err.retryAfterMs = Math.min(retryAfterSec * 1000, 5000);
      throw err;
    }
    const content = readAnyProviderText(data, request);
    if (!String(content || '').trim()) {
      const diagnosis = diagnoseEmptyResponse(data);
      const hint = buildEmptyResponseHint(requestProvider, diagnosis);
      const emptyError = new Error(`模型请求成功，但没有返回可用文本。${hint}`);
      emptyError.statusCode = 502;
      emptyError.code = 'AI_EMPTY_RESPONSE';
      emptyError.hint = hint;
      emptyError.diagnosis = diagnosis;
      emptyError.provider = sanitizeProvider(requestProvider);
      throw attachRequestDebug(emptyError, request, requestProvider);
    }
    if (looksUnreadable(content)) {
      const unreadableError = new Error('模型返回了不可读文本，请检查供应商编码、接口协议或响应格式配置。');
      unreadableError.statusCode = 502;
      unreadableError.code = 'AI_UNREADABLE_RESPONSE';
      unreadableError.provider = sanitizeProvider(requestProvider);
      throw attachRequestDebug(unreadableError, request, requestProvider);
    }
    // 实际模型：上游/LiteLLM 实际路由到的模型在响应体 model 字段，透传给标注层
    const actualModel = String(data?.model || '').trim() || requestProvider.model;
    return { provider: sanitizeProvider(requestProvider), content: String(content || '').trim(), raw: data, model: actualModel, requestedModel: requestProvider.model };
  } catch (error) {
    if (error?.statusCode) throw error;
    if (error?.name === 'AbortError') throw attachRequestDebug(mapProviderError('timeout', requestProvider), request, requestProvider);
    throw attachRequestDebug(mapProviderError(error, requestProvider), request, requestProvider);
  } finally {
    clearTimeout(timer);
  }
};

// Responses 空响应或协议类错误（400/404/405/422）时自动降级 Chat Completions 重试一次，
// 让中转/模型不支持 Responses 的配置也能先跑通，同时把明确改法回传给用户。
const shouldFallbackToChat = (error) => (
  error?.code === 'AI_EMPTY_RESPONSE' || [400, 404, 405, 422].includes(Number(error?.upstreamStatus || 0))
);

const loadByokProviders = async (userId, explicitProviderId = null) => {
  const where = { user_id: userId, status: 'active' };
  if (explicitProviderId) where.id = Number(explicitProviderId);
  const records = await WorkspaceAiProvider.findAll({ where, order: [['is_default','DESC'],['updatedAt','DESC']] }).catch(() => []);
  return records.map((r) => { const plain = r.toJSON(); return { id: plain.id, name: plain.name, provider: plain.provider, protocol: normalizeProtocol(plain.protocol), base_url: plain.base_url, model: plain.model, apiKey: decryptSecret(plain.encrypted_api_key), config: normalizeConfig(plain.config || {}, plain.provider, plain.protocol), is_default: plain.is_default, status: plain.status }; }).filter((x) => x.apiKey && x.base_url);
};
const buildCandidates = ({ providers, explicitModel, needVision, mode, costTier, taskTier }) => {
  const tierScore = { small: 0, medium: 1, large: 2 };
  const want = taskTier === 'small' ? 0 : taskTier === 'large' ? 2 : 1;
  const out = [];
  providers.forEach((provider, pi) => {
    const routing = provider.config?.routing || {};
    let models = routing.enabledModels?.length ? routing.enabledModels : [provider.model];
    if (provider.internal) {
      if (needVision) models = [provider.visionModel];
      else if (provider.defaultModelMode === 'manual' && provider.defaultModel) models = [provider.defaultModel, provider.model];
      else models = [...new Set([...(provider.availableModels || []).filter((m) => m !== provider.visionModel), provider.model])];
    }
    // 会话里残留的旧 BYOK 模型名不能串到别的供应商（尤其默认小安只认 xiaoan-default/vision）：
    // explicitModel 仅当属于该供应商已启用模型/默认模型时才采用，否则忽略并回落供应商自身模型。
    if (explicitModel && pi === 0 && models.includes(explicitModel)) models = [explicitModel, ...models.filter((m) => m !== explicitModel)];
    models.filter(Boolean).filter((m) => !(routing.excludedModels || []).includes(m)).forEach((model) => {
      const cls = provider.internal ? { vision: needVision, reasoning: true, tier: 'medium', price: 0 } : classifyModel(model);
      if (needVision && !cls.vision && !provider.internal) return;
      let score = pi * 10 + Math.abs(tierScore[cls.tier] - want) * 4;
      if (mode === 'manual') score = (provider.is_default ? 0 : 100) + (model === provider.model ? 0 : 50) + pi;
      else if (costTier === 'low') score += tierScore[cls.tier] * 6 + (cls.price === null ? 8 : Math.min(20, cls.price * 1000));
      else if (costTier === 'high') score += (2 - tierScore[cls.tier]) * 6;
      else score += cls.price === null ? 2 : Math.min(6, cls.price * 200);
      out.push({ provider, model, cls, score });
    });
  });
  return out.sort((a,b) => a.score - b.score);
};
const requestChatCompletion = async ({
  userId, providerId = null, model = null, messages = [], temperature = null,
  maxTokens = null, timeoutMs = null, taskTier = null, reasoningEffort = null,
  selectionMode = null, costTier = null, strictProvider = false, thinking = null, webSearch = null,
  scene = null, totalTimeoutMs = null
}) => {
  const startedAt = Date.now();
  const sceneCfg = resolveAiScene(scene, { temperature, maxTokens, timeoutMs, totalTimeoutMs, taskTier });
  temperature = sceneCfg.temperature; maxTokens = sceneCfg.maxTokens;
  timeoutMs = sceneCfg.timeoutMs; taskTier = sceneCfg.taskTier;
  // 整轮总时限：候选×重试×退避共享同一 deadline，最坏时长有界（附录 P0）
  const deadlineMs = Math.max(Number(process.env.AI_TOTAL_TIMEOUT_MS) || sceneCfg.totalTimeoutMs, 1000);
  const remainingMs = () => deadlineMs - (Date.now() - startedAt);
  const attemptTimeout = () => Math.min(timeoutMs || DEFAULT_TIMEOUT_MS, Math.max(remainingMs(), 0));
  const attempts = [];
  let providers = userId && !isDefaultAiProviderId(providerId) ? await loadByokProviders(userId, strictProvider ? providerId : null) : [];
  const selection = await getAiSelection(userId);
  const applySelection = async (prov) => {
    if (!prov?.internal) return prov;
    prov.defaultModelMode = selection.defaultModelMode; prov.defaultModel = selection.defaultModel;
    if (selection.defaultModelMode === 'auto') prov.availableModels = await listDefaultAiModels();
    return prov;
  };
  if (isDefaultAiProviderId(providerId)) {
    const fallback = defaultAiProvider();
    if (fallback) providers = [await applySelection(fallback)];
  } else if (!providerId && !strictProvider) {
    // 当前供应商明确选择：有 BYOK 默认才用它，否则只用小安，填了 BYOK 不自动切换
    const current = providers.find((x) => x.is_default);
    providers = current ? [current] : [];
  }
  if (providerId && !strictProvider) providers.sort((a,b) => (String(b.id)===String(providerId)) - (String(a.id)===String(providerId)));
  const explicit = !!strictProvider;
  if (explicit && !providers.length) throw createProviderNotFoundError();
  const routingPref = (providers.find((x) => x.is_default) || providers[0])?.config?.routing || {};
  const mode = selectionMode || routingPref.mode || 'manual';
  const tier = costTier || routingPref.costTier || 'medium';
  const effort = thinking === true ? 'high' : thinking === false ? 'low' : resolveEffort(reasoningEffort || 'auto', taskTier); // 会话开关优先，配置不再锁死推理
  const needVision = messagesNeedVision(messages);
  let candidates = buildCandidates({ providers, explicitModel: model, needVision, mode, costTier: tier, taskTier });
  const fallback = defaultAiProvider(); if (fallback) await applySelection(fallback);
  const fallbackCandidates = (!explicit && fallback && !isDefaultAiProviderId(providerId)) ? buildCandidates({ providers: [fallback], needVision, mode: 'auto', costTier: tier, taskTier }) : [];
  if (mode === 'manual' && candidates.length && !candidates[0].provider.internal) candidates = [candidates[0], ...fallbackCandidates];
  else candidates = candidates.concat(fallbackCandidates);
  if (!candidates.length) throw createAiNotConfiguredError();
  let lastError = null;
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    const requestProvider = { ...cand.provider, model: cand.model };
    const budget = effectiveMaxTokens(cand.model, effort === 'high' ? Math.max(maxTokens, 2048) : maxTokens);
    // 单候选一次完整尝试（含空响应关思考重试、Responses→Chat 协议降级），每次子尝试都受总时限约束
    const attemptCandidate = async () => {
      let result;
      try {
        try {
          result = await attemptChatCompletion(requestProvider, messages, temperature, budget, attemptTimeout(), effort, { thinking, webSearch });
        } catch (emptyError) {
          if (emptyError?.code !== 'AI_EMPTY_RESPONSE' || !(emptyError.diagnosis?.truncated || emptyError.diagnosis?.hasReasoningOnly)) throw emptyError;
          // 推理截断兜底：关思考 + 抬预算同候选重试一次
          result = await attemptChatCompletion(requestProvider, messages, temperature, Math.max(budget * 2, 4096), attemptTimeout(), 'low');
        }
      } catch (error) {
        if (requestProvider.protocol !== 'openai_responses' || !shouldFallbackToChat(error)) throw error;
        const fallbackProvider = { ...requestProvider, protocol: 'openai_chat', config: { ...(requestProvider.config || {}), endpointPath: CHAT_ENDPOINT_SUFFIX, responsePath: 'choices.0.message.content' } };
        result = await attemptChatCompletion(fallbackProvider, messages, temperature, budget, attemptTimeout(), effort, { thinking, webSearch });
        const hint = `检测到模型「${cand.model}」经 Responses API 无可用返回，已自动改用 Chat Completions 并成功。请到 AI 设置把「上游协议」改为 Chat Completions 后保存。`;
        result = { ...result, protocolFallback: { from: 'openai_responses', to: 'openai_chat', hint }, warning: hint };
      }
      return result;
    };
    let retried = false;
    for (;;) {
      if (remainingMs() < 3000) {
        const err = new Error(`小安 模型引擎整轮请求超过总时限（${Math.round(deadlineMs / 1000)} 秒），请稍后重试。`);
        err.statusCode = 504; err.code = 'AI_TOTAL_TIMEOUT'; err.attempts = attempts;
        throw err;
      }
      try {
        const result = await attemptCandidate();
        const actualModel = result.model || cand.model;
        attempts.push({ model: actualModel, requestedModel: cand.model, providerName: cand.provider.name, ok: true, retried });
        return { ...result, model: actualModel, requestedModel: cand.model,
          routing: { scene: sceneCfg.scene, mode: cand.provider.internal ? 'default-litellm' : mode, costTier: tier, reasoningEffort: effort, thinking: thinking ?? null, webSearch: !!webSearch, taskTier, needVision, model: actualModel, requestedModel: cand.model, providerName: cand.provider.name, reason: cand.provider.internal ? '小安智能路由 · LiteLLM（多免费渠道负载均衡）' : mode === 'auto' ? `自动${tier === 'low' ? '省钱' : tier === 'high' ? '质量' : '均衡'}档选模型` : '手动选定模型', fallbackFrom: i ? String(lastError?.message || '上一候选失败') : null, retried, attempts, elapsedMs: Date.now() - startedAt, deadlineMs } };
      } catch (error) {
        attempts.push({ model: cand.model, providerName: cand.provider.name, ok: false, retried, status: Number(error.upstreamStatus || error.statusCode || 0) || null, code: error.code || null });
        // 瞬时错误（429/5xx/超时/网络）：同候选退避重试 1 次，再降级下一候选
        if (!retried && isTransientAiError(error) && remainingMs() > 4000) {
          retried = true;
          const backoffMs = Math.min(error.retryAfterMs || (600 + Math.random() * 600), Math.max(remainingMs() - 3000, 0));
          if (backoffMs > 0) await sleep(backoffMs);
          continue;
        }
        lastError = error;
        const status = Number(lastError.statusCode || lastError.upstreamStatus || 0);
        if (status === 401 && mode === 'manual' && !cand.provider.internal) { lastError.attempts = attempts; throw lastError; }
        break;
      }
    }
    if (i === candidates.length - 1) { if (lastError) lastError.attempts = attempts; throw lastError; }
  }
  throw lastError || createAiNotConfiguredError();
};

const requestProviderJson = async ({
  userId,
  providerId = null,
  capability = 'text',
  method = 'POST',
  endpointPath = '',
  query = {},
  body = null,
  timeoutMs = null
}) => {
  const provider = await resolveActiveProvider(userId, providerId);
  if (!provider.apiKey) {
    const error = new Error('当前 小安 模型引擎未配置 API Key。');
    error.statusCode = 503;
    error.code = 'AI_PROVIDER_KEY_MISSING';
    error.provider = sanitizeProvider(provider);
    throw error;
  }
  if (!provider.base_url) {
    const error = new Error('小安 模型引擎 Base URL 不能为空。');
    error.statusCode = 400;
    error.code = 'AI_PROVIDER_BASE_URL_MISSING';
    error.provider = sanitizeProvider(provider);
    throw error;
  }

  const config = normalizeConfig(provider.config || {}, provider.provider, provider.protocol);
  const defaultEndpoint = capability === 'image'
    ? '/images/generations'
    : capability === 'video'
      ? '/videos'
      : capability === 'video_status'
        ? '/videos/status'
        : (provider.protocol === 'openai_responses' ? RESPONSES_ENDPOINT_SUFFIX : CHAT_ENDPOINT_SUFFIX);
  const configuredEndpoint = capability === 'image'
    ? config.imageEndpointPath
    : capability === 'video'
      ? config.videoEndpointPath
      : capability === 'video_status'
        ? config.videoStatusEndpointPath
        : null;
  const nextEndpoint = String(endpointPath || configuredEndpoint || defaultEndpoint).trim() || defaultEndpoint;
  const queryParams = Object.entries(query || {}).filter(([, value]) => value !== undefined && value !== null && value !== '');
  const queryString = queryParams.length ? `?${new URLSearchParams(queryParams).toString()}` : '';
  const request = {
    url: `${buildEndpointUrl(provider.base_url, nextEndpoint)}${queryString}`,
    endpointPath: nextEndpoint,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(config.extraHeaders || {})
    },
    body: body && typeof body === 'object' ? { ...(config.extraBody || {}), ...body } : body,
    timeoutMs: timeoutMs || config.timeoutMs || DEFAULT_TIMEOUT_MS
  };

  if (config.userAgent) request.headers['User-Agent'] = config.userAgent;
  request.headers[config.authHeader || 'Authorization'] = `${config.authPrefix ?? 'Bearer '}${provider.apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), request.timeoutMs);
  try {
    const response = await fetch(request.url, {
      method,
      headers: request.headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(request.body || {}),
      signal: controller.signal
    });
    const data = await readJsonResponse(response);
    if (!response.ok) {
      throw attachRequestDebug(mapProviderError({
        message: data?.error?.message || data?.message || data?.raw || `AI request failed (${response.status})`,
        statusCode: response.status
      }, provider), request, provider);
    }
    return {
      provider: sanitizeProvider(provider),
      data,
      raw: data,
      request: buildRequestDebug(request, provider)
    };
  } catch (error) {
    if (error?.statusCode) throw error;
    if (error?.name === 'AbortError') throw attachRequestDebug(mapProviderError('timeout', provider), request, provider);
    throw attachRequestDebug(mapProviderError(error, provider), request, provider);
  } finally {
    clearTimeout(timer);
  }
};
const requestProviderModels = async (provider) => {
  if (!provider?.apiKey) {
    const error = new Error('当前 小安 模型引擎未配置 API Key。');
    error.statusCode = 503;
    error.code = 'AI_PROVIDER_KEY_MISSING';
    error.provider = sanitizeProvider(provider);
    throw error;
  }

  if (!provider?.base_url) {
    const error = new Error('模型引擎 Base URL 不能为空。');
    error.statusCode = 400;
    error.code = 'AI_PROVIDER_BASE_URL_MISSING';
    throw error;
  }
  if (!provider.internal) validatePublicHttpUrl(provider.base_url);

  const request = buildProviderModelRequest(provider);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), request.timeoutMs || DEFAULT_TIMEOUT_MS);

  try {
    const response = await (provider.internal ? globalThis.fetch : fetch)(request.url, {
      method: 'GET',
      headers: request.headers,
      signal: controller.signal
    });
    const data = await readJsonResponse(response);

    if (!response.ok) {
      throw attachRequestDebug(mapProviderError({
        message: data?.error?.message || data?.message || data?.raw || `模型列表请求失败，状态码 ${response.status}`,
        statusCode: response.status
      }, provider), request, provider);
    }

    return {
      provider: sanitizeProvider(provider),
      models: normalizeModelList(data),
      raw: data
    };
  } catch (error) {
    if (error?.statusCode) throw error;
    if (error?.name === 'AbortError') throw attachRequestDebug(mapProviderError('timeout', provider), request, provider);
    throw attachRequestDebug(mapProviderError(error, provider), request, provider);
  } finally {
    clearTimeout(timer);
  }
};

const upsertProvider = async (userId, body = {}) => {
  const payload = normalizeProviderPayload(body);
  if (!payload.base_url) {
    const error = new Error('模型引擎 Base URL 不能为空。');
    error.statusCode = 400;
    throw error;
  }
  // SSRF：保存时先拦内网/元数据/非 http(s)（公网 http/https 均可）；请求前 safeFetch 再做 DNS 校验
  validatePublicHttpUrl(payload.base_url);
  if (payload.is_default) {
    await WorkspaceAiProvider.update({ is_default: false }, { where: { user_id: userId } });
  }

  const values = {
    user_id: userId,
    name: payload.name,
    provider: payload.provider,
    protocol: payload.protocol,
    base_url: payload.base_url,
    model: payload.model,
    config: payload.config,
    is_default: payload.is_default,
    status: payload.status
  };
  if (payload.apiKey) values.encrypted_api_key = encryptSecret(payload.apiKey);

  if (body.id) {
    const record = await WorkspaceAiProvider.findOne({ where: { id: body.id, user_id: userId } });
    if (!record) {
      const error = new Error('小安 模型引擎配置不存在。');
      error.statusCode = 404;
      throw error;
    }
    await record.update(values);
    return record;
  }

  if (!values.encrypted_api_key) values.encrypted_api_key = null;
  return WorkspaceAiProvider.create(values);
};

module.exports = {
  AI_NOT_CONFIGURED_CODE,
  DEFAULT_OPENAI_BASE_URL,
  createAiNotConfiguredError,
  providerCatalog,
  requestChatCompletion,
  requestProviderJson,
  requestProviderModels,
  resolveActiveProvider,
  sanitizeProvider,
  normalizeProviderDraft,
  upsertProvider,
  classifyModel,
  AI_SCENES,
  resolveAiScene,
  isTransientAiError,
  defaultAiStatus,
  defaultAiProvider,
  publicDefaultAiProvider,
  isDefaultAiProviderId, getAiSelection, saveAiSelection, listDefaultAiModels,
  _internals: { readAnyProviderText, normalizeModelList, isReasoningModel, effectiveMaxTokens, diagnoseEmptyResponse, buildEmptyResponseHint, shouldFallbackToChat, resolveAiScene, isTransientAiError }
};
