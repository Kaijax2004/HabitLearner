<template>
  <div
    class="app-shell min-h-screen surface-page relative overflow-x-clip"
    :class="{ 'is-sidebar-collapsed': isSidebarCollapsed }"
    :style="layoutVars"
  >
    <div class="absolute inset-0 pointer-events-none">
      <div class="absolute inset-0 opacity-[0.012] dark:opacity-[0.025]">
        <div class="grid-pattern"></div>
      </div>
      <div class="absolute top-0 left-1/2 -translate-x-1/2 w-80 h-80 bg-gradient-radial from-zinc-200/12 to-transparent dark:from-white/4 dark:to-transparent blur-3xl"></div>
    </div>

    <aside class="app-sidebar hidden lg:fixed lg:inset-y-0 lg:flex lg:flex-col">
      <div class="app-sidebar-surface flex h-full flex-col">
        <div class="sidebar-brand-row flex items-center gap-4 px-6 py-6">
          <div class="sidebar-logo flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden bg-zinc-950 p-1 text-white dark:bg-zinc-950 dark:text-white">
            <Logo :size="isSidebarCollapsed ? 'default' : 'xl'" />
          </div>
          <div class="sidebar-brand-copy min-w-0">
            <h1 class="title-primary">{{ BRAND_NAME }}</h1>
            <p class="text-body-small">HabitLearner</p>
          </div>
          <button
            type="button"
            class="sidebar-collapse-button"
            :aria-label="sidebarToggleLabel"
            :title="sidebarToggleLabel"
            @click="toggleSidebar"
          >
            <svg class="h-4 w-4" :class="{ 'rotate-180': isSidebarCollapsed }" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
        </div>

        <nav class="sidebar-nav min-h-0 flex-1 overflow-y-auto px-4 py-5">
          <div v-for="group in navigationGroups" :key="group.label" class="sidebar-nav-group">
            <p class="sidebar-nav-group-label">{{ group.label }}</p>
            <template v-for="item in group.items" :key="item.name">
            <router-link
              :to="item.to"
              class="sidebar-nav-link flex items-center px-4 py-3 text-sm font-medium"
              :title="isSidebarCollapsed ? item.label : ''"
              :class="isActive(item.to) ? 'is-active' : ''"
            >
              <component
                :is="item.icon"
                class="mr-3 h-5 w-5"
                :class="isActive(item.to) ? 'text-zinc-950 dark:text-white' : 'text-current'"
              />
              <span class="sidebar-nav-label">{{ item.label }}</span>
            </router-link>
            <router-link
              v-for="child in (item.children || [])"
              :key="child.name"
              :to="child.to"
              class="sidebar-nav-link sidebar-nav-child flex items-center px-4 py-2 text-sm"
              :class="isRecordChildActive(child) ? 'is-active' : ''"
            >
              <span class="sidebar-nav-label">{{ child.label }}</span>
              <span v-if="recordCounts[child.type] !== null" class="sidebar-nav-count">{{ recordCounts[child.type] }}</span>
            </router-link>
            </template>
          </div>
        </nav>
      </div>
    </aside>

    <nav class="mobile-brand-nav lg:hidden sticky top-0 z-50">
      <div class="mx-auto w-[calc(100%-2rem)] py-3">
        <div class="flex items-center justify-between gap-2">
          <div class="flex min-w-0 flex-1 items-center">
            <button
              v-if="shouldShowBackButton"
              type="button"
              aria-label="返回"
              title="返回"
              @click="handleBack"
              class="mobile-icon-button app-back-button"
            >
              <svg class="pointer-events-none h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div v-if="title === 'HabitLearner'" class="mobile-brand-mark ml-2">
              <Logo show-text show-subtitle size="default" :brand-name="BRAND_NAME" subtitle="HabitLearner" />
            </div>
            <div v-else class="ml-2 min-w-0">
              <p class="mobile-brand-eyebrow">HabitLearner</p>
              <h1 class="mobile-page-title">{{ title }}</h1>
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-2">
            <button
              @click="themeStore.toggleTheme()"
              class="mobile-icon-button"
              :title="themeStore.isDarkMode ? '切换到浅色模式' : '切换到深色模式'"
            >
              <svg v-if="themeStore.isDarkMode" class="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
              <svg v-else class="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
              </svg>
            </button>
            <slot name="actions"></slot>
          </div>
        </div>
      </div>
    </nav>

    <header class="app-content-offset hidden lg:sticky lg:top-0 lg:z-40 lg:block">
      <div class="app-topbar-surface sticky top-0 z-40">
        <div class="app-topbar-container py-4">
          <div class="flex items-center justify-between gap-4">
            <div class="flex items-center">
              <button
                v-if="shouldShowBackButton"
                type="button"
                aria-label="返回"
                title="返回"
                @click="handleBack"
                class="mobile-icon-button app-back-button mr-3"
              >
                <svg class="pointer-events-none h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7" />
                </svg>
              </button>
              <h1 class="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-white">{{ title }}</h1>
            </div>

            <div class="flex items-center gap-3">
              <button type="button" class="global-search-trigger" title="全域搜索（Ctrl/⌘+K）" @click="globalSearchRef?.show()">搜索</button>
              <span class="sync-status" :class="{ offline: !syncOnline || syncPending }" :title="syncPending ? '离线操作待同步，联网自动补上' : '数据已同步'">
                <i></i>{{ !syncOnline ? '离线' : syncPending ? `待同步 ${syncPending}` : (lastSyncedAt ? `已同步 ${lastSyncedAt}` : '已同步') }}
              </span>
              <button
                @click="themeStore.toggleTheme()"
                class="mobile-icon-button"
                :title="themeStore.isDarkMode ? '切换到浅色模式' : '切换到深色模式'"
              >
                <svg v-if="themeStore.isDarkMode" class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                </svg>
                <svg v-else class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                </svg>
              </button>
              <slot name="actions"></slot>
            </div>
          </div>
        </div>
      </div>
    </header>

    <main class="app-content-offset app-main">
      <div class="app-main-container">
        <div>
          <slot></slot>
        </div>
      </div>
    </main>

    <nav class="mobile-bottom-nav lg:hidden">
      <div class="mx-auto w-[calc(100%-2rem)]">
        <div class="mobile-bottom-nav-inner">
          <router-link
            v-for="item in mobilePrimaryNavigationItems"
            :key="item.name"
            :to="item.to"
            class="mobile-nav-item"
            :class="{ 'is-active': isActive(item.to) }"
          >
            <component :is="item.icon" class="mb-1 h-6 w-6" />
            <span class="text-xs font-medium">{{ item.label }}</span>
          </router-link>
          <button
            type="button"
            class="mobile-nav-item mobile-workspace-trigger"
            :class="{ 'is-active': isMobileWorkspaceActive || showMobileWorkspace }"
            @click="showMobileWorkspace = true"
          >
            <GridIcon class="mb-1 h-6 w-6" />
            <span class="text-xs font-medium">工作区</span>
          </button>
        </div>
      </div>
    </nav>

    <Transition name="mobile-workspace">
      <div v-if="showMobileWorkspace" class="mobile-workspace-layer lg:hidden" @click.self="closeMobileWorkspace">
        <section class="mobile-workspace-drawer" aria-label="移动端工作区导航">
          <div class="mobile-workspace-handle"></div>
          <header class="mobile-workspace-head">
            <div>
              <p class="mobile-brand-eyebrow">Workspace</p>
              <h2>所有工作区</h2>
              <span>保持手机端完整能力，不再把功能藏在桌面侧栏里。</span>
            </div>
            <button type="button" class="mobile-icon-button" aria-label="关闭工作区" @click="closeMobileWorkspace">
              <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </header>

          <div class="mobile-workspace-groups">
            <div v-for="group in mobileWorkspaceGroups" :key="group.label" class="mobile-workspace-group">
              <p>{{ group.label }}</p>
              <div class="mobile-workspace-grid">
                <router-link
                  v-for="item in group.items"
                  :key="item.name"
                  :to="item.to"
                  class="mobile-workspace-link"
                  :class="{ 'is-active': isMobileWorkspaceItemActive(item) }"
                  @click="closeMobileWorkspace"
                >
                  <component :is="item.icon" class="h-5 w-5" />
                  <span>{{ item.label }}</span>
                  <small>{{ item.description }}</small>
                </router-link>
              </div>
            </div>
          </div>
        </section>
      </div>
    </Transition>
    <GlobalSearch ref="globalSearchRef" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useThemeStore } from '@/stores/theme'
