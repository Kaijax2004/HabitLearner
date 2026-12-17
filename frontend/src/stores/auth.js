import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import * as authAPI from '@/api/auth.js'

const readStoredToken = () => {
  if (typeof window === 'undefined') return null
  return window.localStorage.getItem('token')
}

// 登出/切号时清理的用户级本地缓存。设备级偏好(深色模式 darkMode、
// 侧边栏、环境音预设、宠物位置、hasLoggedInBefore/onboardingCompleted
// 引导标记)不含用户数据,保留不清,避免同设备重复引导。
const USER_SCOPED_KEYS = [
  'user',
  'habits', // 旧版无用户隔离的习惯缓存
  'testHabits',
  'plan',
  'plans',
  'categories',
  'is_new_user',
  'has_completed_onboarding',
  'habitlearner:first-step-dismissed',
  'notificationSettings',
  'workspaceAiProviderId',
  'workspaceAiSelectedModel',
  'workspaceAiModelOptions',
  'workspaceAiModelProviderId',
  'habitLearner:workspace-pet-settings'
]
// 按用户隔离的缓存 key 前缀(habits:<id>、notificationSettings_<id>、darkMode_<id>),
// 登出时全部扫掉,共享设备上不留任何账号的缓存
const USER_SCOPED_PREFIXES = ['habits:', 'notificationSettings_', 'darkMode_']

export const clearUserLocalCache = () => {
  if (typeof window === 'undefined') return
  try {
    USER_SCOPED_KEYS.forEach((key) => window.localStorage.removeItem(key))
    Object.keys(window.localStorage)
      .filter((key) => USER_SCOPED_PREFIXES.some((prefix) => key.startsWith(prefix)))
      .forEach((key) => window.localStorage.removeItem(key))
    window.sessionStorage.removeItem('focusScheduleBlockId')
  } catch (error) {
    console.warn('Clear user local cache failed:', error)
  }
  // 通知 habit 等 store 清掉内存中的上一账号数据
  window.dispatchEvent(new CustomEvent('habitlearner:user-cache-cleared'))
}

const writeStoredToken = (token) => {
  if (typeof window === 'undefined') return
  if (token) {
    window.localStorage.setItem('token', token)
  } else {
    window.localStorage.removeItem('token')
  }
}

export const useAuthStore = defineStore('auth', () => {
  const user = ref(null)
  const token = ref(readStoredToken())
  const isLoading = ref(false)
  const bootstrapComplete = ref(false)
  let bootstrapPromise = null

  const isAuthenticated = computed(() => !!token.value && !!user.value)

  const setAuthState = ({ nextUser = null, nextToken = null, persistToken = false } = {}) => {
    // 未登出直接切号:先清上一账号的本地缓存,避免串号
    if (user.value?.id && nextUser?.id && user.value.id !== nextUser.id) {
      clearUserLocalCache()
    }
    user.value = nextUser
    token.value = nextToken

    if (persistToken) {
      writeStoredToken(nextToken)
    }
  }

  const clearAuthState = () => {
    user.value = null
    token.value = null
    writeStoredToken(null)
    clearUserLocalCache()
  }

  const hydrateProfile = async () => {
    const storedToken = readStoredToken()

    if (!storedToken) {
      clearAuthState()
      bootstrapComplete.value = true
      return false
    }

    token.value = storedToken

    try {
      const response = await authAPI.getProfile()
      if (response.success && response.data) {
        user.value = response.data
        bootstrapComplete.value = true
        return true
      }
    } catch (error) {
      console.warn('Auth bootstrap failed:', error)
    }

    clearAuthState()
    bootstrapComplete.value = true
    return false
  }

  const bootstrapAuth = async () => {
    if (bootstrapComplete.value) {
      return isAuthenticated.value
    }

    if (bootstrapPromise) {
      return bootstrapPromise
    }

    bootstrapPromise = hydrateProfile().finally(() => {
      bootstrapPromise = null
    })

    return bootstrapPromise
  }

  const checkAuth = () => bootstrapAuth()

  const login = async (credentials) => {
    isLoading.value = true
    try {
      const response = await authAPI.login(credentials)

      if (response.success) {
        setAuthState({
          nextUser: response.data.user,
          nextToken: response.data.token,
          persistToken: true
        })
        bootstrapComplete.value = true
        return { success: true, user: response.data.user }
      }

      return { success: false, error: response.error, code: response.code }
    } catch (error) {
      return { success: false, error: error.error || error.message }
    } finally {
      isLoading.value = false
    }
  }

  const loginWithCode = async (payload) => {
    isLoading.value = true
    try {
      const response = await authAPI.loginWithCode(payload)

      if (response.success) {
        setAuthState({
          nextUser: response.data.user,
          nextToken: response.data.token,
          persistToken: true
        })
        bootstrapComplete.value = true
        return { success: true, user: response.data.user }
      }

      return { success: false, error: response.error, code: response.code }
    } catch (error) {
      return { success: false, error: error.error || error.message }
    } finally {
      isLoading.value = false
    }
  }

  const register = async (userData) => {
    isLoading.value = true
    try {
      const response = await authAPI.register(userData)

      if (response.success) {
        setAuthState({
          nextUser: response.data.user,
          nextToken: response.data.token,
          persistToken: true
        })
        bootstrapComplete.value = true
        return { success: true, user: response.data.user }
      }

      return { success: false, error: response.error, code: response.code }
    } catch (error) {
      return { success: false, error: error.error || error.message }
    } finally {
      isLoading.value = false
    }
  }

  const logout = async () => {
    try {
      await authAPI.logout()
    } catch (error) {
      console.error('Logout error:', error)
    } finally {
      clearAuthState()
      bootstrapComplete.value = true
    }
  }

  const acceptSocialToken = async (nextToken) => {
    if (!nextToken) {
      return { success: false, error: '快捷登录凭证为空' }
    }

    writeStoredToken(nextToken)
    token.value = nextToken
    bootstrapComplete.value = false
    const hydrated = await hydrateProfile()
    return hydrated
      ? { success: true, user: user.value }
      : { success: false, error: '快捷登录成功，但用户资料加载失败' }
  }

  const updateSocialProfile = async (payload) => {
    isLoading.value = true
    try {
      const response = await authAPI.completeSocialProfile(payload)

      if (response.success && response.data?.user) {
        setAuthState({
          nextUser: { ...(user.value || {}), ...(response.data.user || {}) },
          nextToken: response.data.token || token.value,
          persistToken: Boolean(response.data.token)
        })
        bootstrapComplete.value = true
        return { success: true, user: response.data.user }
      }

      return { success: false, error: response.error, code: response.code }
    } catch (error) {
      return { success: false, error: error.error || error.message }
    } finally {
      isLoading.value = false
    }
  }

  const updateProfile = async (profileData) => {
    isLoading.value = true
    try {
      const response = await authAPI.updateProfile(profileData)

      if (response.success) {
        user.value = { ...(user.value || {}), ...(response.data || {}) }
        return { success: true, user: response.data }
      }

      return { success: false, error: response.error, code: response.code }
    } catch (error) {
      return { success: false, error: error.error || error.message }
    } finally {
      isLoading.value = false
    }
  }

  const updateUser = (userData) => {
    user.value = { ...(user.value || {}), ...(userData || {}) }
  }

  return {
    user,
    token,
    isLoading,
    bootstrapComplete,
    isAuthenticated,
    bootstrapAuth,
    login,
    loginWithCode,
    register,
    acceptSocialToken,
    updateSocialProfile,
    logout,
    checkAuth,
    updateProfile,
    updateUser,
    clearAuthState
  }
})
