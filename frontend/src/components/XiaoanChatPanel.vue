<template>
  <!-- 小安 v2 网页记录页聊天面板：右侧抽屉与编辑器同屏，可收起/拖宽，窄屏覆盖式。
       会话与手机小安对话同账号同步（/workspace/xiaoan/*）；收集页不挂此面板。 -->
  <div v-if="open" class="xiaoan-scrim" @click="emit('close')" />
  <aside
    v-if="open"
    class="xiaoan-panel"
    :style="{ width: `${panelWidth}px` }"
    role="complementary"
    aria-label="小安聊天面板"
  >
    <div
      class="xiaoan-resize"
      title="拖动调整宽度"
      @pointerdown="startResize"
    />
    <header class="xiaoan-head">
      <div class="xiaoan-avatar" aria-hidden="true"><img src="/xiaoan-avatar-128.webp" srcset="/xiaoan-avatar-128.webp 128w, /xiaoan-avatar-256.webp 256w, /xiaoan-avatar.webp 512w" sizes="32px" alt="" /></div>
      <div class="xiaoan-head-main">
        <strong>小安</strong>
        <label class="xiaoan-provider" title="当前供应商（与设置页同一状态）">
          <select v-model="providerId" :disabled="sending" @change="switchProvider">
            <option v-for="p in providerOptions" :key="p.id" :value="String(p.id)">
              {{ p.name }}{{ p.model ? ` · ${p.model}` : '' }}
            </option>
          </select>
        </label>
      </div>
      <button type="button" class="xiaoan-icon-btn" title="历史会话" @click="showHistory = !showHistory">历史</button>
      <button type="button" class="xiaoan-icon-btn" title="新对话" @click="newConversation">新对话</button>
      <button type="button" class="xiaoan-icon-btn" title="收起面板" @click="emit('close')">收起</button>
    </header>

    <div v-if="showHistory" class="xiaoan-history">
      <input v-model="historyQuery" class="xiaoan-history-search" placeholder="搜索会话" @input="loadHistory" />
      <p v-if="!history.length" class="xiaoan-history-empty">还没有历史会话</p>
      <button
        v-for="item in history"
        :key="item.id"
        type="button"
        class="xiaoan-history-item"
        :class="{ active: item.id === conversationId }"
        @click="openConversation(item.id)"
      >
        <span class="xiaoan-history-title">{{ item.pinned ? '置顶 · ' : '' }}{{ item.title || '新对话' }}</span>
        <small>{{ item.messageCount || 0 }} 条</small>
        <span class="xiaoan-history-ops" @click.stop>
          <button type="button" @click="togglePin(item)">{{ item.pinned ? '取消置顶' : '置顶' }}</button>
          <button type="button" @click="renameConversation(item)">改名</button>
          <button type="button" @click="removeConversation(item)">删除</button>
        </span>
      </button>
    </div>

    <div v-if="pageRef && referenceOn" class="xiaoan-ref">
      <span class="xiaoan-ref-badge">{{ pageTypeLabel }}</span>
      <span class="xiaoan-ref-title">{{ pageRef.title || '无标题' }}</span>
      <small>{{ pageRef.blockCount || 0 }} 块{{ pageRef.charCount ? ` · ${pageRef.charCount} 字` : '' }}</small>
      <button type="button" title="移除页面引用" @click="referenceOn = false">移除引用</button>
    </div>
    <button v-else-if="pageRef" type="button" class="xiaoan-ref-restore" @click="referenceOn = true">
      引用当前页「{{ pageRef.title || '无标题' }}」
    </button>

    <div ref="messagesEl" class="xiaoan-messages" @scroll="onMessagesScroll">
      <div v-if="!messages.length && !sending" class="xiaoan-empty">
        <div class="xiaoan-avatar large" aria-hidden="true"><img src="/xiaoan-avatar-256.webp" srcset="/xiaoan-avatar-128.webp 128w, /xiaoan-avatar-256.webp 256w, /xiaoan-avatar.webp 512w" sizes="64px" alt="" /></div>
        <p>{{ statusLine || '问小安：安排、打卡、生成计划，或直接说要改当前页哪里。' }}</p>
        <div class="xiaoan-chips">
          <button v-for="chip in chips" :key="chip.label" type="button" @click="send(chip.text)">{{ chip.label }}</button>
        </div>
      </div>

      <div
        v-for="message in messages"
        :key="message.id"
        class="xiaoan-msg"
        :class="message.role === 'user' ? 'is-user' : 'is-assistant'"
      >
        <div class="xiaoan-msg-role">{{ message.role === 'user' ? '你' : '小安' }}</div>
        <!-- eslint-disable-next-line vue/no-v-html -- chatMarkdownHtml 已转义 -->
        <div class="xiaoan-msg-body" v-html="chatMarkdownHtml(message.content)" />
        <div v-if="message.actions?.length" class="xiaoan-cards">
          <div
            v-for="card in message.actions"
            :key="card.id"
            class="xiaoan-card"
            :class="[`status-${card.status}`, { proposal: card.type === 'proposal' }]"
          >
            <div class="xiaoan-card-head">
              <span class="xiaoan-card-badge">{{ cardBadge(card) }}</span>
              <strong>{{ card.title }}</strong>
              <span v-if="card.tier" class="xiaoan-card-tier">{{ card.tier }} 档{{ card.needsReview ? ' · 待核对' : '' }}</span>
            </div>
            <p v-if="card.summary" class="xiaoan-card-summary">{{ card.summary }}</p>
            <p v-if="card.error" class="xiaoan-card-error">{{ card.error }}</p>
            <div class="xiaoan-card-ops">
              <template v-if="card.type === 'proposal' && card.status === 'pending'">
                <button type="button" class="primary" :disabled="cardBusy === card.id" @click="decide(card, true)">确认执行</button>
                <button type="button" :disabled="cardBusy === card.id" @click="decide(card, false)">取消</button>
              </template>
              <template v-else-if="card.status === 'done' || card.status === 'confirmed'">
                <button v-if="card.undoable" type="button" :disabled="cardBusy === card.id" @click="undo(card)">撤销</button>
                <button v-if="canEdit(card)" type="button" :disabled="cardBusy === card.id" @click="startEdit(card)">编辑</button>
                <button v-if="cardLocate(card)" type="button" @click="locate(card)">查看定位</button>
                <button v-if="card.needsReview" type="button" :disabled="cardBusy === card.id" @click="confirmSmart(card)">没问题</button>
              </template>
              <span v-else-if="card.status === 'undone'" class="xiaoan-card-state">已撤销</span>
              <span v-else-if="card.status === 'rejected'" class="xiaoan-card-state">已取消</span>
              <span v-if="card.providerLabel" class="xiaoan-card-provider">{{ card.providerLabel }}</span>
            </div>
            <form v-if="editingCardId === card.id" class="xiaoan-card-edit" @submit.prevent="submitEdit(card)">
              <label>标题<input v-model="editForm.title" /></label>
              <label>日期<input v-model="editForm.date" type="date" /></label>
              <label>时间<input v-model="editForm.time" type="time" /></label>
              <label class="inline">
                <input v-model="editForm.reminderEnabled" type="checkbox" /> 提醒
                <input v-model.number="editForm.reminderMinutesBefore" type="number" min="0" max="10080" class="minutes" /> 分钟前
              </label>
              <div class="xiaoan-card-ops">
                <button type="submit" class="primary" :disabled="cardBusy === card.id">保存（即确认）</button>
                <button type="button" @click="editingCardId = ''">取消</button>
              </div>
            </form>
          </div>
        </div>
        <div v-if="message.role === 'assistant'" class="xiaoan-msg-meta">
          <span v-if="message.providerLabel">{{ message.providerLabel }}</span>
          <span v-else-if="message.model">{{ message.model }}</span>
          <button type="button" @click="copyMessage(message)">复制</button>
          <button
            v-if="message.id === lastAssistantId && conversationId"
            type="button"
            :disabled="sending"
            @click="regenerate"
          >重新生成</button>
        </div>
      </div>

      <div v-if="streamingText || sending" class="xiaoan-msg is-assistant">
        <div class="xiaoan-msg-role">小安</div>
        <!-- eslint-disable-next-line vue/no-v-html -->
        <div v-if="streamingText" class="xiaoan-msg-body" v-html="chatMarkdownHtml(streamingText)" />
        <div v-else class="xiaoan-typing" aria-label="小安正在思考"><i /><i /><i /></div>
      </div>
      <div v-if="sendError" class="xiaoan-error">
        <p>{{ sendError }}</p>
        <div>
          <button type="button" @click="retryLast">重试</button>
          <button type="button" @click="saveErrorToCapture">存入收集箱</button>
        </div>
      </div>
    </div>

    <div v-if="messages.length" class="xiaoan-chips compact">
      <button v-for="chip in chips" :key="chip.label" type="button" :disabled="sending" @click="send(chip.text)">{{ chip.label }}</button>
    </div>

    <footer class="xiaoan-composer">
      <AiSessionChips />
      <div class="xiaoan-input-row">
        <textarea
          ref="inputEl"
          v-model="draft"
          rows="1"
          placeholder="问小安…（Enter 发送，Shift+Enter 换行）"
          @keydown.enter.exact.prevent="send()"
          @input="autoGrow"
        />
        <button v-if="sending" type="button" class="xiaoan-send stop" @click="stopSending">停止</button>
        <button v-else type="button" class="xiaoan-send" :disabled="!draft.trim()" @click="send()">发送</button>
      </div>
    </footer>
  </aside>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import AiSessionChips from '@/components/AiSessionChips.vue'
import { useWorkspaceAiStore } from '@/stores/workspaceAi.js'
import { useToast } from '@/composables/useToast'
import { chatMarkdownHtml, displayChatContent } from '@/utils/chatMarkdown.js'
import {
  createQuickCapture,
  decideXiaoanProposal,
  deleteXiaoanConversation,
  editXiaoanCard,
  getXiaoanConversation,
  getXiaoanStatus,
  listAiProviders,
  listXiaoanConversations,
  regenerateXiaoanMessage,
  streamXiaoanMessage,
  undoXiaoanCard,
  updateAiSelection,
  updateXiaoanConversation
} from '@/api/workspace.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  // { pageId, planId, pageType: plan|note|memo, title, blockCount, charCount }
  pageRef: { type: Object, default: null },
  source: { type: String, default: 'web-panel' }
})
const emit = defineEmits(['close', 'inserted', 'locate', 'changed'])

const store = useWorkspaceAiStore()
const { success, error: toastError } = useToast()

const WIDTH_KEY = 'xiaoanPanelWidth'
const panelWidth = ref(Math.min(Math.max(Number(localStorage.getItem(WIDTH_KEY)) || 420, 320), 720))
const referenceOn = ref(true)
const conversationId = ref(null)
const messages = ref([])
const draft = ref('')
const sending = ref(false)
const streamingText = ref('')
const sendError = ref('')
const statusLine = ref('')
const chips = ref([])
const showHistory = ref(false)
const history = ref([])
const historyQuery = ref('')
const cardBusy = ref('')
const editingCardId = ref('')
const editForm = ref({ title: '', date: '', time: '', reminderEnabled: false, reminderMinutesBefore: 10 })
const providerId = ref('')
const messagesEl = ref(null)
const inputEl = ref(null)
let abortController = null
let lastPayload = null
let stickToBottom = true
let loadedForPageKey = ''

const pageTypeLabel = computed(() => ({ plan: '计划', note: '笔记', memo: '备忘' }[props.pageRef?.pageType] || '记录'))
const providerOptions = computed(() => {
  const list = (store.providersWithDefault || []).filter((p) => p.status === 'active')
  return list.length ? list : [{ id: 'default-litellm', name: '小安', model: 'xiaoan-default' }]
})
const lastAssistantId = computed(() => [...messages.value].reverse().find((m) => m.role === 'assistant')?.id)

const scrollBottom = async (force = false) => {
  await nextTick()
  const el = messagesEl.value
  if (el && (force || stickToBottom)) el.scrollTop = el.scrollHeight
}
const onMessagesScroll = () => {
  const el = messagesEl.value
  if (el) stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80
}
const autoGrow = () => {
  const el = inputEl.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 140)}px`
}

const startResize = (event) => {
  const startX = event.clientX
  const startWidth = panelWidth.value
  const move = (e) => {
    panelWidth.value = Math.min(Math.max(startWidth + (startX - e.clientX), 320), Math.min(720, window.innerWidth - 24))
  }
  const up = () => {
    localStorage.setItem(WIDTH_KEY, String(panelWidth.value))
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

const loadStatusAndProviders = async () => {
  try {
    const [statusRes, providersRes] = await Promise.all([
      getXiaoanStatus({ pageType: props.pageRef?.pageType || '' }),
      listAiProviders().catch(() => null)
    ])
    if (statusRes?.success) {
      statusLine.value = statusRes.data.statusLine || ''
      chips.value = statusRes.data.chips || []
    }
    if (providersRes?.success) {
      store.setProviders(providersRes.data?.providers || [])
      providerId.value = String(
        providersRes.data?.selection?.currentProviderId
        || providersRes.data?.currentProviderId
        || store.normalizedSelectedProviderId
        || 'default-litellm'
      )
    }
  } catch { /* 状态失败不挡聊天，chips 用页型兜底 */ }
  if (!chips.value.length) {
    const byType = {
      plan: ['生成大纲', '拆成待办', '排到日程'],
      note: ['续写', '整理成要点', '生成复习卡'],
      memo: ['整理', '转计划', '拆成待办']
    }
    chips.value = (byType[props.pageRef?.pageType] || ['今天还有什么没做', '生成一份计划', '这周完成得怎么样'])
      .map((label) => ({ label, text: label }))
  }
}