import { useAuthStore } from '@/stores/auth'
import { useSidebarState } from '@/composables/useSidebarState'
import Logo from './Logo.vue'
import { listRecords } from '@/api/workspace.js'
import GlobalSearch from './GlobalSearch.vue'
import { useOfflineQueue } from '@/composables/useOfflineQueue.js'
import { goBack, resolveParentPath } from '@/composables/useBackNavigation.js'

const props = defineProps({
  title: {
    type: String,
    default: 'HabitLearner'
  },
  // null = 自动：除根页（今日）外所有页面都显示返回键；显式 true/false 覆盖自动判断
  showBackButton: {
    type: Boolean,
    default: null
  },
  onBack: {
    type: Function,
    default: null
  }
})

const route = useRoute()
const router = useRouter()
const themeStore = useThemeStore()
const authStore = useAuthStore()
const { isSidebarCollapsed, toggleSidebar } = useSidebarState()
const { pendingCount: syncPending, online: syncOnline, lastSyncedAt } = useOfflineQueue()

const BRAND_NAME = '\u4e60\u77e5'
const DEFAULT_SIDEBAR_WIDTH = 240
const COLLAPSED_SIDEBAR_WIDTH = 64

const layoutVars = computed(() => ({
  '--app-sidebar-width': `${isSidebarCollapsed.value ? COLLAPSED_SIDEBAR_WIDTH : DEFAULT_SIDEBAR_WIDTH}px`
}))

const sidebarToggleLabel = computed(() => (
  isSidebarCollapsed.value ? '\u5c55\u5f00\u4fa7\u8fb9\u680f' : '\u6536\u8d77\u4fa7\u8fb9\u680f'
))

const isAdmin = computed(() => Boolean(authStore.user?.isAdmin || authStore.user?.security?.isAdmin))

