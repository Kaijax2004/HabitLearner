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
      <p v-if="loading && !conversations.length" class="social-muted">正在加载会话…</p>
      <div v-else-if="!conversations.length" class="msg-empty">
        <p class="social-muted">还没有私聊。私聊仅限互关好友——先去关系页搜用户名关注朋友，等对方回关。</p>
        <div v-if="friends.length" class="msg-friend-start">
          <span class="social-muted">和好友开聊：</span>
          <button v-for="f in friends" :key="f.userId" type="button" class="workbench-secondary social-btn-sm" @click="startChat(f)">
            {{ f.nickname || f.username }}
          </button>
        </div>
      </div>
      <ul v-else class="msg-rows">
        <li v-for="conv in conversations" :key="conv.id">
          <button type="button" :class="['msg-row', { 'is-active': activeId === conv.id }]" @click="openChat(conv)">
            <span class="msg-avatar">{{ initialOf(conv.peer?.nickname || conv.peer?.username) }}</span>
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
      <div v-if="friends.length && conversations.length" class="msg-friend-start">
        <span class="social-muted">新聊天：</span>
        <button v-for="f in friends" :key="f.userId" type="button" class="workbench-secondary social-btn-sm" @click="startChat(f)">
          {{ f.nickname || f.username }}
        </button>
      </div>
    </section>

    <!-- 私聊 -->
    <section class="social-panel msg-chat-panel">
      <template v-if="active">
        <header class="msg-chat-head">
          <div>
            <strong>{{ active.peer?.nickname || active.peer?.username }}</strong>
            <span class="social-muted"> @{{ active.peer?.username }}</span>
          </div>
          <div class="social-inline">
            <button type="button" class="social-link-btn" @click="togglePin">{{ active.pinned ? '取消置顶' : '置顶' }}</button>
            <button type="button" class="social-link-btn" @click="toggleMute">{{ active.muted ? '取消免打扰' : '免打扰' }}</button>
            <button type="button" class="social-link-btn" @click="removeConversation">删除会话</button>
            <button type="button" class="social-link-btn" @click="blockPeer">拉黑</button>
          </div>
        </header>
        <div ref="scrollBox" class="msg-scroll">
          <template v-for="(msg, idx) in messages" :key="msg.id">
            <p v-if="showTime(idx)" class="msg-time">{{ formatTime(msg.createdAt) }}</p>
            <p v-if="msg.kind === 'poke'" class="msg-poke">
              {{ msg.isMine ? `你戳了对方一下 · ${msg.presetText || ''}` : `对方戳了你一下 · ${msg.presetText || ''}` }}
            </p>
            <div v-else :class="['msg-bubble-row', { 'is-mine': msg.isMine }]">
              <div class="msg-bubble" @contextmenu.prevent="msgMenu(msg)">
                <template v-if="msg.recalled"><span class="social-muted">撤回了一条消息</span></template>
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
              <span v-if="menuFor === msg.id" class="msg-menu">
                <button v-if="msg.isMine && !msg.recalled" type="button" @click="recall(msg)">撤回</button>
                <button v-if="!msg.isMine" type="button" @click="report(msg)">举报</button>
              </span>
            </div>
          </template>
          <p v-if="!messages.length" class="social-muted msg-empty-note">打个招呼，或者发一张成果卡 / 方案卡片。</p>
        </div>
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
          <div class="msg-input-row">
            <button type="button" class="workbench-secondary social-btn-sm" @click="showCards = !showCards">＋卡片</button>
            <button type="button" class="workbench-secondary social-btn-sm" @click="sendPoke">戳一下</button>
            <input v-model.trim="draft" maxlength="1000" placeholder="发消息给互关好友" @keyup.enter="sendText" />
            <button type="button" class="workbench-primary social-btn-sm" :disabled="!draft || sending" @click="sendText">发送</button>
          </div>
        </template>
      </template>
      <p v-else class="social-muted msg-empty-note">选一个会话开始聊天。打开着就能收到新消息（轮询，延迟数秒）。</p>
    </section>

    <TemplateAdaptModal v-if="adaptId" :template-id="adaptId" @close="adaptId = null" />
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  getConversations, openConversation, getMessages, sendMessage, readConversation,
  pinConversation, muteConversation, deleteConversation, recallMessage,
  getMyTemplates, getShares, createReport, blockUser
} from '@/api/social.js'
import { useToast } from '@/composables/useToast'
import { confirmDialog } from '@/composables/useGlobalDialog'
import TemplateAdaptModal from './TemplateAdaptModal.vue'

