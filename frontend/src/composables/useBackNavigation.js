// 统一返回逻辑（v1.5.1）
//
// 旧实现用 `window.history.length > 1` 判断能不能 router.back()，这是「返回键不太灵」的主因：
// history.length 数的是整个标签页的会话历史（含站外页面、登录页），
// 直达/刷新进入时它也 >1，于是 back 会退到站外或登录页；
// 兜底又用 router.push(上级)，把上级压进栈里，下一次返回又回到当前页，来回打转。
//
// 新规则：
// 1. 有站内上一页（vue-router 写入 history.state.back）→ router.back()，回到真实来处（含 query）。
// 2. 没有站内上一页（直达、刷新、新标签页）→ router.replace(上级页)，不新增历史条目。
// 上级页由路由结构决定，见 resolveParentPath。

const TOP_LEVEL_PATHS = new Set([
  '/plan',
  '/records',
  '/focus',
  '/captures',
  '/review',
  '/review-cards',
  '/insights',
  '/social',
  '/profile',
  '/feedback',
  '/weekly-report',
  '/onboarding'
])

/**
 * 当前路由的「上级页」。返回 null 表示已是根页（今日），不应显示返回键。
 */
export function resolveParentPath(path = '', params = {}) {
  const cleanPath = String(path || '').split('?')[0].split('#')[0]

  if (!cleanPath || cleanPath === '/' || cleanPath === '/dashboard') return null

  // 习惯：编辑 → 详情；详情/创建 → 今日
  const habitEditMatch = cleanPath.match(/^\/habit\/([^/]+)\/edit$/)
  if (habitEditMatch) return `/habit/${params.id || habitEditMatch[1]}`
  if (cleanPath === '/habit/create' || /^\/habit\/[^/]+$/.test(cleanPath)) return '/dashboard'

  // 计划编辑 → 计划列表；记录详情/工作区页面 → 记录列表
  if (/^\/plan\/[^/]+$/.test(cleanPath)) return '/plan'
  if (/^\/records\/[^/]+$/.test(cleanPath) || /^\/workspace\/pages\/[^/]+$/.test(cleanPath)) return '/records'

  // 我的下级设置、管理、教程 → 我的
  if (cleanPath.startsWith('/settings/')) return '/settings'
  if (cleanPath.startsWith('/profile/')) return '/profile'
  if (cleanPath.startsWith('/u/')) return '/profile'
  if (cleanPath.startsWith('/admin/')) return '/settings'
  if (cleanPath === '/guide') return '/settings'

  // 一级页 → 今日
  if (TOP_LEVEL_PATHS.has(cleanPath)) return '/dashboard'

  return '/dashboard'
}

/**
 * 是否存在可安全回退的站内上一页。
 * vue-router 的 web history 会在 history.state 里写 back/current/forward；
 * 首屏直达时 back 为 null。back 指向登录页或当前页本身时也不回退，改走上级兜底。
 */
export function hasInAppHistoryState(state, currentFullPath = '') {
  const back = state?.back
  if (typeof back !== 'string' || !back.startsWith('/')) return false
  if (back === currentFullPath) return false
  if (back === '/auth' || back.startsWith('/auth?') || back.startsWith('/auth/')) return false
  return true
}

/**
 * 决定一次返回动作（纯函数，便于单测）。
 * 返回 { type: 'back' } 或 { type: 'replace', to }。
 */
export function decideBackAction({ state = null, currentFullPath = '', path = '', params = {}, fallback = '' } = {}) {
  if (hasInAppHistoryState(state, currentFullPath)) return { type: 'back' }
  const to = fallback || resolveParentPath(path, params) || '/dashboard'
  return { type: 'replace', to }
}

/**
 * 执行返回。fallback 可覆盖默认上级页（如记录详情按类型回 /records?type=note）。
 */
export function goBack(router, route, fallback = '') {
  const state = typeof window !== 'undefined' ? window.history.state : null
  const action = decideBackAction({
    state,
    currentFullPath: route?.fullPath || '',
    path: route?.path || '',
    params: route?.params || {},
    fallback
  })
  if (action.type === 'back') {
    router.back()
  } else if (action.to !== route?.fullPath) {
    router.replace(action.to)
  }
  return action
}
