<!--
  下一步卡：消费后端 nextAction { type, title, description, path }（loopHelpers.nextAction）。
  字段缺失/标题为空时不渲染（不假装有下一步）；path 只接受站内已知路由，
  指向当前页时按钮改为回顶部（事情就在本页做），不做无反应跳转。
  用法：<NextActionCard :action="data?.nextAction" />
-->
<template>
  <div v-if="visible" class="next-action" role="status">
    <div class="next-action-copy">
      <p class="next-action-eyebrow">下一步</p>
      <p class="next-action-title">{{ action.title }}</p>
      <p v-if="action.description" class="next-action-desc">{{ action.description }}</p>
    </div>
    <RouterLink v-if="targetPath && !isCurrentPage" class="next-action-btn" :to="targetPath">
      {{ buttonLabel }}
    </RouterLink>
    <button v-else-if="targetPath" type="button" class="next-action-btn" @click="scrollTop">
      就在本页做 ↑
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'

const props = defineProps({
  action: { type: Object, default: null },
  // 按钮文案缺省用标题本身；传了则覆盖
  buttonLabel: { type: String, default: '' }
})

const route = useRoute()
// 后端 path 白名单：只认站内已知路由前缀，防脏数据把用户带去不存在的页面
const KNOWN_PREFIXES = [
  '/dashboard', '/focus', '/captures', '/review', '/plan', '/weekly-report',
  '/onboarding', '/habit/create', '/habit/', '/insights', '/profile', '/welcome', '/guide'
]

const visible = computed(() => !!String(props.action?.title || '').trim())
const targetPath = computed(() => {
  const path = String(props.action?.path || '').trim()
  if (!path.startsWith('/')) return ''
  return KNOWN_PREFIXES.some((p) => path === p || path.startsWith(p)) ? path : ''
})
const isCurrentPage = computed(() => !!targetPath.value && route.path === targetPath.value)
const buttonLabel = computed(() => props.buttonLabel || '去做这一步 →')
const scrollTop = () => window.scrollTo({ top: 0, behavior: 'smooth' })
</script>

<style scoped>
.next-action { display: flex; align-items: center; justify-content: space-between; gap: 14px;
  flex-wrap: wrap; border: 1px solid rgb(var(--workbench-accent-rgb, 122 95 61) / .35);
  background: rgb(var(--workbench-accent-rgb, 122 95 61) / .08);
  border-radius: var(--radius-lg); padding: 14px 16px; color: var(--workbench-text, inherit); }
.next-action-copy { min-width: 0; display: grid; gap: 2px; }
.next-action-eyebrow { margin: 0; font-size: 11px; font-weight: 700; letter-spacing: .14em;
  text-transform: uppercase; color: var(--workbench-text-muted, #5c5952); }
.next-action-title { margin: 0; font-size: 15px; font-weight: 700; line-height: 1.5; }
.next-action-desc { margin: 0; font-size: 13px; line-height: 1.65; color: var(--workbench-text-muted, #5c5952); }
.next-action-btn { flex: none; display: inline-flex; align-items: center; min-height: 44px;
  padding: 10px 18px; border-radius: 999px; border: none; cursor: pointer;
  background: var(--workbench-text, var(--ink)); color: var(--workbench-page, var(--paper));
  font-weight: 700; font-size: 14px; text-decoration: none; }
.next-action-btn:hover { opacity: .92; }
</style>
