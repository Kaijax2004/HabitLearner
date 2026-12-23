import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { listAiProviderModels, listAiProviders } from '@/api/workspace'

const storage = typeof window !== 'undefined'
  ? window.localStorage
  : {
      _data: {},
      getItem(key) { return this._data[key] || null },
      setItem(key, value) { this._data[key] = String(value) },
      removeItem(key) { delete this._data[key] }
    }

const PROVIDER_KEY = 'workspaceAiProviderId'
const MODEL_KEY = 'workspaceAiSelectedModel'
const MODEL_OPTIONS_KEY = 'workspaceAiModelOptions'
const MODEL_PROVIDER_KEY = 'workspaceAiModelProviderId'
const DEEP_THINKING_KEY = 'workspaceAiDeepThinking'
const WEB_SEARCH_KEY = 'workspaceAiWebSearch'
// main v1.9.30 会话开关的旧 localStorage key：合并后读作兜底、写时双写，老用户开关状态不丢
const LEGACY_THINKING_KEY = 'hl-ai-thinking'
const LEGACY_WEB_SEARCH_KEY = 'hl-ai-websearch'

// 官方默认供应商（免费）：后端列表未返回默认项时前端兜底展示，保证默认供应商始终在列表里。
export const OFFICIAL_DEFAULT_PROVIDER = {
  id: 'default-litellm',
  name: '小安',
  model: 'xiaoan-default',
  is_default: true,
  is_official_default: true,
  is_free: true,
  status: 'active'
}

const readJson = (key, fallback) => {
  try {
    const value = JSON.parse(storage.getItem(key) || '')
    return value ?? fallback
  } catch {
    return fallback
  }
}

const normalizeOptions = (items = []) => items.map((item) => {
  const id = String(item?.id || item?.value || item?.name || '').trim()
  return id ? { id, value: id, label: String(item?.name || item?.label || id).trim() } : null
}).filter(Boolean)

