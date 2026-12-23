<template>
  <AppLayout title="小安 模型引擎配置" show-back-button>
    <div class="ai-provider-page">
      <section class="provider-hero">
        <div class="hero-copy">
          <p class="eyebrow">XIAOAN ENGINE</p>
          <h1>AI 供应商</h1>
          <p>第一条是默认供应商「小安」：小安智能路由基于 LiteLLM，把多家免费渠道做负载均衡与故障降级，免填 Key、开箱即用；下面可加自己的供应商（BYOK），与小安同列表、同降级。深度思考与联网搜索不在这里锁死，会话时随开随关。</p>
        </div>
        <div class="hero-status-card">
          <span :class="['status-pill', aiProviderStatus === 'configured' ? 'success' : 'warning']">
            {{ aiProviderStatus === 'configured' ? '已配置' : '尚未配置' }}
          </span>
          <strong>{{ aiRealDefaultProvider?.name || (defaultAi.configured ? '小安已就绪' : '小安待填 Key') }}</strong>
          <small>
            {{ aiRealDefaultProvider ? `${getProtocolLabel(aiRealDefaultProvider.protocol)} · ${aiRealDefaultProvider.model}` : (defaultAi.configured ? `小安智能路由 · LiteLLM · ${defaultAi.model || 'xiaoan-default'}（免填 Key）` : '配置自己的供应商并设为默认，或等小安智能路由填好 Key 后即可使用。') }}
          </small>
        </div>
      </section>


      
      <section class="provider-card">
        <div class="card-head"><div><p class="eyebrow">当前供应商</p><h2>选哪个用哪个</h2><p>填了 BYOK 不会自动切换，只有在这里选并保存才生效。</p></div></div>
        <label v-for="provider in displayProviders" :key="provider.id" class="check-card">
          <input type="radio" :value="String(provider.id)" v-model="selection.currentProviderId" />
          <span><strong>{{ provider.name }}</strong><small>{{ provider.is_official_default ? '默认小安 · LiteLLM' : provider.model }}</small></span>
        </label>
        <div class="form-section">
          <label class="field"><span>默认小安模型选择</span>
            <select v-model="selection.defaultModelMode" class="input-apple"><option value="auto">自动调用可用模型</option><option value="manual">自己选择已配入模型</option></select></label>
          <label v-if="selection.defaultModelMode === 'manual'" class="field"><span>已配入模型</span>
            <select v-model="selection.defaultModel" class="input-apple"><option v-for="m in defaultAiModels" :key="m.id" :value="m.id">{{ m.id }}</option></select></label>
          <button type="button" class="ghost-button" @click="loadDefaultAiModels">拉取小安可用模型</button>
          <button type="button" class="primary-button" @click="saveSelection">保存当前选择</button>
          <small>手动模型失效时自动回落 xiaoan-default。</small>
        </div>
      </section>
      <section v-if="aiProviderStatus !== 'configured'" class="provider-card wizard-card">
        <div class="card-head">
          <div>
            <p class="eyebrow">首启向导 · 3 分钟配通</p>
            <h2>选一个推荐模型，填 Key，一键测试</h2>
            <p>智能规则常驻免配置：没配供应商时分类/总结走「习知-规则」；生成结果标注供应商名，规则生成标注「习知-规则」。</p>
          </div>
          <span class="status-pill warning">习知-规则常驻</span>
        </div>
        <div class="wizard-grid">
          <button v-for="preset in recommendedPresets" :key="preset.name" type="button" class="wizard-preset" @click="applyRecommendedPreset(preset)">
            <strong>{{ preset.name }}</strong>
            <span>{{ preset.model }} · {{ preset.note }}</span>
            <small>{{ preset.base_url }}</small>
          </button>
        </div>
        <ol class="wizard-steps">
          <li>点上面一个推荐（已帮你填好协议、Base URL、模型名）</li>
          <li>在下方粘贴你自己的 API Key，点「保存模型引擎」</li>
          <li>点「测试连接」——协议不对时这里会直接告诉你改哪一项（如切 Chat Completions、Base URL 只填到 /v1）</li>
        </ol>
      </section>
      <section v-else class="provider-card wizard-card">
        <div class="card-head">
          <div><p class="eyebrow">AI 来源</p><h2>小安已接通</h2>
          <p>生成类结果标注供应商名（如「小安 · 模型」）；供应商不可用时自动降级「习知-规则」并标注，不会静默冒充。</p></div>
          <span class="status-pill success">小安</span>
        </div>
      </section>

      <section class="provider-card supply-card">
        <div class="card-head">
          <div>
            <p class="eyebrow">AI Supply</p>
            <h2>AI 常驻智能规则</h2>
            <p>智能规则常驻、免用户配置：不配任何供应商，分类/排版/总结也能走「习知-规则」；配了小安或自己的供应商（BYOK）后生成标注供应商名，费用与额度按各供应商走。</p>
          </div>
          <span class="status-pill success">{{ supply?.label || '习知-规则 · 常驻免配置' }}</span>
        </div>
        <div v-if="supply" class="supply-grid">
          <label class="supply-item">每月上限 <input type="number" min="0" v-model.number="supplyForm.monthlyCap" class="input-apple supply-num" /> 次（已用 {{ supply.quota.usedCount }}）</label>
          <label class="supply-item">每日上限 <input type="number" min="0" v-model.number="supplyForm.dailyCap" class="input-apple supply-num" /> 次（今日已用 {{ supply.quota.dailyUsed }}）</label>
          <label class="supply-item"><input type="checkbox" v-model="supplyForm.smallModelFirst" /> 小模型优先（分类整理走小模型）</label>
          <label class="supply-item"><input type="checkbox" v-model="supplyForm.batchOnly" /> 生成攒批（仅晨间 6-10 / 晚间 18-23 窗口）</label>
          <label class="supply-item"><input type="checkbox" v-model="supplyForm.cacheEnabled" /> 结果缓存（已缓存 {{ supply.cache?.entries || 0 }} 条，命中 {{ supply.cache?.hits || 0 }} 次）</label>
        </div>
        <button type="button" class="ghost-button" :disabled="supplyBusy" @click="saveSupply">保存供给设置</button>
        <span v-if="supplyMsg" class="supply-msg">{{ supplyMsg }}</span>
      </section>

      <section class="provider-card voice-card">
        <div class="card-head">
          <div><p class="eyebrow">Voice Model</p><h2>语音模型</h2>
          <p>与文本供应商分开配置：默认自托管转写（SenseVoice，录音不出服务器）+ 习知-规则整理，免配置；想用自己的供应商转写/润色再在这里切。</p></div>
          <span class="status-pill success">{{ voiceForm.voiceTranscribeSource === 'byok' ? '我的供应商' : '自托管' }}</span>
        </div>
        <div class="form-section">
          <label class="field"><span>语音转写来源</span>
            <select v-model="voiceForm.voiceTranscribeSource" class="input-apple">
              <option value="self">自托管（默认，录音不出服务器）</option>
              <option value="byok">我的 AI 供应商</option>
            </select></label>
          <label class="field"><span>语音智能整理</span>
            <select v-model="voiceForm.voicePolish" class="input-apple">
              <option value="rule">习知-规则精简（默认，去语气词成文）</option>
              <option value="ai">AI 润色（用我的供应商，更精简）</option>
              <option value="off">原文（不整理）</option>
            </select></label>
          <label class="field full"><span>语音转写模型（选「我的 AI 供应商」时可选）</span>
            <input v-model.trim="voiceForm.transcribeModel" class="input-apple" placeholder="留空自动：硅基流动 SenseVoice / Groq whisper-large-v3-turbo / OpenAI whisper-1" /></label>
        </div>
        <button type="button" class="primary-button" :disabled="isSavingVoice" @click="saveVoiceConfig">{{ isSavingVoice ? '保存中...' : '保存语音模型' }}</button>
        <span v-if="voiceMsg" class="supply-msg">{{ voiceMsg }}</span>
      </section>

      <section class="provider-grid">
        <article class="provider-card form-card">
          <div class="card-head">
            <div>
              <p class="eyebrow">01 Setup</p>
              <h2>{{ aiProviderForm.id ? '编辑模型引擎' : '新增模型引擎' }}</h2>
              <p>建议先选择协议，再填写 Base URL、Key 和模型名。多数中转 API 使用 Chat Completions。</p>
            </div>
            <button type="button" class="ghost-button" @click="resetAiProviderForm">新建配置</button>
          </div>

          <div class="form-section">
            <label class="field full">
              <span>配置名称</span>
              <input v-model.trim="aiProviderForm.name" class="input-apple" placeholder="例如：OpenAI 官方 / 我的中转 API" />
            </label>

            <label class="field">
              <span>接入方式</span>
              <select v-model="aiProviderForm.accessMode" class="input-apple" @change="applyAiAccessModeDefaults">
                <option value="official_api">官方 API</option>
                <option value="pure_api">纯 API / 中转 API</option>
              </select>
            </label>

            <label class="field">
              <span>上游协议</span>
              <select v-model="aiProviderForm.protocol" class="input-apple" @change="applyAiProtocolDefaults">
                <option value="openai_responses" :disabled="selectedModelSupportsResponses === false">Responses API{{ selectedModelSupportsResponses === false ? '（当前模型不支持）' : '' }}</option>
                <option value="openai_chat">Chat Completions</option>
              </select>
              <small v-if="selectedModelSupportsResponses === false">上游模型列表标注该模型不支持 Responses API，已自动切到 Chat Completions。</small>
            </label>

            <label class="field full">
              <span>Base URL</span>
              <input v-model.trim="aiProviderForm.base_url" class="input-apple" placeholder="https://api.openai.com/v1 或 https://你的中转域名/v1" />
              <small>只填到 `/v1` 最稳。如果填到 `/chat/completions` 或 `/responses`，后端会自动修正。</small>
            </label>

            <label class="field full">
              <span>API Key</span>
              <input
                v-model.trim="aiProviderForm.apiKey"
                type="password"
                class="input-apple"
                :placeholder="aiProviderForm.id ? '留空则沿用已保存 Key' : '请输入 API Key'"
              />
            </label>
          </div>

          <div class="form-section model-section">
            <div class="section-title">
              <div>
                <p class="eyebrow">02 Model</p>
                <h3>模型选择</h3>
              </div>
              <button type="button" class="ghost-button" :disabled="isLoadingAiModels" @click="refreshAiProviderModels">
                {{ isLoadingAiModels ? '读取中...' : '从上游读取模型' }}
              </button>
            </div>

            <label class="field full">
              <span>模型名</span>
              <input
                v-model.trim="aiProviderForm.model"
                class="input-apple"
                list="ai-provider-models"
                placeholder="可手动输入，例如 gpt-4o-mini / deepseek-chat / qwen-plus"
              />
              <datalist id="ai-provider-models">
                <option v-for="model in aiProviderModelOptions" :key="model.id" :value="model.id">
                  {{ model.name || model.id }}
                </option>
              </datalist>
              <small>{{ aiProviderModelHint }}</small>
            </label>


            <div class="model-meta">
              <div>
                <span>上游模型</span>
                <strong>{{ aiProviderModels.length }}</strong>
              </div>
              <div>
                <span>当前模型</span>
                <strong>{{ aiProviderForm.model || '未填写' }}</strong>
              </div>
            </div>
          </div>

          <div v-if="aiProviderModels.length" class="form-section">
            <div class="section-title"><div><p class="eyebrow">Models</p><h3>参与自动路由的模型</h3></div></div>
            <label v-for="m in aiProviderModels" :key="m.id" class="check-card">
              <input type="checkbox" :value="m.id" v-model="aiProviderForm.enabledModels" />
              <span><strong>{{ m.id }}</strong><small>{{ m.vision ? '视觉 ' : '' }}{{ m.reasoning ? '推理 ' : '' }}{{ m.tier === 'small' ? '小模型' : m.tier === 'large' ? '大模型' : '中模型' }}{{ m.price != null ? ` · 价格 ${m.price}` : ' · 价格未知（估算中档）' }}</small></span>
            </label>
          </div>
          <div class="form-section">
            <label class="field"><span>模型选择</span>
              <select v-model="aiProviderForm.routingMode" class="input-apple">
                <option value="manual">手动选定模型</option><option value="auto">自动智能路由</option>
              </select></label>
            <label class="field"><span>自动档位</span>
              <select v-model="aiProviderForm.costTier" class="input-apple" :disabled="aiProviderForm.routingMode !== 'auto'">
                <option value="low">省钱</option><option value="medium">均衡</option><option value="high">质量</option>
              </select></label>
            <label class="field">
              <span>请求超时</span>
              <input v-model.number="aiProviderForm.timeoutMs" type="number" min="3000" step="1000" class="input-apple" />
              <small>单位毫秒，建议 15000 到 30000。</small>
            </label>

            <label class="check-card">
              <input v-model="aiProviderForm.is_default" type="checkbox" />
              <span>
                <strong>保存后设为当前供应商</strong>
                <small>默认模型引擎会被今日页、计划页和 小安 工作流编排优先使用。</small>
              </span>
            </label>
          </div>

          <div class="action-row">
            <button type="button" class="primary-button" :disabled="isSavingAiProvider" @click="saveAiProviderConfig">
              {{ isSavingAiProvider ? '保存中...' : '保存模型引擎' }}
            </button>
            <button type="button" class="secondary-button" :disabled="!aiProviderForm.id || isTestingAiProvider" @click="testAiProviderConfig(aiProviderForm.id)">
              {{ isTestingAiProvider ? '测试中...' : '测试连接' }}
            </button>
          </div>
        </article>

        <aside class="provider-card list-card">
          <div class="card-head compact">
            <div>
              <p class="eyebrow">02 Providers</p>
              <h2>已保存模型引擎</h2>
              <p>连接失败时优先检查协议、Base URL、模型名和 Key 权限。</p>
            </div>
            <button type="button" class="ghost-button" :disabled="isLoadingAiProviders" @click="loadAiProviders">
              {{ isLoadingAiProviders ? '刷新中...' : '刷新' }}
            </button>
          </div>

          <div v-if="displayProviders.length" class="provider-list">
            <article
              v-for="provider in displayProviders"
              :key="provider.id"
              :class="['provider-item', { active: provider.is_default }]"
            >
              <div class="provider-info">
                <div class="provider-title">
                  <h3>{{ provider.name }}</h3>
                  <span v-if="provider.is_default" class="status-pill success">默认</span>
                  <span v-if="provider.is_free || provider.is_official_default" class="status-pill success">免费</span>
                  <span :class="['status-pill', provider.status === 'active' ? 'success' : 'muted']">
                    {{ provider.status === 'active' ? '启用' : '停用' }}
                  </span>
                </div>
                <p v-if="provider.is_official_default">小安智能路由 · LiteLLM 多免费渠道负载均衡与故障降级，无需填 Key，新用户直接可用；配置自己的供应商并设为默认后自动切换。</p>
                <template v-else>
                <p>{{ getAccessModeLabel(provider.accessMode) }} · {{ getProtocolLabel(provider.protocol) }}</p>
                <p class="mono-line">{{ provider.model }}</p>
                <p class="mono-line">{{ provider.base_url }}</p>
                </template>
                <p v-if="provider.last_tested_at" class="test-line">
                  最近测试：{{ formatDateTime(provider.last_tested_at) }}
                  <span v-if="provider.last_error"> · {{ provider.last_error }}</span>
                </p>
              </div>
              <div v-if="!provider.is_official_default" class="provider-actions">
                <button type="button" class="ghost-button" @click="editAiProvider(provider)">编辑</button>
                <button type="button" class="ghost-button" :disabled="isTestingAiProvider" @click="testAiProviderConfig(provider.id)">测试</button>
                <button type="button" class="ghost-button danger" @click="disableAiProvider(provider)">删除</button>
              </div>
            </article>
          </div>

          <div v-else class="empty-state">
            <strong>尚未配置 小安 能力</strong>
            <p>先新增一个模型引擎，设为默认后再回到 小安 能力入口测试。</p>
          </div>

          <div v-if="lastDebugInfo" class="debug-card">
            <p class="eyebrow">Debug</p>
            <strong>最近一次请求路径</strong>
            <span>{{ lastDebugInfo }}</span>
          </div>
        </aside>
      </section>
    </div>
  </AppLayout>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { confirmDialog } from '@/composables/useGlobalDialog'
