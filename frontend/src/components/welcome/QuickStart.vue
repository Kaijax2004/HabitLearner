<template>
  <div class="quick-start">
    <ol class="qs-steps">
      <li v-for="(step, i) in steps" :key="step.title">
        <span class="qs-num">{{ i + 1 }}</span>
        <h3>{{ step.title }}</h3>
        <p>{{ step.body }}</p>
      </li>
    </ol>

    <button
      type="button"
      class="qs-toggle"
      :aria-expanded="open"
      aria-controls="qs-journey"
      @click="open = !open"
    >
      {{ open ? '收起完整新手路线' : '看完整新手路线（8 步）' }}
      <span class="qs-chevron" :class="{ open }" aria-hidden="true">↓</span>
    </button>

    <div id="qs-journey" class="qs-collapse" :class="{ open }">
      <div class="qs-collapse-inner">
        <ol class="qs-journey">
          <li v-for="(j, i) in journey" :key="j.title">
            <span class="qs-journey-num">{{ i + 1 }}</span>
            <div>
              <h4>{{ j.title }} <small>{{ j.time }}</small></h4>
              <p>{{ j.body }}</p>
              <p class="qs-skip">跳过会怎样：{{ j.skip }}</p>
            </div>
          </li>
        </ol>
      </div>
    </div>

    <div class="qs-cta">
      <RouterLink class="qs-btn qs-btn-dark" :to="primaryCtaTo">
        {{ isAuthenticated ? '进入工作台走第一步' : '免费开始第一步' }}
      </RouterLink>
      <a class="qs-btn qs-btn-ghost" href="#faq">先看常见问题</a>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'

defineProps({
  journey: { type: Array, required: true },
  isAuthenticated: { type: Boolean, default: false },
  primaryCtaTo: { type: [String, Object], required: true }
})

const steps = [
  { title: '说一句目标', body: '约 1 分钟问诊：目标、最容易失控的场景、每天能挤出的时间。可以跳过，之后再补。' },
  { title: '预览 7 天计划', body: '习惯、时间块、复习卡先预览，不满意就改，确认了才落库，不会擅自改你的账号。' },
  { title: '今天就能开始', body: '专注、救援、复习、复盘都在同一张工作台上，今天的第一块已经排好。' }
]
const open = ref(false)
</script>

<style scoped>
.qs-steps {
  list-style: none; margin: 40px 0 0; padding: 0;
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0;
}
.qs-steps li {
  padding: 28px 28px 28px 0;
  border-top: 1px solid var(--w-line, rgba(24,24,27,.12));
}
.qs-steps li + li { padding-left: 28px; border-left: 1px solid var(--w-line, rgba(24,24,27,.12)); }
.qs-num {
  display: block;
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
  font-size: 44px; line-height: 1; color: var(--w-accent, var(--accent-strong));
}
.qs-steps h3 {
  margin: 16px 0 10px; font-size: 21px; letter-spacing: -.01em;
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
}
.qs-steps p { margin: 0; color: var(--w-muted, var(--ink-soft)); line-height: 1.85; font-size: 15px; }
.qs-toggle {
  display: inline-flex; align-items: center; gap: 8px;
  min-height: 44px; margin-top: 26px; padding: 10px 4px;
  border: 0; background: transparent; cursor: pointer; font: inherit;
  font-size: 14px; font-weight: 700; color: var(--w-ink, var(--ink));
  text-decoration: underline; text-underline-offset: 5px;
  text-decoration-color: color-mix(in srgb, var(--w-accent, var(--accent-strong)) 50%, transparent);
}
.qs-toggle:focus-visible { outline: 2px solid var(--w-focus, var(--accent-strong)); outline-offset: 2px; }
.qs-chevron { display: inline-block; transition: transform var(--motion-base) var(--ease-out); }
.qs-chevron.open { transform: rotate(180deg); }
.qs-collapse {
  display: grid; grid-template-rows: 0fr;
  transition: grid-template-rows var(--motion-base) var(--ease-out);
}
.qs-collapse.open { grid-template-rows: 1fr; }
.qs-collapse-inner { overflow: hidden; min-height: 0; }
.qs-journey {
  list-style: none; margin: 18px 0 6px; padding: 0;
  display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px;
}
.qs-journey li {
  display: flex; gap: 14px;
  border: 1px solid var(--w-line, rgba(24,24,27,.12)); border-radius: var(--radius-lg);
  background: var(--w-card, rgba(255,255,255,.9)); padding: 20px;
}
.qs-journey-num {
  flex: none; display: grid; place-items: center;
  width: 32px; height: 32px; border-radius: 999px;
  background: var(--w-dark, var(--ink)); color: var(--w-on-dark, var(--paper));
  font-weight: 800; font-size: 14px;
}
.qs-journey h4 { margin: 4px 0 8px; font-size: 16px; }
.qs-journey h4 small { color: var(--w-muted, var(--ink-soft)); font-size: 12px; font-weight: 600; margin-left: 6px; }
.qs-journey p { margin: 0; color: var(--w-muted, var(--ink-soft)); line-height: 1.8; font-size: 14px; }
.qs-journey .qs-skip {
  margin-top: 10px; font-size: 13px;
  border-top: 1px dashed var(--w-line, rgba(24,24,27,.12)); padding-top: 10px;
}
.qs-cta { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; margin-top: 30px; }
.qs-btn {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 48px; padding: 11px 24px; border-radius: 999px;
  border: 1px solid var(--w-line, rgba(24,24,27,.12));
  font-weight: 700; font-size: 15px; text-decoration: none; cursor: pointer;
  transition: opacity var(--motion-fast) ease, border-color var(--motion-fast) ease;
}
.qs-btn:hover { opacity: .92; }
.qs-btn:active { transform: scale(.98); }
.qs-btn:focus-visible { outline: 2px solid var(--w-focus, var(--accent-strong)); outline-offset: 2px; }
.qs-btn-dark { background: var(--w-dark, var(--ink)); color: var(--w-on-dark, var(--paper)); border-color: transparent; }
.qs-btn-ghost { background: transparent; color: var(--w-ink, var(--ink)); }

@media (max-width: 860px) {
  .qs-steps { grid-template-columns: 1fr; }
  .qs-steps li { padding: 24px 0; }
  .qs-steps li + li { padding-left: 0; border-left: 0; }
  .qs-journey { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  .qs-collapse, .qs-chevron { transition: none; }
}
</style>
