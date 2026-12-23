const { WorkspaceAiProvider } = require('../models');
const {
  normalizeProviderDraft,
  providerCatalog,
  requestChatCompletion,
  requestProviderModels,
  resolveActiveProvider,
  sanitizeProvider,
  upsertProvider,
  defaultAiStatus,
  defaultAiProvider,
  publicDefaultAiProvider,
  isDefaultAiProviderId, getAiSelection, saveAiSelection
} = require('../utils/workspaceAiProviders');
const { recordWorkspaceEvent } = require('../utils/workspaceOps');

const redactPayload = (body = {}) => ({
  ...body,
  apiKey: body.apiKey ? '[REDACTED]' : undefined,
  api_key: body.api_key ? '[REDACTED]' : undefined
});

const hasOwn = (source, key) => Object.prototype.hasOwnProperty.call(source || {}, key);

const buildProviderDebug = (error = {}) => {
  if (!error.requestDebug) return undefined;
  return {
    upstreamMessage: error.upstreamMessage || null,
    statusCode: error.statusCode || error.status || null,
    provider: error.requestDebug.provider,
    protocol: error.requestDebug.protocol,
    base_url: error.requestDebug.base_url,
    endpointPath: error.requestDebug.endpointPath,
    requestUrl: error.requestDebug.requestUrl,
    model: error.requestDebug.model,
    hint: error.hint || null,
    diagnosis: error.diagnosis || null,
    protocolFallback: error.protocolFallback || null
  };
};

