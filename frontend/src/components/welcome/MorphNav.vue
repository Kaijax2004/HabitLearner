<template>
  <header class="morph-nav" :class="{ scrolled }">
    <div class="mn-inner">
      <RouterLink class="mn-brand" to="/welcome" aria-label="习知首页">
        <span class="mn-brand-mark"><Logo size="default" /></span>
        <span class="mn-brand-text"><strong>习知</strong><small>HabitLearner</small></span>
      </RouterLink>
      <nav class="mn-links" aria-label="页面导航">
        <a href="#journey">新手路线</a>
        <a href="#day">一天怎么过</a>
        <a href="#compare">和待办有什么不同</a>
        <a href="#faq">常见问题</a>
      </nav>
      <div class="mn-actions">
        <RouterLink v-if="!isAuthenticated" class="mn-btn mn-btn-ghost" to="/auth">登录</RouterLink>
        <RouterLink class="mn-btn mn-btn-dark" :to="primaryCtaTo">{{ isAuthenticated ? '进入工作台' : '免费开始' }}</RouterLink>
      </div>
    </div>
  </header>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import Logo from '@/components/Logo.vue'

defineProps({
  isAuthenticated: { type: Boolean, default: false },
  primaryCtaTo: { type: [String, Object], default: '/auth' }
})

const scrolled = ref(false)
let ticking = false
function onScroll() {
  if (ticking) return
  ticking = true
  requestAnimationFrame(() => {
    scrolled.value = window.scrollY > 80
    ticking = false
  })
}
onMounted(() => {
  onScroll()
  window.addEventListener('scroll', onScroll, { passive: true })
})
onBeforeUnmount(() => window.removeEventListener('scroll', onScroll))
</script>

<style scoped>
.morph-nav {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 50;
  padding: 0 clamp(12px, 3vw, 32px);
  transition: padding var(--motion-slow) var(--ease-out);
}
.mn-inner {
  max-width: 1280px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  gap: 24px;
  padding: 14px clamp(8px, 2vw, 24px);
  border: 1px solid transparent;
  border-bottom-color: var(--w-line);
  border-radius: 0;
  background: transparent;
  transition: max-width var(--motion-slow) var(--ease-out), margin var(--motion-slow) var(--ease-out),
    padding var(--motion-slow) var(--ease-out), border-radius var(--motion-slow) var(--ease-out),
    background-color var(--motion-slow) var(--ease-out), border-color var(--motion-slow) var(--ease-out),
    box-shadow var(--motion-slow) var(--ease-out);
}
.morph-nav.scrolled .mn-inner {
  max-width: 1060px;
  margin-top: 12px;
  padding-top: 8px;
  padding-bottom: 8px;
  border-color: var(--w-line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--w-bg) 88%, transparent);
  backdrop-filter: blur(12px) saturate(1.25);
  -webkit-backdrop-filter: blur(12px) saturate(1.25);
  box-shadow: var(--shadow-3);
}
.mn-brand { display: flex; align-items: center; gap: 10px; color: inherit; text-decoration: none; flex: none; }
.mn-brand-mark {
  display: grid; place-items: center; width: 40px; height: 40px;
  border-radius: var(--radius-md); background: var(--ink); color: var(--white); overflow: hidden;
}
.mn-brand-text { display: grid; line-height: 1.1; }
.mn-brand-text small { font-size: 11px; letter-spacing: .16em; text-transform: uppercase; color: var(--w-muted); }
.mn-links { display: flex; gap: 22px; margin-left: auto; }
.mn-links a {
  color: var(--w-muted); text-decoration: none; font-size: 14px;
  display: inline-flex; align-items: center; min-height: 44px; padding: 0 4px;
  transition: color var(--motion-fast) ease;
}
.mn-links a:hover { color: var(--w-ink); }
.mn-actions { display: flex; gap: 10px; align-items: center; flex: none; }
.mn-btn {
  display: inline-flex; align-items: center; justify-content: center; min-height: 44px;
  padding: 10px 20px; border-radius: 999px; border: 1px solid var(--w-line);
  font-weight: 700; font-size: 15px; text-decoration: none; cursor: pointer; white-space: nowrap;
  transition: background-color var(--motion-fast) ease, border-color var(--motion-fast) ease, opacity var(--motion-fast) ease, transform var(--motion-fast) ease;
}
.mn-btn:hover { opacity: .92; }
.mn-btn:active { transform: scale(.98); }
.mn-btn-ghost { background: transparent; color: var(--w-ink); }
.mn-btn-ghost:hover { border-color: var(--w-muted); opacity: 1; }
.mn-btn-dark { background: var(--w-dark); color: var(--w-on-dark); border-color: transparent; }
.mn-links a:focus-visible, .mn-btn:focus-visible, .mn-brand:focus-visible {
  outline: 2px solid var(--w-focus); outline-offset: 2px;
}
@media (max-width: 900px) {
  .mn-links { display: none; }
  .mn-actions { margin-left: auto; }
  .mn-btn { padding: 10px 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .morph-nav, .mn-inner, .mn-btn, .mn-links a { transition: none; }
}
</style>
