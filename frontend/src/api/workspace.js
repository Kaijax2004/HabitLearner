import api from './index.js'
export const getWorkspaceToday = () => api.get('/workspace/today')
export const getWorkspaceBootstrap = (params = {}) => api.get('/workspace/bootstrap', params)
export const getDashboardSummary = (params = {}) => api.get('/dashboard/summary', params)
export const updateTodayPriorities = (payload) => api.put('/workspace/today/priorities', payload)
export const getWorkspaceState = () => api.get('/workspace/state')
export const getWorkspaceAppearance = () => api.get('/workspace/appearance')
export const updateWorkspaceAppearance = (payload) => api.put('/workspace/appearance', payload)
export const listWorkspaceEvents = (params = {}) => api.get('/workspace/events', params)
export const trackWorkbenchEvent = (payload) => api.post('/workspace/events/track', payload)
export const applyWorkspaceOp = (payload) => api.post('/workspace/ops', payload)
export const rollbackWorkspaceEvent = (id) => api.post(`/workspace/events/${id}/rollback`)
export const getWorkspaceInsights = (params = {}) => api.get('/workspace/insights', params)
export const listQuickCaptures = (params = {}) => api.get('/workspace/captures', params)
export const createQuickCapture = (payload) => api.post('/workspace/captures', payload)
export const updateQuickCapture = (id, payload) => api.put(`/workspace/captures/${id}`, payload)
export const deleteQuickCapture = (id) => api.delete(`/workspace/captures/${id}`)
export const batchUpdateQuickCaptures = (payload) => api.put('/workspace/captures/batch', payload)
export const linkQuickCapture = (id, payload) => api.post(`/workspace/captures/${id}/link`, payload)
export const archiveQuickCapture = (id, payload) => api.post(`/workspace/captures/${id}/archive`, payload)
// 记录体系：计划 / 笔记 / 备忘
export const listRecords = (params = {}) => api.get('/workspace/records', params)
export const createRecord = (payload) => api.post('/workspace/records', payload)
export const getRecord = (id) => api.get(`/workspace/records/${id}`)
export const updateRecord = (id, payload) => api.put(`/workspace/records/${id}`, payload)
export const deleteRecord = (id) => api.delete(`/workspace/records/${id}`)
export const convertRecord = (id, payload) => api.post(`/workspace/records/${id}/convert`, payload)
export const createRecordReviewCards = (id, payload = {}) => api.post(`/workspace/records/${id}/review-cards`, payload)
export const summarizeRecord = (id, payload = {}) => api.post(`/workspace/records/${id}/ai/summarize`, payload)
export const splitRecordTasks = (id, payload = {}) => api.post(`/workspace/records/${id}/ai/split-tasks`, payload)
export const globalSearch = (params = {}) => api.get('/workspace/search', params)
export const listRecordHistory = (id) => api.get(`/workspace/records/${id}/history`)
export const rollbackRecord = (id, versionId) => api.post(`/workspace/records/${id}/history/${versionId}/rollback`)
export const listApiTokens = () => api.get('/workspace/api-tokens')
export const createApiToken = (payload) => api.post('/workspace/api-tokens', payload)
export const deleteApiToken = (id) => api.delete(`/workspace/api-tokens/${id}`)
export const decideApiProposal = (id, approve) => api.post(`/workspace/api-proposals/${id}/${approve ? 'confirm' : 'reject'}`)
export const getPushStatus = () => api.get('/workspace/push/status')
export const savePushSubscription = (subscription) => api.post('/workspace/push/subscription', { subscription })
export const getReviewEntry = (params = {}) => api.get('/workspace/reviews', params)
export const saveReviewEntry = (payload) => api.post('/workspace/reviews', payload)
export const getEveningReview = (params = {}) => api.get('/workspace/evening-review', params)
export const saveEveningReview = (payload) => api.post('/workspace/evening-review', payload)
export const listWorkspaceMemories = (params = {}) => api.get('/workspace/memories', params)
export const createWorkspaceMemory = (payload) => api.post('/workspace/memories', payload)
export const updateWorkspaceMemory = (id, payload) => api.put(`/workspace/memories/${id}`, payload)
export const deleteWorkspaceMemory = (id) => api.delete(`/workspace/memories/${id}`)
export const listWorkspaceDecisions = (params = {}) => api.get('/workspace/decisions', params)
export const createWorkspaceDecision = (payload) => api.post('/workspace/decisions', payload)
export const updateWorkspaceDecision = (id, payload) => api.put(`/workspace/decisions/${id}`, payload)
export const chatWithMascotAssistant = (payload) => api.post('/workspace/assistant/chat', payload)
export const runMascotAssistantAction = (payload) => api.post('/workspace/assistant/action', payload)
export const listAiConversations = (params = {}) => api.get('/workspace/assistant/conversations', params)
export const getAiConversation = (id) => api.get(`/workspace/assistant/conversations/${id}`)
export const createAiConversation = (payload) => api.post('/workspace/assistant/conversations', payload)
export const updateAiConversation = (id, payload) => api.put(`/workspace/assistant/conversations/${id}`, payload)
export const deleteAiConversation = (id) => api.delete(`/workspace/assistant/conversations/${id}`)
export const listAiProviders = () => api.get('/workspace/ai-providers')
export const listAiProviderModels = (payload) => api.post('/workspace/ai-providers/models', payload)
export const saveAiProvider = (payload) => api.post('/workspace/ai-providers', payload)
export const updateAiProvider = (id, payload) => api.put(`/workspace/ai-providers/${id}`, payload)
export const deleteAiProvider = (id) => api.delete(`/workspace/ai-providers/${id}`)
export const updateAiSelection = (payload) => api.put('/workspace/ai-providers/selection', payload)
export const testAiProvider = (id) => api.post(`/workspace/ai-providers/${id}/test`)
export const runWorkspaceAi = (payload) => api.post('/workspace/ai/run', payload)
export const transcribeVoice = (payload) => api.post('/workspace/voice/transcribe', payload)
// 小安 v2 内置对话（与手机端同一 API 契约）
export const getXiaoanStatus = (params = {}) => api.get('/workspace/xiaoan/status', params)
export const listXiaoanConversations = (params = {}) => api.get('/workspace/xiaoan/conversations', params)
export const createXiaoanConversation = (payload = {}) => api.post('/workspace/xiaoan/conversations', payload)
export const getXiaoanConversation = (id) => api.get(`/workspace/xiaoan/conversations/${id}`)
export const updateXiaoanConversation = (id, payload) => api.put(`/workspace/xiaoan/conversations/${id}`, payload)
export const deleteXiaoanConversation = (id) => api.delete(`/workspace/xiaoan/conversations/${id}`)
export const sendXiaoanMessage = (conversationId, payload) => (conversationId
  ? api.post(`/workspace/xiaoan/conversations/${conversationId}/messages`, payload)
  : api.post('/workspace/xiaoan/chat', payload))
