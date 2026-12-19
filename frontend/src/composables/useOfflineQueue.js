import { ref } from 'vue'
import api from '@/api/index.js'

// 网页离线队列：捕获 / 复习评分 / 记录编辑断网先存本机，联网自动同步。
// 同步状态指示（AppLayout）读 pendingCount + online。
const KEY = 'habitlearner.offline-queue.v1'
const pendingCount = ref(0)
const online = ref(typeof navigator === 'undefined' ? true : navigator.onLine)
const lastSyncedAt = ref('')
let flushing = false
let bound = false

const read = () => {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}
const write = (q) => { localStorage.setItem(KEY, JSON.stringify(q.slice(-100))); pendingCount.value = q.length }

export function queueOffline(item) {
  const q = read()
  // 同一记录编辑只留最新一份，避免旧版本覆盖新版本
  const deduped = item.dedupeKey ? q.filter((x) => x.dedupeKey !== item.dedupeKey) : q
  deduped.push({ ...item, at: Date.now() })
  write(deduped)
}

export async function flushOfflineQueue() {
  if (flushing || !online.value) return 0
  const q = read()
  pendingCount.value = q.length
  if (!q.length) return 0
  flushing = true
  const rest = []
  let done = 0
  for (const item of q) {
    try {
      const r = item.method === 'PUT' ? await api.put(item.path, item.body || {})
        : item.method === 'DELETE' ? await api.delete(item.path)
        : await api.post(item.path, item.body || {})
      // 业务错误（如复习卡已过期）丢弃不死循环；网络错误（code 0）留待重试
      if (r?.success || (r?.code && r.code !== 0)) done += 1
      else rest.push(item)
    } catch { rest.push(item) }
  }
  write(rest)
  flushing = false
  if (done) lastSyncedAt.value = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  return done
}

export function useOfflineQueue() {
  pendingCount.value = read().length
  if (!bound && typeof window !== 'undefined') {
    bound = true
    window.addEventListener('online', () => { online.value = true; flushOfflineQueue() })
    window.addEventListener('offline', () => { online.value = false })
    flushOfflineQueue()
  }
  return { pendingCount, online, lastSyncedAt, queueOffline, flushOfflineQueue }
}
