<template>
  <section class="first-step-guide" aria-label="新用户第一步任务">
    <div class="first-step-visual" aria-hidden="true">
      <span class="orbit orbit-one"></span>
      <span class="orbit orbit-two"></span>
      <strong>01</strong>
    </div>

    <div class="first-step-copy">
      <p class="first-step-kicker">First Mission</p>
      <h2>第一次打开习知，先完成一个最小闭环。</h2>
      <p>
        不需要一次把所有功能都学完。按下面 7 步走完一个最小闭环：建计划/习惯 → 专注 → 救援 → 复习 → 复盘 → 周报。今天只做第 1 步就够了。
      </p>
      <div class="first-step-progress" role="status" :aria-label="`新手闭环已完成 ${doneCount} / ${journey.length} 步`">
        <div class="first-step-progress-bar"><span :style="{ width: `${(doneCount / journey.length) * 100}%` }" /></div>
        <small>{{ doneCount === 0 ? '还没开始，很正常——从第 1 步点起' : `已完成 ${doneCount} / ${journey.length} 步，下一步：${nextStep?.title || '全部完成'}` }}</small>
      </div>
      <div class="first-step-stats">
        <span>计划 {{ normalizedStats.plans }}{{ normalizedStats.plans === 0 ? '（还没建）' : '' }}</span>
        <span>今日重点 {{ normalizedStats.priorities }}{{ normalizedStats.priorities === 0 ? '（待选）' : '' }}</span>
        <span>收集 {{ normalizedStats.captures }}{{ normalizedStats.captures === 0 ? '（空着也行）' : '' }}</span>
      </div>
    </div>

    <div class="first-step-actions">
      <button v-for="action in actions" :key="action.key" type="button" :class="['first-step-action', action.tone]" @click="$emit('select', action.key)">
        <span>{{ action.badge }}</span>
        <strong>{{ action.title }}</strong>
        <small>{{ action.description }}</small>
      </button>
    </div>

    <ol class="first-step-journey" aria-label="新手闭环 7 步">
      <li v-for="(j, i) in journey" :key="j.key" :class="{ done: j.done, next: nextStep?.key === j.key }">
        <span class="first-step-journey-num" aria-hidden="true">{{ j.done ? '✓' : i + 1 }}</span>
        <div>
          <strong>{{ j.title }}<em v-if="nextStep?.key === j.key">下一步</em><em v-else-if="j.done" class="is-done">已完成</em></strong>
          <small>{{ j.body }}</small>
        </div>
        <RouterLink v-if="j.to" class="first-step-journey-link" :to="j.to">{{ j.cta }} →</RouterLink>
        <span v-else class="first-step-journey-hint">{{ j.cta }}</span>
      </li>
    </ol>

    <p class="first-step-return">
      收起后想回来：去<RouterLink to="/guide">使用指南</RouterLink>看路线，或<RouterLink to="/onboarding">重做新手问诊</RouterLink>生成 7 天计划；救援和复习卡就在本页往下滚动的面板里。
    </p>

    <button type="button" class="first-step-dismiss" @click="$emit('dismiss')">先收起，之后再说</button>
  </section>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  stats: {
    type: Object,
    default: () => ({})
  }
})

defineEmits(['select', 'dismiss'])

const normalizedStats = computed(() => ({
  plans: Number(props.stats?.plans || 0),
  priorities: Number(props.stats?.priorities || 0),
  captures: Number(props.stats?.captures || 0)
}))

// 闭环 7 步：done 只根据已有 stats 推断（Dashboard 现传 plans/priorities/captures；
 // 若之后传入 habits/focusMinutes/reviews/weeklyViewed 会自动点亮对应步），不发新请求。
