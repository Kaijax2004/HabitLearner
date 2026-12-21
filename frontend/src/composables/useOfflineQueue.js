import { ref } from 'vue'
import api from '@/api/index.js'

// 网页离线队列：捕获 / 复习评分 / 记录编辑断网先存本机，联网自动同步。
// 同步状态指示（AppLayout）读 pendingCount + online。
const KEY = 'habitlearner.offline-queue.v1'
// 联网补发时撞上 409 冲突的离线编辑留档处：编辑页打开时读出弹三选，不静默丢字
const CONFLICT_KEY = 'habitlearner.save-conflicts.v1'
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

export function readStashedConflicts() {
  try { const v = JSON.parse(localStorage.getItem(CONFLICT_KEY) || '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}

export function clearStashedConflict(dedupeKey) {
  const rest = readStashedConflicts().filter((x) => x.dedupeKey !== dedupeKey)
  localStorage.setItem(CONFLICT_KEY, JSON.stringify(rest))
}

const stashConflict = (item, response) => {
  const server = response?.details?.data?.server || null
  const rest = readStashedConflicts().filter((x) => x.dedupeKey !== item.dedupeKey)
  rest.push({ ...item, server, conflictAt: Date.now() })
  localStorage.setItem(CONFLICT_KEY, JSON.stringify(rest.slice(-20)))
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
      // 409 冲突：离线版留档等用户三选，不丢字也不死循环重试
      if (r && !r.success && (r.code === 409 || String(r.code || '').endsWith('_CONFLICT'))) {
        stashConflict(item, r)
        done += 1
      }
      // 业务错误（如复习卡已过期）丢弃不死循环；网络错误（code 0）留待重试
      else if (r?.success || (r?.code && r.code !== 0)) done += 1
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
  return { pendingCount, online, lastSyncedAt, queueOffline, flushOfflineQueue, readStashedConflicts, clearStashedConflict }
}