import AppLayout from '@/components/AppLayout.vue'
import {
  deleteAiProvider,
  listAiProviderModels,
  listAiProviders,
  saveAiProvider,
  testAiProvider,
  updateAiProvider,
  updateAiSelection
} from '@/api/workspace.js'
import { useToast } from '@/composables/useToast'
import { useWorkspaceAiStore } from '@/stores/workspaceAi.js'
import { getAiSupply, updateAiSupply } from '@/api/workbench.js'

const workspaceAiStore = useWorkspaceAiStore()
const { success, error: showError, warning } = useToast()

const isLoadingAiProviders = ref(false)
const isSavingAiProvider = ref(false)
const isTestingAiProvider = ref(false)
const isLoadingAiModels = ref(false)

const aiProviders = ref([])
const aiProviderCatalog = ref({})
const aiProviderStatus = ref('not_configured')
const aiProviderModels = ref([])
const defaultAi = ref({ configured: false, model: 'xiaoan-default', visionModel: 'xiaoan-vision' })
const selection = ref({ currentProviderId: 'default-litellm', defaultModelMode: 'auto', defaultModel: 'xiaoan-default' })
const defaultAiModels = ref([{ id: 'xiaoan-default' }, { id: 'xiaoan-vision' }])
const lastDebugInfo = ref('')
const voiceForm = ref({ voiceTranscribeSource: 'self', voicePolish: 'rule', transcribeModel: '' })
const isSavingVoice = ref(false)
const voiceMsg = ref('')
const aiProviderForm = ref({
  id: null,
  name: '',
  accessMode: 'official_api',
  protocol: 'openai_responses',
  base_url: 'https://api.openai.com/v1',
  model: '',
  transcribeModel: '',
  voiceTranscribeSource: 'self',
  voicePolish: 'rule',
  timeoutMs: 15000,
  apiKey: '',
  is_default: false,
  routingMode: 'auto', costTier: 'medium', reasoningEffort: 'auto', enabledModels: []
})

