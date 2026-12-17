const {
  polishPlanBlock,
  generatePlanQuestions,
  generatePlanOutline
} = require('../utils/planAi');
const {
  generatePlanImages,
  createPlanVideoTask,
  getPlanVideoStatus
} = require('../utils/planMediaAi');
const { resolveActiveProvider } = require('../utils/workspaceAiProviders');
const { Plan, PlanAiImageTask, PlanAiVideoTask } = require('../models');

const ACTIVE_VIDEO_STATUSES = new Set(['queued', 'submitted', 'processing', 'running', 'pending']);
const COMPLETED_VIDEO_STATUSES = new Set(['completed', 'succeeded', 'success', 'done', 'ready']);
const FAILED_VIDEO_STATUSES = new Set(['failed', 'error', 'canceled', 'cancelled']);

const ACTIVE_IMAGE_STATUSES = new Set(['queued', 'processing', 'running']);
const COMPLETED_IMAGE_STATUSES = new Set(['completed', 'succeeded', 'success', 'done', 'ready']);
const FAILED_IMAGE_STATUSES = new Set(['failed', 'error', 'canceled', 'cancelled']);

const sanitizeBlocks = (blocks) => {
  if (!Array.isArray(blocks)) return [];
  return blocks.slice(0, 80).map((block, index) => ({
    id: block?.id || index + 1,
    type: block?.type || 'text',
    order: block?.order || index + 1,
    content: block?.content && typeof block.content === 'object' ? block.content : {},
    summary: block?.summary || ''
  }));
};

const respondAiError = (res, error) => {
  const status = error?.statusCode || error?.status || 500;
  const detailMessage = error?.upstreamMessage || error?.message || '模型引擎服务暂时不可用，请稍后重试。';
  return res.status(status).json({
    success: false,
    error: detailMessage,
    code: error?.code || status,
    ...(error?.message && error.message !== detailMessage ? { message: error.message } : {}),
    ...(error?.provider || error?.requestDebug || error?.upstreamMessage ? {
      data: {
        provider: error?.provider || null,
        request: error?.requestDebug || null,
        upstreamMessage: error?.upstreamMessage || null,
        statusCode: status
      }
    } : {})
  });
};

const normalizeStatus = (status, fallback = 'queued') => String(status || fallback).trim().toLowerCase();
const clampProgress = (value, fallback = 0) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(0, Math.min(100, Math.round(numeric)));
};

const createTaskId = (prefix) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
const providerStorageValue = (provider, fallback = 'provider') => String(
  provider?.name || provider?.provider || provider?.id || fallback
).slice(0, 32);

const pushTimelineEvent = (timeline, payload) => {
  const nextTimeline = Array.isArray(timeline) ? [...timeline] : [];
  const previous = nextTimeline[nextTimeline.length - 1];
  const event = {
    id: payload.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type: payload.type || 'status',
    status: payload.status || 'queued',
    progress: clampProgress(payload.progress, 0),
    message: payload.message || '',
    occurredAt: payload.occurredAt || new Date().toISOString()
  };

  if (
    previous &&
    previous.type === event.type &&
    previous.status === event.status &&
    previous.message === event.message &&
    clampProgress(previous.progress, 0) === event.progress
  ) {
    return nextTimeline;
  }

  nextTimeline.push(event);
  return nextTimeline.slice(-40);
};

const buildImageTimelineMessage = (status, progress = 0, task = null) => {
  if (COMPLETED_IMAGE_STATUSES.has(status)) return '图片生成完成';
  if (FAILED_IMAGE_STATUSES.has(status)) return task?.error || '图片生成失败';
  if (ACTIVE_IMAGE_STATUSES.has(status)) {
    return progress > 0 ? `图片生成中（${progress}%）` : '图片任务处理中';
  }
  return `图片任务状态更新为 ${status}`;
};

const buildVideoTimelineMessage = (status, progress = 0, task = null) => {
  if (COMPLETED_VIDEO_STATUSES.has(status)) return '视频生成完成';
  if (FAILED_VIDEO_STATUSES.has(status)) return task?.error || '视频生成失败';
  if (ACTIVE_VIDEO_STATUSES.has(status)) {
    return progress > 0 ? `视频生成中（${progress}%）` : '视频任务处理中';
  }
  return `视频任务状态更新为 ${status}`;
};