const journey = computed(() => {
  const s = props.stats || {}
  const plans = normalizedStats.value.plans
  const captures = normalizedStats.value.captures
  return [
    { key: 'plan', title: '建第一个计划 / 习惯', body: '做问诊一键生成 7 天，或手动建计划、建习惯，二选一即可。', cta: '做问诊生成', to: '/onboarding', done: plans > 0 || Number(s.habits || 0) > 0 },
    { key: 'habit', title: '给今天选重点', body: '在上方晨间区选今日三件事，或先把一个想法扔进收集箱。', cta: '建第一个习惯', to: '/habit/create', done: normalizedStats.value.priorities > 0 || captures > 0 },
    { key: 'focus', title: '开始第一次专注', body: '点开今天的时间块进番茄专注，做完自动回写计划。', cta: '去专注', to: '/focus', done: Number(s.focusMinutes || 0) > 0 },
    { key: 'rescue', title: '崩了先救援，别删计划', body: '积压时在本页往下找「失控救援」，压成最小版或顺延明天，断一天不清零。', cta: '本页往下滚动', to: '', done: Boolean(s.rescueUsed) },
    { key: 'review-cards', title: '复习到期卡', body: '学过的内容变成复习卡，到期在本页复习面板提醒，答对拉长间隔。', cta: '本页复习面板', to: '', done: Number(s.reviewCardsDone || 0) > 0 },
    { key: 'review', title: '晚上 2 分钟复盘', body: '用今天真实数据起草复盘，改两句就存；没做完的变明天候选。', cta: '去复盘', to: '/review', done: Boolean(s.hasReview) },
    { key: 'weekly', title: '一周后看成长周报', body: '打卡、专注、复习正确率汇成一张卡；现在也能先打开看看样子。', cta: '看周报', to: '/weekly-report', done: Boolean(s.weeklyViewed) }
  ]
})
const doneCount = computed(() => journey.value.filter((j) => j.done).length)
const nextStep = computed(() => journey.value.find((j) => !j.done) || null)

const actions = [
  {
    key: 'plan',
    badge: '第 1 步 · 计划',
    title: '写下第一个目标',
    description: '把脑子里的事落成计划，后面才能安排到今天；也可以先做问诊一键生成 7 天。',
    tone: 'is-primary'
  },
  {
    key: 'mentor',
    badge: '拿不准时',
    title: '问今天先做什么',
    description: '让智能体基于当前工作台给出下一步，但执行前仍由你确认，不会擅自改计划。',
    tone: 'is-calm'
  },
  {
    key: 'guide',
    badge: '教程',
    title: '看 3 分钟上手路线',
    description: '理解今日页、计划、收集、救援、复习和复盘如何流转，收起本卡后也能从这里回来。',
    tone: 'is-soft'
  }
]
</script>

<style scoped>
.first-step-guide {
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns: minmax(6.8rem, 0.16fr) minmax(0, 0.84fr) minmax(19rem, 0.74fr);
  gap: clamp(0.8rem, 1.7vw, 1.2rem);
  align-items: stretch;
  overflow: hidden;
  border: 1px solid var(--workbench-border);
  border-radius: calc(var(--workbench-radius) * 1.18);
  background:
    radial-gradient(circle at 7% 10%, rgb(var(--workbench-accent-rgb) / 0.16), transparent 30%),
    linear-gradient(135deg, color-mix(in srgb, var(--workbench-glass-highlight) 58%, transparent), transparent 46%),
    var(--workbench-surface);
  padding: clamp(1rem, 2vw, 1.45rem);
  box-shadow:
    inset 0 1px 0 var(--workbench-glass-highlight),
    0 18px 54px var(--workbench-glass-shadow);
  backdrop-filter: blur(var(--workbench-backdrop-blur)) saturate(170%);
  -webkit-backdrop-filter: blur(var(--workbench-backdrop-blur)) saturate(170%);
}

.first-step-guide::after {
  content: '';
  position: absolute;
  inset: 1px;
  z-index: -1;
  border-radius: inherit;
  background: linear-gradient(120deg, rgb(255 255 255 / 0.28), transparent 38%, rgb(255 255 255 / 0.14));
  pointer-events: none;
}

.first-step-visual {
  position: relative;
  display: grid;
  min-height: 8.4rem;
  place-items: center;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--workbench-border) 72%, transparent);
  border-radius: calc(var(--workbench-radius) * 0.95);
  background:
    radial-gradient(circle at 25% 16%, rgb(255 255 255 / 0.24), transparent 34%),
    var(--workbench-text);
  color: var(--workbench-page);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.18);
}

.first-step-visual strong {
  position: relative;
  z-index: 1;
  font-size: clamp(2.5rem, 5vw, 4.45rem);
  font-weight: 880;
  letter-spacing: -0.08em;
  line-height: 1;
}