const navigationGroups = [
  {
    label: '\u6838\u5fc3',
    items: [
      { name: 'dashboard', label: '\u4eca\u65e5', to: '/dashboard', icon: 'HomeIcon' },
      {
        name: 'records', label: '\u8bb0\u5f55', to: '/records', icon: 'CalendarIcon',
        children: [
          { name: 'records-plan', label: '\u8ba1\u5212', type: 'plan', to: { path: '/records', query: { type: 'plan' } } },
          { name: 'records-note', label: '\u7b14\u8bb0', type: 'note', to: { path: '/records', query: { type: 'note' } } },
          { name: 'records-memo', label: '\u5907\u5fd8', type: 'memo', to: { path: '/records', query: { type: 'memo' } } }
        ]
      },
      { name: 'social', label: '\u793e\u4ea4', to: '/social', icon: 'SocialIcon' },
      { name: 'feedback', label: '\u53cd\u9988', to: '/feedback', icon: 'FeedbackIcon' },
      { name: 'profile', label: '\u6211\u7684', to: '/profile', icon: 'UserIcon' }
    ]
  },
  {
    label: '\u5f00\u59cb',
    items: [
      { name: 'welcome', label: '\u4ea7\u54c1\u4ecb\u7ecd', to: '/welcome', icon: 'GuideIcon' },
      { name: 'onboarding', label: '\u65b0\u624b\u95ee\u8bca', to: '/onboarding', icon: 'SparkIcon' },
      { name: 'weekly-report', label: '\u6210\u957f\u5468\u62a5\u5361', to: '/weekly-report', icon: 'InsightsIcon' }
    ]
  },
  {
    label: '\u5de5\u4f5c\u533a',
    items: [
      { name: 'focus', label: '\u4e13\u6ce8', to: '/focus', icon: 'FocusIcon' },
      { name: 'captures', label: '\u6536\u96c6', to: '/captures', icon: 'InboxIcon' },
      { name: 'review-cards', label: '\u590d\u4e60', to: '/review-cards', icon: 'ReviewIcon' },
      { name: 'review', label: '\u590d\u76d8', to: '/review', icon: 'ReviewIcon' },
      { name: 'insights', label: '\u6d1e\u5bdf', to: '/insights', icon: 'InsightsIcon' },
    ]
  }
]

const navigationItems = navigationGroups.flatMap((group) => group.items)
const mobilePrimaryNavigationItems = navigationItems.filter((item) => ['dashboard', 'records', 'profile'].includes(item.name))
const showMobileWorkspace = ref(false)
const globalSearchRef = ref(null)

const mobileWorkspaceGroups = computed(() => [
  {
    label: '\u5de5\u4f5c\u533a',
    items: navigationGroups.find((group) => group.label === '\u5de5\u4f5c\u533a')?.items.map((item) => ({
      ...item,
      description: {
        focus: '\u756a\u8304\u949f\u4e0e\u6df1\u5ea6\u6267\u884c',
        captures: '\u5feb\u901f\u6536\u96c6\u548c\u8f6c\u5316',
        review: '\u4eca\u65e5\u590d\u76d8\u548c\u6c89\u6dc0',
        insights: '\u8d8b\u52bf\u4e0e\u6d1e\u5bdf'
      }[item.name] || ''
    })) || []
  },
  {
    label: '\u63a7\u5236\u4e2d\u5fc3',
    items: [
      { name: 'welcome', label: '\u4ea7\u54c1\u4ecb\u7ecd', to: '/welcome', icon: 'GuideIcon', description: '\u843d\u5730\u9875\u4e0e\u6838\u5fc3\u5356\u70b9' },
      { name: 'onboarding', label: '\u65b0\u624b\u95ee\u8bca', to: '/onboarding', icon: 'SparkIcon', description: '\u76ee\u6807\u95ee\u8bca\u4e0e 7 \u5929\u8ba1\u5212\u751f\u6210' },
      { name: 'weekly-report', label: '\u6210\u957f\u5468\u62a5\u5361', to: '/weekly-report', icon: 'InsightsIcon', description: '\u672c\u5468\u6210\u957f\u5206\u4eab\u5361' },
      { name: 'social', label: '\u793e\u4ea4', to: '/social', icon: 'SocialIcon', description: '\u597d\u53cb\u4e92\u770b\u3001\u5171\u4fee\u623f\u95f4\u4e0e\u5206\u4eab' },
      { name: 'guide', label: '\u4f7f\u7528\u6559\u7a0b', to: '/guide', icon: 'GuideIcon', description: '\u529f\u80fd\u8bf4\u660e\u548c\u65e5\u5e38\u5de5\u4f5c\u6d41' },
      { name: 'feedback-center', label: '\u53cd\u9988\u5171\u521b', to: '/feedback', icon: 'FeedbackIcon', description: '\u5fae\u4fe1\u7fa4\u3001\u516c\u4f17\u53f7\u548c\u95ee\u9898\u53cd\u9988' },
      ...(isAdmin.value ? [
        { name: 'admin-users', label: '\u7528\u6237\u7ba1\u7406', to: '/admin/users', icon: 'UserIcon', description: '\u589e\u957f\u3001\u6d3b\u8dc3\u548c\u7528\u6237\u753b\u50cf' },
        { name: 'admin-feedback', label: '\u5171\u521b\u7ef4\u62a4', to: '/feedback#admin-maintenance', icon: 'FeedbackIcon', description: '\u66ff\u6362\u7fa4\u4e8c\u7ef4\u7801\u548c\u516c\u4f17\u53f7\u622a\u56fe' }
      ] : []),
      { name: 'ai-providers', label: 'AI \u8bbe\u7f6e', to: '/settings/ai', icon: 'SparkIcon', description: '\u7edf\u4e00\u4f9b\u5e94\u5546\u548c\u6a21\u578b' },
      { name: 'appearance', label: '\u5916\u89c2\u4e3b\u9898', to: '/settings/appearance', icon: 'BrushIcon', description: '\u80cc\u666f\u3001\u914d\u8272\u548c\u5bc6\u5ea6' },
      { name: 'notifications', label: '\u901a\u77e5\u58f0\u97f3', to: { path: '/settings', query: { panel: 'notifications' } }, icon: 'BellIcon', description: '\u63d0\u9192\u3001\u97f3\u6548\u548c\u514d\u6253\u6270' }
    ]
  }
])

