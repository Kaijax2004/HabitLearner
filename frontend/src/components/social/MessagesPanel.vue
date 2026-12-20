<template>
  <div class="msg-layout">
    <!-- 会话列表：通知聚合置顶 -->
    <section class="social-panel msg-list-panel">
      <button type="button" class="msg-row msg-notify" @click="$emit('open-notifications')">
        <span class="msg-avatar">知</span>
        <span class="msg-row-main">
          <strong>通知</strong>
          <small>{{ notifyLatest ? '关注、回关、戳、方案回流都在这里' : '暂无通知' }}</small>
        </span>
        <span v-if="notificationsUnread" class="social-badge">{{ notificationsUnread > 99 ? '99+' : notificationsUnread }}</span>
      </button>
      <div v-if="friends.length" class="msg-newchat">
        <span class="social-muted">新聊天</span>
        <div class="msg-newchat-row">
          <button v-for="f in friends" :key="f.userId" type="button" class="msg-newchat-item" @click="startChat(f)">
            <span class="msg-avatar msg-avatar-sm"><img v-if="avatarOf(f)" :src="avatarOf(f)" alt="" /><i v-else>{{ initialOf(f.nickname || f.username) }}</i></span>
            <small>{{ f.nickname || f.username }}</small>
          </button>
        </div>
      </div>
      <input v-if="conversations.length > 6" v-model.trim="convQuery" class="msg-search" placeholder="搜索会话" />
      <ListSkeleton v-if="loading && !conversations.length" :rows="4" avatar label="正在加载会话" />
      <div v-else-if="!conversations.length" class="msg-empty">
        <p class="social-muted">还没有私聊。私聊仅限互关好友——搜朋友的用户名关注，等对方回关就能聊。</p>
        <button type="button" class="workbench-primary social-btn-sm" @click="$emit('go-friends')">去加好友</button>
      </div>
      <p v-else-if="!filteredConversations.length" class="social-muted">没有匹配「{{ convQuery }}」的会话。</p>
      <ul v-else class="msg-rows">
        <li v-for="conv in filteredConversations" :key="conv.id">
          <button type="button" :class="['msg-row', { 'is-active': activeId === conv.id }]" @click="openChat(conv)">
            <span class="msg-avatar"><img v-if="avatarOf(conv.peer)" :src="avatarOf(conv.peer)" alt="" /><i v-else>{{ initialOf(conv.peer?.nickname || conv.peer?.username) }}</i></span>
            <span class="msg-row-main">
              <strong>{{ conv.peer?.nickname || conv.peer?.username }} <small>@{{ conv.peer?.username }}</small></strong>
              <small>{{ conv.lastMessage ? conv.lastMessage.summary : '互关好友，聊聊吧' }}</small>
            </span>
            <span class="msg-row-side">
              <small>{{ formatTime(conv.lastMessageAt) }}</small>
              <span v-if="conv.unread && !conv.muted" class="social-badge">{{ conv.unread > 99 ? '99+' : conv.unread }}</span>
              <span v-else-if="conv.unread && conv.muted" class="msg-muted-dot"></span>
              <small v-if="conv.pinned">置顶</small>
            </span>
          </button>
        </li>
      </ul>
    </section>

    <!-- 私聊 -->
    <section class="social-panel msg-chat-panel">
      <template v-if="active">
        <header class="msg-chat-head">
          <div>
            <strong>{{ active.peer?.nickname || active.peer?.username }}</strong>
            <span class="social-muted"> @{{ active.peer?.username }}</span>
          </div>
          <div class="msg-head-menu-wrap">
            <button type="button" class="social-link-btn msg-head-menu-btn" aria-label="会话设置" @click="headMenu = !headMenu">···</button>
            <div v-if="headMenu" class="msg-head-menu">
              <button type="button" @click="headMenu = false; togglePin()">{{ active.pinned ? '取消置顶' : '置顶会话' }}</button>
              <button type="button" @click="headMenu = false; toggleMute()">{{ active.muted ? '取消免打扰' : '免打扰' }}</button>
              <button type="button" @click="headMenu = false; removeConversation()">删除会话</button>
              <button type="button" class="is-danger" @click="headMenu = false; blockPeer()">拉黑</button>
            </div>
          </div>
        </header>
        <div ref="scrollBox" class="msg-scroll">
          <template v-for="(msg, idx) in messages" :key="msg.id">
            <p v-if="showTime(idx)" class="msg-time">{{ formatTime(msg.createdAt) }}</p>
            <p v-if="msg.kind === 'poke'" class="msg-poke">
              {{ msg.isMine ? `你戳了对方一下 · ${msg.presetText || ''}` : `对方戳了你一下 · ${msg.presetText || ''}` }}
            </p>
            <div v-else :class="['msg-bubble-row', { 'is-mine': msg.isMine, 'is-new': idx === messages.length - 1 }]">
              <span v-if="!msg.isMine && isGroupEnd(idx)" class="msg-avatar msg-avatar-sm"><img v-if="avatarOf(active.peer)" :src="avatarOf(active.peer)" alt="" /><i v-else>{{ initialOf(active.peer?.nickname || active.peer?.username) }}</i></span>
              <span v-else-if="!msg.isMine" class="msg-avatar-spacer"></span>
              <div class="msg-bubble" @contextmenu.prevent="msgMenu(msg)">
                <template v-if="msg.recalled"><span class="social-muted">撤回了一条消息</span></template>
                <template v-else-if="msg.kind === 'voice' && msg.voice">
                  <button type="button" class="msg-voice" :style="{ width: voiceWidth(msg) }" @click="togglePlay(msg)" :aria-label="playingId === msg.id ? '暂停语音' : '播放语音'">
                    <span class="msg-voice-icon">{{ playingId === msg.id ? '❚❚' : '▶' }}</span>
                    <span :class="['msg-voice-bars', { 'is-playing': playingId === msg.id }]" aria-hidden="true">
                      <i v-for="(h, i) in voiceBars(msg)" :key="i" :style="{ height: h + 'px' }"></i>
                    </span>
                    <span class="msg-voice-dur">{{ msg.voice.durationSec || 1 }}″</span>
                  </button>
                  <p v-if="msg.voice.transcript" class="msg-transcript">{{ msg.voice.transcript }}</p>
                  <p v-else-if="msg.voice.transcriptStatus === 'blocked'" class="msg-transcript social-muted">转写内容包含违规信息，已被拦截</p>
                  <button v-else type="button" class="msg-transcribe-btn" :disabled="transcribingId === msg.id" @click="transcribe(msg)">
                    {{ transcribingId === msg.id ? '转写中…' : '转文字' }}
                  </button>
                </template>
                <template v-else-if="msg.kind === 'card' && msg.card">
                  <template v-if="msg.card.revoked"><span class="social-muted">卡片已撤回或下架</span></template>
                  <template v-else>
                    <strong>{{ msg.card.type === 'template' ? '方案卡片' : '成果卡' }} · {{ msg.card.title }}</strong>
                    <p v-if="msg.card.body" class="msg-card-body">{{ msg.card.body }}</p>
                    <p v-if="msg.card.description" class="msg-card-body">{{ msg.card.description }}</p>
                    <small class="social-muted">
                      {{ msg.card.author?.nickname || msg.card.author?.username }} @{{ msg.card.author?.username }}
                      <template v-if="msg.card.type === 'template'"> · {{ msg.card.habitCount }} 个习惯 / {{ msg.card.blockCount }} 个计划块 · {{ msg.card.statsLabel }}</template>
                    </small>
                    <button v-if="msg.card.type === 'template'" type="button" class="workbench-primary social-btn-sm msg-card-btn" @click="adaptId = msg.card.templateId">
                      用这个方案
                    </button>
                  </template>
                </template>
                <template v-else>{{ msg.body }}</template>
              </div>
              <button v-if="msg.failed" type="button" class="msg-retry" aria-label="发送失败，点按重发" @click="retryMsg(msg)">!</button>
              <span v-if="menuFor === msg.id" class="msg-menu">
                <button v-if="msg.kind === 'voice' && !msg.recalled && !msg.voice?.transcript && msg.voice?.transcriptStatus !== 'blocked'" type="button" @click="menuFor = null; transcribe(msg)">转文字</button>
                <button v-if="msg.isMine && !msg.recalled" type="button" @click="recall(msg)">撤回</button>
                <button v-if="!msg.isMine" type="button" @click="report(msg)">举报</button>
              </span>
            </div>
          </template>
          <div v-if="!messages.length" class="msg-empty-note">
            <p class="social-muted">和好友打个招呼</p>
            <div class="msg-friend-start" style="justify-content:center">
              <button type="button" class="workbench-secondary social-btn-sm" @click="send({ kind: 'text', body: '你好，今天坚持得怎么样？' })">你好，今天坚持得怎么样？</button>
              <button type="button" class="workbench-secondary social-btn-sm" @click="sendPoke">戳一下</button>
              <button type="button" class="workbench-secondary social-btn-sm" @click="showCards = true">发卡片</button>
            </div>
          </div>
        </div>
        <button v-if="hasNewBelow" type="button" class="msg-new-pill" @click="jumpBottom">新消息 ↓</button>
        <p v-if="!active.canSend" class="social-muted msg-disabled">{{ active.canSendReason || '已不是互关好友，互关后可继续聊天' }}</p>
        <template v-else>
          <div v-if="showCards" class="msg-card-picker">
            <span class="social-muted">发卡片：</span>
            <button v-for="tpl in myTemplates" :key="'t' + tpl.id" type="button" class="workbench-secondary social-btn-sm" @click="sendCard({ templateId: tpl.id })">
              方案 · {{ tpl.title }}
            </button>
            <button v-for="share in myShares" :key="'s' + share.id" type="button" class="workbench-secondary social-btn-sm" @click="sendCard({ shareId: share.id })">
              成果卡 · {{ share.title }}
            </button>
            <span v-if="!myTemplates.length && !myShares.length" class="social-muted">还没有可发的方案或成果卡，先去模板/分享页发布。</span>
          </div>
          <div v-if="recording" class="msg-recording voice-wave">
            <i v-for="(h, i) in recordBars" :key="i" :style="{ height: h + 'px' }"></i>
            <span>录音中 {{ recordSec }}″ · 松开发送，移出取消</span>
          </div>
          <div class="msg-input-row">
            <button type="button" class="workbench-secondary social-btn-sm" @click="showCards = !showCards">＋卡片</button>
            <button type="button" class="workbench-secondary social-btn-sm" @click="sendPoke">戳一下</button>
            <button
              type="button"
              :class="['workbench-secondary', 'social-btn-sm', 'msg-hold-btn', { 'is-recording': recording }]"
              :disabled="sending && !recording"
              @pointerdown.prevent="startHold"
              @pointerup.prevent="endHold(false)"
              @pointerleave="holdLeave"
              @pointercancel="endHold(true)"
              @contextmenu.prevent
            >{{ recording ? `松开发送 ${recordSec}″` : '按住说话' }}</button>
            <input v-model.trim="draft" maxlength="1000" placeholder="发消息给互关好友" @keyup.enter="sendText" />
            <button type="button" class="workbench-primary social-btn-sm" :disabled="!draft || sending" @click="sendText">发送</button>
          </div>
        </template>
      </template>
      <p v-else class="social-muted msg-empty-note">选一个会话开始聊天，新消息会自动出现。</p>
    </section>

    <TemplateAdaptModal v-if="adaptId" :template-id="adaptId" @close="adaptId = null" />
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import ListSkeleton from '@/components/ListSkeleton.vue'
import {
  getConversations, openConversation, getMessages, sendMessage, readConversation,
  pinConversation, muteConversation, deleteConversation, recallMessage,
  transcribeMessage, fetchMessageAudio,
  getMyTemplates, getShares, createReport, blockUser
} from '@/api/social.js'
import {
  ensureMicrophonePermission, isCloudRecordingSupported, startCloudRecording, blobToBase64, blobToWav16k, prewarmVoice
} from '@/utils/voice.js'
import { useToast } from '@/composables/useToast'
import { confirmDialog } from '@/composables/useGlobalDialog'
import TemplateAdaptModal from './TemplateAdaptModal.vue'
import { resolveMediaUrl } from '@/utils/media.js'