const aiRealDefaultProvider = computed(() => (
  aiProviders.value.find((provider) => provider.is_default && provider.status === 'active') || null
))
const aiDefaultProvider = computed(() => aiRealDefaultProvider.value || workspaceAiStore.defaultProvider)
// 列表始终含默认供应商：后端未返回默认项时，官方默认（免费）置顶兜底
const displayProviders = computed(() => workspaceAiStore.providersWithDefault)

const aiProviderModelOptions = computed(() => {
  const map = new Map()
  const currentModel = String(aiProviderForm.value.model || '').trim()
  if (currentModel) map.set(currentModel, { id: currentModel, name: currentModel })

  aiProviderModels.value.forEach((model) => {
    const id = String(model?.id || '').trim()
    if (!id) return
    map.set(id, {
      id,
      name: model.name || id,
      owned_by: model.owned_by || '',
      supports_responses: typeof model.supports_responses === 'boolean' ? model.supports_responses : null
    })
  })

  return Array.from(map.values())
})

const aiProviderModelHint = computed(() => {
  if (isLoadingAiModels.value) return '正在向上游 /models 接口读取模型。'
  if (aiProviderModels.value.length) return `已读取 ${aiProviderModels.value.length} 个模型，也可以继续手动输入模型名。`
  return '如果上游不支持 /models，可以直接手动填写模型名后保存并测试。'
})