const getItemPath = (to) => (typeof to === 'string' ? to : to?.path || '')

const isMobileWorkspaceActive = computed(() => mobileWorkspaceGroups.value
  .flatMap((group) => group.items)
  .some((item) => isMobileWorkspaceItemActive(item)))

const isActive = (path) => {
  path = getItemPath(path)
  if (path === '/dashboard') return route.path === '/dashboard'
  return route.path.startsWith(path)
}

const isMobileWorkspaceItemActive = (item) => {
  if (item.name === 'notifications') {
    return route.path === '/settings' && route.query.panel === 'notifications'
  }
  return isActive(item.to)
}

const closeMobileWorkspace = () => {
  showMobileWorkspace.value = false
}

// 返回键默认全站可见（根页今日除外）：此前一级页（专注/收集/复盘/我的等）根本没有返回键，
// 只能靠浏览器后退；有返回键的页又用 history.length 判断栈，直达时退站外、兜底 push 造成来回打转。
const shouldShowBackButton = computed(() => (
  props.showBackButton !== null
    ? props.showBackButton
    : resolveParentPath(route.path, route.params) !== null
))

const handleBack = () => {
  if (props.onBack) {
    props.onBack()
    return
  }
  goBack(router, route)
}

// 记录三分组计数（计划/笔记/备忘）
const recordCounts = ref({ plan: null, note: null, memo: null })
const isRecordChildActive = (child) => route.path === '/records' && (route.query.type || 'plan') === child.type
const loadRecordCounts = async () => {
  try {
    const response = await listRecords({ limit: 1 })
    if (response.success && response.counts) recordCounts.value = response.counts
  } catch (_error) { /* 计数失败不挡导航 */ }
}

onMounted(() => {
  themeStore.initTheme()
  loadRecordCounts()
})

watch(() => route.fullPath, () => {
  closeMobileWorkspace()
  loadRecordCounts()
})
</script>

<script>
const HomeIcon = {
  template: `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
    </svg>
  `
}


const FocusIcon = {
  template: `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6v6l4 2m5-2a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  `
}

const InboxIcon = {
  template: `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 13v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-4l-2 3h-4l-2-3H4m16 0l-2-8H6l-2 8" />
    </svg>
  `
}

const ReviewIcon = {
  template: `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7h8M8 11h6m-7 9h10a2 2 0 002-2V6a2 2 0 00-2-2H7a2 2 0 00-2 2v12a2 2 0 002 2z" />
    </svg>
  `
}

const InsightsIcon = {
  template: `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 19V5m0 14h16M8 16v-5m4 5V8m4 8v-7" />
    </svg>
  `
}



const GridIcon = {
  template: `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 5.5A1.5 1.5 0 015.5 4h3A1.5 1.5 0 0110 5.5v3A1.5 1.5 0 018.5 10h-3A1.5 1.5 0 014 8.5v-3zm10 0A1.5 1.5 0 0115.5 4h3A1.5 1.5 0 0120 5.5v3a1.5 1.5 0 01-1.5 1.5h-3A1.5 1.5 0 0114 8.5v-3zm-10 10A1.5 1.5 0 015.5 14h3a1.5 1.5 0 011.5 1.5v3A1.5 1.5 0 018.5 20h-3A1.5 1.5 0 014 18.5v-3zm10 0a1.5 1.5 0 011.5-1.5h3a1.5 1.5 0 011.5 1.5v3a1.5 1.5 0 01-1.5 1.5h-3a1.5 1.5 0 01-1.5-1.5v-3z" />
    </svg>
  `
}

const SparkIcon = {
  template: `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zm6 10l.9 2.1L21 16l-2.1.9L18 19l-.9-2.1L15 16l2.1-.9L18 13z" />
    </svg>
  `
}

const BrushIcon = {
  template: `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 20h7m7.5-13.5a2.1 2.1 0 010 3L11 17l-4 1 1-4 7.5-7.5a2.1 2.1 0 013 0z" />
    </svg>
  `
}