const serializeImageTask = (task) => ({
  id: task.id,
  planId: task.plan_id,
  provider: task.provider,
  taskId: task.task_id,
  model: task.model,
  mode: task.mode,
  prompt: task.prompt,
  negativePrompt: task.negative_prompt || '',
  size: task.size || '',
  ratio: task.ratio || '',
  sourceImages: Array.isArray(task.source_images) ? task.source_images : [],
  status: task.status,
  progress: clampProgress(task.progress, 0),
  items: Array.isArray(task.items) ? task.items : [],
  error: task.error_message || '',
  timeline: Array.isArray(task.timeline) ? task.timeline : [],
  createdAt: task.createdAt,
  updatedAt: task.updatedAt,
  lastCheckedAt: task.last_checked_at,
  completedAt: task.completed_at,
  failedAt: task.failed_at,
  metadata: task.metadata || {},
  source: task.provider
});

const serializeVideoTask = (task) => ({
  id: task.id,
  planId: task.plan_id,
  provider: task.provider,
  taskId: task.task_id,
  videoId: task.video_id,
  model: task.model,
  mode: task.mode,
  prompt: task.prompt,
  negativePrompt: task.negative_prompt || '',
  width: task.width,
  height: task.height,
  numFrames: task.num_frames,
  frameRate: task.frame_rate,
  sourceImages: Array.isArray(task.source_images) ? task.source_images : [],
  status: task.status,
  progress: clampProgress(task.progress, 0),
  url: task.output_url || '',
  coverUrl: task.cover_url || '',
  error: task.error_message || '',
  timeline: Array.isArray(task.timeline) ? task.timeline : [],
  lastCheckedAt: task.last_checked_at,
  completedAt: task.completed_at,
  failedAt: task.failed_at,
  createdAt: task.createdAt,
  updatedAt: task.updatedAt,
  metadata: task.metadata || {},
  source: task.provider
});

const findOwnedPlan = async (planId, userId) => {
  if (!planId) return null;
  return Plan.findOne({ where: { id: planId, user_id: userId } });
};

const destroyOwnedTask = async ({ Model, userId, taskId, notFoundMessage }) => {
  if (!taskId) return null;
  const record = await Model.findOne({
    where: {
      user_id: userId,
      task_id: taskId
    }
  });

  if (!record) {
    const error = new Error(notFoundMessage);
    error.statusCode = 404;
    throw error;
  }

  await record.destroy();
  return record;
};

const persistImageTask = async ({
  existingTask = null,
  userId,
  planId = null,
  requestPayload = {},
  result = {},
  statusOverride = null,
  progressOverride = null,
  timelineMessage = '',
  eventType = 'status',
  appendCreatedEvent = false
}) => {
  const record = existingTask || await PlanAiImageTask.findOne({
    where: {
      user_id: userId,
      task_id: result.taskId || requestPayload.taskId || existingTask?.task_id || ''
    }
  });

  const status = normalizeStatus(statusOverride || result.status || record?.status, 'queued');
  const progress = clampProgress(progressOverride ?? result.progress ?? record?.progress, status === 'queued' ? 0 : 15);
  let timeline = Array.isArray(record?.timeline) ? record.timeline : [];

  if (appendCreatedEvent || !record) {
    timeline = pushTimelineEvent(timeline, {
      type: 'created',
      status,
      progress,
      message: '图片任务已创建'
    });
  }

  if (timelineMessage) {
    timeline = pushTimelineEvent(timeline, {
      type: eventType,
      status,
      progress,
      message: timelineMessage
    });
  }

  const payload = {
    user_id: userId,
    plan_id: planId || record?.plan_id || null,
    provider: providerStorageValue(result.provider, record?.provider || 'provider'),
    task_id: result.taskId || requestPayload.taskId || record?.task_id || createTaskId('imgtask'),
    model: result.model || requestPayload.model || record?.model || '',
    mode: result.mode || requestPayload.mode || record?.mode || 'text_to_image',
    prompt: requestPayload.prompt || record?.prompt || '',
    negative_prompt: requestPayload.negativePrompt ?? requestPayload.negative_prompt ?? record?.negative_prompt ?? '',
    size: requestPayload.size || record?.size || '1024x1024',
    ratio: requestPayload.ratio || record?.ratio || '',
    source_images: Array.isArray(requestPayload.inputImages) && requestPayload.inputImages.length
      ? requestPayload.inputImages
      : (Array.isArray(record?.source_images) ? record.source_images : []),
    status,
    progress,
    items: Array.isArray(result.items) && result.items.length ? result.items : (Array.isArray(record?.items) ? record.items : []),
    error_message: result.error || record?.error_message || '',
    timeline,
    metadata: {
      ...(record?.metadata || {}),
      source: result.source || 'provider',
      provider: result.provider || record?.metadata?.provider || null
    },
    last_checked_at: new Date()
  };

  if (COMPLETED_IMAGE_STATUSES.has(status)) {
    payload.completed_at = record?.completed_at || new Date();
    payload.failed_at = null;
  } else if (FAILED_IMAGE_STATUSES.has(status)) {
    payload.failed_at = new Date();
    payload.completed_at = null;
  }

  let task = record;
  if (!task) {
    task = await PlanAiImageTask.create(payload);
  } else {
    await task.update(payload);
  }

  return task;
};

