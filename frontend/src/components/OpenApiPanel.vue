<template>
  <section class="oa-panel">
    <header>
      <h3>对外 API / MCP</h3>
      <p>让外部 AI 只读你的习知；写操作只生成提案，你确认后才落库。MCP 端点 <code>/api/mcp</code>，REST <code>/api/open/v1</code>，令牌放 <code>Authorization: Bearer</code>。</p>
    </header>

    <div v-if="proposals.length" class="oa-proposals">
      <h4>待确认提案（{{ proposals.length }}）</h4>
      <div v-for="proposal in proposals" :key="proposal.id" class="oa-row">
        <span class="oa-grow">新增收集：{{ proposal.payload?.content }}<small>来自 {{ proposal.tokenName || '外部 AI' }}</small></span>
        <button type="button" @click="decide(proposal, true)">确认落库</button>
        <button type="button" class="oa-ghost" @click="decide(proposal, false)">拒绝</button>
      </div>
    </div>

    <div class="oa-create">
      <input v-model="tokenName" type="text" placeholder="令牌名称，如：我的 Muse" maxlength="60" />
      <button type="button" :disabled="creating" @click="create">{{ creating ? '创建中…' : '新建令牌' }}</button>
    </div>
    <p v-if="freshToken" class="oa-fresh">只显示这一次，请复制保存：<code>{{ freshToken }}</code>
      <button type="button" class="oa-ghost" @click="copyToken">复制</button>
    </p>
    <div v-for="token in tokens" :key="token.id" class="oa-row">
      <span class="oa-grow">{{ token.name }}<small>{{ token.scope }} · {{ formatTime(token.createdAt) }}{{ token.lastUsedAt ? ` · 最近使用 ${formatTime(token.lastUsedAt)}` : '' }}</small></span>
      <button type="button" class="oa-ghost" @click="revoke(token)">吊销</button>
    </div>
    <p v-if="!tokens.length && !loading" class="oa-hint">还没有令牌。新建后把端点和令牌填进支持 MCP 的 AI 客户端即可。</p>

    <div class="oa-push">
      <h4>网页推送（PWA）</h4>
      <p>{{ pushHint }}</p>
      <button type="button" :disabled="pushBusy" @click="enablePush">{{ pushBusy ? '处理中…' : '开启浏览器通知' }}</button>
    </div>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useToast } from '@/composables/useToast'
import {
  createApiToken, decideApiProposal, deleteApiToken, getPushStatus, listApiTokens, savePushSubscription
} from '@/api/workspace.js'

const { success, error } = useToast()
const tokens = ref([])
const proposals = ref([])
const tokenName = ref('')
const freshToken = ref('')
const creating = ref(false)
const loading = ref(true)
const pushBusy = ref(false)
const pushStatus = ref(null)

const pushHint = computed(() => {
  if (!('Notification' in window)) return '此浏览器不支持通知。'
  if (Notification.permission === 'granted') {
    return pushStatus.value?.vapidConfigured
      ? `通知已开启，推送订阅 ${pushStatus.value.subscriptionCount} 个。`
      : '浏览器通知已开启（页面打开时提醒）；服务端 Web Push 密钥未配置，关掉页面后暂不推送。'
  }
  if (Notification.permission === 'denied') return '通知已被浏览器拒绝，请在浏览器站点设置里重新允许。'
  return '开启后，复习到期/晚间复盘可在浏览器里提醒你。'
})

const formatTime = (value) => (value ? new Date(value).toLocaleString('zh-CN') : '')
const load = async () => {
  loading.value = true
  try {
    const [tokenRes, pushRes] = await Promise.all([listApiTokens(), getPushStatus().catch(() => null)])
    tokens.value = tokenRes.data?.tokens || []
    proposals.value = tokenRes.data?.proposals || []
    pushStatus.value = pushRes?.data || null
  } catch {
    error('对外 API 状态加载失败')
  } finally {
    loading.value = false
  }
}
onMounted(load)

const create = async () => {
  creating.value = true
  try {
    const response = await createApiToken({ name: tokenName.value.trim() || undefined })
    if (!response.success) throw new Error(response.error || '创建失败')
    freshToken.value = response.data.token
    tokenName.value = ''
    await load()
  } catch (e) {
    error('令牌创建失败', { description: e.message })
  } finally {
    creating.value = false
  }
}
const copyToken = async () => {
  try { await navigator.clipboard.writeText(freshToken.value); success('令牌已复制') } catch { error('复制失败，请手动选中复制') }
}
const revoke = async (token) => {
  await deleteApiToken(token.id)
  success('令牌已吊销')
  load()
}
const decide = async (proposal, approve) => {
  const response = await decideApiProposal(proposal.id, approve)
  if (response.success) success(response.message)
  else error('处理提案失败', { description: response.error })
  load()
}

const urlBase64ToUint8Array = (base64) => {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)))
}
const enablePush = async () => {
  pushBusy.value = true
  try {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) throw new Error('此浏览器不支持通知/PWA')
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') throw new Error('通知权限未授予')
    const registration = await navigator.serviceWorker.ready
    if (pushStatus.value?.vapidConfigured && pushStatus.value.vapidPublicKey && registration.pushManager) {
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(pushStatus.value.vapidPublicKey)
      })
      await savePushSubscription(subscription.toJSON())
      success('推送订阅已开启')
    } else {
      await registration.showNotification('习知通知已开启', { body: '复习到期和晚间复盘会在这里提醒你。', icon: '/favicon.png' })
      success('浏览器通知已开启', { description: '服务端推送密钥未配置时，页面打开期间提醒' })
    }
    await load()
  } catch (e) {
    error('开启通知失败', { description: e.message })
  } finally {
    pushBusy.value = false
  }
}
</script>

<style scoped>
.oa-panel{margin-top:20px;padding:20px;border-radius:var(--radius-lg);border:1px solid rgba(120,113,100,.25)}
.oa-panel h3{margin:0 0 6px;font-size:17px}
.oa-panel p{font-size:13px;opacity:.72;line-height:1.6}
.oa-panel code{font-size:12px;word-break:break-all}
.oa-row{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid rgba(120,113,100,.18);font-size:14px}
.oa-grow{flex:1;min-width:0}
.oa-grow small{display:block;opacity:.55;font-size:12px;margin-top:2px}
.oa-panel button{padding:7px 14px;border-radius:999px;border:1px solid rgba(120,113,100,.4);background:transparent;color:inherit;cursor:pointer;font-size:13px}
.oa-ghost{opacity:.75}
.oa-create{display:flex;gap:10px;margin:14px 0}
.oa-create input{flex:1;padding:10px 12px;border-radius:var(--radius-md);border:1px solid rgba(120,113,100,.35);background:transparent;color:inherit;font-size:14px}
.oa-fresh{padding:12px;border-radius:var(--radius-md);background:rgba(180,140,60,.14)}
.oa-hint{opacity:.6}
.oa-push{margin-top:18px;padding-top:14px;border-top:1px solid rgba(120,113,100,.18)}
.oa-push h4,.oa-proposals h4{margin:0 0 6px;font-size:14px}
</style>