const switchProvider = async () => {
  store.setSelectedProviderId(providerId.value)
  try {
    await updateAiSelection({ currentProviderId: providerId.value })
    success('当前供应商已切换，人设和工具不变')
  } catch {
    toastError('供应商切换没保存', { description: '本会话仍按所选供应商发送' })
  }
}

/* 打开面板：默认最近会话（同页优先），关面板不丢 */
const loadRecent = async () => {
  const pageKey = `${props.pageRef?.pageId || ''}:${props.pageRef?.planId || ''}`
  if (loadedForPageKey === pageKey && conversationId.value) return
  loadedForPageKey = pageKey
  try {
    const res = await listXiaoanConversations({ limit: 30 })
    const list = res?.data?.conversations || []
    const samePage = list.find((c) => props.pageRef?.pageId && c.pageRef?.pageId === props.pageRef.pageId)
    const target = samePage || list[0]
    if (target) await openConversation(target.id, { silent: true })
  } catch { /* 无历史就空状态 */ }
}

const openConversation = async (id, { silent = false } = {}) => {
  const res = await getXiaoanConversation(id)
  if (!res?.success) {
    if (!silent) toastError('对话打开失败')
    return
  }
  conversationId.value = res.data.conversation.id
  messages.value = res.data.conversation.messages || []
  showHistory.value = false
  await scrollBottom(true)
}