const persistVideoTask = async ({
  existingTask = null,
  userId,
  planId = null,
  requestPayload = {},
  result = {},
  appendCreatedEvent = false
}) => {
  const now = new Date();
  const normalizedStatus = normalizeStatus(result.status, 'queued');
  const progress = clampProgress(result.progress, 0);
  const sourceImages = Array.isArray(requestPayload.inputImages) ? requestPayload.inputImages : [];

  const record = existingTask || await PlanAiVideoTask.findOne({
    where: {
      user_id: userId,
      video_id: result.videoId || result.video_id || result.taskId || result.task_id
    }
  });

  const timelineBase = Array.isArray(record?.timeline) ? record.timeline : [];
  let timeline = timelineBase;

  if (appendCreatedEvent || !record) {
    timeline = pushTimelineEvent(timeline, {
      type: 'created',
      status: normalizedStatus,
      progress,
      message: '视频任务已创建'
    });
  }

  const previousStatus = normalizeStatus(record?.status, 'queued');
  const previousProgress = clampProgress(record?.progress, 0);
  const previousUrl = String(record?.output_url || '').trim();
  const previousError = String(record?.error_message || '').trim();

  if (record && normalizedStatus !== previousStatus) {
    timeline = pushTimelineEvent(timeline, {
      type: 'status',
      status: normalizedStatus,
      progress,
      message: buildVideoTimelineMessage(normalizedStatus, progress, result)
    });
  } else if (record && progress > previousProgress && (progress >= 100 || progress - previousProgress >= 10)) {
    timeline = pushTimelineEvent(timeline, {
      type: 'progress',
      status: normalizedStatus,
      progress,
      message: buildVideoTimelineMessage(normalizedStatus, progress, result)
    });
  }

  if (record && result.url && result.url !== previousUrl) {
    timeline = pushTimelineEvent(timeline, {
      type: 'result',
      status: normalizedStatus,
      progress: 100,
      message: '视频结果已返回'
    });
  }

  if (record && result.error && result.error !== previousError) {
    timeline = pushTimelineEvent(timeline, {
      type: 'error',
      status: normalizedStatus,
      progress,
      message: result.error
    });
  }

  const payload = {
    user_id: userId,
    plan_id: planId || record?.plan_id || null,
    provider: providerStorageValue(result.provider, record?.provider || 'provider'),
    task_id: result.taskId || result.task_id || record?.task_id || '',
    video_id: result.videoId || result.video_id || record?.video_id || '',
    model: result.model || requestPayload.model || record?.model || '',
    mode: result.mode || requestPayload.mode || record?.mode || 'text_to_video',
    prompt: requestPayload.prompt || record?.prompt || '',
    negative_prompt: requestPayload.negativePrompt ?? requestPayload.negative_prompt ?? record?.negative_prompt ?? '',
    width: Number(requestPayload.width || record?.width || 0) || null,
    height: Number(requestPayload.height || record?.height || 0) || null,
    num_frames: Number(requestPayload.numFrames || requestPayload.num_frames || record?.num_frames || 0) || null,
    frame_rate: Number(requestPayload.frameRate || requestPayload.frame_rate || record?.frame_rate || 0) || null,
    source_images: sourceImages.length ? sourceImages : (Array.isArray(record?.source_images) ? record.source_images : []),
    status: normalizedStatus,
    progress,
    output_url: result.url || record?.output_url || '',
    cover_url: result.coverUrl || result.cover_url || record?.cover_url || '',
    error_message: result.error || record?.error_message || '',
    timeline,
    metadata: {
      ...(record?.metadata || {}),
      source: result.source || 'provider',
      provider: result.provider || record?.metadata?.provider || null
    },
    last_checked_at: now
  };

  if (COMPLETED_VIDEO_STATUSES.has(normalizedStatus)) {
    payload.completed_at = record?.completed_at || now;
    payload.failed_at = null;
  } else if (FAILED_VIDEO_STATUSES.has(normalizedStatus)) {
    payload.failed_at = now;
    payload.completed_at = null;
  }

  let task = record;
  if (!task) {
    task = await PlanAiVideoTask.create(payload);
  } else {
    await task.update(payload);
  }

  return task;
};