const props = defineProps({ friends: { type: Array, default: () => [] } })
defineEmits(['open-notifications', 'unread-change', 'go-friends'])
const toast = useToast()
const loading = ref(false)
const conversations = ref([])
const notificationsUnread = ref(0)
const notifyLatest = ref(null)
const activeId = ref(null)
const active = ref(null)
const messages = ref([])
const draft = ref('')
const drafts = ref({})
const convQuery = ref('')
const headMenu = ref(false)
const sending = ref(false)
const showCards = ref(false)
const myTemplates = ref([])
const myShares = ref([])
const menuFor = ref(null)
const adaptId = ref(null)
const scrollBox = ref(null)
const recording = ref(false)
const recordSec = ref(0)
const recordBars = ref(Array.from({ length: 24 }, () => 4))
let recordLevelAt = 0
const onRecordLevel = (level) => {
  const now = Date.now()
  if (now - recordLevelAt < 70) return
  recordLevelAt = now
  recordBars.value = [...recordBars.value.slice(1), 5 + Math.round(level * 36)]
}
const playingId = ref(null)
const transcribingId = ref(null)
const hasNewBelow = ref(false)
let listLoading = false
let chatLoading = false
let lastReadId = null
let listSig = ''
let listTimer = null
let chatTimer = null
let recorder = null
let recordTimer = null
let recordStartedAt = 0
let holdCancelled = false
let audioEl = null
const audioUrlCache = new Map()