const selectedModelSupportsResponses = computed(() => {
  const current = String(aiProviderForm.value.model || '').trim()
  const hit = aiProviderModels.value.find((model) => model.id === current)
  return typeof hit?.supports_responses === 'boolean' ? hit.supports_responses : null
})

const enforceProtocolSupport = () => {
  if (selectedModelSupportsResponses.value === false && aiProviderForm.value.protocol === 'openai_responses') {
    aiProviderForm.value.protocol = 'openai_chat'
    warning('已自动切换协议', { description: '该模型不支持 Responses API，已切到 Chat Completions，保存后生效。' })
  }
}

const getProtocolLabel = (protocol) => (
  protocol === 'openai_responses' ? 'Responses API' : 'Chat Completions'
)

const getAccessModeLabel = (accessMode) => (
  accessMode === 'official_api' ? '官方 API' : '纯 API / 中转 API'
)

const formatDateTime = (value) => {
  if (!value) return '未记录'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '未记录' : date.toLocaleString('zh-CN')
}

const recommendedPresets = [
  { name: 'DeepSeek（国内直连·便宜）', model: 'deepseek-chat', base_url: 'https://api.deepseek.com/v1', accessMode: 'pure_api', protocol: 'openai_chat', note: '中文好、价格低，首选' },
  { name: '通义千问 Qwen', model: 'qwen-plus', base_url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', accessMode: 'pure_api', protocol: 'openai_chat', note: '国内稳定，兼容模式' },
  { name: '智谱 GLM', model: 'glm-4-flash', base_url: 'https://open.bigmodel.cn/api/paas/v4', accessMode: 'pure_api', protocol: 'openai_chat', note: '有免费档' },
  { name: 'OpenAI 官方', model: 'gpt-4o-mini', base_url: 'https://api.openai.com/v1', accessMode: 'official_api', protocol: 'openai_chat', note: '效果稳，需官方 Key' }
]
const applyRecommendedPreset = (preset) => {
  aiProviderForm.value = { ...aiProviderForm.value, id: null, name: preset.name, accessMode: preset.accessMode, protocol: preset.protocol, base_url: preset.base_url, model: preset.model, is_default: false }
}
const resetAiProviderForm = () => {
  aiProviderModels.value = []
  lastDebugInfo.value = ''
  aiProviderForm.value = {
    id: null,
    name: '',
    accessMode: 'official_api',
    protocol: 'openai_responses',
    base_url: aiProviderCatalog.value.defaults?.officialBaseUrl || 'https://api.openai.com/v1',
    model: '',
    transcribeModel: '',
    voiceTranscribeSource: 'self',
    voicePolish: 'rule',
    timeoutMs: 15000,
    apiKey: '',
    is_default: false,
    routingMode: 'auto', costTier: 'medium', reasoningEffort: 'auto', enabledModels: []
  }
}

const applyAiAccessModeDefaults = () => {
  aiProviderModels.value = []
  aiProviderForm.value.model = ''

  if (aiProviderForm.value.accessMode === 'official_api') {
    aiProviderForm.value.base_url = aiProviderCatalog.value.defaults?.officialBaseUrl || 'https://api.openai.com/v1'
    return
  }

  if (!aiProviderForm.value.id && aiProviderForm.value.base_url === 'https://api.openai.com/v1') {
    aiProviderForm.value.base_url = ''
  }
}

const applyAiProtocolDefaults = () => {
  aiProviderModels.value = []
  if (!aiProviderForm.value.id) aiProviderForm.value.model = ''
}

const buildAiProviderDraftPayload = () => ({
  id: aiProviderForm.value.id || undefined,
  name: aiProviderForm.value.name || undefined,
  accessMode: aiProviderForm.value.accessMode,
  protocol: aiProviderForm.value.protocol,
  base_url: aiProviderForm.value.base_url,
  model: aiProviderForm.value.model || undefined,
  apiKey: aiProviderForm.value.apiKey || undefined,
  config: {
    timeoutMs: Number(aiProviderForm.value.timeoutMs || 15000),
    transcribeModel: voiceForm.value.transcribeModel || '',
    voiceTranscribeSource: voiceForm.value.voiceTranscribeSource || 'self',
    voicePolish: voiceForm.value.voicePolish || 'rule',
    routing: {
      mode: aiProviderForm.value.routingMode || 'manual',
      costTier: aiProviderForm.value.costTier || 'medium',
      reasoningEffort: aiProviderForm.value.reasoningEffort || 'auto',
      enabledModels: Array.isArray(aiProviderForm.value.enabledModels) ? [...aiProviderForm.value.enabledModels] : []
    }
  }
})

const getErrorDescription = (err, fallback) => {
  const debug = err?.details?.data
  if (debug?.requestUrl) {
    lastDebugInfo.value = `${debug.protocol || ''} · ${debug.requestUrl} · ${debug.model || ''}`
  }
  return debug?.hint || err?.error || err?.message || fallback
}

const loadAiProviders = async () => {
  isLoadingAiProviders.value = true
  try {
    const response = await listAiProviders()
    const payload = response?.data || {}
    aiProviders.value = Array.isArray(payload.providers) ? payload.providers : []
    workspaceAiStore.setProviders(aiProviders.value)
    aiProviderCatalog.value = payload.catalog || {}
    defaultAi.value = payload.defaultAi || payload.catalog?.defaultAi || defaultAi.value
    selection.value = { currentProviderId: String(payload.currentProviderId || 'default-litellm'), defaultModelMode: payload.selection?.defaultModelMode || 'auto', defaultModel: payload.selection?.defaultModel || 'xiaoan-default' }
    aiProviderStatus.value = payload.status || (aiProviders.value.some((provider) => provider.is_default) ? 'configured' : 'not_configured')

    const defaultProvider = aiProviders.value.find((provider) => provider.is_default && provider.status === 'active')
    if (defaultProvider) voiceForm.value = { voiceTranscribeSource: defaultProvider.config?.voiceTranscribeSource === 'byok' ? 'byok' : 'self', voicePolish: ['ai', 'off'].includes(defaultProvider.config?.voicePolish) ? defaultProvider.config.voicePolish : 'rule', transcribeModel: defaultProvider.config?.transcribeModel || '' }
    if (defaultProvider?.id) workspaceAiStore.setSelectedProviderId(defaultProvider.id)
    else workspaceAiStore.clearSelectedProviderId()
  } catch (err) {
    showError('读取 AI 配置失败', {
      description: getErrorDescription(err, '请稍后重试。')
    })
  } finally {
    isLoadingAiProviders.value = false
  }
}

const refreshAiProviderModels = async () => {
  const form = aiProviderForm.value
  if (!form.base_url) {
    warning('请先填写 Base URL')
    return
  }
  if (!form.id && !form.apiKey) {
    warning('请先填写 API Key，再读取上游模型。')
    return
  }

  isLoadingAiModels.value = true
  try {
    const response = await listAiProviderModels(buildAiProviderDraftPayload())
    if (!response?.success) {
      throw response
    }

    aiProviderModels.value = Array.isArray(response.data?.models) ? response.data.models : []
    workspaceAiStore.setModelOptions(aiProviderModels.value, aiProviderForm.value.id || '')
    if (!aiProviderModels.value.length) {
      warning('上游没有返回模型列表', {
        description: '这不影响使用。可以直接手动填写模型名后保存并测试。'
      })
      return
    }

    if (!aiProviderForm.value.enabledModels?.length) aiProviderForm.value.enabledModels = aiProviderModels.value.map((m) => m.id)
    const current = String(form.model || '').trim()
    const hasCurrent = aiProviderModels.value.some((model) => model.id === current)
    if (!current || !hasCurrent) aiProviderForm.value.model = aiProviderModels.value[0].id

    enforceProtocolSupport()
    success('模型列表已更新', {
      description: `已读取 ${aiProviderModels.value.length} 个模型。`
    })
  } catch (err) {
    showError('读取模型列表失败', {
      description: getErrorDescription(err, '如果供应商不支持 /models，请手动填写模型名后直接测试连接。')
    })
  } finally {
    isLoadingAiModels.value = false
  }
}

const editAiProvider = (provider) => {
  aiProviderModels.value = provider.model
    ? [{ id: provider.model, name: provider.model }]
    : []
  lastDebugInfo.value = ''
  aiProviderForm.value = {
    id: provider.id,
    name: provider.name || '',
    accessMode: provider.accessMode || 'pure_api',
    protocol: provider.protocol || 'openai_chat',
    base_url: provider.base_url || '',
    model: provider.model || '',
    transcribeModel: provider.config?.transcribeModel || '',
    voiceTranscribeSource: provider.config?.voiceTranscribeSource === 'byok' ? 'byok' : 'self',
    voicePolish: ['ai', 'off'].includes(provider.config?.voicePolish) ? provider.config.voicePolish : 'rule',
    timeoutMs: Number(provider.config?.timeoutMs || provider.config?.timeout_ms || 15000),
    apiKey: '',
    is_default: Boolean(provider.is_default),
    routingMode: provider.config?.routing?.mode || 'manual',
    costTier: provider.config?.routing?.costTier || 'medium',
    reasoningEffort: provider.config?.routing?.reasoningEffort || 'auto',
    enabledModels: provider.config?.routing?.enabledModels?.length ? [...provider.config.routing.enabledModels] : (provider.model ? [provider.model] : [])
  }
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

const saveVoiceConfig = async () => {
  const target = aiProviders.value.find((provider) => provider.is_default && provider.status === 'active' && !provider.is_official_default)
  if (!target) { voiceMsg.value = '当前是自托管默认（免配置）；添加并设为默认的文本供应商后，语音偏好会存到该供应商。'; return }
  isSavingVoice.value = true
  try {
    const response = await updateAiProvider(target.id, {
      name: target.name, accessMode: target.accessMode, protocol: target.protocol,
      base_url: target.base_url, model: target.model, is_default: true,
      config: { ...(target.config || {}), ...voiceForm.value }
    })
    if (!response?.success) throw response
    voiceMsg.value = '语音模型已保存'
    await loadAiProviders()
  } catch (err) { showError('保存语音模型失败', { description: getErrorDescription(err, '请稍后重试。') }) }
  finally { isSavingVoice.value = false }
}

const saveAiProviderConfig = async () => {
  const form = aiProviderForm.value
  if (!form.name) {
    warning('请先填写供应商名称')
    return
  }
  if (!form.base_url) {
    warning('请填写 Base URL')
    return
  }
  if (!form.model) {
    warning('请填写模型名')
    return
  }
  if (!form.id && !form.apiKey) {
    warning('新建供应商时必须填写 API Key')
    return
  }

  isSavingAiProvider.value = true
  try {
    const payload = {
      ...buildAiProviderDraftPayload(),
      name: form.name,
      model: form.model,
      is_default: Boolean(form.is_default)
    }
    const response = form.id
      ? await updateAiProvider(form.id, payload)
      : await saveAiProvider(payload)

    if (!response?.success) {
      throw response
    }

    success(form.id ? '模型引擎配置已更新' : '模型引擎配置已创建')
    await loadAiProviders()
    if (response.data?.id) editAiProvider(response.data)
    else resetAiProviderForm()
    if (response.data?.id && aiProviderModels.value.length) {
      workspaceAiStore.setModelOptions(aiProviderModels.value, response.data.id)
    }
  } catch (err) {
    showError('保存模型引擎失败', {
      description: getErrorDescription(err, '请稍后重试。')
    })
  } finally {
    isSavingAiProvider.value = false
  }
}

const testAiProviderConfig = async (providerId) => {
  if (!providerId) {
    warning('请先保存模型引擎配置，再测试连接。')
    return
  }

  isTestingAiProvider.value = true
  try {
    const response = await testAiProvider(providerId)
    if (!response?.success) {
      throw response
    }
    lastDebugInfo.value = ''
    if (response.data?.protocolFallback) {
      if (aiProviderForm.value.id === providerId) aiProviderForm.value.protocol = 'openai_chat'
      warning('连接正常，但协议需要调整', {
        description: response.data.warning || '已自动改用 Chat Completions，请把上游协议改为 Chat Completions 后保存。'
      })
    } else {
      success('供应商连接正常', {
        description: response.data?.sample || '模型已返回测试内容。'
      })
    }
    await loadAiProviders()
  } catch (err) {
    showError('供应商连接失败', {
      description: getErrorDescription(err, '请检查协议、Base URL、模型名、Key 权限和服务器网络。')
    })
  } finally {
    isTestingAiProvider.value = false
  }
}

const disableAiProvider = async (provider) => {
  if (!provider?.id || !await confirmDialog(`确定删除“${provider.name || '该供应商'}”吗？`)) return

  try {
    const response = await deleteAiProvider(provider.id)
    if (!response?.success) {
      throw response
    }
    success('供应商已删除，默认回落小安')
    await loadAiProviders()
    resetAiProviderForm()
  } catch (err) {
    showError('删除供应商失败', {
      description: getErrorDescription(err, '请稍后重试。')
    })
  }
}

const supply = ref(null); const supplyBusy = ref(false); const supplyMsg = ref('')
const supplyForm = ref({ managedEnabled: false, monthlyCap: 100, dailyCap: 20, smallModelFirst: true, batchOnly: false, cacheEnabled: true })
const loadDefaultAiModels = async () => { const r = await listAiProviderModels({ id: 'default-litellm' }); if (r?.success && r.data?.models?.length) { defaultAiModels.value = r.data.models; if (!defaultAiModels.value.some((m) => m.id === selection.value.defaultModel)) selection.value.defaultModel = defaultAiModels.value[0].id } }
const saveSelection = async () => { const r = await updateAiSelection(selection.value); if (r?.success) { success('当前供应商已保存'); await loadAiProviders() } }
const loadSupply = async () => {
  try {
    const r = await getAiSupply(); supply.value = r.data
    const q = r.data?.quota || {}
    supplyForm.value = { managedEnabled: !!q.managedEnabled, monthlyCap: q.monthlyCap ?? 100, dailyCap: q.dailyCap ?? 20, smallModelFirst: q.smallModelFirst !== false, batchOnly: !!q.batchOnly, cacheEnabled: q.cacheEnabled !== false }
  } catch { /* 供给信息失败不阻塞配置页 */ }
}
const saveSupply = async () => {
  supplyBusy.value = true
  try { const r = await updateAiSupply(supplyForm.value); supply.value = { ...supply.value, ...r.data }; supplyMsg.value = '已保存，当前供给：' + (r.data?.label || '') }
  catch (e) { supplyMsg.value = e?.message || '保存失败' } finally { supplyBusy.value = false }
}
onMounted(async () => {
  await loadAiProviders()
  resetAiProviderForm()
  loadSupply()
})
</script>

<style scoped>
.ai-provider-page {
  display: grid;
  gap: 22px;
  padding: 2px 0 32px;
}

.provider-hero,
.provider-card {
  border: 1px solid rgba(228, 228, 231, 0.9);
  background:
    radial-gradient(circle at 86% 12%, rgba(181, 151, 88, 0.14), transparent 30%),
    linear-gradient(135deg, rgba(255, 255, 255, 0.96), rgba(244, 244, 245, 0.84));
  box-shadow: var(--shadow-3);
}

.dark .provider-hero,
.dark .provider-card {
  border-color: rgba(63, 63, 70, 0.9);
  background:
    radial-gradient(circle at 86% 12%, rgba(181, 151, 88, 0.13), transparent 30%),
    linear-gradient(135deg, rgba(24, 24, 27, 0.98), rgba(9, 9, 11, 0.94));
}

.provider-hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 24px;
  align-items: stretch;
  border-radius: var(--radius-xl);
  padding: 30px;
}

.hero-copy h1,
.card-head h2,
.section-title h3 {
  margin: 6px 0 0;
  color: rgb(24, 24, 27);
  letter-spacing: -0.045em;
}

.hero-copy h1 {
  font-size: clamp(28px, 4vw, 42px);
  font-weight: 680;
}

.card-head h2 {
  font-size: 24px;
  font-weight: 680;
}

.section-title h3 {
  font-size: 16px;
  font-weight: 700;
}

.dark .hero-copy h1,
.dark .card-head h2,
.dark .section-title h3 {
  color: rgb(250, 250, 250);
}

.eyebrow {
  margin: 0;
  color: rgb(113, 113, 122);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.18em;
  text-transform: uppercase;
}

.dark .eyebrow {
  color: var(--workbench-text-muted);
}

.hero-copy p:not(.eyebrow),
.card-head p {
  max-width: 720px;
  margin: 10px 0 0;
  color: rgb(82, 82, 91);
  font-size: 14px;
  line-height: 1.8;
}

.dark .hero-copy p:not(.eyebrow),
.dark .card-head p {
  color: rgb(212, 212, 216);
}

.hero-status-card {
  display: grid;
  align-content: center;
  gap: 9px;
  border: 1px solid rgba(228, 228, 231, 0.78);
  border-radius: var(--radius-xl);
  background: rgba(255, 255, 255, 0.58);
  padding: 22px;
}

.dark .hero-status-card {
  border-color: rgba(63, 63, 70, 0.78);
  background: rgba(39, 39, 42, 0.48);
}

.hero-status-card strong {
  color: rgb(24, 24, 27);
  font-size: 16px;
}

.hero-status-card small {
  color: rgb(113, 113, 122);
  line-height: 1.6;
}

.dark .hero-status-card strong {
  color: rgb(244, 244, 245);
}

.dark .hero-status-card small {
  color: var(--workbench-text-muted);
}

.provider-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(380px, 0.92fr);
  gap: 22px;
  align-items: start;
}

