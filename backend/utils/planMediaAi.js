const Logger = require('./logger');
const { requestProviderJson, resolveActiveProvider } = require('./workspaceAiProviders');

const DATA_URL_PREFIX = /^data:image\/[a-zA-Z0-9.+-]+;base64,/;
const HTTP_URL_PREFIX = /^https?:\/\//i;

const normalizeText = (value = '') => String(value || '').trim();

const normalizePromptTemplate = (value = {}) => ({
  role: normalizeText(value?.role),
  task: normalizeText(value?.task),
  constraints: normalizeText(value?.constraints),
  prohibitions: normalizeText(value?.prohibitions)
});

const buildPromptSection = (title, lines = []) => {
  const values = lines.map(normalizeText).filter(Boolean);
  return values.length ? `${title}:\n${values.join('\n')}` : '';
};

const buildMediaPrompt = ({ prompt, template, roleFallback, taskLines = [], constraintLines = [], prohibitionLines = [], contextLines = [] }) => {
  const normalizedPrompt = normalizeText(prompt);
  if (!normalizedPrompt) return '';
  const normalizedTemplate = normalizePromptTemplate(template);
  return [
    buildPromptSection('角色设定', [normalizedTemplate.role || roleFallback]),
    buildPromptSection('任务描述', [normalizedTemplate.task, ...taskLines]),
    buildPromptSection('格式与风格约束', [normalizedTemplate.constraints, ...constraintLines]),
    buildPromptSection('禁止项', [normalizedTemplate.prohibitions, ...prohibitionLines]),
    buildPromptSection('上下文补充', contextLines),
    buildPromptSection('核心生成要求', [normalizedPrompt])
  ].filter(Boolean).join('\n\n').trim();
};

const createMediaError = (code, message, statusCode = 400, extras = {}) => {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  Object.assign(error, extras);
  return error;
};

const mapMediaError = (error) => {
  const message = normalizeText(error?.message || error);
  const statusCode = Number(error?.statusCode || error?.status || 0);
  if (message === 'missing_prompt') return createMediaError('missing_prompt', '请输入提示词后再试。', 400);
  if (message === 'missing_media_model') return createMediaError('missing_media_model', '当前模型引擎没有可用的媒体模型，请先选择模型。', 400);
  if (message === 'missing_video_id') return createMediaError('missing_video_id', '缺少视频任务 ID，无法查询状态。', 400);
  if (message === 'missing_video_source_image') return createMediaError('missing_video_source_image', '图生视频或关键帧动画至少需要一张参考图。', 400);
  if (message === 'video_requires_public_image_url') return createMediaError('video_requires_public_image_url', '当前视频供应商要求公网可访问的参考图 URL。', 422);
  if (message === 'image_requires_reference_image') return createMediaError('image_requires_reference_image', '请先上传参考图，再执行图生图或多图合成。', 400);
  if (/unsupported|not support|不支持/i.test(message)) return createMediaError('AI_CAPABILITY_UNSUPPORTED', '当前模型引擎不支持此媒体能力，请在模型引擎配置中设置对应端点或更换供应商。', 422, { upstreamMessage: message });
  if (/rate limit|too many requests|请求频繁/i.test(message)) return createMediaError('AI_RATE_LIMITED', '模型引擎请求过于频繁，请稍后重试。', statusCode || 429, { upstreamMessage: message });
  if (/quota|balance|billing|insufficient/i.test(message)) return createMediaError('AI_QUOTA_EXCEEDED', '当前 Mentor-X 模型引擎额度或模型权限不足。', statusCode || 402, { upstreamMessage: message });
  if (/timeout|timed out|aborted/i.test(message)) return createMediaError('AI_PROVIDER_TIMEOUT', 'AI 媒体请求超时，请稍后重试。', statusCode || 504, { upstreamMessage: message });
  if (/network|fetch failed|socket|ECONN|ENOTFOUND/i.test(message)) return createMediaError('AI_PROVIDER_NETWORK_ERROR', 'AI 媒体供应商暂时不可达，请检查网络和 Base URL。', statusCode || 502, { upstreamMessage: message });
  return createMediaError(error?.code || 'AI_MEDIA_REQUEST_FAILED', message || 'AI 媒体服务暂时不可用。', statusCode || 502, { upstreamMessage: message });
};