const runImageTaskInBackground = async ({ taskId, userId, planId, requestPayload }) => {
  let task = await PlanAiImageTask.findOne({
    where: {
      user_id: userId,
      task_id: taskId
    }
  });

  if (!task) return;

  try {
    task = await persistImageTask({
      existingTask: task,
      userId,
      planId,
      requestPayload,
      result: { taskId, model: requestPayload.model, mode: requestPayload.mode, source: 'provider' },
      statusOverride: 'processing',
      progressOverride: 20,
      timelineMessage: '图片任务已提交到当前模型引擎',
      eventType: 'status'
    });

    task = await persistImageTask({
      existingTask: task,
      userId,
      planId,
      requestPayload,
      result: { taskId, model: requestPayload.model, mode: requestPayload.mode, source: 'provider' },
      statusOverride: 'processing',
      progressOverride: 65,
      timelineMessage: '正在等待当前模型引擎返回图片结果',
      eventType: 'progress'
    });

    const result = await generatePlanImages(requestPayload);

    await persistImageTask({
      existingTask: task,
      userId,
      planId,
      requestPayload,
      result: {
        ...result,
        taskId,
        status: 'completed',
        progress: 100
      },
      statusOverride: 'completed',
      progressOverride: 100,
      timelineMessage: '图片生成完成',
      eventType: 'result'
    });
  } catch (error) {
    await persistImageTask({
      existingTask: task,
      userId,
      planId,
      requestPayload,
      result: {
        taskId,
        model: requestPayload.model,
        mode: requestPayload.mode,
        source: 'provider',
        error: error?.message || '图片生成失败'
      },
      statusOverride: 'failed',
      progressOverride: 100,
      timelineMessage: error?.message || '图片生成失败',
      eventType: 'error'
    });
  }
};

exports.polish = async (req, res, next) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) {
      return res.status(400).json({ success: false, error: '需要提供要润色的文本。', code: 400 });
    }

    const result = await polishPlanBlock({
      userId: req.userId,
      providerId: req.body.providerId || req.body.provider_id || null,
      title: req.body.title || '',
      status: req.body.status || 'not_started',
      priority: req.body.priority || 'medium',
      planType: req.body.planType || req.body.type || 'project',
      dueDate: req.body.dueDate || req.body.due_date || '',
      blockType: req.body.blockType || 'text',
      instruction: req.body.instruction || '',
      promptTemplate: req.body.promptTemplate || req.body.aiTemplate || null,
      blocks: sanitizeBlocks(req.body.blocks),
      text
    });

    return res.json({
      success: true,
      data: result,
      message: 'AI 润色完成'
    });
  } catch (error) {
    return respondAiError(res, error);
  }
};

exports.questions = async (req, res, next) => {
  try {
    const result = await generatePlanQuestions({
      userId: req.userId,
      providerId: req.body.providerId || req.body.provider_id || null,
      title: req.body.title || '',
      status: req.body.status || 'not_started',
      priority: req.body.priority || 'medium',
      planType: req.body.planType || req.body.type || 'project',
      dueDate: req.body.dueDate || req.body.due_date || '',
      promptTemplate: req.body.promptTemplate || req.body.aiTemplate || null,
      blocks: sanitizeBlocks(req.body.blocks)
    });

    return res.json({
      success: true,
      data: result,
      message: 'AI 提问生成完成'
    });
  } catch (error) {
    return respondAiError(res, error);
  }
};

exports.outline = async (req, res, next) => {
  try {
    const prompt = String(req.body.prompt || '').trim();
    if (!prompt) {
      return res.status(400).json({ success: false, error: '需要提供计划描述。', code: 400 });
    }

    const result = await generatePlanOutline({
      userId: req.userId,
      providerId: req.body.providerId || req.body.provider_id || null,
      prompt,
      title: req.body.title || '',
      status: req.body.status || 'not_started',
      priority: req.body.priority || 'medium',
      planType: req.body.planType || req.body.type || 'project',
      dueDate: req.body.dueDate || req.body.due_date || '',
      promptTemplate: req.body.promptTemplate || req.body.aiTemplate || null
    });

    return res.json({
      success: true,
      data: result,
      message: 'AI 大纲生成完成'
    });
  } catch (error) {
    return respondAiError(res, error);
  }
};