const initialOf = (name) => String(name || '习').trim().slice(0, 1) || '习'
const avatarOf = (person) => resolveMediaUrl(person?.avatar || person?.avatarUrl || '')
const filteredConversations = computed(() => {
  const q = convQuery.value.toLowerCase()
  if (!q) return conversations.value
  return conversations.value.filter((c) =>
    (c.peer?.nickname || '').toLowerCase().includes(q) || (c.peer?.username || '').toLowerCase().includes(q))
})
const isGroupEnd = (idx) => {
  const cur = messages.value[idx]; const next = messages.value[idx + 1]
  return !next || next.isMine !== cur.isMine || next.kind === 'poke' ||
    (new Date(next.createdAt) - new Date(cur.createdAt) > 5 * 60000)
}
const formatTime = (value) => {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const today = new Date()
  const hm = d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((startOf(today) - startOf(d)) / 86400000)
  if (diff === 0) return hm
  if (diff === 1) return `昨天 ${hm}`
  return d.getFullYear() === today.getFullYear()
    ? `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`
    : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}
const showTime = (idx) => {
  if (idx === 0) return true
  return new Date(messages.value[idx].createdAt) - new Date(messages.value[idx - 1].createdAt) > 5 * 60000
}
const nearBottom = () => {
  const b = scrollBox.value
  return !b || b.scrollHeight - b.scrollTop - b.clientHeight < 120
}
const scrollBottom = async () => {
  await nextTick()
  if (scrollBox.value) scrollBox.value.scrollTop = scrollBox.value.scrollHeight
  hasNewBelow.value = false
}
const jumpBottom = () => scrollBottom()
const loadList = async () => {
  if (listLoading) return
  listLoading = true
  try {
    const r = await getConversations().catch(() => null)
    if (!r?.success) return
    const convs = r.data.conversations || []
    // 无变化不替换数组，避免列表每 5 秒重渲染闪烁（头像/角标）
    const sig = JSON.stringify([r.data.notifications?.unread || 0,
      convs.map((c) => [c.id, c.unread, c.lastMessageAt, c.lastMessage?.summary, c.pinned, c.muted])])
    if (sig === listSig) return
    listSig = sig
    conversations.value = convs
    notificationsUnread.value = r.data.notifications?.unread || 0
    notifyLatest.value = r.data.notifications?.latest || null
  } finally { listLoading = false }
}
const loadChat = async (incremental = false) => {
  if (!activeId.value || chatLoading) return
  chatLoading = true
  const chatId = activeId.value
  try {
    const since = incremental ? ([...messages.value].reverse().find((m) => typeof m.id === 'number')?.id ?? null) : null
    const r = await getMessages(chatId, since ? { since_id: since } : { limit: 50 }).catch(() => null)
    if (!r?.success || activeId.value !== chatId) return
    // 会话头字段没变就不换引用，避免每 1.5 秒整块重渲染
    const conv = r.data.conversation || {}
    if (!active.value || active.value.canSend !== conv.canSend || active.value.pinned !== conv.pinned ||
        active.value.muted !== conv.muted || active.value.peer?.nickname !== conv.peer?.nickname) {
      active.value = { ...active.value, ...conv }
    }
    if (since) {
      const fresh = r.data.messages.filter((m) => !messages.value.some((x) => x.id === m.id))
      if (fresh.length) {
        const stick = nearBottom()
        messages.value = [...messages.value, ...fresh]
        if (stick) scrollBottom(); else hasNewBelow.value = true
      }
    } else {
      messages.value = r.data.messages
      scrollBottom()
    }
    const last = messages.value[messages.value.length - 1]
    if (last && typeof last.id === 'number' && last.id !== lastReadId) {
      lastReadId = last.id
      readConversation(chatId, last.id).catch(() => null)
    }
  } finally { chatLoading = false }
}
const openChat = async (conv) => {
  if (activeId.value) drafts.value[activeId.value] = draft.value
  draft.value = drafts.value[conv.id] || ''
  headMenu.value = false
  activeId.value = conv.id
  active.value = conv
  messages.value = []
  lastReadId = null
  hasNewBelow.value = false
  await loadChat()
  loadList()
}
const startChat = async (friend) => {
  const r = await openConversation(friend.userId)
  if (!r?.success) { toast.error(r?.error || '打不开会话'); return }
  await loadList()
  await openChat(r.data)
}
const send = async (payload) => {
  // 乐观上屏：文本/戳先本地显示，服务端返回后替换，失败撤下
  const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const optimistic = payload.kind === 'text'
    ? { id: tempId, kind: 'text', body: payload.body, isMine: true, createdAt: new Date().toISOString() }
    : payload.kind === 'poke'
      ? { id: tempId, kind: 'poke', presetText: '加油', isMine: true, createdAt: new Date().toISOString() }
      : null
  if (optimistic) { messages.value = [...messages.value, optimistic]; scrollBottom() }
  sending.value = true
  try {
    const r = await sendMessage(activeId.value, { ...payload, clientMsgId: tempId })
    if (!r?.success) {
      if (optimistic) {
        messages.value = messages.value.map((m) => (m.id === tempId ? { ...m, failed: true, payload } : m))
        toast.error('发送失败，点气泡旁的 ! 重发')
      } else toast.error(r?.error || '发送失败')
      return false
    }
    messages.value = optimistic
      ? messages.value.map((m) => (m.id === tempId ? r.data : m))
      : [...messages.value, r.data]
    scrollBottom()
    loadList()
    return true
  } finally { sending.value = false }
}
const sendText = async () => {
  if (!draft.value) return
  const text = draft.value
  draft.value = ''
  if (activeId.value) delete drafts.value[activeId.value]
  await send({ kind: 'text', body: text })
}
const retryMsg = async (msg) => {
  if (!msg.payload) return
  messages.value = messages.value.filter((m) => m.id !== msg.id)
  await send(msg.payload)
}
const sendPoke = () => send({ kind: 'poke', preset: 'cheer' })
const sendCard = async (card) => {
  showCards.value = false
  await send({ kind: 'card', ...card })
}
// —— 语音消息（v1.8.5）：按住说话，松开发送；移出按钮松开取消；60 秒自动发 ——
const voiceWidth = (msg) => `${Math.min(220, 96 + (msg.voice?.durationSec || 1) * 3)}px`
const voiceBars = (msg) => {
  // 波形占位：按消息 id 确定性生成，同一条每次渲染一致
  let seed = Number(msg.id) * 2654435761 % 4294967296
  return Array.from({ length: 14 }, () => {
    seed = (seed * 1103515245 + 12345) % 4294967296
    return 5 + (seed % 13)
  })
}
const finishRecording = async (resultPromise, durationSec) => {
  recording.value = false
  if (recordTimer) { clearInterval(recordTimer); recordTimer = null }
  recorder = null
  try {
    const { blob, mimeType } = await resultPromise
    if (durationSec < 1) { toast.error('录音太短啦，按住多说一会儿'); return }
    // 转 WAV 发送：自托管转写直接可用
    let sendBlob = blob
    let sendMime = mimeType
    if (mimeType !== 'audio/wav') {
      try { sendBlob = await blobToWav16k(blob); sendMime = 'audio/wav' } catch { /* 原格式发送 */ }
    }
    const audioBase64 = await blobToBase64(sendBlob)
    await send({ kind: 'voice', audioBase64, mimeType: sendMime, durationSec: Math.min(60, durationSec) })
  } catch (e) {
    toast.error(e?.message || '录音失败，请重试')
  }
}
const startHold = async () => {
  if (recording.value || sending.value) return
  if (!isCloudRecordingSupported()) { toast.error('此浏览器不支持录音，请用 Chrome/Edge 或手机端'); return }
  const perm = await ensureMicrophonePermission()
  if (!perm.ok) { toast.error(perm.title, { description: perm.description }); return }
  holdCancelled = false
  try {
    prewarmVoice()
    recordBars.value = Array.from({ length: 24 }, () => 4)
    recorder = await startCloudRecording({
      maxMs: 60000,
      onAutoStop: (p) => { if (recording.value) finishRecording(p, 60) },
      onLevel: onRecordLevel
    })
  } catch {
    toast.error('麦克风启动失败，请重试')
    return
  }
  recording.value = true
  recordSec.value = 0
  recordStartedAt = Date.now()
  recordTimer = setInterval(() => {
    recordSec.value = Math.min(60, Math.floor((Date.now() - recordStartedAt) / 1000))
  }, 250)
}
const holdLeave = () => { if (recording.value) holdCancelled = true }
const endHold = (cancelled) => {
  if (!recording.value || !recorder) return
  const durationSec = Math.round((Date.now() - recordStartedAt) / 1000)
  if (cancelled || holdCancelled) {
    recording.value = false
    if (recordTimer) { clearInterval(recordTimer); recordTimer = null }
    recorder.cancel()
    recorder = null
    toast.success('已取消录音')
    return
  }
  finishRecording(recorder.stop(), durationSec)
}
const togglePlay = async (msg) => {
  if (playingId.value === msg.id && audioEl) {
    audioEl.pause()
    playingId.value = null
    return
  }
  try {
    let url = audioUrlCache.get(msg.id)
    if (!url) {
      const blob = await fetchMessageAudio(msg.id)
      url = URL.createObjectURL(blob)
      audioUrlCache.set(msg.id, url)
    }
    if (!audioEl) audioEl = new Audio()
    audioEl.pause()
    audioEl.src = url
    audioEl.onended = () => { playingId.value = null }
    audioEl.onerror = () => { playingId.value = null; toast.error('语音播放失败，请重试') }
    await audioEl.play()
    playingId.value = msg.id
  } catch (e) {
    playingId.value = null
    toast.error(e?.message || '语音播放失败，请重试')
  }
}
const transcribe = async (msg) => {
  if (transcribingId.value) return
  transcribingId.value = msg.id
  try {
    const r = await transcribeMessage(msg.id)
    if (!r?.success) {
      toast.error(r?.error || '转文字失败', { description: r?.details?.hint || r?.hint || '' })
      return
    }
    if (msg.voice) {
      msg.voice.transcript = r.data.transcript || null
      msg.voice.transcriptStatus = r.data.transcriptStatus || 'done'
    }
    if (r.data.transcriptStatus === 'blocked') toast.error(r.data.blockedReason || '转写内容已被拦截')
  } finally { transcribingId.value = null }
}
const togglePin = async () => {
  const r = await pinConversation(activeId.value, !active.value.pinned)
  if (r?.success) { active.value.pinned = r.data.pinned; loadList() }
}
const toggleMute = async () => {
  const r = await muteConversation(activeId.value, !active.value.muted)
  if (r?.success) { active.value.muted = r.data.muted; loadList() }
}
const removeConversation = async () => {
  const ok = await confirmDialog({ title: '删除会话', message: '只删你这边的列表与历史，对方不受影响。确定删除？' }).catch(() => false)
  if (!ok) return
  await deleteConversation(activeId.value)
  activeId.value = null; active.value = null; messages.value = []
  loadList()
}
const blockPeer = async () => {
  const ok = await confirmDialog({ title: '拉黑', message: '拉黑后双向不可见、关注全断、消息发不出。确定拉黑？' }).catch(() => false)
  if (!ok) return
  const r = await blockUser(active.value.peer.userId)
  if (!r?.success) { toast.error(r?.error || '拉黑失败'); return }
  toast.success('已拉黑')
  activeId.value = null; active.value = null; messages.value = []
  loadList()
}
const msgMenu = (msg) => { menuFor.value = menuFor.value === msg.id ? null : msg.id }
const recall = async (msg) => {
  menuFor.value = null
  const r = await recallMessage(msg.id)
  if (!r?.success) { toast.error(r?.error || '撤回失败'); return }
  msg.recalled = true; msg.body = null; msg.card = null; msg.voice = null
  if (playingId.value === msg.id && audioEl) { audioEl.pause(); playingId.value = null }
}
const report = async (msg) => {
  menuFor.value = null
  const r = await createReport({ targetType: 'message', targetId: msg.id, category: 'harassment' })
  if (!r?.success) { toast.error(r?.error || '举报失败'); return }
  toast.success('已举报，附上下文快照进审核队列')
}
onMounted(async () => {
  loading.value = true
  await loadList()
  loading.value = false
  const [tplR, shareR] = await Promise.allSettled([getMyTemplates(), getShares()])
  if (tplR.status === 'fulfilled' && tplR.value?.success) myTemplates.value = tplR.value.data.filter((t) => t.status === 'active')
  if (shareR.status === 'fulfilled' && shareR.value?.success) {
    myShares.value = (shareR.value.data || []).filter((s) => s.isMine).slice(0, 10)
  }
  // 轮询一期：列表 15s、打开的私聊 4s，页面不可见暂停
  listTimer = setInterval(() => { if (!document.hidden) loadList() }, 5000)
  chatTimer = setInterval(() => { if (!document.hidden && activeId.value) loadChat(true) }, 1500)
  document.addEventListener('visibilitychange', onVisible)
})
const onVisible = () => {
  if (document.hidden) return
  loadList()
  if (activeId.value) loadChat(true)
}
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisible)
  clearInterval(listTimer); clearInterval(chatTimer)
  if (recordTimer) clearInterval(recordTimer)
  if (recorder) recorder.cancel()
  if (audioEl) audioEl.pause()
  audioUrlCache.forEach((url) => URL.revokeObjectURL(url))
  audioUrlCache.clear()
})
</script>

