import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { finishRouteLoading, startRouteLoading } from '@/composables/useRouteLoading'

const routes = [
  // 未登录首屏卖点页；根路径在守卫里按登录态分流（已登录→工作台，未登录→落地页）
  { path: '/', name: 'Root', component: () => import('@/views/WelcomeView.vue'), meta: { public: true } },
  // 落地页对未登录与已登录都可达：不设 requiresAuth/requiresGuest，守卫的资料补全分流也已豁免 Welcome
  { path: '/welcome', name: 'Welcome', component: () => import('@/views/WelcomeView.vue'), meta: { public: true } },
  { path: '/onboarding', name: 'Onboarding', component: () => import('@/views/OnboardingView.vue'), meta: { requiresAuth: true, loadingText: '正在准备新手问诊' } },
  { path: '/weekly-report', name: 'WeeklyReport', component: () => import('@/views/WeeklyReportView.vue'), meta: { requiresAuth: true, loadingText: '正在汇总成长周报' } },
  { path: '/plan', name: 'PlanList', component: () => import('@/views/PlanListView.vue'), meta: { requiresAuth: true, loadingText: '正在打开计划' } },
  { path: '/records', name: 'Records', component: () => import('@/views/RecordsView.vue'), meta: { requiresAuth: true, loadingText: '正在打开记录' } },
  { path: '/records/:id', name: 'RecordDetail', component: () => import('@/views/WorkspacePageView.vue'), meta: { requiresAuth: true, loadingText: '正在打开记录' } },
  { path: '/plan/:id', name: 'PlanEditor', component: () => import('@/views/PlanEditorView.vue'), meta: { requiresAuth: true, loadingText: '正在打开计划编辑器' } },
  { path: '/workspace/pages/:id', name: 'WorkspacePage', component: () => import('@/views/WorkspacePageView.vue'), meta: { requiresAuth: true } },
  { path: '/auth', name: 'Auth', component: () => import('@/views/AuthView.vue'), meta: { requiresGuest: true } },
  { path: '/auth/social/callback', name: 'AuthSocialCallback', component: () => import('@/views/AuthSocialCallbackView.vue') },
  { path: '/dashboard', name: 'Dashboard', component: () => import('@/views/DashboardView.vue'), meta: { requiresAuth: true, loadingText: '正在准备今日工作台' } },
  { path: '/focus', name: 'Focus', component: () => import('@/views/FocusView.vue'), meta: { requiresAuth: true, loadingText: '正在进入专注' } },
  { path: '/captures', name: 'Captures', component: () => import('@/views/CapturesView.vue'), meta: { requiresAuth: true, loadingText: '正在打开收集箱' } },
  { path: '/review', name: 'Review', component: () => import('@/views/ReviewView.vue'), meta: { requiresAuth: true, loadingText: '正在准备复盘' } },
  { path: '/review-cards', name: 'ReviewCards', component: () => import('@/views/ReviewCardsView.vue'), meta: { requiresAuth: true, loadingText: '正在准备复习卡' } },
  { path: '/insights', name: 'Insights', component: () => import('@/views/InsightsView.vue'), meta: { requiresAuth: true, loadingText: '正在生成洞察' } },
  { path: '/social', name: 'Social', component: () => import('@/views/SocialView.vue'), meta: { requiresAuth: true, loadingText: '正在打开社交' } },
  { path: '/habit/create', name: 'HabitCreate', component: () => import('@/views/HabitFormView.vue'), meta: { requiresAuth: true } },
  { path: '/habit/:id', name: 'HabitDetail', component: () => import('@/views/HabitDetailView.vue'), meta: { requiresAuth: true } },
  { path: '/habit/:id/edit', name: 'HabitEdit', component: () => import('@/views/HabitFormView.vue'), meta: { requiresAuth: true } },
  // G-P0：/profile 成长主页，/u/:username 他人主页，/settings 统一设置中心（原「我的」全部收编）
  { path: '/profile', name: 'Profile', component: () => import('@/views/GrowthProfileView.vue'), meta: { requiresAuth: true, loadingText: '正在加载成长主页' } },
  { path: '/u/:username', name: 'UserProfile', component: () => import('@/views/GrowthProfileView.vue'), meta: { requiresAuth: true, loadingText: '正在加载成长主页' } },
  { path: '/settings', name: 'Settings', component: () => import('@/views/ProfileView.vue'), meta: { requiresAuth: true, loadingText: '正在加载设置' } },
  { path: '/settings/appearance', name: 'AppearanceSettings', component: () => import('@/views/AppearanceSettingsView.vue'), meta: { requiresAuth: true } },
  { path: '/settings/ai', name: 'AiProviderSettings', component: () => import('@/views/AiProviderSettingsView.vue'), meta: { requiresAuth: true } },
  { path: '/settings/pet', name: 'PetSettings', component: () => import('@/views/PetSettingsView.vue'), meta: { requiresAuth: true } },
  // 旧深链保留一版重定向
  { path: '/profile/appearance', redirect: '/settings/appearance' },
  { path: '/profile/ai-providers', redirect: '/settings/ai' },
  { path: '/profile/pet-settings', redirect: '/settings/pet' },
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

  const isPublic = to.meta.public || to.name === 'NotFound'
  if (!authStore.bootstrapComplete && (!isPublic || (to.path === '/' && window.localStorage.getItem('token')))) {
    // 鉴权接口慢/挂时不白屏：最多等 3 秒，超时按未登录分流
    await Promise.race([
      authStore.bootstrapAuth(),
      new Promise((resolve) => setTimeout(resolve, 3000))
    ])
  }

  if (to.path === '/') {
    return authStore.isAuthenticated ? { path: '/dashboard' } : true
  }

  if (to.path === '/profile' && to.query.panel) {
    return { path: '/settings', query: to.query }
  }

  if (to.meta.requiresAuth && !authStore.isAuthenticated) {
    return { path: '/auth', query: { redirect: to.fullPath } }
  }

  // 已有 username = 已完成注册(老账号可能缺时间戳字段),不再强制补资料,避免回调循环
  const needsProfileCompletion = authStore.isAuthenticated
    && authStore.user
    && !authStore.user.profileComplete
    && !authStore.user.username

  if (needsProfileCompletion && !to.path.startsWith('/auth') && to.name !== 'NotFound' && to.name !== 'Welcome') {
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

const routeTitles = {
  Welcome: '习知 HabitLearner｜AI 个人工作台、计划编辑器与习惯执行系统',
  Root: '习知 HabitLearner｜AI 个人工作台',
  Auth: '登录 / 注册｜习知 HabitLearner',
  Dashboard: '今日工作台｜习知',
  PlanList: '计划｜习知',
  Records: '记录｜习知',
  RecordDetail: '记录｜习知',
  PlanEditor: '计划编辑器｜习知',
  Focus: '专注｜习知',
  Captures: '收集箱｜习知',
  Review: '复盘｜习知',
  ReviewCards: '复习｜习知',
  Insights: '洞察｜习知',
  Social: '社交｜习知',
  Profile: '成长主页｜习知',
  UserProfile: '成长主页｜习知',
  Settings: '设置｜习知',
  UsageGuide: '使用指南｜习知',
  NotFound: '页面不存在｜习知 HabitLearner'
}

router.afterEach((to) => {
  initialNavigationCompleted = true
  finishRouteLoading()
  if (typeof document !== 'undefined') {
    document.title = routeTitles[to.name] || '习知 HabitLearner｜AI 个人工作台'
  }
})

router.onError((error) => {
  finishRouteLoading()
  // chunk 加载失败（发版后旧缓存）自动刷新一次
  if (/dynamically imported module|Loading chunk/i.test(String(error?.message || error))) {
    if (!sessionStorage.getItem('hl-chunk-reload')) {
      sessionStorage.setItem('hl-chunk-reload', '1')
      window.location.reload()
    }
  }
})

export default router