exports.image = async (req, res) => {
  try {
    const prompt = String(req.body.prompt || '').trim();
    if (!prompt) {
      return res.status(400).json({ success: false, error: '需要提供图片生成提示词。', code: 400 });
    }

    const planId = req.body.planId ? Number(req.body.planId) : null;
    if (planId) {
      const plan = await findOwnedPlan(planId, req.userId);
      if (!plan) {
        return res.status(404).json({ success: false, error: '计划不存在。', code: 404 });
      }
    }

    const requestPayload = {
      userId: req.userId,
      providerId: req.body.providerId || req.body.provider_id || null,
      taskId: createTaskId('imgtask'),
      model: req.body.model,
      mode: req.body.mode,
      prompt,
      promptTemplate: req.body.promptTemplate || req.body.aiTemplate || null,
      size: req.body.size,
      ratio: req.body.ratio,
      negativePrompt: req.body.negativePrompt,
      responseFormat: req.body.responseFormat,
      inputImages: Array.isArray(req.body.inputImages) ? req.body.inputImages : []
    };
    const provider = await resolveActiveProvider(req.userId, requestPayload.providerId);
    requestPayload.model = requestPayload.model || provider.model;
    if (!requestPayload.model) {
      const error = new Error('当前 Mentor-X 模型引擎尚未选择模型。');
      error.statusCode = 422;
      error.code = 'AI_MODEL_NOT_CONFIGURED';
      error.provider = provider;
      throw error;
    }
    requestPayload.providerName = provider.name;

    const task = await persistImageTask({
      userId: req.userId,
      planId,
      requestPayload,
      result: {
        taskId: requestPayload.taskId,
        model: requestPayload.model,
        mode: requestPayload.mode,
        status: 'queued',
        progress: 0,
        source: 'provider',
        provider
      },
      statusOverride: 'queued',
      progressOverride: 0,
      appendCreatedEvent: true
    });

    setImmediate(() => {
      runImageTaskInBackground({
        taskId: requestPayload.taskId,
        userId: req.userId,
        planId,
        requestPayload
      }).catch(() => {});
    });

    return res.json({
      success: true,
      data: serializeImageTask(task),
      message: 'AI 图片任务已创建'
    });
  } catch (error) {
    return respondAiError(res, error);
  }
};

exports.imageStatus = async (req, res, next) => {
  try {
    const taskId = String(req.body.taskId || req.query.taskId || '').trim();
    if (!taskId) {
      return res.status(400).json({ success: false, error: '需要提供图片任务 ID。', code: 400 });
    }

    const task = await PlanAiImageTask.findOne({
      where: {
        user_id: req.userId,
        task_id: taskId
      }
    });

    if (!task) {
      return res.status(404).json({ success: false, error: '图片任务不存在。', code: 404 });
    }

    return res.json({
      success: true,
      data: serializeImageTask(task),
      message: 'AI 图片状态获取成功'
    });
  } catch (error) {
    return next(error);
  }
};

exports.imageHistory = async (req, res, next) => {
  try {
    const limit = Math.max(1, Math.min(Number(req.query.limit || 12), 30));
    const planId = req.query.planId ? Number(req.query.planId) : null;

    if (planId) {
      const plan = await findOwnedPlan(planId, req.userId);
      if (!plan) {
        return res.status(404).json({ success: false, error: '计划不存在。', code: 404 });
      }
    }

    const tasks = await PlanAiImageTask.findAll({
      where: {
        user_id: req.userId,
        ...(planId ? { plan_id: planId } : {})
      },
      order: [['updatedAt', 'DESC']],
      limit
    });

    return res.json({
      success: true,
      data: tasks.map(serializeImageTask),
      message: 'AI 图片任务历史获取成功'
    });
  } catch (error) {
    return next(error);
  }
};

exports.deleteImageHistory = async (req, res, next) => {
  try {
    const taskId = String(req.params.taskId || '').trim();
    if (!taskId) {
      return res.status(400).json({ success: false, error: '需要提供图片任务 ID。', code: 400 });
    }

    await destroyOwnedTask({
      Model: PlanAiImageTask,
      userId: req.userId,
      taskId,
      notFoundMessage: '图片任务不存在。'
    });

    return res.json({
      success: true,
      message: 'AI 图片任务历史已删除'
    });
  } catch (error) {
    return next(error);
  }
};