const BellIcon = {
  template: `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 17H9m9-2V11a6 6 0 10-12 0v4l-2 2h16l-2-2zm-5 5a2 2 0 01-4 0" />
    </svg>
  `
}

const FeedbackIcon = {
  template: `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 10h8M8 14h5m8-2a9 9 0 11-3.2-6.9L21 4l-1.1 3.2A8.96 8.96 0 0121 12z" />
    </svg>
  `
}
const GuideIcon = {
  template: `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 5.5A2.5 2.5 0 016.5 3H20v16H6.5A2.5 2.5 0 004 21.5v-16zM8 7h8M8 11h6M8 15h7" />
    </svg>
  `
}

const CalendarIcon = {
  template: `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2h-3V3m-8 2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
    </svg>
  `
}

const UserIcon = {
  template: `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
    </svg>
  `
}

const SocialIcon = {
  template: `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 20v-1.5a4 4 0 00-4-4H6.5a4 4 0 00-4 4V20m13.5-13.5a3.5 3.5 0 11-7 0 3.5 3.5 0 017 0zM21.5 20v-1.5a4 4 0 00-3-3.85M15.5 3.15a3.5 3.5 0 010 6.7" />
    </svg>
  `
}

export default {
  components: {
    HomeIcon,
    CalendarIcon,
    FocusIcon,
    InboxIcon,
    ReviewIcon,
    InsightsIcon,
    UserIcon,
    GridIcon,
    SparkIcon,
    BrushIcon,
    BellIcon,
    FeedbackIcon,
    GuideIcon,
    SocialIcon
  }
}
</script>

<style scoped>
.grid-pattern {
  background-image:
    linear-gradient(rgba(9, 9, 11, 0.08) 1px, transparent 1px),
    linear-gradient(90deg, rgba(9, 9, 11, 0.08) 1px, transparent 1px);
  background-size: 20px 20px;
}

.dark .grid-pattern {
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.08) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, 0.08) 1px, transparent 1px);
}

.bg-gradient-radial {
  background: radial-gradient(circle, var(--tw-gradient-stops));
}

.app-sidebar {
  z-index: 30;
  width: var(--app-sidebar-width);
  transition: width var(--motion-card) var(--ease-out);
}
.app-sidebar-surface {
  border-right: 1px solid var(--workbench-border);
  background:
    linear-gradient(145deg, color-mix(in srgb, var(--workbench-glass-highlight) 56%, transparent), transparent 48%),
    color-mix(in srgb, var(--workbench-surface) 92%, transparent);
  box-shadow:
    inset -1px 0 0 color-mix(in srgb, var(--workbench-glass-highlight) 38%, transparent),
    12px 0 44px color-mix(in srgb, var(--workbench-glass-shadow) 42%, transparent);
  backdrop-filter: blur(var(--workbench-backdrop-blur)) saturate(175%);
  -webkit-backdrop-filter: blur(var(--workbench-backdrop-blur)) saturate(175%);
}

.app-topbar-surface {
  border-bottom: 1px solid var(--workbench-border);
  background:
    linear-gradient(135deg, color-mix(in srgb, var(--workbench-glass-highlight) 48%, transparent), transparent 54%),
    color-mix(in srgb, var(--workbench-surface) 88%, transparent);
  box-shadow:
    inset 0 1px 0 var(--workbench-glass-highlight),
    0 12px 32px color-mix(in srgb, var(--workbench-glass-shadow) 48%, transparent);
  backdrop-filter: blur(var(--workbench-backdrop-blur)) saturate(175%);
  -webkit-backdrop-filter: blur(var(--workbench-backdrop-blur)) saturate(175%);
}

.app-content-offset {
  transition: padding-left var(--motion-card) var(--ease-out);
}

.app-main {
  position: relative;
  min-height: calc(100vh - 72px);
}

.app-main-container {
  width: min(calc(100% - clamp(1rem, 2.2vw, 2.5rem)), var(--workbench-content-width));
  margin-inline: auto;
  padding: clamp(0.85rem, 1.15vw, 1.35rem) 0;
}

.app-topbar-container {
  width: min(calc(100% - clamp(1rem, 2.2vw, 2.5rem)), var(--workbench-content-width));
  margin-inline: auto;
  padding-inline: clamp(1.15rem, 1.7vw, 1.9rem);
}

.mobile-brand-nav {
  border-bottom: 1px solid var(--workbench-border);
  background:
    linear-gradient(135deg, color-mix(in srgb, var(--workbench-glass-highlight) 48%, transparent), transparent 52%),
    color-mix(in srgb, var(--workbench-surface) 88%, transparent);
  color: var(--workbench-text);
  box-shadow: 0 12px 30px color-mix(in srgb, var(--workbench-glass-shadow) 48%, transparent);
  backdrop-filter: blur(var(--workbench-backdrop-blur)) saturate(175%);
  -webkit-backdrop-filter: blur(var(--workbench-backdrop-blur)) saturate(175%);
}

.mobile-brand-mark {
  overflow: hidden;
  border-radius: var(--radius-lg);
}

.mobile-brand-eyebrow {
  margin: 0;
  color: var(--workbench-text-muted);
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.18em;
  line-height: 1;
  text-transform: uppercase;
}