const listProviders = async (req, res, next) => {
  try {
    const providers = await WorkspaceAiProvider.findAll({
      where: { user_id: req.userId },
      order: [['is_default', 'DESC'], ['updatedAt', 'DESC']]
    });

    const byokProviders = providers.map(sanitizeProvider);
    const byokDefault = byokProviders.find((provider) => provider.is_default && provider.status === 'active') || null;
    const officialDefault = publicDefaultAiProvider(!byokDefault);
    const sanitizedProviders = officialDefault ? [officialDefault, ...byokProviders] : byokProviders;
    const defaultProvider = sanitizedProviders.find((provider) => provider.is_default && provider.status === 'active') || null;

    res.json({
      success: true,
      data: {
        providers: sanitizedProviders,
        defaultProvider,
        defaultAi: defaultAiStatus(), selection: await getAiSelection(req.userId), currentProviderId: defaultProvider?.id || 'default-litellm',
        status: (defaultProvider || defaultAiStatus().configured) ? 'configured' : 'not_configured',
        catalog: providerCatalog()
      },
      message: '小安 模型引擎配置获取成功',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

const saveProvider = async (req, res) => {
  try {
    const provider = await upsertProvider(req.userId, req.body);
    await recordWorkspaceEvent({
      userId: req.userId,
      clientMutationId: req.body.clientMutationId,
      eventType: req.body.id ? 'workspace.ai_provider.update' : 'workspace.ai_provider.create',
      entityType: 'workspace_ai_provider',
      entityId: provider.id,
      action: req.body.id ? 'update' : 'create',
      after: null,
      payload: redactPayload(req.body),
      riskLevel: 'medium'
    });

    res.status(req.body.id ? 200 : 201).json({
      success: true,
      data: sanitizeProvider(provider),
      message: req.body.id ? '模型引擎配置已更新' : '模型引擎配置已创建',
      code: req.body.id ? 200 : 201
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      error: error.message || '保存模型引擎配置失败。',
      code: error.code || error.statusCode || 500
    });
  }
};

const updateProvider = async (req, res, next) => {
  req.body.id = req.params.id;
  return saveProvider(req, res, next);
};

const deleteProvider = async (req, res, next) => {
  try {
    if (isDefaultAiProviderId(req.params.id)) {
      return res.status(400).json({ success: false, error: '默认供应商「小安」不可删除。', code: 400 });
    }
    const provider = await WorkspaceAiProvider.findOne({ where: { id: req.params.id, user_id: req.userId } });
    if (!provider) {
      return res.status(404).json({ success: false, error: '小安 模型引擎配置不存在。', code: 404 });
    }

    const before = sanitizeProvider(provider);
    const wasDefault = !!provider.is_default;
    await provider.destroy(); // 真删除；删的是默认供应商时不提升其它 BYOK，默认回落官方小安（listProviders 逻辑）
    await recordWorkspaceEvent({
      userId: req.userId,
      eventType: 'workspace.ai_provider.delete',
      entityType: 'workspace_ai_provider',
      entityId: provider.id,
      action: 'delete',
      before,
      after: null,
      payload: {},
      riskLevel: 'medium'
    });

    res.json({
      success: true,
      data: { id: before.id, deleted: true, wasDefault, defaultFallback: wasDefault ? 'official-default' : null },
      message: wasDefault ? '供应商已删除，默认已回落小安' : '供应商已删除',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

const testProvider = async (req, res) => {
  const providerId = isDefaultAiProviderId(req.params.id) ? req.params.id : Number(req.params.id);
  if (!isDefaultAiProviderId(providerId) && (!Number.isInteger(providerId) || providerId <= 0)) {
    return res.status(404).json({ success: false, error: '小安 模型引擎配置不存在。', code: 404 });
  }

  try {
    const result = await requestChatCompletion({
      userId: req.userId,
      providerId, strictProvider: true,
      messages: [
        { role: 'system', content: '你是 HabitLearner 的 HabitLearner 模型引擎连通性测试助手。只用中文回复一句话。' },
        { role: 'user', content: '请回复：连接正常。' }
      ],
      scene: 'test' // 0 / 1024，推理模型预算下限由 effectiveMaxTokens 保障
    });

    await WorkspaceAiProvider.update({
      last_tested_at: new Date(),
      last_error: null
    }, {
      where: { id: providerId, user_id: req.userId }
    });

    res.json({
      success: true,
      data: {
        provider: result.provider,
        model: result.model || null,
        sample: result.content || '连接正常。', routing: result.routing || null,
        ...(result.protocolFallback ? { protocolFallback: result.protocolFallback, warning: result.warning } : {})
      },
      message: result.protocolFallback ? '连接正常，但协议需要调整' : '供应商连接正常',
      code: 200
    });
  } catch (error) {
    await WorkspaceAiProvider.update({
      last_tested_at: new Date(),
      last_error: error.message
    }, {
      where: { id: providerId, user_id: req.userId }
    }).catch(() => {});

    res.status(error.statusCode || 500).json({
      success: false,
      error: error.upstreamMessage || error.message || '供应商连接测试失败。',
      code: error.code || error.statusCode || 500,
      ...(error.upstreamMessage && error.message !== error.upstreamMessage ? { message: error.message } : {}),
      data: buildProviderDebug(error)
    });
  }
};

const listProviderModels = async (req, res) => {
  try {
    let provider = null;
    const rawProviderId = req.body.id || req.query.id || '';
    const providerId = Number(rawProviderId || 0);

    if (isDefaultAiProviderId(rawProviderId)) {
      provider = defaultAiProvider();
      if (!provider) {
        const error = new Error('尚未配置 小安 模型引擎。');
        error.statusCode = 428;
        error.code = 'AI_NOT_CONFIGURED';
        throw error;
      }
    } else if (Number.isInteger(providerId) && providerId > 0) {
      provider = await resolveActiveProvider(req.userId, providerId);
      const body = req.body || {};
      const shouldMergeDraft = [
        'name',
        'provider',
        'protocol',
        'upstreamProtocol',
        'upstream_protocol',
        'accessMode',
        'access_mode',
        'base_url',
        'baseUrl',
        'apiKey',
        'api_key',
        'config'
      ].some((key) => hasOwn(body, key));

      const draft = shouldMergeDraft ? normalizeProviderDraft(body) : null;
      provider = {
        ...provider,
        name: draft?.name || provider.name,
        provider: draft?.provider || provider.provider,
        protocol: draft?.protocol || provider.protocol,
        base_url: draft?.base_url || provider.base_url,
        config: {
          ...(provider.config || {}),
          ...(draft?.config || {})
        },
        apiKey: draft?.apiKey || provider.apiKey
      };
    } else {
      provider = normalizeProviderDraft(req.body || {});
    }

    const result = await requestProviderModels(provider);

    res.json({
      success: true,
      data: {
        provider: result.provider,
        models: result.models
      },
      message: result.models.length ? '模型列表获取成功' : '上游未返回可用模型',
      code: 200
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      error: error.upstreamMessage || error.message || '获取模型列表失败。',
      code: error.code || error.statusCode || 500,
      ...(error.upstreamMessage && error.message !== error.upstreamMessage ? { message: error.message } : {}),
      data: buildProviderDebug(error)
    });
  }
};

const updateSelection = async (req, res, next) => {
  try {
    const { currentProviderId, defaultModelMode, defaultModel } = req.body || {};
    if (currentProviderId !== undefined) {
      if (isDefaultAiProviderId(currentProviderId)) {
        await WorkspaceAiProvider.update({ is_default: false }, { where: { user_id: req.userId } });
      } else {
        const target = await WorkspaceAiProvider.findOne({ where: { id: Number(currentProviderId), user_id: req.userId, status: 'active' } });
        if (!target) return res.status(404).json({ success: false, error: '供应商不存在或已停用。', code: 404 });
        await WorkspaceAiProvider.update({ is_default: false }, { where: { user_id: req.userId } });
        await target.update({ is_default: true });
      }
    }
    const selection = await saveAiSelection(req.userId, {
      ...(currentProviderId !== undefined ? { currentProviderId: String(currentProviderId) } : {}),
      ...(defaultModelMode !== undefined ? { defaultModelMode: defaultModelMode === 'manual' ? 'manual' : 'auto' } : {}),
      ...(defaultModel !== undefined ? { defaultModel: String(defaultModel || '').trim().slice(0, 120) } : {})
    });
    res.json({ success: true, data: { selection }, message: '当前供应商已保存', code: 200 });
  } catch (e) { next(e); }
};
module.exports = { updateSelection,
  deleteProvider,
  listProviderModels,
  listProviders,
  saveProvider,
  testProvider,
  updateProvider
};