export const useWorkspaceAiStore = defineStore('workspaceAi', () => {
  const selectedProviderId = ref(storage.getItem(PROVIDER_KEY) || '')
  const selectedModel = ref(storage.getItem(MODEL_KEY) || '')
  const modelOptions = ref(normalizeOptions(readJson(MODEL_OPTIONS_KEY, [])))
  const modelProviderId = ref(storage.getItem(MODEL_PROVIDER_KEY) || '')
  const modelsLoading = ref(false)
  const modelsError = ref('')
  // 会话级双开关：深度思考 / 联网搜索，随开随关、随会话保存（本机持久化）。
  // 初始值优先本 store 的 key，未设置时回落 main v1.9.30 的 hl-ai-* key。
  const readSwitch = (key, legacyKey) => {
    const value = storage.getItem(key)
    return (value === null ? storage.getItem(legacyKey) : value) === '1'
  }
  const deepThinking = ref(readSwitch(DEEP_THINKING_KEY, LEGACY_THINKING_KEY))
  const webSearch = ref(readSwitch(WEB_SEARCH_KEY, LEGACY_WEB_SEARCH_KEY))
  const providers = ref([])

  const setDeepThinking = (value) => {
    deepThinking.value = Boolean(value)
    storage.setItem(DEEP_THINKING_KEY, deepThinking.value ? '1' : '0')
    storage.setItem(LEGACY_THINKING_KEY, deepThinking.value ? '1' : '0')
  }
  const setWebSearch = (value) => {
    webSearch.value = Boolean(value)
    storage.setItem(WEB_SEARCH_KEY, webSearch.value ? '1' : '0')
    storage.setItem(LEGACY_WEB_SEARCH_KEY, webSearch.value ? '1' : '0')
  }
  const toggleDeepThinking = () => setDeepThinking(!deepThinking.value)
  const toggleWebSearch = () => setWebSearch(!webSearch.value)
  // 随每次会话请求透传，后端按此决定思考强度与联网。
  // 后端契约字段是 thinking（main v1.9.30 口径），deepThinking 保留作别名兼容。
  const sessionOptions = computed(() => ({
    thinking: deepThinking.value,
    deepThinking: deepThinking.value,
    webSearch: webSearch.value
  }))

  // 供应商列表（含官方默认兜底）：已有默认项则原样，缺失则把官方默认置顶补入
  const providersWithDefault = computed(() => {
    const list = Array.isArray(providers.value) ? providers.value : []
    if (list.some((item) => item?.is_official_default)) return list
    // 后端未返回官方默认（未配置）时不前端伪造就绪状态
    return list
  })
  const defaultProvider = computed(() => (
    providersWithDefault.value.find((item) => item?.is_default && item?.status === 'active')
    || OFFICIAL_DEFAULT_PROVIDER
  ))
  const setProviders = (list = []) => {
    providers.value = Array.isArray(list) ? list : []
    // 供应商被删/切换后清掉残留模型名，避免旧 BYOK 模型串到默认小安（只认 xiaoan-default/vision）
    const active = providers.value.filter((item) => item?.status === 'active')
    const current = active.find((item) => String(item.id) === String(selectedProviderId.value))
      || active.find((item) => item?.is_default) || active[0]
    if (current?.is_official_default && selectedModel.value && !['xiaoan-default', 'xiaoan-vision'].includes(selectedModel.value)) {
      selectedModel.value = 'xiaoan-default'; storage.setItem(MODEL_KEY, selectedModel.value)
      modelOptions.value = [{ id: 'xiaoan-default', value: 'xiaoan-default', label: 'xiaoan-default' }, { id: 'xiaoan-vision', value: 'xiaoan-vision', label: 'xiaoan-vision' }]
      storage.setItem(MODEL_OPTIONS_KEY, JSON.stringify(modelOptions.value))
    }
  }
  const loadProviders = async () => {
    const response = await listAiProviders()
    if (!response?.success) throw new Error(response?.error || '小安 模型引擎配置读取失败')
    setProviders(response.data?.providers)
    return providersWithDefault.value
  }

  const hasExplicitSelection = computed(() => Boolean(selectedProviderId.value))
  const normalizedSelectedProviderId = computed(() => selectedProviderId.value || '')
  const normalizedSelectedModel = computed(() => selectedModel.value || '')

  const setSelectedProviderId = (providerId) => {
    selectedProviderId.value = String(providerId || '')
    if (selectedProviderId.value) storage.setItem(PROVIDER_KEY, selectedProviderId.value)
    else storage.removeItem(PROVIDER_KEY)
  }

  const clearSelectedProviderId = () => setSelectedProviderId('')

  const setSelectedModel = (model) => {
    selectedModel.value = String(model || '')
    if (selectedModel.value) storage.setItem(MODEL_KEY, selectedModel.value)
    else storage.removeItem(MODEL_KEY)
  }

  const setModelOptions = (options = [], providerId = '') => {
    modelOptions.value = normalizeOptions(options)
    modelProviderId.value = String(providerId || '')
    storage.setItem(MODEL_OPTIONS_KEY, JSON.stringify(modelOptions.value))
    if (modelProviderId.value) storage.setItem(MODEL_PROVIDER_KEY, modelProviderId.value)
    else storage.removeItem(MODEL_PROVIDER_KEY)

    if (!modelOptions.value.some((item) => item.id === selectedModel.value)) {
      setSelectedModel(modelOptions.value[0]?.id || '')
    }
  }

  const loadModelOptions = async ({ force = false, providerId = null } = {}) => {
    const requestedProviderId = String(providerId || normalizedSelectedProviderId.value || '')
    if (
      !force
      && modelOptions.value.length
      && (!requestedProviderId || requestedProviderId === modelProviderId.value)
    ) {
      return modelOptions.value
    }
    if (modelsLoading.value) return modelOptions.value

    modelsLoading.value = true
    modelsError.value = ''
    try {
      const providersResponse = await listAiProviders()
      if (!providersResponse?.success) throw new Error(providersResponse?.error || '小安 模型引擎配置读取失败')
      const providers = Array.isArray(providersResponse.data?.providers) ? providersResponse.data.providers : []
      setProviders(providers)
      const provider = (requestedProviderId
        ? providers.find((item) => String(item.id) === requestedProviderId && item.status === 'active')
        : null)
        || providers.find((item) => item.is_default && item.status === 'active')
        || providers.find((item) => item.is_official_default && item.status === 'active')
        || providers.find((item) => item.status === 'active')
      if (!provider?.id) throw new Error('尚未配置 小安 的模型引擎')

      const response = await listAiProviderModels({ id: provider.id })
      if (!response?.success) throw new Error(response?.error || '模型列表获取失败')
      const options = normalizeOptions(response.data?.models)
      setModelOptions(options, provider.id)
      return options
    } catch (error) {
      modelsError.value = error.message || '模型列表获取失败'
      throw error
    } finally {
      modelsLoading.value = false
    }
  }

  return {
    selectedProviderId,
    hasExplicitSelection,
    normalizedSelectedProviderId,
    selectedModel,
    normalizedSelectedModel,
    modelOptions,
    modelProviderId,
    modelsLoading,
    modelsError,
    deepThinking,
    webSearch,
    providers,
    providersWithDefault,
    defaultProvider,
    sessionOptions,
    setDeepThinking,
    setWebSearch,
    toggleDeepThinking,
    toggleWebSearch,
    setProviders,
    loadProviders,
    setSelectedProviderId,
    clearSelectedProviderId,
    setSelectedModel,
    setModelOptions,
    loadModelOptions
  }
})