.mobile-page-title {
  max-width: 100%;
  overflow: hidden;
  margin-top: 0.22rem;
  color: var(--workbench-text);
  font-size: 1.05rem;
  font-weight: 750;
  letter-spacing: -0.035em;
  line-height: 1.15;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mobile-icon-button {
  display: inline-flex;
  min-width: 2.75rem;
  height: 2.75rem;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--workbench-border);
  border-radius: 999px;;
  background:
    linear-gradient(145deg, color-mix(in srgb, var(--workbench-glass-highlight) 46%, transparent), transparent 54%),
    var(--workbench-surface-muted);
  color: var(--workbench-text);
  box-shadow: inset 0 1px 0 var(--workbench-glass-highlight);
  transition: transform var(--workbench-motion-duration) var(--workbench-ease), background var(--workbench-motion-duration) var(--workbench-ease), border-color var(--workbench-motion-duration) var(--workbench-ease);
}

.mobile-icon-button:active {
  transform: scale(0.96);
}

.mobile-bottom-nav {
  position: fixed;
  right: 0;
  bottom: calc(var(--site-footer-h, 34px) + env(safe-area-inset-bottom, 0px));
  left: 0;
  z-index: 44;
  padding-bottom: max(0.55rem, env(safe-area-inset-bottom, 0px));
  pointer-events: none;
}

.mobile-bottom-nav-inner {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.22rem;
  border: 1px solid var(--workbench-border);
  border-radius: var(--radius-xl);
  background:
    linear-gradient(145deg, color-mix(in srgb, var(--workbench-glass-highlight) 52%, transparent), transparent 52%),
    color-mix(in srgb, var(--workbench-surface) 90%, transparent);
  padding: 0.35rem;
  box-shadow:
    inset 0 1px 0 var(--workbench-glass-highlight),
    0 18px 44px color-mix(in srgb, var(--workbench-glass-shadow) 78%, transparent);
  backdrop-filter: blur(var(--workbench-backdrop-blur)) saturate(180%);
  -webkit-backdrop-filter: blur(var(--workbench-backdrop-blur)) saturate(180%);
  pointer-events: auto;
}

.mobile-nav-item {
  display: flex;
  min-width: 0;
  min-height: 3.3rem;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: var(--radius-lg);
  background: transparent;
  color: var(--workbench-text-muted);
  transition: transform var(--workbench-motion-duration) var(--workbench-ease), background var(--workbench-motion-duration) var(--workbench-ease), color var(--workbench-motion-duration) var(--workbench-ease);
}

.mobile-nav-item.is-active {
  background: var(--workbench-text);
  color: var(--workbench-page);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.18), 0 8px 18px color-mix(in srgb, var(--workbench-glass-shadow) 62%, transparent);
}

.mobile-nav-item:active {
  transform: scale(0.97);
}

.mobile-workspace-layer {
  position: fixed;
  inset: 0;
  z-index: 70;
  display: flex;
  align-items: flex-end;
  padding: 0.75rem;
  background: rgba(24, 24, 27, 0.26);
}

.mobile-workspace-drawer {
  width: min(100%, 44rem);
  max-height: min(82dvh, 46rem);
  margin-inline: auto;
  overflow: hidden;
  border: 1px solid var(--workbench-border);
  border-radius: 1.9rem 1.9rem 1.35rem 1.35rem;
  background:
    radial-gradient(circle at 92% 0%, rgb(var(--workbench-accent-rgb) / 0.12), transparent 30%),
    linear-gradient(145deg, color-mix(in srgb, var(--workbench-glass-highlight) 52%, transparent), transparent 52%),
    var(--workbench-surface);
  box-shadow:
    inset 0 1px 0 var(--workbench-glass-highlight),
    0 28px 78px color-mix(in srgb, var(--workbench-glass-shadow) 86%, transparent);
  backdrop-filter: blur(var(--workbench-backdrop-blur)) saturate(180%);
  -webkit-backdrop-filter: blur(var(--workbench-backdrop-blur)) saturate(180%);
}

.mobile-workspace-handle {
  width: 2.8rem;
  height: 0.24rem;
  margin: 0.7rem auto 0;
  border-radius: 999px;;
  background: rgb(161 161 170 / 0.72);
}

.mobile-workspace-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  padding: 1rem 1.05rem 0.75rem;
}

.mobile-workspace-head h2 {
  margin-top: 0.3rem;
  color: var(--workbench-text);
  font-size: 1.35rem;
  font-weight: 760;
  letter-spacing: -0.045em;
}

.mobile-workspace-head span {
  display: block;
  max-width: 26rem;
  margin-top: 0.35rem;
  color: var(--workbench-text-muted);
  font-size: 0.78rem;
  line-height: 1.6;
}

.mobile-workspace-groups {
  display: grid;
  max-height: calc(min(82dvh, 46rem) - 7.6rem);
  gap: 1rem;
  overflow-y: auto;
  padding: 0 1rem calc(1rem + env(safe-area-inset-bottom, 0px));
}

.mobile-workspace-group > p {
  margin: 0 0 0.55rem;
  color: var(--workbench-text-muted);
  font-size: 0.7rem;
  font-weight: 800;
  letter-spacing: 0.18em;
  text-transform: uppercase;
}

