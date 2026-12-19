import api from './index.js'

// 社交接口（/api/social，响应 { success, data }；api 层已拼 API_BASE_URL 并带 token）
// 设计稿：social-design-v2.md + social-growth-profile-design-v3.md（G-P0 关注模型）
// 原则：默认私密、逐项授权；证据由服务端生成，前端只展示不提交证据数值。

const enc = (value) => encodeURIComponent(String(value))

// —— 设置 ——
export const getSocialSettings = () => api.get('/social/settings')
export const updateSocialSettings = (settings) => api.put('/social/settings', settings)

// —— 总览（好友 / 申请 / 房间 / 未读 / 联系方式）——
export const getSocialOverview = () => api.get('/social/overview')

// —— 邀请与好友 ——
// type: 'friend' | 'room'；room 邀请需带 roomId。返回 { code }
export const createSocialInvite = ({ type, roomId } = {}) =>
  api.post('/social/invites', roomId != null ? { type, roomId } : { type })

// username 精确搜索申请，或 code 邀请码申请；message 附言可选
export const requestFriend = ({ username, code, message } = {}) =>
  api.post('/social/friends/request', { username, code, message })

export const acceptFriendRequest = (requestId) =>
  api.post(`/social/friends/requests/${enc(requestId)}/accept`, {})

export const rejectFriendRequest = (requestId) =>
  api.post(`/social/friends/requests/${enc(requestId)}/reject`, {})

export const removeFriend = (userId) => api.delete(`/social/friends/${enc(userId)}`)

// 好友今日成果卡（服务端按授权裁决：未授权习惯/证据字段不下发）
export const getFriendToday = (userId) => api.get(`/social/friends/${enc(userId)}/today`)

// —— 逐习惯可见性 ——
export const getHabitVisibility = () => api.get('/social/habits/visibility')

// { audience, showStreak, showEvidence, evidenceTypes: ['focus'|'review'|'note'|'plan'], showSelfNote }
export const updateHabitVisibility = (habitId, payload) =>
  api.put(`/social/habits/${enc(habitId)}/visibility`, payload)

// —— 戳鼓励 / 夸一下（预设文案，无自由文本）——
// kind: 'remind'（戳）| 'cheer'（夸）
export const pokeFriend = ({ toId, kind, preset }) =>
  api.post('/social/pokes', { toId, kind, preset })

// —— 拉黑 ——
export const getBlocks = () => api.get('/social/blocks')
export const blockUser = (userId) => api.post('/social/blocks', { userId, blockedId: userId })
export const unblockUser = (userId) => api.delete(`/social/blocks/${enc(userId)}`)

// —— 共修房间 ——
// { name, habitName, icon, frequency, target, cycleDays, maxMembers, joinApproval }
export const createRoom = (payload) => api.post('/social/rooms', payload)
export const getRooms = () => api.get('/social/rooms')
export const getRoom = (roomId) => api.get(`/social/rooms/${enc(roomId)}`)
export const joinRoom = (code) => api.post('/social/rooms/join', { code })
export const leaveRoom = (roomId) => api.post(`/social/rooms/${enc(roomId)}/leave`, {})
export const kickRoomMember = (roomId, userId) =>
  api.post(`/social/rooms/${enc(roomId)}/kick`, { userId })
export const dissolveRoom = (roomId) => api.post(`/social/rooms/${enc(roomId)}/dissolve`, {})

// 逐房间在场授权（默认关）与当下在场心跳（只露专注中+时长桶，不露内容）
export const updateRoomPresenceSettings = (roomId, showPresence) =>
  api.put(`/social/rooms/${enc(roomId)}/presence-settings`, { showPresence })
export const reportRoomPresence = (roomId, visible) =>
  api.post(`/social/rooms/${enc(roomId)}/presence`, { visible })

// —— 分享快照（成就卡 / 周报 / 笔记片段）与评论请教 ——
// { type, title, body, audienceType, audienceId?, expireDays?, commentEnabled }
export const createShare = (payload) => api.post('/social/shares', payload)
export const getShares = () => api.get('/social/shares')
export const deleteShare = (shareId) => api.delete(`/social/shares/${enc(shareId)}`)

export const getShareComments = (shareId) => api.get(`/social/shares/${enc(shareId)}/comments`)
// kind: 'comment'（评论）| 'question'（请教）
export const createShareComment = (shareId, { kind, body }) =>
  api.post(`/social/shares/${enc(shareId)}/comments`, { kind, body })
export const deleteComment = (commentId) => api.delete(`/social/comments/${enc(commentId)}`)
export const resolveComment = (commentId) => api.post(`/social/comments/${enc(commentId)}/resolve`, {})
export const pinComment = (commentId) => api.post(`/social/comments/${enc(commentId)}/pin`, {})

// 「有收获」单一反应
export const reactShare = (shareId) => api.post(`/social/shares/${enc(shareId)}/react`, { kind: 'learned' })

// —— 举报 / 通知 / 公开联系方式 ——
// { targetType, targetId, category, detail }
export const createReport = (payload) => api.post('/social/reports', payload)
export const getSocialNotifications = () => api.get('/social/notifications')
export const markSocialNotificationsRead = () => api.post('/social/notifications/read', {})
export const getSocialContact = () => api.get('/social/contact')

// —— G-P0 关注模型 / 成长主页 ——
// 用户名精确搜索（昵称不可搜）；关注即时生效，私密账号转为待批准请求
export const searchSocialUser = (username) => api.get(`/social/search?username=${enc(username)}`)
export const followUser = ({ username, userId } = {}) => api.post('/social/follows', { username, userId })
export const unfollowUser = (userId) => api.delete(`/social/follows/${enc(userId)}`)
export const removeFollower = (userId) => api.delete(`/social/followers/${enc(userId)}`)
export const approveFollowRequest = (requestId) => api.post(`/social/follow-requests/${enc(requestId)}/approve`, {})
export const rejectFollowRequest = (requestId) => api.post(`/social/follow-requests/${enc(requestId)}/reject`, {})
export const getMyGrowthProfile = () => api.get('/social/profile/me')
export const getUserGrowthProfile = (username) => api.get(`/social/profile/${enc(username)}`)