const normalizeModel = (model, provider) => normalizeText(model || provider?.model);

const normalizeImageSources = (images) => (Array.isArray(images) ? images : [])
  .map(normalizeText)
  .filter((item) => DATA_URL_PREFIX.test(item) || HTTP_URL_PREFIX.test(item))
  .slice(0, 6);

const normalizePublicImageSources = (images) => (Array.isArray(images) ? images : [])
  .map(normalizeText)
  .filter((item) => HTTP_URL_PREFIX.test(item))
  .slice(0, 6);

const normalizeVideoFrames = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 121;
  const clamped = Math.max(9, Math.min(441, Math.round(numeric)));
  const remainder = (clamped - 1) % 8;
  if (remainder === 0) return clamped;
  const roundedUp = clamped + (8 - remainder);
  return roundedUp <= 441 ? roundedUp : clamped - remainder;
};

const normalizeFrameRate = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(12, Math.min(30, Math.round(numeric))) : 24;
};

const buildImagePayload = (payload = {}, provider = {}) => {
  const rawPrompt = normalizeText(payload.prompt);
  if (!rawPrompt) throw mapMediaError('missing_prompt');
  const model = normalizeModel(payload.model, provider);
  if (!model) throw mapMediaError('missing_media_model');
  const inputImages = normalizeImageSources(payload.inputImages);
  const mode = ['text_to_image', 'image_to_image', 'multi_image'].includes(payload.mode)
    ? payload.mode
    : (inputImages.length > 1 ? 'multi_image' : (inputImages.length ? 'image_to_image' : 'text_to_image'));
  if (mode !== 'text_to_image' && !inputImages.length) throw mapMediaError('image_requires_reference_image');

  const prompt = buildMediaPrompt({
    prompt: rawPrompt,
    template: payload.promptTemplate,
    roleFallback: '你是一位专业视觉导演与图像提示词设计师。',
    taskLines: [`当前模式：${mode}`, '目标输出：适合当前媒体供应商的高质量图像请求。'],
    constraintLines: ['突出主体、构图、光影、材质、镜头感和风格。'],
    prohibitionLines: ['不要偏离用户给出的视觉主题。'],
    contextLines: inputImages.length ? [`参考图数量：${inputImages.length}`] : []
  });
  const request = {
    model,
    prompt,
    size: normalizeText(payload.size) || '1024x1024',
    response_format: payload.responseFormat === 'b64_json' ? 'b64_json' : 'url'
  };
  if (payload.ratio) request.ratio = normalizeText(payload.ratio);
  if (payload.negativePrompt) request.negative_prompt = normalizeText(payload.negativePrompt);
  if (inputImages.length) request.image = inputImages;
  return { request, model, mode, inputImages };
};

const buildVideoPayload = (payload = {}, provider = {}) => {
  const rawPrompt = normalizeText(payload.prompt);
  if (!rawPrompt) throw mapMediaError('missing_prompt');
  const model = normalizeModel(payload.model, provider);
  if (!model) throw mapMediaError('missing_media_model');
  const mode = ['text_to_video', 'image_to_video', 'keyframes'].includes(payload.mode) ? payload.mode : 'text_to_video';
  const inputImages = normalizePublicImageSources(payload.inputImages);
  if (mode !== 'text_to_video' && !inputImages.length) {
    throw mapMediaError(Array.isArray(payload.inputImages) && payload.inputImages.length ? 'video_requires_public_image_url' : 'missing_video_source_image');
  }

  const request = {
    model,
    prompt: buildMediaPrompt({
      prompt: rawPrompt,
      template: payload.promptTemplate,
      roleFallback: '你是一位擅长视频镜头语言和节奏控制的导演。',
      taskLines: [`当前模式：${mode}`, '目标输出：适合当前媒体供应商的视频请求。'],
      constraintLines: ['明确镜头动作、节奏变化、主体运动和光影氛围。'],
      prohibitionLines: ['不要只写静态画面。']
    }),
    width: Math.max(480, Math.min(1920, Number(payload.width) || 720)),
    height: Math.max(480, Math.min(1920, Number(payload.height) || 1280)),
    num_frames: normalizeVideoFrames(payload.numFrames),
    frame_rate: normalizeFrameRate(payload.frameRate)
  };
  if (payload.negativePrompt) request.negative_prompt = normalizeText(payload.negativePrompt);
  if (mode === 'image_to_video') request.image = inputImages[0];
  if (mode === 'keyframes') request.images = inputImages.slice(0, 6);
  return { request, model, mode, inputImages };
};