.orbit {
  position: absolute;
  border: 1px solid rgb(255 255 255 / 0.18);
  border-radius: 999px;
}

.orbit-one {
  width: 7.5rem;
  height: 7.5rem;
}

.orbit-two {
  width: 11rem;
  height: 11rem;
  border-style: dashed;
}

.first-step-copy {
  display: grid;
  align-content: center;
  gap: 0.58rem;
  min-width: 0;
}

.first-step-kicker {
  margin: 0;
  color: var(--workbench-text-muted);
  font-size: 0.66rem;
  font-weight: 860;
  letter-spacing: 0.18em;
  line-height: 1.2;
  text-transform: uppercase;
}

.first-step-copy h2 {
  max-width: 11em;
  margin: 0;
  color: var(--workbench-text);
  font-size: clamp(1.45rem, 3vw, 2.35rem);
  font-weight: 850;
  letter-spacing: -0.06em;
  line-height: 1.04;
}

.first-step-copy p:not(.first-step-kicker) {
  max-width: 42rem;
  margin: 0;
  color: var(--workbench-text-muted);
  font-size: 0.86rem;
  line-height: 1.75;
}

.first-step-stats,
.first-step-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
}

.first-step-stats span {
  border: 1px solid var(--workbench-border);
  border-radius: 999px;
  background: color-mix(in srgb, var(--workbench-surface) 68%, transparent);
  color: var(--workbench-text-muted);
  padding: 0.32rem 0.58rem;
  font-size: 0.68rem;
  font-weight: 820;
  backdrop-filter: blur(12px) saturate(150%);
  -webkit-backdrop-filter: blur(12px) saturate(150%);
}

.first-step-actions {
  align-content: center;
}

.first-step-action {
  display: grid;
  flex: 1 1 8.8rem;
  min-height: 6.25rem;
  gap: 0.28rem;
  border: 1px solid var(--workbench-border);
  border-radius: calc(var(--workbench-radius) * 0.82);
  background:
    linear-gradient(145deg, color-mix(in srgb, var(--workbench-glass-highlight) 48%, transparent), transparent 52%),
    var(--workbench-surface-muted);
  color: var(--workbench-text);
  padding: 0.82rem;
  text-align: left;
  box-shadow: inset 0 1px 0 var(--workbench-glass-highlight);
  backdrop-filter: blur(calc(var(--workbench-backdrop-blur) * 0.65)) saturate(150%);
  -webkit-backdrop-filter: blur(calc(var(--workbench-backdrop-blur) * 0.65)) saturate(150%);
  transition: transform var(--workbench-motion-duration) var(--workbench-ease), border-color var(--workbench-motion-duration) var(--workbench-ease), background var(--workbench-motion-duration) var(--workbench-ease), box-shadow var(--workbench-motion-duration) var(--workbench-ease);
}

.first-step-action:hover,
.first-step-action:focus-visible {
  border-color: rgb(var(--workbench-accent-rgb) / 0.38);
  background:
    linear-gradient(145deg, color-mix(in srgb, var(--workbench-glass-highlight) 64%, transparent), transparent 50%),
    var(--workbench-surface);
  box-shadow:
    inset 0 1px 0 var(--workbench-glass-highlight),
    0 14px 30px color-mix(in srgb, var(--workbench-glass-shadow) 70%, transparent);
  outline: none;
  transform: translateY(-2px);
}

.first-step-action:active {
  transform: scale(0.985);
}

.first-step-action span {
  color: rgb(var(--workbench-accent-rgb));
  font-size: 0.62rem;
  font-weight: 880;
  letter-spacing: 0.18em;
  text-transform: uppercase;
}

.first-step-action strong {
  font-size: 0.86rem;
  font-weight: 840;
  line-height: 1.35;
}

.first-step-action small {
  color: var(--workbench-text-muted);
  font-size: 0.68rem;
  line-height: 1.45;
}