.provider-card {
  border-radius: var(--radius-xl);
  padding: 26px;
}

.card-head,
.section-title {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
}

.card-head {
  margin-bottom: 22px;
}

.card-head.compact {
  align-items: center;
}

.form-card {
  display: grid;
  gap: 18px;
}

.form-section {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  border: 1px solid rgba(228, 228, 231, 0.78);
  border-radius: var(--radius-xl);
  background: rgba(250, 250, 250, 0.58);
  padding: 20px;
}

.dark .form-section {
  border-color: rgba(63, 63, 70, 0.78);
  background: rgba(39, 39, 42, 0.44);
}

.model-section {
  background:
    radial-gradient(circle at 92% 18%, rgba(181, 151, 88, 0.13), transparent 34%),
    rgba(250, 250, 250, 0.58);
}

.dark .model-section {
  background:
    radial-gradient(circle at 92% 18%, rgba(181, 151, 88, 0.12), transparent 34%),
    rgba(39, 39, 42, 0.44);
}

.section-title,
.field.full,
.model-meta {
  grid-column: 1 / -1;
}

.field {
  display: grid;
  gap: 8px;
  color: rgb(63, 63, 70);
  font-size: 12px;
  font-weight: 700;
}

.dark .field {
  color: rgb(228, 228, 231);
}