export const regenerateXiaoanMessage = (id, payload = {}) => api.post(`/workspace/xiaoan/conversations/${id}/regenerate`, payload)
export const undoXiaoanCard = (conversationId, cardId) => api.post(`/workspace/xiaoan/conversations/${conversationId}/cards/${cardId}/undo`)
export const decideXiaoanProposal = (conversationId, cardId, approve) => api.post(`/workspace/xiaoan/conversations/${conversationId}/cards/${cardId}/${approve ? 'confirm' : 'reject'}`)
export const editXiaoanCard = (conversationId, cardId, payload) => api.put(`/workspace/xiaoan/conversations/${conversationId}/cards/${cardId}`, payload)

// SSE 准流式发送：onEvent(event, data)；signal 可中止（停止按钮）。返回 done 数据。
export const streamXiaoanMessage = async (conversationId, payload, { onEvent, signal } = {}) => {
  const { API_BASE_URL } = await import('../utils/apiBase.js')
  const token = typeof window !== 'undefined' ? window.localStorage.getItem('token') : ''
  const path = conversationId
    ? `/workspace/xiaoan/conversations/${conversationId}/messages?stream=1`
    : '/workspace/xiaoan/chat?stream=1'
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    credentials: 'include',
    body: JSON.stringify(payload),
    signal
  })
  if (!response.ok || !response.body) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.error || `小安请求失败（${response.status}）`)
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let done = null
  let streamError = null
  for (;;) {
    const { value, done: finished } = await reader.read()
    if (finished) break
    buffer += decoder.decode(value, { stream: true })
    let idx = buffer.indexOf('\n\n')
    while (idx >= 0) {
      const chunk = buffer.slice(0, idx)
      buffer = buffer.slice(idx + 2)
      const event = (chunk.match(/^event:\s*(.+)$/m) || [])[1] || 'message'
      const dataLine = (chunk.match(/^data:\s*(.+)$/m) || [])[1]
      if (dataLine) {
        try {
          const data = JSON.parse(dataLine)
          if (event === 'done') done = data
          if (event === 'error') streamError = data
          onEvent?.(event, data)
        } catch { /* 半包忽略，等下一帧 */ }
      }
      idx = buffer.indexOf('\n\n')
    }
  }
  if (streamError) throw Object.assign(new Error(streamError.error || '小安暂时没处理成功'), { code: streamError.code })
  if (!done) throw new Error('小安回复中断，已生成部分保留，可重试。')
  return done
}