exports.video = async (req, res) => {
  try {
    const prompt = String(req.body.prompt || '').trim();
    if (!prompt) {
      return res.status(400).json({ success: false, error: '需要提供视频生成提示词。', code: 400 });
    }

    const planId = req.body.planId ? Number(req.body.planId) : null;
    if (planId) {
      const plan = await findOwnedPlan(planId, req.userId);
      if (!plan) {
        return res.status(404).json({ success: false, error: '计划不存在。', code: 404 });
      }
    }

    const requestPayload = {
      userId: req.userId,
      providerId: req.body.providerId || req.body.provider_id || null,
      model: req.body.model,
      mode: req.body.mode,
      prompt,
      promptTemplate: req.body.promptTemplate || req.body.aiTemplate || null,
      negativePrompt: req.body.negativePrompt,
      width: req.body.width,
      height: req.body.height,
      numFrames: req.body.numFrames,
      frameRate: req.body.frameRate,
      inputImages: Array.isArray(req.body.inputImages) ? req.body.inputImages : []
    };

    const result = await createPlanVideoTask(requestPayload);
    const task = await persistVideoTask({
      userId: req.userId,
      planId,
      requestPayload,
      result,
      appendCreatedEvent: true
    });

    return res.json({
      success: true,
      data: serializeVideoTask(task),
      message: 'AI 视频任务已创建'
    });
  } catch (error) {
    return respondAiError(res, error);
  }
};

exports.videoStatus = async (req, res) => {
  try {
    const videoId = String(req.body.videoId || req.query.videoId || '').trim();
    if (!videoId) {
      return res.status(400).json({ success: false, error: '需要提供视频任务 ID。', code: 400 });
    }

    const existingTask = await PlanAiVideoTask.findOne({
      where: {
        user_id: req.userId,
        video_id: videoId
      }
    });

    const result = await getPlanVideoStatus({
      userId: req.userId,
      providerId: req.body.providerId || req.body.provider_id || null,
      videoId,
      model: req.body.model || req.query.model || existingTask?.model
    });

    const task = await persistVideoTask({
      existingTask,
      userId: req.userId,
      planId: existingTask?.plan_id || null,
      requestPayload: {
        model: req.body.model || req.query.model || existingTask?.model,
        mode: existingTask?.mode,
        prompt: existingTask?.prompt,
        negativePrompt: existingTask?.negative_prompt,
        width: existingTask?.width,
        height: existingTask?.height,
        numFrames: existingTask?.num_frames,
        frameRate: existingTask?.frame_rate,
        inputImages: Array.isArray(existingTask?.source_images) ? existingTask.source_images : []
      },
      result
    });

    return res.json({
      success: true,
      data: serializeVideoTask(task),
      message: 'AI 视频状态获取成功'
    });
  } catch (error) {
    return respondAiError(res, error);
  }
};

exports.videoHistory = async (req, res, next) => {
  try {
    const limit = Math.max(1, Math.min(Number(req.query.limit || 12), 30));
    const planId = req.query.planId ? Number(req.query.planId) : null;

    if (planId) {
      const plan = await findOwnedPlan(planId, req.userId);
      if (!plan) {
        return res.status(404).json({ success: false, error: '计划不存在。', code: 404 });
      }
    }

    const tasks = await PlanAiVideoTask.findAll({
      where: {
        user_id: req.userId,
        ...(planId ? { plan_id: planId } : {})
      },
      order: [['updatedAt', 'DESC']],
      limit
    });

    return res.json({
      success: true,
      data: tasks.map(serializeVideoTask),
      message: 'AI 视频任务历史获取成功'
    });
  } catch (error) {
    return next(error);
  }
};

exports.deleteVideoHistory = async (req, res, next) => {
  try {
    const taskId = String(req.params.taskId || '').trim();
    if (!taskId) {
      return res.status(400).json({ success: false, error: '需要提供视频任务 ID。', code: 400 });
    }

    await destroyOwnedTask({
      Model: PlanAiVideoTask,
      userId: req.userId,
      taskId,
      notFoundMessage: '视频任务不存在。'
    });

    return res.json({
      success: true,
      message: 'AI 视频任务历史已删除'
    });
  } catch (error) {
    return next(error);
  }
};
