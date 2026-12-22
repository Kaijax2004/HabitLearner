<!-- 404 页面： -->
<template>
<div class="not-found">
<p class="nf-code">404</p>
<h1>这一页也崩了，但能捞回来。</h1>
<p class="nf-lead"><!-- -->你找的页面不存在或已被移动。回到工作台，或者先看看习知能做什么。</p>
<div class="nf-actions">
<RouterLink class="nf-btn nf-btn-dark":to="isAuthenticated? '/dashboard': '/welcome'">
{{ isAuthenticated? '回今日工作台': '回首页看看'}}
</RouterLink>
<RouterLink v-if="!isAuthenticated" class="nf-btn" to="/auth">登录</RouterLink>
<RouterLink v-else class="nf-btn" to="/weekly-report">成长周报卡</RouterLink>
</div>
<p class="nf-path">你访问的是：<code>{{ route.fullPath}}</code></p>
</div>
</template>

<script setup>
import { computed} from 'vue'
import { useRoute} from 'vue-router'
import { useAuthStore} from '@/stores/auth'

const route = useRoute()
const authStore = useAuthStore()
const isAuthenticated = computed(() => authStore.isAuthenticated)
</script>

<style scoped>
.not-found {
--nf-bg: var(--paper-warm); --nf-ink: var(--ink); --nf-muted: var(--ink-soft); --nf-line: rgba(24,24,27,.16);
--nf-dark: var(--ink); --nf-on-dark: var(--paper);
min-height: 100vh; display: grid; place-content: center; justify-items: center; text-align: center;
gap: 6px; padding: 48px 24px; background: var(--nf-bg); color: var(--nf-ink);
font-family: "Avenir Next", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}
:global(.dark).not-found {
--nf-bg: #0c0c0e; --nf-ink: var(--paper-white); --nf-muted: #a1a1aa; --nf-line: rgba(255,255,255,.2);
--nf-dark: var(--paper-white); --nf-on-dark: var(--ink);
}
.nf-code { font-family: "JetBrains Mono", Consolas, monospace; font-size: 15px; letter-spacing:.4em;
color: var(--nf-muted); margin: 0;}
.not-found h1 { font-size: clamp(30px, 5.4vw, 50px); margin: 14px 0 12px; letter-spacing: -.02em;
font-family: "Iowan Old Style", "Noto Serif SC", "Songti SC", serif;}
.nf-lead { color: var(--nf-muted); line-height: 1.85; max-width: 32em; margin: 0 0 28px;}
.nf-actions { display: flex; gap: 12px; flex-wrap: wrap; justify-content: center;}
.nf-btn { display: inline-flex; align-items: center; min-height: 48px; padding: 12px 26px; border-radius: 999px;
border: 1px solid var(--nf-line); color: var(--nf-ink); font-weight: 700; text-decoration: none;}
.nf-btn-dark { background: var(--nf-dark); color: var(--nf-on-dark); border-color: transparent;}
.nf-path { margin-top: 30px; font-size: 13px; color: var(--nf-muted); word-break: break-all;}
.nf-path code { font-family: "JetBrains Mono", Consolas, monospace;}
</style>