const props = defineProps({ friends: { type: Array, default: () => [] } })
defineEmits(['open-notifications', 'unread-change'])
const toast = useToast()
const loading = ref(false)
const conversations = ref([])
const notificationsUnread = ref(0)
const notifyLatest = ref(null)
const activeId = ref(null)
const active = ref(null)
const messages = ref([])
const draft = ref('')
const sending = ref(false)
const showCards = ref(false)
const myTemplates = ref([])
const myShares = ref([])
const menuFor = ref(null)
const adaptId = ref(null)
const scrollBox = ref(null)
let listTimer = null
let chatTimer = null

const initialOf = (name) => String(name || '习').trim().slice(0, 1) || '习'
const formatTime = (value) => {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  return sameDay
    ? d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
const showTime = (idx) => {
  if (idx === 0) return true
  return new Date(messages.value[idx].createdAt) - new Date(messages.value[idx - 1].createdAt) > 5 * 60000
}
const scrollBottom = async () => {
  await nextTick()
  if (scrollBox.value) scrollBox.value.scrollTop = scrollBox.value.scrollHeight
}
const loadList = async () => {
  const r = await getConversations().catch(() => null)
  if (!r?.success) return
  conversations.value = r.data.conversations || []
  notificationsUnread.value = r.data.notifications?.unread || 0
  notifyLatest.value = r.data.notifications?.latest || null
}
const loadChat = async (incremental = false) => {
  if (!activeId.value) return
  const since = incremental && messages.value.length ? messages.value[messages.value.length - 1].id : null
  const r = await getMessages(activeId.value, since ? { since_id: since } : { limit: 50 }).catch(() => null)
  if (!r?.success) return
  active.value = { ...active.value, ...r.data.conversation }
  if (since) {
    const fresh = r.data.messages.filter((m) => !messages.value.some((x) => x.id === m.id))
    if (fresh.length) { messages.value = [...messages.value, ...fresh]; scrollBottom() }
  } else {
    messages.value = r.data.messages
    scrollBottom()
  }
  const last = messages.value[messages.value.length - 1]
  if (last) await readConversation(activeId.value, last.id).catch(() => null)
}
const openChat = async (conv) => {
  activeId.value = conv.id
  active.value = conv
  messages.value = []
  await loadChat()
  await loadList()
}
const startChat = async (friend) => {
  const r = await openConversation(friend.userId)
  if (!r?.success) { toast.error(r?.error || '打不开会话'); return }
  await loadList()
  await openChat(r.data)
}
const send = async (payload) => {
  sending.value = true
  try {
    const r = await sendMessage(activeId.value, { ...payload, clientMsgId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` })
    if (!r?.success) { toast.error(r?.error || '发送失败'); return false }
    messages.value = [...messages.value, r.data]
    scrollBottom()
    loadList()
    return true
  } finally { sending.value = false }
}
const sendText = async () => {
  if (!draft.value) return
  const text = draft.value
  draft.value = ''
  if (!(await send({ kind: 'text', body: text }))) draft.value = text
}
const sendPoke = () => send({ kind: 'poke', preset: 'cheer' })
const sendCard = async (card) => {
  showCards.value = false
  await send({ kind: 'card', ...card })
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
  msg.recalled = true; msg.body = null; msg.card = null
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
  listTimer = setInterval(() => { if (!document.hidden) loadList() }, 15000)
  chatTimer = setInterval(() => { if (!document.hidden && activeId.value) loadChat(true) }, 4000)
})
onBeforeUnmount(() => { clearInterval(listTimer); clearInterval(chatTimer) })
</script>

<style scoped>
.msg-layout { display: grid; grid-template-columns: minmax(260px, 340px) 1fr; gap: 1rem; align-items: start; }
@media (max-width: 860px) { .msg-layout { grid-template-columns: 1fr; } }
.msg-rows { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.4rem; }
.msg-row { width: 100%; display: flex; gap: 0.7rem; align-items: center; text-align: left; padding: 0.7rem; border-radius: 14px; border: 1px solid transparent; background: transparent; color: inherit; cursor: pointer; }
.msg-row:hover, .msg-row.is-active { border-color: var(--workbench-border, #e5e0d5); background: rgb(180 83 9 / 0.05); }
.msg-notify { border-bottom: 1px solid var(--workbench-border, #e5e0d5); border-radius: 0; margin-bottom: 0.6rem; }
.msg-avatar { width: 40px; height: 40px; border-radius: 999px; display: grid; place-items: center; background: var(--workbench-text, #1c1917); color: var(--workbench-page, #faf7f0); flex: none; }
.msg-row-main { flex: 1; display: grid; gap: 0.15rem; min-width: 0; }
.msg-row-main small { opacity: 0.65; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.msg-row-main strong small { font-weight: 400; }
.msg-row-side { display: grid; gap: 0.2rem; justify-items: end; }
.msg-row-side small { opacity: 0.6; }
.msg-muted-dot { width: 8px; height: 8px; border-radius: 999px; background: rgb(120 113 108 / 0.6); }
.msg-friend-start { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; margin-top: 0.8rem; }
.msg-chat-head { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; padding-bottom: 0.7rem; border-bottom: 1px solid var(--workbench-border, #e5e0d5); }
.msg-scroll { display: grid; gap: 0.5rem; max-height: 52vh; overflow: auto; padding: 0.9rem 0.2rem; align-content: start; }
.msg-time { text-align: center; opacity: 0.55; font-size: 0.78rem; margin: 0.4rem 0 0; }
.msg-poke { text-align: center; margin: 0; }
.msg-poke::before { content: ''; }
.msg-poke { font-size: 0.82rem; opacity: 0.75; }
.msg-bubble-row { display: flex; gap: 0.4rem; align-items: center; }
.msg-bubble-row.is-mine { flex-direction: row-reverse; }
.msg-bubble { max-width: 75%; padding: 0.6rem 0.85rem; border-radius: 16px; border: 1px solid var(--workbench-border, #e5e0d5); white-space: pre-wrap; word-break: break-word; display: grid; gap: 0.3rem; }
.is-mine .msg-bubble { background: rgb(180 83 9 / 0.12); }
.msg-card-body { margin: 0; opacity: 0.85; }
.msg-card-btn { justify-self: start; }
.msg-menu { display: flex; gap: 0.3rem; }
.msg-menu button { border: 1px solid var(--workbench-border, #ddd6c4); background: transparent; color: inherit; border-radius: 999px; padding: 0.15rem 0.6rem; cursor: pointer; font-size: 0.8rem; }
.msg-input-row { display: flex; gap: 0.5rem; align-items: center; padding-top: 0.7rem; border-top: 1px solid var(--workbench-border, #e5e0d5); }
.msg-input-row input { flex: 1; padding: 0.6rem 0.8rem; border-radius: 999px; border: 1px solid var(--workbench-border, #ddd6c4); background: transparent; color: inherit; }
.msg-card-picker { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; padding: 0.6rem 0; }
.msg-disabled, .msg-empty-note { text-align: center; padding: 0.8rem; }
</style>