.first-step-dismiss {
  position: absolute;
  top: 0.75rem;
  right: 0.75rem;
  border: 1px solid var(--workbench-border);
  border-radius: 999px;
  background: color-mix(in srgb, var(--workbench-surface) 72%, transparent);
  color: var(--workbench-text-muted);
  padding: 0.38rem 0.65rem;
  font-size: 0.68rem;
  font-weight: 820;
  backdrop-filter: blur(12px) saturate(150%);
  -webkit-backdrop-filter: blur(12px) saturate(150%);
  transition: transform var(--workbench-motion-duration) var(--workbench-ease), color var(--workbench-motion-duration) var(--workbench-ease), border-color var(--workbench-motion-duration) var(--workbench-ease);
}

.first-step-dismiss:hover,
.first-step-dismiss:focus-visible {
  border-color: rgb(var(--workbench-accent-rgb) / 0.28);
  color: var(--workbench-text);
  outline: none;
  transform: translateY(-1px);
}

.first-step-dismiss:active {
  transform: scale(0.96);
}

.first-step-progress { display: grid; gap: 6px; }
.first-step-progress-bar { height: 6px; border-radius: 999px; background: color-mix(in srgb, var(--workbench-border) 70%, transparent); overflow: hidden; }
.first-step-progress-bar span { display: block; height: 100%; border-radius: inherit; background: rgb(var(--workbench-accent-rgb)); transition: width var(--workbench-motion-duration) var(--workbench-ease); }
.first-step-progress small { color: var(--workbench-text-muted); font-size: 0.72rem; font-weight: 760; }
.first-step-journey { grid-column: 1 / -1; list-style: none; margin: 0; padding: 0; display: grid;
  grid-template-columns: repeat(auto-fit, minmax(15.5rem, 1fr)); gap: 0.55rem; }
.first-step-journey li { display: flex; gap: 0.6rem; align-items: flex-start; border: 1px solid var(--workbench-border);
  border-radius: calc(var(--workbench-radius) * 0.82); padding: 0.75rem 0.85rem;
  background: color-mix(in srgb, var(--workbench-surface) 62%, transparent); }
.first-step-journey li.next { border-color: rgb(var(--workbench-accent-rgb) / 0.55); box-shadow: 0 0 0 1px rgb(var(--workbench-accent-rgb) / 0.35); }
.first-step-journey li.done { opacity: 0.72; }
.first-step-journey-num { flex: none; display: grid; place-items: center; width: 1.55rem; height: 1.55rem;
  border-radius: 999px; border: 1px solid var(--workbench-border); font-size: 0.72rem; font-weight: 860; }
.first-step-journey li.done .first-step-journey-num { background: #2e7d50; border-color: transparent; color: #fff; }
.first-step-journey li > div { flex: 1; min-width: 0; display: grid; gap: 0.2rem; }
.first-step-journey strong { font-size: 0.82rem; line-height: 1.4; }
.first-step-journey strong em { font-style: normal; margin-left: 0.45rem; font-size: 0.62rem; font-weight: 860;
  color: rgb(var(--workbench-accent-rgb)); letter-spacing: 0.08em; }
.first-step-journey strong em.is-done { color: #2e7d50; }
.first-step-journey small { color: var(--workbench-text-muted); font-size: 0.7rem; line-height: 1.55; }
.first-step-journey-link { flex: none; font-size: 0.72rem; font-weight: 840; color: rgb(var(--workbench-accent-rgb));
  text-decoration: none; padding: 0.35rem 0.2rem; min-height: 2rem; display: inline-flex; align-items: center; }
.first-step-journey-hint { flex: none; font-size: 0.68rem; font-weight: 760; color: var(--workbench-text-muted); padding-top: 0.35rem; }
.first-step-return { grid-column: 1 / -1; margin: 0; color: var(--workbench-text-muted); font-size: 0.74rem; line-height: 1.7; }
.first-step-return a { color: rgb(var(--workbench-accent-rgb)); font-weight: 800; }

@media (max-width: 1080px) {
  .first-step-guide {
    grid-template-columns: 1fr;
  }

  .first-step-visual {
    min-height: 5.5rem;
  }
}

@media (max-width: 640px) {
  .first-step-guide {
    border-radius: 16px;
    padding: 1rem;
  }

  .first-step-copy h2 {
    max-width: 100%;
  }

  .first-step-actions {
    display: grid;
    grid-template-columns: 1fr;
  }

  .first-step-action {
    min-height: auto;
  }

  .first-step-dismiss {
    position: static;
    justify-self: start;
  }
}
</style>