const loadHistory = async () => {
  const res = await listXiaoanConversations({ limit: 50, q: historyQuery.value || undefined })
  history.value = res?.data?.conversations || []
}

const newConversation = () => {
  conversationId.value = null
  messages.value = []
  sendError.value = ''
  showHistory.value = false
  inputEl.value?.focus()
}

const togglePin = async (item) => {
  await updateXiaoanConversation(item.id, { pinned: !item.pinned })
  await loadHistory()
}
const renameConversation = async (item) => {
  const title = window.prompt('会话名称', item.title || '')
  if (!title?.trim()) return
  await updateXiaoanConversation(item.id, { title: title.trim() })
  await loadHistory()
}
const removeConversation = async (item) => {
  if (!window.confirm(`删除会话「${item.title || '新对话'}」？已落库的动作不受影响。`)) return
  await deleteXiaoanConversation(item.id)
  if (conversationId.value === item.id) newConversation()
  await loadHistory()
}

const buildPayload = (text) => ({
  message: text,
  source: props.source,
  pageRef: referenceOn.value && props.pageRef ? props.pageRef : undefined,
  providerId: providerId.value || undefined,
  model: store.normalizedSelectedModel || undefined,
  thinking: store.deepThinking,
  webSearch: store.webSearch,
  clientMessageId: `user-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
})

const applyDone = (data) => {
  conversationId.value = data.conversationId
  if (data.userMessage && !messages.value.some((m) => m.id === data.userMessage.id)) {
    messages.value.push(data.userMessage)
  }
  if (data.message) messages.value.push(data.message)
  if (data.chips?.length) chips.value = data.chips
  if (data.statusLine !== undefined) statusLine.value = data.statusLine || statusLine.value
  const insertedCards = (data.cards || []).filter((c) => c.status === 'done'
    && ['fill_plan_outline', 'insert_page_blocks', 'summarize_page', 'split_page_tasks'].includes(c.action))
  if (insertedCards.length) emit('inserted', insertedCards)
  emit('changed', data)
}

const send = async (preset) => {
  const text = String(preset || draft.value || '').trim()
  if (!text || sending.value) return
  draft.value = ''
  autoGrow()
  sendError.value = ''
  sending.value = true
  streamingText.value = ''
  stickToBottom = true
  const payload = buildPayload(text)
  lastPayload = { text, payload }
  messages.value.push({ id: payload.clientMessageId, role: 'user', content: text, createdAt: new Date().toISOString() })
  await scrollBottom(true)
  abortController = new AbortController()
  try {
    const data = await streamXiaoanMessage(conversationId.value, payload, {
      signal: abortController.signal,
      onEvent: (event, eventData) => {
        if (event === 'delta') {
          streamingText.value += eventData.text || ''
          scrollBottom()
        }
      }
    })
    // done 里的 userMessage 与本地乐观消息同 id，去重后以服务端为准
    messages.value = messages.value.filter((m) => m.id !== payload.clientMessageId)
    applyDone(data)
  } catch (err) {
    if (err?.name === 'AbortError') {
      if (streamingText.value) {
        messages.value.push({
          id: `assistant-stopped-${Date.now()}`, role: 'assistant',
          content: `${displayChatContent(streamingText.value)}\n（已停止，服务端可能仍在落库，刷新会话可核对）`,
          providerLabel: '已停止'
        })
      }
    } else {
      sendError.value = err?.code === 'AI_NOT_CONFIGURED'
        ? '还没配置小安模型引擎：去「我的 / 小安模型引擎」启用默认小安或配 BYOK。'
        : (err?.message || '小安暂时没处理成功，输入还在，可重试。')
      draft.value = text
    }
  } finally {
    sending.value = false
    streamingText.value = ''
    abortController = null
    await scrollBottom()
    inputEl.value?.focus()
  }
}

const stopSending = () => abortController?.abort()
const retryLast = () => { if (lastPayload) send(lastPayload.text) }
const saveErrorToCapture = async () => {
  if (!lastPayload?.text) return
  const res = await createQuickCapture({ content: lastPayload.text, type: 'idea' })
  if (res?.success) {
    success('已存入收集箱，没丢')
    sendError.value = ''
  } else toastError('存入收集箱失败')
}

const regenerate = async () => {
  if (!conversationId.value || sending.value) return
  sending.value = true
  sendError.value = ''
  try {
    const res = await regenerateXiaoanMessage(conversationId.value, {
      pageRef: referenceOn.value ? props.pageRef : undefined,
      providerId: providerId.value || undefined,
      thinking: store.deepThinking,
      webSearch: store.webSearch
    })
    if (!res?.success) throw new Error(res?.error || '重新生成失败')
    const fresh = await getXiaoanConversation(conversationId.value)
    if (fresh?.success) messages.value = fresh.data.conversation.messages || []
    if (res.data?.removedCards?.some((c) => c.status === 'done')) {
      success('已重新生成', { description: '上一条已落库的动作未自动撤销' })
    }
    emit('changed', res.data)
  } catch (err) {
    sendError.value = err?.message || '重新生成失败'
  } finally {
    sending.value = false
    await scrollBottom()
  }
}

const copyMessage = async (message) => {
  try {
    await navigator.clipboard.writeText(displayChatContent(message.content))
    success('已复制')
  } catch { toastError('复制失败') }
}

/* ---------- 动作卡 ---------- */
const cardBadge = (card) => {
  if (card.type === 'proposal') return card.status === 'pending' ? '提案 · 待确认' : '提案'
  if (card.status === 'failed') return '没落成'
  if (card.status === 'undone') return '已撤销'
  return card.label || '已落库'
}
const canEdit = (card) => card.kind === 'smart_capture' || card.tool === 'schedule_task'
const cardLocate = (card) => card.entity?.blockIds?.length || card.entity?.pageId || card.action === 'fill_plan_outline'
const locate = (card) => emit('locate', card)

const replaceCard = (next) => {
  for (const message of messages.value) {
    const idx = (message.actions || []).findIndex((a) => a.id === next.id)
    if (idx >= 0) message.actions.splice(idx, 1, next)
  }
}
const undo = async (card) => {
  cardBusy.value = card.id
  try {
    const res = await undoXiaoanCard(conversationId.value, card.id)
    if (!res?.success) throw new Error(res?.error || '撤销失败')
    replaceCard(res.data.card)
    success(res.message || '已撤销')
    emit('inserted', [res.data.card])
    emit('changed', { cards: [res.data.card] })
  } catch (err) {
    toastError('撤销失败', { description: err?.message })
  } finally { cardBusy.value = '' }
}
const decide = async (card, approve) => {
  cardBusy.value = card.id
  try {
    const res = await decideXiaoanProposal(conversationId.value, card.id, approve)
    if (!res?.success) throw new Error(res?.error || '处理失败')
    replaceCard(res.data.card)
    success(res.message || (approve ? '已执行' : '已取消'))
    emit('changed', { cards: [res.data.card] })
  } catch (err) {
    toastError('提案处理失败', { description: err?.message })
  } finally { cardBusy.value = '' }
}
const confirmSmart = async (card) => {
  cardBusy.value = card.id
  try {
    const res = await editXiaoanCard(conversationId.value, card.id, { confirm: true })
    if (!res?.success) throw new Error(res?.error || '确认失败')
    replaceCard(res.data.card)
  } catch (err) {
    toastError('确认失败', { description: err?.message })
  } finally { cardBusy.value = '' }
}
const startEdit = (card) => {
  editingCardId.value = card.id
  editForm.value = {
    title: card.title || '',
    date: card.entity?.date || '',
    time: card.entity?.startTime || '',
    reminderEnabled: card.entity?.reminderMinutesBefore != null,
    reminderMinutesBefore: card.entity?.reminderMinutesBefore ?? 10
  }
}
const submitEdit = async (card) => {
  cardBusy.value = card.id
  try {
    const res = await editXiaoanCard(conversationId.value, card.id, {
      title: editForm.value.title,
      date: editForm.value.date || undefined,
      time: editForm.value.time || null,
      reminderEnabled: editForm.value.reminderEnabled,
      reminderMinutesBefore: editForm.value.reminderMinutesBefore
    })
    if (!res?.success) throw new Error(res?.error || '编辑失败')
    replaceCard(res.data.card)
    editingCardId.value = ''
    success(res.message || '已保存')
    emit('changed', { cards: [res.data.card] })
  } catch (err) {
    toastError('编辑失败', { description: err?.message })
  } finally { cardBusy.value = '' }
}

watch(() => props.open, async (open) => {
  if (!open) return
  referenceOn.value = true
  await loadStatusAndProviders()
  await loadRecent()
  await nextTick()
  inputEl.value?.focus()
}, { immediate: true })

watch(() => [props.pageRef?.pageId, props.pageRef?.planId], () => {
  if (props.open) loadRecent()
})

onBeforeUnmount(() => abortController?.abort())
</script>

<style scoped>
.xiaoan-scrim { display: none; }
.xiaoan-panel {
  position: fixed; top: 0; right: 0; bottom: 0; z-index: 80;
  max-width: calc(100vw - 16px);
  display: flex; flex-direction: column;
  background: var(--workbench-surface, #fff);
  color: var(--workbench-text, #18181b);
  border-left: 1px solid var(--workbench-border, rgba(24,24,27,.12));
  box-shadow: -18px 0 48px rgba(0,0,0,.14);
  box-sizing: border-box;
}
.xiaoan-resize {
  position: absolute; left: -4px; top: 0; bottom: 0; width: 8px;
  cursor: ew-resize; z-index: 2;
}
.xiaoan-head {
  display: flex; align-items: center; gap: .55rem;
  padding: .8rem .9rem; border-bottom: 1px solid var(--workbench-border, rgba(24,24,27,.12));
}
.xiaoan-avatar {
  width: 2.25rem; height: 2.25rem; flex: none; overflow: hidden; background: #050914;
  border-radius: 50%; border: 1.5px solid var(--accent-strong, #18181b);
  box-shadow: 0 2px 10px rgba(0,0,0,.16);
}
.xiaoan-avatar img { width: 100%; height: 100%; display: block; object-fit: cover; }
.xiaoan-avatar.large { width: 4rem; height: 4rem; margin: 0 auto; }
.xiaoan-head-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: .15rem; }
.xiaoan-provider select {
  max-width: 100%; border: 0; background: transparent; padding: 0;
  color: var(--workbench-text-muted, #71717a); font-size: .75rem; cursor: pointer; outline: none;
}
.xiaoan-icon-btn {
  border: 1px solid var(--workbench-border, rgba(24,24,27,.14)); background: transparent;
  color: var(--workbench-text-muted, #52525b); border-radius: 999px;
  padding: .3rem .65rem; font-size: .78rem; cursor: pointer; flex: none;
}
.xiaoan-icon-btn:hover { color: var(--workbench-text, #18181b); }
.xiaoan-history {
  border-bottom: 1px solid var(--workbench-border, rgba(24,24,27,.12));
  padding: .7rem .9rem; display: flex; flex-direction: column; gap: .35rem;
  max-height: 42vh; overflow: auto;
}
.xiaoan-history-search {
  border: 1px solid var(--workbench-border, rgba(24,24,27,.14)); border-radius: 999px;
  background: transparent; color: inherit; padding: .45rem .8rem; outline: none; font-size: .85rem;
}
.xiaoan-history-empty { color: var(--workbench-text-muted, #71717a); font-size: .82rem; margin: .3rem 0; }
.xiaoan-history-item {
  display: flex; align-items: center; gap: .5rem; text-align: left;
  border: 1px solid transparent; background: transparent; color: inherit;
  border-radius: .7rem; padding: .5rem .6rem; cursor: pointer; font-size: .86rem;
}
.xiaoan-history-item:hover, .xiaoan-history-item.active { background: var(--workbench-surface-muted, rgba(24,24,27,.05)); }
.xiaoan-history-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.xiaoan-history-item small { color: var(--workbench-text-muted, #71717a); }
.xiaoan-history-ops { display: inline-flex; gap: .35rem; }
.xiaoan-history-ops button {
  border: 0; background: transparent; color: var(--workbench-text-muted, #71717a);
  font-size: .75rem; cursor: pointer; padding: 0;
}
.xiaoan-ref {
  display: flex; align-items: center; gap: .5rem;
  margin: .7rem .9rem 0; padding: .55rem .75rem;
  border: 1px solid var(--workbench-border, rgba(24,24,27,.12)); border-radius: .8rem;
  background: var(--workbench-surface-muted, rgba(24,24,27,.04)); font-size: .82rem;
}
.xiaoan-ref-badge {
  border: 1px solid var(--accent-strong, #18181b); color: var(--accent-strong, #18181b);
  border-radius: 999px; padding: .05rem .5rem; font-size: .72rem; font-weight: 700; flex: none;
}
.xiaoan-ref-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.xiaoan-ref small { color: var(--workbench-text-muted, #71717a); }
.xiaoan-ref button, .xiaoan-ref-restore {
  border: 0; background: transparent; color: var(--workbench-text-muted, #71717a);
  font-size: .78rem; cursor: pointer; flex: none;
}
.xiaoan-ref-restore { margin: .7rem .9rem 0; text-align: left; padding: 0; }
.xiaoan-messages { flex: 1; overflow-y: auto; padding: 1rem .9rem; display: flex; flex-direction: column; gap: 1rem; }
.xiaoan-empty { text-align: center; color: var(--workbench-text-muted, #52525b); padding: 2rem .5rem; }
.xiaoan-empty p { line-height: 1.7; font-size: .92rem; }
.xiaoan-chips { display: flex; flex-wrap: wrap; gap: .45rem; justify-content: center; }
.xiaoan-chips.compact { justify-content: flex-start; padding: 0 .9rem .6rem; }
.xiaoan-chips button {
  border: 1px solid var(--workbench-border, rgba(24,24,27,.16)); background: transparent;
  color: inherit; border-radius: 999px; padding: .38rem .8rem; font-size: .82rem; cursor: pointer;
}
.xiaoan-chips button:hover:not(:disabled) { border-color: var(--accent-strong, #18181b); color: var(--accent-strong, #18181b); }
.xiaoan-chips button:disabled { opacity: .5; cursor: default; }
.xiaoan-msg { max-width: 92%; }
.xiaoan-msg.is-user { align-self: flex-end; }
.xiaoan-msg.is-assistant { align-self: flex-start; width: 100%; }
.xiaoan-msg-role { font-size: .72rem; color: var(--workbench-text-muted, #71717a); margin-bottom: .25rem; }
.xiaoan-msg.is-user .xiaoan-msg-role { text-align: right; }
.xiaoan-msg-body { line-height: 1.75; font-size: .93rem; word-break: break-word; }
.xiaoan-msg.is-user .xiaoan-msg-body {
  background: var(--workbench-surface-muted, rgba(24,24,27,.06));
  border-radius: 1rem 1rem .25rem 1rem; padding: .6rem .85rem;
}
.xiaoan-msg-body :deep(.chat-p) { margin: 0 0 .55rem; }
.xiaoan-msg-body :deep(.chat-h) { margin: .8rem 0 .4rem; font-size: 1rem; }
.xiaoan-msg-body :deep(.chat-list) { margin: 0 0 .55rem; padding-left: 1.3rem; }
.xiaoan-msg-body :deep(.chat-quote) {
  border-left: 3px solid var(--accent-strong, #18181b); margin: 0 0 .55rem;
  padding-left: .8rem; color: var(--workbench-text-muted, #52525b);
}
.xiaoan-msg-body :deep(.chat-code) {
  background: var(--workbench-surface-muted, rgba(24,24,27,.06));
  border-radius: .7rem; padding: .8rem; overflow-x: auto; font-size: .82rem; margin: 0 0 .55rem;
}
.xiaoan-msg-body :deep(.chat-table-wrap) { overflow-x: auto; margin: 0 0 .55rem; }
.xiaoan-msg-body :deep(table) { border-collapse: collapse; font-size: .85rem; }
.xiaoan-msg-body :deep(th), .xiaoan-msg-body :deep(td) {
  border: 1px solid var(--workbench-border, rgba(24,24,27,.14)); padding: .35rem .6rem; text-align: left; white-space: nowrap;
}
.xiaoan-msg-body :deep(.chat-hr) { border: 0; border-top: 1px solid var(--workbench-border, rgba(24,24,27,.14)); margin: .8rem 0; }
.xiaoan-msg-meta {
  display: flex; gap: .7rem; align-items: center; margin-top: .35rem;
  font-size: .72rem; color: var(--workbench-text-muted, #71717a);
}
.xiaoan-msg-meta button { border: 0; background: transparent; color: inherit; cursor: pointer; padding: 0; font-size: .72rem; }
.xiaoan-cards { display: flex; flex-direction: column; gap: .55rem; margin-top: .6rem; }
.xiaoan-card {
  border: 1px solid var(--workbench-border, rgba(24,24,27,.14));
  border-left: 3px solid var(--accent-strong, #18181b);
  border-radius: .8rem; padding: .7rem .85rem;
  background: var(--workbench-surface-muted, rgba(24,24,27,.03));
}
.xiaoan-card.status-failed { border-left-color: #dc2626; }
.xiaoan-card.status-undone, .xiaoan-card.status-rejected { opacity: .55; }
.xiaoan-card.proposal { border-left-color: #d97706; }
.xiaoan-card-head { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; font-size: .88rem; }
.xiaoan-card-badge {
  font-size: .7rem; font-weight: 700; color: var(--accent-strong, #18181b);
  border: 1px solid currentColor; border-radius: 999px; padding: .05rem .5rem;
}
.xiaoan-card-tier { font-size: .72rem; color: var(--workbench-text-muted, #71717a); }
.xiaoan-card-summary { margin: .4rem 0 0; font-size: .86rem; line-height: 1.6; color: var(--workbench-text-muted, #3f3f46); }
.xiaoan-card-error { margin: .4rem 0 0; font-size: .82rem; color: #dc2626; }
.xiaoan-card-ops { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; margin-top: .6rem; }
.xiaoan-card-ops button {
  border: 1px solid var(--workbench-border, rgba(24,24,27,.18)); background: transparent;
  color: inherit; border-radius: 999px; padding: .32rem .8rem; font-size: .8rem; cursor: pointer;
}
.xiaoan-card-ops button.primary { background: var(--ink, #18181b); color: var(--paper, #fff); border-color: transparent; }
.xiaoan-card-ops button:disabled { opacity: .5; cursor: default; }
.xiaoan-card-state { font-size: .78rem; color: var(--workbench-text-muted, #71717a); }
.xiaoan-card-provider { margin-left: auto; font-size: .7rem; color: var(--workbench-text-muted, #71717a); }
.xiaoan-card-edit { display: grid; gap: .5rem; margin-top: .7rem; font-size: .82rem; }
.xiaoan-card-edit label { display: grid; gap: .25rem; color: var(--workbench-text-muted, #52525b); }
.xiaoan-card-edit label.inline { display: flex; align-items: center; gap: .45rem; }
.xiaoan-card-edit input {
  border: 1px solid var(--workbench-border, rgba(24,24,27,.16)); border-radius: .55rem;
  background: transparent; color: inherit; padding: .45rem .6rem; outline: none; box-sizing: border-box;
}
.xiaoan-card-edit .minutes { width: 4.5rem; }
.xiaoan-typing { display: inline-flex; gap: .3rem; padding: .4rem 0; }
.xiaoan-typing i {
  width: .45rem; height: .45rem; border-radius: 50%;
  background: var(--accent-strong, #18181b); animation: xiaoan-breathe 1.2s infinite ease-in-out;
}
.xiaoan-typing i:nth-child(2) { animation-delay: .15s; }
.xiaoan-typing i:nth-child(3) { animation-delay: .3s; }
@keyframes xiaoan-breathe { 0%, 100% { opacity: .25; transform: scale(.8); } 50% { opacity: 1; transform: scale(1); } }
.xiaoan-error {
  border: 1px solid rgba(220,38,38,.35); border-radius: .8rem; padding: .75rem .9rem;
  font-size: .86rem; color: #b91c1c;
}
.xiaoan-error p { margin: 0 0 .55rem; line-height: 1.6; }
.xiaoan-error button {
  border: 1px solid currentColor; background: transparent; color: inherit;
  border-radius: 999px; padding: .3rem .8rem; font-size: .8rem; cursor: pointer; margin-right: .5rem;
}
.xiaoan-composer {
  border-top: 1px solid var(--workbench-border, rgba(24,24,27,.12));
  padding: .7rem .9rem calc(.8rem + env(safe-area-inset-bottom));
  display: flex; flex-direction: column; gap: .55rem;
}
.xiaoan-input-row { display: flex; gap: .55rem; align-items: flex-end; }
.xiaoan-input-row textarea {
  flex: 1; resize: none; border: 1px solid var(--workbench-border, rgba(24,24,27,.16));
  border-radius: .9rem; background: transparent; color: inherit;
  padding: .65rem .8rem; font-size: .93rem; line-height: 1.55; outline: none; box-sizing: border-box;
  max-height: 140px; font-family: inherit;
}
.xiaoan-input-row textarea:focus { border-color: var(--accent-strong, #18181b); }
.xiaoan-send {
  flex: none; border: 0; border-radius: 999px; padding: .6rem 1.1rem;
  background: var(--ink, #18181b); color: var(--paper, #fff);
  font-size: .88rem; font-weight: 600; cursor: pointer;
}
.xiaoan-send:disabled { opacity: .4; cursor: default; }
.xiaoan-send.stop { background: transparent; color: #dc2626; border: 1px solid currentColor; }
:global(.dark) .xiaoan-send { background: var(--paper, #fafafa); color: var(--ink, #18181b); }
:global(.dark) .xiaoan-card-ops button.primary { background: var(--paper, #fafafa); color: var(--ink, #18181b); }
@media (max-width: 720px) {
  .xiaoan-scrim {
    display: block; position: fixed; inset: 0; z-index: 79;
    background: rgba(0,0,0,.32);
  }
  .xiaoan-panel { width: min(100vw, 440px) !important; }
  .xiaoan-resize { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .xiaoan-typing i { animation: none; }
}
</style>