.field .input-apple {
  min-height: 50px;
}

.field small,
.check-card small,
.provider-info p,
.empty-state p,
.debug-card span {
  margin: 0;
  color: rgb(113, 113, 122);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.65;
}

.dark .field small,
.dark .check-card small,
.dark .provider-info p,
.dark .empty-state p,
.dark .debug-card span {
  color: var(--workbench-text-muted);
}

.check-card {
  display: flex;
  align-items: center;
  gap: 12px;
  border: 1px solid rgba(228, 228, 231, 0.78);
  border-radius: var(--radius-lg);
  background: rgba(255, 255, 255, 0.58);
  padding: 14px 16px;
}

.dark .check-card {
  border-color: rgba(63, 63, 70, 0.78);
  background: rgba(24, 24, 27, 0.5);
}

.check-card span {
  display: grid;
  gap: 2px;
}

.check-card strong {
  color: rgb(24, 24, 27);
  font-size: 13px;
}

.dark .check-card strong {
  color: rgb(244, 244, 245);
}

.model-meta {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.model-meta > div {
  min-width: 0;
  border: 1px solid rgba(228, 228, 231, 0.76);
  border-radius: var(--radius-lg);
  background: rgba(255, 255, 255, 0.56);
  padding: 14px 16px;
}

.dark .model-meta > div {
  border-color: rgba(63, 63, 70, 0.76);
  background: rgba(24, 24, 27, 0.45);
}

.model-meta span {
  display: block;
  color: rgb(113, 113, 122);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.04em;
}

.model-meta strong {
  display: block;
  overflow: hidden;
  margin-top: 6px;
  color: rgb(24, 24, 27);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dark .model-meta strong {
  color: rgb(244, 244, 245);
}

.action-row,
.provider-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.provider-actions {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.primary-button,
.secondary-button,
.ghost-button {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  padding: 0 16px;
  font-size: 13px;
  font-weight: 700;
  transition: all var(--motion-base) ease;
}

.primary-button {
  border: 1px solid rgb(24, 24, 27);
  background: rgb(24, 24, 27);
  color: white;
  box-shadow: var(--shadow-3);
}

.dark .primary-button {
  border-color: rgb(244, 244, 245);
  background: rgb(244, 244, 245);
  color: rgb(24, 24, 27);
}

.secondary-button,
.ghost-button {
  border: 1px solid rgba(161, 161, 170, 0.42);
  background: rgba(255, 255, 255, 0.58);
  color: rgb(63, 63, 70);
}

.dark .secondary-button,
.dark .ghost-button {
  border-color: rgba(113, 113, 122, 0.6);
  background: rgba(39, 39, 42, 0.62);
  color: rgb(244, 244, 245);
}

.ghost-button.danger {
  color: rgb(185, 28, 28);
}

.primary-button:hover,
.secondary-button:hover,
.ghost-button:hover {
  transform: translateY(-1px);
}

.primary-button:disabled,
.secondary-button:disabled,
.ghost-button:disabled {
  cursor: not-allowed;
  opacity: 0.5;
  transform: none;
}

.list-card {
  position: sticky;
  top: 88px;
}

.provider-list {
  display: grid;
  max-height: calc(100vh - 292px);
  overflow-y: auto;
  padding-right: 4px;
  gap: 14px;
}

.provider-item {
  display: grid;
  gap: 16px;
  border: 1px solid rgba(228, 228, 231, 0.82);
  border-radius: var(--radius-xl);
  background: rgba(250, 250, 250, 0.72);
  padding: 18px;
}

.provider-item.active {
  border-color: rgba(161, 132, 65, 0.58);
  box-shadow: 0 0 0 3px rgba(180, 151, 85, 0.1);
}

.dark .provider-item {
  border-color: rgba(63, 63, 70, 0.82);
  background: rgba(39, 39, 42, 0.56);
}

.provider-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.provider-title h3 {
  margin: 0;
  color: rgb(24, 24, 27);
  font-size: 16px;
  font-weight: 750;
}

.dark .provider-title h3 {
  color: rgb(244, 244, 245);
}

.mono-line,
.test-line {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mono-line {
  color: rgb(24, 24, 27) !important;
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  font-weight: 650 !important;
}

.dark .mono-line {
  color: rgb(244, 244, 245) !important;
}

.status-pill {
  display: inline-flex;
  width: fit-content;
  align-items: center;
  border-radius: 999px;
  padding: 6px 10px;
  font-size: 12px;
  font-weight: 800;
  line-height: 1;
}

.status-pill.success {
  background: rgba(16, 185, 129, 0.12);
  color: rgb(5, 150, 105);
}

.status-pill.warning {
  background: rgba(245, 158, 11, 0.14);
  color: rgb(180, 83, 9);
}

.status-pill.muted {
  background: rgba(113, 113, 122, 0.12);
  color: rgb(82, 82, 91);
}

.dark .status-pill.success {
  background: rgba(16, 185, 129, 0.16);
  color: rgb(110, 231, 183);
}

.dark .status-pill.warning {
  background: rgba(245, 158, 11, 0.16);
  color: rgb(253, 224, 71);
}

.dark .status-pill.muted {
  background: rgba(82, 82, 91, 0.4);
  color: rgb(228, 228, 231);
}

.empty-state,
.debug-card {
  border: 1px dashed rgba(161, 161, 170, 0.52);
  border-radius: var(--radius-xl);
  background: rgba(250, 250, 250, 0.5);
  padding: 26px 22px;
  text-align: center;
}

.debug-card {
  display: grid;
  gap: 8px;
  margin-top: 14px;
  text-align: left;
}

.debug-card strong,
.empty-state strong {
  color: rgb(24, 24, 27);
}

.dark .debug-card,
.dark .empty-state {
  border-color: rgba(113, 113, 122, 0.62);
  background: rgba(39, 39, 42, 0.44);
}

.dark .debug-card strong,
.dark .empty-state strong {
  color: rgb(244, 244, 245);
}

@media (max-width: 1180px) {
  .provider-hero,
  .provider-grid {
    grid-template-columns: 1fr;
  }

  .list-card {
    position: static;
  }
}

@media (max-width: 720px) {
  .provider-hero,
  .provider-card {
    padding: 20px;
  }

  .form-section,
  .model-meta,
  .action-row,
  .provider-actions {
    grid-template-columns: 1fr;
  }

  .hero-status-card {
    min-width: 0;
  }
}
.supply-card { margin: 20px 0; padding: 24px; }
.supply-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; margin: 16px 0; font-size: 14px; }
.supply-item { display: flex; align-items: center; gap: 8px; }
.supply-num { width: 80px; }
.supply-msg { margin-left: 10px; font-size: 13px; opacity: .8; }
.wizard-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin:14px 0}
.wizard-preset{text-align:left;border:1px solid rgba(0,0,0,.12);border-radius:var(--radius-lg);padding:14px;background:transparent;cursor:pointer;display:grid;gap:4px}
.wizard-preset:hover{border-color:currentColor}
.wizard-preset span{opacity:.75;font-size:13px}.wizard-preset small{opacity:.55;font-size:12px;word-break:break-all}
.wizard-steps{margin:0;padding-left:20px;line-height:1.9;opacity:.85;font-size:14px}
</style>
