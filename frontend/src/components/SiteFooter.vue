<template>
  <!-- 全站常驻底部栏：官网 / 登录 / 工作区所有页面可见（App.vue 挂载）。
       内容区靠 --site-footer-h 预留底部安全距，不遮挡正文与移动端底栏。 -->
  <footer class="site-footer" aria-label="版权与备案">
    <span class="site-footer-copy">© {{ year }} 习知 HabitLearner · 保留所有权利</span>
    <span class="site-footer-sep" aria-hidden="true">·</span>
    <a
      class="site-footer-beian"
      href="https://beian.miit.gov.cn/"
      target="_blank"
      rel="noopener"
    >京ICP备2025144366号-1</a>
  </footer>
</template>

<script setup>
const year = new Date().getFullYear()
</script>

<style scoped>
.site-footer {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  height: calc(var(--site-footer-h, 34px) + env(safe-area-inset-bottom, 0px));
  padding: 0 1rem env(safe-area-inset-bottom, 0px);
  border-top: 1px solid rgba(24, 24, 27, 0.1);
  background: color-mix(in srgb, var(--paper-warm, #f4f4f5) 86%, transparent);
  backdrop-filter: blur(12px) saturate(1.2);
  -webkit-backdrop-filter: blur(12px) saturate(1.2);
  color: rgba(24, 24, 27, 0.62);
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
}
.site-footer-beian {
  color: inherit;
  text-decoration: none;
}
.site-footer-beian:hover {
  color: rgba(24, 24, 27, 0.92);
  text-decoration: underline;
  text-underline-offset: 3px;
}
:global(html.dark .site-footer) {
  border-top-color: rgba(255, 255, 255, 0.12);
  background: color-mix(in srgb, #0c0c0e 86%, transparent);
  color: rgba(250, 250, 250, 0.6);
}
:global(html.dark .site-footer-beian:hover) {
  color: rgba(250, 250, 250, 0.95);
}
@media (max-width: 480px) {
  .site-footer { font-size: 11px; gap: 0.35rem; }
  .site-footer-copy { overflow: hidden; text-overflow: ellipsis; }
}
</style>