const normalizeImageResult = (data = {}, responseFormat = 'url') => {
  const items = Array.isArray(data?.data) ? data.data : (Array.isArray(data?.images) ? data.images : []);
  return items.map((item, index) => {
    const url = normalizeText(item?.url || item?.image_url || item?.output_url);
    const b64 = normalizeText(item?.b64_json || item?.base64);
    if (!url && !b64) return null;
    return {
      id: item?.id || index + 1,
      url: url || `data:image/png;base64,${b64}`,
      previewUrl: url || `data:image/png;base64,${b64}`,
      responseFormat: b64 && !url ? 'b64_json' : responseFormat
    };
  }).filter(Boolean);
};

const normalizeVideoTask = (payload = {}, fallbackModel = '') => {
  const data = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
  return {
    taskId: data?.task_id || data?.taskId || '',
    videoId: data?.video_id || data?.videoId || data?.id || '',
    status: normalizeText(data?.status) || 'queued',
    model: data?.model || data?.model_name || fallbackModel,
    url: data?.url || data?.video_url || data?.output_url || '',
    coverUrl: data?.cover_url || data?.coverUrl || '',
    progress: Number(data?.progress || 0),
    error: data?.error || data?.error_message || ''
  };
};

const generatePlanImages = async (payload = {}) => {
  try {
    const provider = await resolveActiveProvider(payload.userId, payload.providerId);
    const { request, model, mode } = buildImagePayload(payload, provider);
    const result = await requestProviderJson({
      userId: payload.userId,
      providerId: payload.providerId,
      capability: 'image',
      body: request,
      timeoutMs: 45000
    });
    return {
      items: normalizeImageResult(result.data, request.response_format),
      source: 'provider',
      status: 'ready',
      model,
      mode,
      provider: result.provider
    };
  } catch (error) {
    Logger.warn('Plan AI image generation failed', { providerId: payload.providerId || null, error: error.message });
    throw error?.code ? error : mapMediaError(error);
  }
};

const createPlanVideoTask = async (payload = {}) => {
  try {
    const provider = await resolveActiveProvider(payload.userId, payload.providerId);
    const { request, model, mode } = buildVideoPayload(payload, provider);
    const result = await requestProviderJson({
      userId: payload.userId,
      providerId: payload.providerId,
      capability: 'video',
      body: request,
      timeoutMs: 60000
    });
    return {
      ...normalizeVideoTask(result.data, model),
      source: 'provider',
      mode,
      provider: result.provider
    };
  } catch (error) {
    Logger.warn('Plan AI video task creation failed', { providerId: payload.providerId || null, error: error.message });
    throw error?.code ? error : mapMediaError(error);
  }
};

const getPlanVideoStatus = async (payload = {}) => {
  const videoId = normalizeText(payload.videoId || payload.video_id);
  if (!videoId) throw mapMediaError('missing_video_id');
  try {
    const result = await requestProviderJson({
      userId: payload.userId,
      providerId: payload.providerId,
      capability: 'video_status',
      body: { video_id: videoId, videoId, model: normalizeText(payload.model || payload.modelName) },
      timeoutMs: 30000
    });
    return {
      ...normalizeVideoTask(result.data, normalizeText(payload.model || payload.modelName)),
      source: 'provider',
      provider: result.provider
    };
  } catch (error) {
    Logger.warn('Plan AI video status lookup failed', { providerId: payload.providerId || null, videoId, error: error.message });
    throw error?.code ? error : mapMediaError(error);
  }
};

module.exports = {
  generatePlanImages,
  createPlanVideoTask,
  getPlanVideoStatus
};
