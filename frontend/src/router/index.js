import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { finishRouteLoading, startRouteLoading } from '@/composables/useRouteLoading'

const routes = [
  // 未登录首屏卖点页；根路径在守卫里按登录态分流（已登录→工作台，未登录→落地页）
  { path: '/', name: 'Root', component: () => import('@/views/WelcomeView.vue') },
  // 落地页对未登录与已登录都可达：不设 requiresAuth/requiresGuest，守卫的资料补全分流也已豁免 Welcome
  { path: '/welcome', name: 'Welcome', component: () => import('@/views/WelcomeView.vue'), meta: { public: true } },
  { path: '/onboarding', name: 'Onboarding', component: () => import('@/views/OnboardingView.vue'), meta: { requiresAuth: true, loadingText: '正在准备新手问诊' } },
  { path: '/weekly-report', name: 'WeeklyReport', component: () => import('@/views/WeeklyReportView.vue'), meta: { requiresAuth: true, loadingText: '正在汇总成长周报' } },
  { path: '/plan', name: 'PlanList', component: () => import('@/views/PlanListView.vue'), meta: { requiresAuth: true, loadingText: '正在打开计划' } },
  { path: '/plan/:id', name: 'PlanEditor', component: () => import('@/views/PlanEditorView.vue'), meta: { requiresAuth: true, loadingText: '正在打开计划编辑器' } },
  { path: '/workspace/pages/:id', name: 'WorkspacePage', component: () => import('@/views/WorkspacePageView.vue'), meta: { requiresAuth: true } },
  { path: '/auth', name: 'Auth', component: () => import('@/views/AuthView.vue'), meta: { requiresGuest: true } },
  { path: '/auth/social/callback', name: 'AuthSocialCallback', component: () => import('@/views/AuthSocialCallbackView.vue') },
  { path: '/dashboard', name: 'Dashboard', component: () => import('@/views/DashboardView.vue'), meta: { requiresAuth: true, loadingText: '正在准备今日工作台' } },
  { path: '/focus', name: 'Focus', component: () => import('@/views/FocusView.vue'), meta: { requiresAuth: true, loadingText: '正在进入专注' } },
  { path: '/captures', name: 'Captures', component: () => import('@/views/CapturesView.vue'), meta: { requiresAuth: true, loadingText: '正在打开收集箱' } },
  { path: '/review', name: 'Review', component: () => import('@/views/ReviewView.vue'), meta: { requiresAuth: true, loadingText: '正在准备复盘' } },
  { path: '/insights', name: 'Insights', component: () => import('@/views/InsightsView.vue'), meta: { requiresAuth: true, loadingText: '正在生成洞察' } },
  { path: '/habit/create', name: 'HabitCreate', component: () => import('@/views/HabitFormView.vue'), meta: { requiresAuth: true } },
  { path: '/habit/:id', name: 'HabitDetail', component: () => import('@/views/HabitDetailView.vue'), meta: { requiresAuth: true } },
  { path: '/habit/:id/edit', name: 'HabitEdit', component: () => import('@/views/HabitFormView.vue'), meta: { requiresAuth: true } },
  { path: '/profile', name: 'Profile', component: () => import('@/views/ProfileView.vue'), meta: { requiresAuth: true, loadingText: '正在加载个人中心' } },
  { path: '/profile/appearance', name: 'AppearanceSettings', component: () => import('@/views/AppearanceSettingsView.vue'), meta: { requiresAuth: true } },
  { path: '/profile/ai-providers', name: 'AiProviderSettings', component: () => import('@/views/AiProviderSettingsView.vue'), meta: { requiresAuth: true } },
  { path: '/profile/pet-settings', name: 'PetSettings', component: () => import('@/views/PetSettingsView.vue'), meta: { requiresAuth: true } },
  { path: '/admin/users', name: 'AdminUsers', component: () => import('@/views/AdminUsersView.vue'), meta: { requiresAuth: true, requiresAdmin: true } },
  { path: '/guide', name: 'UsageGuide', component: () => import('@/views/UsageGuideView.vue'), meta: { requiresAuth: true } },
  { path: '/feedback', name: 'Feedback', component: () => import('@/views/FeedbackView.vue'), meta: { requiresAuth: true } },
  { path: '/:pathMatch(.*)*', name: 'NotFound', component: () => import('@/views/NotFoundView.vue') }
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition
    if (to.hash) return { el: to.hash, behavior: 'smooth' }
    return { top: 0, behavior: 'smooth' }
  }
})

// The very first navigation renders directly; a branded loading veil on top of
// the initial paint (especially the login page) reads as a glitch, not polish.
let initialNavigationCompleted = false

router.beforeEach(async (to, from) => {
  const isAuthRoute = to.path.startsWith('/auth')
  if (initialNavigationCompleted && !isAuthRoute && to.fullPath !== from.fullPath) {
    startRouteLoading(to.meta.loadingText || '习知正在准备内容')
  }

  const authStore = useAuthStore()

  if (!authStore.bootstrapComplete) {
    await authStore.bootstrapAuth()
  }

  if (to.path === '/') {
    return authStore.isAuthenticated ? { path: '/dashboard' } : { path: '/welcome' }
  }

  if (to.meta.requiresAuth && !authStore.isAuthenticated) {
    return { path: '/auth', query: { redirect: to.fullPath } }
  }

  const needsProfileCompletion = authStore.isAuthenticated
    && authStore.user
    && !authStore.user.profileComplete
    && !(authStore.user.profileCompletedAt && authStore.user.privacyPolicyAcceptedAt && authStore.user.username)

  if (needsProfileCompletion && to.path !== '/auth/social/callback' && to.name !== 'NotFound' && to.name !== 'Welcome') {
    return { path: '/auth/social/callback', query: { redirect: to.fullPath } }
  }

  if (to.path === '/auth/social/callback' && authStore.isAuthenticated && !needsProfileCompletion && !window.location.hash) {
    return { path: '/dashboard' }
  }

  if (to.meta.requiresAdmin && !(authStore.user?.isAdmin || authStore.user?.security?.isAdmin)) {
    return { path: '/dashboard' }
  }

  if (to.meta.requiresGuest && authStore.isAuthenticated) {
    const redirect = typeof to.query.redirect === 'string' ? to.query.redirect : ''
    const safe = redirect.startsWith('/') && !redirect.startsWith('//') && !redirect.startsWith('/auth')
    return { path: safe ? redirect : '/dashboard' }
  }

  return true
})

router.afterEach(() => {
  initialNavigationCompleted = true
  finishRouteLoading()
})

router.onError(() => {
  finishRouteLoading()
})

export default router