.mobile-workspace-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.65rem;
}

.mobile-workspace-link {
  display: grid;
  min-height: 6rem;
  align-content: start;
  gap: 0.45rem;
  border: 1px solid var(--workbench-border);
  border-radius: calc(var(--workbench-radius) * 0.82);
  background:
    linear-gradient(145deg, color-mix(in srgb, var(--workbench-glass-highlight) 42%, transparent), transparent 54%),
    var(--workbench-surface-muted);
  color: var(--workbench-text);
  padding: 0.9rem;
  box-shadow: inset 0 1px 0 var(--workbench-glass-highlight);
  transition: transform var(--workbench-motion-duration) var(--workbench-ease), border-color var(--workbench-motion-duration) var(--workbench-ease), background var(--workbench-motion-duration) var(--workbench-ease), box-shadow var(--workbench-motion-duration) var(--workbench-ease);
}

.mobile-workspace-link.is-active,
.mobile-workspace-link:hover {
  border-color: rgb(var(--workbench-accent-rgb) / 0.32);
  background: var(--workbench-surface-muted);
  transform: translateY(-1px);
}

.mobile-workspace-link span {
  font-size: 0.86rem;
  font-weight: 760;
  letter-spacing: -0.02em;
}

.mobile-workspace-link small {
  color: var(--workbench-text-muted);
  font-size: 0.7rem;
  line-height: 1.45;
}

.mobile-workspace-enter-active {
  transition: opacity var(--motion-panel) var(--ease-out);
}
.mobile-workspace-leave-active {
  transition: opacity var(--motion-exit) var(--ease-in);
}

.mobile-workspace-enter-active .mobile-workspace-drawer {
  transition: transform var(--motion-panel) var(--ease-out), opacity var(--motion-panel) var(--ease-out);
}
.mobile-workspace-leave-active .mobile-workspace-drawer {
  transition: transform var(--motion-exit) var(--ease-in), opacity var(--motion-exit) var(--ease-in);
}

.mobile-workspace-enter-from,
.mobile-workspace-leave-to {
  opacity: 0;
}

.mobile-workspace-enter-from .mobile-workspace-drawer,
.mobile-workspace-leave-to .mobile-workspace-drawer {
  opacity: 0;
  transform: translateY(1.25rem) scale(0.985);
}

.sidebar-brand-row {
  min-height: 92px;
  transition: padding var(--motion-base) ease, justify-content var(--motion-base) ease;
}

.sidebar-brand-copy,
.sidebar-nav-label {
  overflow: hidden;
  white-space: nowrap;
  transition: max-width var(--motion-base) ease, opacity var(--motion-fast) ease, transform var(--motion-base) ease;
}

.sidebar-brand-copy {
  max-width: 140px;
}

.sidebar-nav-label {
  max-width: 120px;
}

.sidebar-nav-group {
  margin-bottom: 1.15rem;
}

.sidebar-nav-group:last-child {
  margin-bottom: 0;
}

.sidebar-nav-group-label {
  margin: 0 0 0.45rem;
  padding: 0 1rem;
  color: rgb(113, 113, 122);
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.24em;
  transition: max-height var(--motion-fast) ease, opacity var(--motion-fast) ease, transform var(--motion-fast) ease;
}

.sidebar-logo,
.sidebar-nav-link,
.sidebar-collapse-button,
.sidebar-collapse-button svg {
  transition: all var(--workbench-motion-duration) var(--workbench-ease);
}

.sidebar-logo :deep(img),
.sidebar-logo :deep(svg) {
  width: 100% !important;
  height: 100% !important;
  max-width: 100% !important;
  max-height: 100% !important;
  border-radius: var(--radius-lg);
}

.sidebar-nav-child {
  margin-left: 2.25rem;
  font-size: 0.82rem;
}
.sidebar-nav-count {
  margin-left: auto;
  font-size: 0.72rem;
  opacity: 0.7;
}
.is-sidebar-collapsed .sidebar-nav-child { display: none; }
.sidebar-nav-link {
  position: relative;
  overflow: hidden;
  border: 1px solid transparent;
  border-radius: 999px;;
  color: var(--workbench-text-muted);
  transition: transform var(--workbench-motion-duration) var(--workbench-ease), color var(--workbench-motion-duration) var(--workbench-ease), background var(--workbench-motion-duration) var(--workbench-ease), border-color var(--workbench-motion-duration) var(--workbench-ease);
}

.sidebar-nav-link:hover {
  border-color: var(--workbench-border);
  background: var(--workbench-surface-muted);
  color: var(--workbench-text);
  transform: translateX(2px);
}

.sidebar-nav-link.is-active {
  border-color: color-mix(in srgb, var(--workbench-border) 70%, rgb(var(--workbench-accent-rgb) / 0.28));
  background: var(--workbench-surface-muted);
  color: var(--workbench-text);
  box-shadow: inset 0 1px 0 var(--workbench-glass-highlight);
}