<style scoped>
.msg-layout { display: grid; grid-template-columns: minmax(260px, 340px) 1fr; gap: 1rem; align-items: start; }
@media (max-width: 860px) { .msg-layout { grid-template-columns: 1fr; } }
.msg-rows { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.4rem; }
.msg-row { width: 100%; display: flex; gap: 0.7rem; align-items: center; text-align: left; padding: 0.7rem; border-radius: var(--radius-md); border: 1px solid transparent; background: transparent; color: inherit; cursor: pointer; }
.msg-row:hover, .msg-row.is-active { border-color: var(--workbench-border, var(--paper-line)); background: rgb(180 83 9 / 0.05); }
.msg-notify { border-bottom: 1px solid var(--workbench-border, var(--paper-line)); border-radius: 0; margin-bottom: 0.6rem; }
.msg-avatar { width: 40px; height: 40px; border-radius: 999px; display: grid; place-items: center; background: var(--workbench-text, #1c1917); color: var(--workbench-page, #faf7f0); flex: none; }
.msg-row-main { flex: 1; display: grid; gap: 0.15rem; min-width: 0; }
.msg-row-main small { opacity: 0.65; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.msg-row-main strong small { font-weight: 400; }
.msg-row-side { display: grid; gap: 0.2rem; justify-items: end; }
.msg-row-side small { opacity: 0.6; }
.msg-muted-dot { width: 8px; height: 8px; border-radius: 999px; background: rgb(120 113 108 / 0.6); }
.msg-friend-start { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; margin-top: 0.8rem; }
.msg-chat-head { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; padding-bottom: 0.7rem; border-bottom: 1px solid var(--workbench-border, var(--paper-line)); }
.msg-scroll { display: grid; gap: 0.5rem; max-height: 52vh; overflow: auto; padding: 0.9rem 0.2rem; align-content: start; }
.msg-time { text-align: center; opacity: 0.55; font-size: 0.78rem; margin: 0.4rem 0 0; }
.msg-poke { text-align: center; margin: 0; }
.msg-poke::before { content: ''; }
.msg-poke { font-size: 0.82rem; opacity: 0.75; }
.msg-bubble-row { display: flex; gap: 0.4rem; align-items: center; }
.msg-bubble-row.is-mine { flex-direction: row-reverse; }
.msg-bubble { max-width: 75%; padding: 0.6rem 0.85rem; border-radius: var(--radius-lg); border: 1px solid var(--workbench-border, var(--paper-line)); white-space: pre-wrap; word-break: break-word; display: grid; gap: 0.3rem; }
.is-mine .msg-bubble { background: rgb(180 83 9 / 0.12); }
.msg-card-body { margin: 0; opacity: 0.85; }
.msg-card-btn { justify-self: start; }
.msg-menu { display: flex; gap: 0.3rem; }
.msg-menu button { border: 1px solid var(--workbench-border, var(--sand)); background: transparent; color: inherit; border-radius: 999px; padding: 0.15rem 0.6rem; cursor: pointer; font-size: 0.8rem; }
.msg-input-row { display: flex; gap: 0.5rem; align-items: center; padding-top: 0.7rem; border-top: 1px solid var(--workbench-border, var(--paper-line)); }
.msg-input-row input { flex: 1; padding: 0.6rem 0.8rem; border-radius: 999px; border: 1px solid var(--workbench-border, var(--sand)); background: transparent; color: inherit; }
.msg-card-picker { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; padding: 0.6rem 0; }
.msg-disabled, .msg-empty-note { text-align: center; padding: 0.8rem; }
.msg-voice { display: flex; align-items: center; gap: 0.55rem; max-width: 100%; padding: 0.1rem 0.2rem; border: 0; background: transparent; color: inherit; cursor: pointer; }
.msg-voice-icon { font-size: 0.8rem; flex: none; }
.msg-voice-bars { flex: 1; display: flex; align-items: center; gap: 2.5px; min-width: 0; }
.msg-voice-bars i { width: 3px; border-radius: 2px; background: currentColor; opacity: 0.45; }
.msg-voice-bars.is-playing i { opacity: 0.9; animation: msg-voice-pulse 0.9s ease-in-out infinite alternate; }
.msg-voice-bars.is-playing i:nth-child(2n) { animation-delay: 0.15s; }
.msg-voice-bars.is-playing i:nth-child(3n) { animation-delay: 0.3s; }
@keyframes msg-voice-pulse { from { transform: scaleY(0.55); } to { transform: scaleY(1.15); } }
.msg-voice-dur { flex: none; opacity: 0.75; font-size: 0.85rem; }
.msg-transcript { margin: 0; padding-top: 0.45rem; border-top: 1px dashed var(--workbench-border, var(--paper-line)); font-size: 0.92rem; }
.msg-transcribe-btn { justify-self: start; border: 0; background: transparent; color: inherit; opacity: 0.7; cursor: pointer; font-size: 0.8rem; padding: 0; }
.msg-transcribe-btn:hover:not(:disabled) { opacity: 1; text-decoration: underline; }
.msg-hold-btn { touch-action: none; user-select: none; -webkit-user-select: none; white-space: nowrap; }
.msg-hold-btn.is-recording { background: rgb(220 38 38 / 0.14); border-color: rgb(220 38 38 / 0.45); }
.msg-recording { text-align: center; margin: 0.5rem 0 0; font-size: 0.85rem; opacity: 0.8; }

.msg-avatar { width: 52px; height: 52px; font-size: 1.1rem; font-weight: 650; }
.msg-avatar-sm { width: 34px; height: 34px; font-size: 0.85rem; align-self: flex-end; }
.msg-row { padding: 0.8rem 0.6rem; border-radius: var(--radius-lg); transition: background var(--motion-base) ease, transform var(--motion-base) ease; }
.msg-row:active { transform: scale(.99); }
.msg-row-main strong { font-size: 1rem; }
.social-badge { background: #fe2c55; color: var(--white); min-width: 19px; height: 19px; padding: 0 6px; border-radius: 99px; font-size: 11.5px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
.msg-bubble { border-radius: var(--radius-lg); padding: 0.65rem 0.95rem; }
.msg-bubble-row.is-new .msg-bubble { animation: msg-pop var(--motion-base) ease both; }
.msg-bubble-row:not(.is-mine) .msg-bubble { border-bottom-left-radius: var(--radius-sm); }
.is-mine .msg-bubble { background: var(--workbench-text, #1c1917); color: var(--workbench-page, #faf7f0); border-color: transparent; border-bottom-right-radius: var(--radius-sm); }
.is-mine .msg-bubble .social-muted { color: inherit; opacity: .7; }
@keyframes msg-pop { from { opacity: 0; transform: translateY(6px) scale(.98); } to { opacity: 1; transform: none; } }
.msg-time { background: rgb(120 113 108 / .12); border-radius: 99px; padding: 0.15rem 0.7rem; justify-self: center; }
.msg-scroll { max-height: 58vh; }
.msg-input-row input { padding: 0.75rem 1.05rem; font-size: 0.98rem; }
.msg-chat-panel { animation: msg-slide var(--motion-slow) ease both; }
@keyframes msg-slide { from { opacity: 0; transform: translateX(18px); } to { opacity: 1; transform: none; } }
.voice-wave{display:flex;align-items:center;gap:3px;height:54px;padding:6px 12px;border-radius:var(--radius-md);background:rgba(120,113,100,.12)}
.voice-wave i{width:4px;border-radius:2px;background:#e5484d;opacity:.92;transition:height .07s linear}
.voice-wave span{margin-left:8px;font-size:12px;opacity:.7;white-space:nowrap}

.msg-avatar img { width: 100%; height: 100%; object-fit: cover; border-radius: 999px; }
.msg-avatar i { font-style: normal; }
.msg-avatar-spacer { width: 34px; flex: none; }
.msg-newchat { margin-bottom: 0.7rem; }
.msg-newchat-row { display: flex; gap: 0.9rem; overflow-x: auto; padding: 0.5rem 0.1rem 0.2rem; scrollbar-width: none; }
.msg-newchat-row::-webkit-scrollbar { display: none; }
.msg-newchat-item { flex: none; display: flex; flex-direction: column; align-items: center; gap: 0.3rem; background: none; border: none; color: inherit; cursor: pointer; font: inherit; max-width: 64px; }
.msg-newchat-item small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 64px; opacity: 0.8; }
.msg-search { width: 100%; box-sizing: border-box; padding: 0.55rem 0.9rem; border-radius: 999px; border: 1px solid var(--workbench-border, var(--sand)); background: transparent; color: inherit; margin-bottom: 0.6rem; }
.msg-head-menu-wrap { position: relative; }
.msg-head-menu-btn { font-size: 1.15rem; padding: 0.2rem 0.6rem; }
.msg-head-menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 5; display: grid; min-width: 150px; padding: 0.35rem; border-radius: var(--radius-md); border: 1px solid var(--workbench-border, var(--paper-line)); background: var(--workbench-surface, #fffdf7); box-shadow: var(--shadow-3); }
.msg-head-menu button { text-align: left; background: none; border: none; color: inherit; font: inherit; padding: 0.55rem 0.7rem; border-radius: var(--radius-md); cursor: pointer; }
.msg-head-menu button:hover { background: rgb(180 83 9 / 0.07); }
.msg-head-menu .is-danger { color: #b91c1c; }
.msg-retry { flex: none; width: 24px; height: 24px; border-radius: 999px; border: none; background: #fe2c55; color: var(--white); font-weight: 800; cursor: pointer; align-self: center; }
.msg-bubble-row:has(.msg-retry) .msg-bubble { opacity: 0.55; }
@media (prefers-reduced-motion: reduce) { .msg-bubble, .msg-chat-panel { animation: none; } }
.msg-new-pill { position: sticky; bottom: 8px; left: 50%; transform: translateX(-50%); z-index: 4; border: none; background: var(--workbench-text, #1c1917); color: var(--workbench-page, #faf7f0); border-radius: 999px; padding: 0.4rem 1rem; font-size: 0.82rem; font-weight: 600; box-shadow: var(--shadow-3); cursor: pointer; }
</style>