.sidebar-nav-link::before {
  content: '';
  position: absolute;
  inset: 8px auto 8px 6px;
  width: 3px;
  border-radius: 999px;;
  background: rgb(var(--workbench-accent-rgb));
  opacity: 0;
  transform: translateX(-6px);
  transition: opacity var(--workbench-motion-duration) var(--workbench-ease), transform var(--workbench-motion-duration) var(--workbench-ease);
}

.sidebar-nav-link.is-active::before,
.sidebar-nav-link[aria-current='page']::before {
  opacity: 1;
  transform: translateX(0);
}

.sidebar-collapse-button {
  margin-left: auto;
  display: inline-flex;
  height: 36px;
  width: 36px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--workbench-border);
  border-radius: 999px;;
  background: var(--workbench-surface-muted);
  color: var(--workbench-text-muted);
  box-shadow: inset 0 1px 0 var(--workbench-glass-highlight);
  transition: background var(--motion-base) ease, color var(--motion-base) ease, transform var(--motion-base) ease, border-color var(--motion-base) ease;
}

.sidebar-collapse-button:hover,
.sidebar-collapse-button:focus-visible {
  border-color: rgb(var(--workbench-accent-rgb) / 0.28);
  background: var(--workbench-surface);
  color: var(--workbench-text);
  outline: none;
}

.is-sidebar-collapsed .sidebar-brand-row {
  justify-content: center;
  gap: 0;
  padding-left: 14px;
  padding-right: 14px;
}

.is-sidebar-collapsed .sidebar-logo {
  height: 48px;
  width: 48px;
  border-radius: var(--radius-lg);
}

.is-sidebar-collapsed .sidebar-brand-copy,
.is-sidebar-collapsed .sidebar-nav-label {
  max-width: 0;
  opacity: 0;
  transform: translateX(-6px);
}

.is-sidebar-collapsed .sidebar-nav-group {
  margin-bottom: 0.6rem;
}

.is-sidebar-collapsed .sidebar-nav-group-label {
  max-height: 0;
  margin-bottom: 0;
  opacity: 0;
  transform: translateX(-6px);
}

.is-sidebar-collapsed .sidebar-collapse-button {
  position: absolute;
  right: -16px;
  top: 70px;
  border: 1px solid rgba(228, 228, 231, 0.9);
  background: rgba(255, 255, 255, 0.92);
  box-shadow: var(--shadow-3);
}

.is-sidebar-collapsed .sidebar-nav {
  padding-left: 14px;
  padding-right: 14px;
}

.is-sidebar-collapsed .sidebar-nav-link {
  justify-content: center;
  padding-left: 0.75rem;
  padding-right: 0.75rem;
}

.is-sidebar-collapsed .sidebar-nav-link svg {
  margin-right: 0;
}

.dark .sidebar-collapse-button {
  color: rgb(212 212 216);
}

.dark .sidebar-collapse-button:hover,
.dark .sidebar-collapse-button:focus-visible {
  background: rgba(255, 255, 255, 0.1);
  color: white;
}

.dark .is-sidebar-collapsed .sidebar-collapse-button {
  border-color: rgba(63, 63, 70, 0.9);
  background: rgba(9, 9, 11, 0.92);
  box-shadow: var(--shadow-3);
}

@media (min-width: 1024px) {
  .app-content-offset {
    padding-left: var(--app-sidebar-width);
  }

  .app-main-container {
    padding: clamp(1.15rem, 1.7vw, 1.9rem);
  }
}

@media (max-width: 1023px) {
  .app-main-container {
    width: min(calc(100% - 2rem), var(--workbench-content-width));
    padding-top: 0.8rem;
    padding-bottom: calc(6.25rem + var(--site-footer-h, 34px) + env(safe-area-inset-bottom, 0px));
  }
}

@media (max-width: 380px) {
  .mobile-bottom-nav-inner {
    border-radius: var(--radius-lg);
    padding: 0.28rem;
  }

  .mobile-nav-item {
    min-height: 3rem;
  }

  .mobile-nav-item svg {
    height: 1.25rem;
    width: 1.25rem;
  }

  .mobile-nav-item span {
    font-size: 0.66rem;
  }

  .mobile-workspace-link {
    min-height: 5rem;
    padding: 0.75rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .mobile-nav-item,
  .mobile-icon-button,
  .mobile-workspace-link,
  .mobile-workspace-enter-active,
  .mobile-workspace-leave-active,
  .mobile-workspace-enter-active .mobile-workspace-drawer,
  .mobile-workspace-leave-active .mobile-workspace-drawer {
    transition: none;
  }
}

.app-back-button {
  position: relative;
  z-index: 2;
  flex: none;
  min-width: 2.75rem;
  min-height: 2.75rem;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
.app-back-button:focus-visible {
  outline: 2px solid rgb(var(--workbench-accent-rgb) / 0.55);
  outline-offset: 2px;
}
.global-search-trigger{padding:6px 12px;border-radius:999px;border:1px solid rgba(113,113,122,.35);background:transparent;color:inherit;font-size:13px;cursor:pointer}
.sync-status{display:inline-flex;align-items:center;gap:6px;font-size:12px;opacity:.75}
.sync-status i{width:8px;height:8px;border-radius:50%;background:#22c55e;display:inline-block}
.sync-status.offline i{background:#f59e0b}
</style>

