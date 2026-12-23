<template>
  <div class="day-story">
    <!-- 桌面左侧粘性工作台画面 -->
    <div class="ds-visual" aria-hidden="true">
      <div class="ds-window">
        <div class="ds-chrome">
          <span class="ds-dots"><i></i><i></i><i></i></span>
          <span class="ds-clock">{{ steps[active].time }}</span>
          <span class="ds-badge">示例</span>
        </div>
        <div class="ds-stage">
          <section
            v-for="(step, i) in steps"
            :key="step.time"
            class="ds-scene"
            :class="{ active: i === active }"
          >
            <p class="ds-kicker">{{ step.kicker }}</p>
            <h3 class="ds-scene-title">{{ step.sceneTitle }}</h3>

            <!-- 07:30 晨间三件事 -->
            <ul v-if="i === 0" class="ds-rows">
              <li v-for="row in step.rows" :key="row.name">
                <span class="ds-check" :class="{ done: row.done }">{{ row.done ? '✓' : '' }}</span>
                <span class="ds-row-name">{{ row.name }}</span>
                <span class="ds-row-meta">{{ row.meta }}</span>
              </li>
            </ul>

            <!-- 09:00 专注计时 -->
            <div v-else-if="i === 1" class="ds-focus">
              <div class="ds-ring"><span>24:36</span></div>
              <div class="ds-focus-meta">
                <p>单词复习 · 专注块</p>
                <p class="ds-dim">做完自动回写计划，不用重复记录。</p>
                <div class="ds-progress"><span style="width: 62%"></span></div>
              </div>
            </div>

            <!-- 13:00 收集拆解 -->
            <div v-else-if="i === 2" class="ds-collect">
              <ul class="ds-rows ds-rows--inbox">
                <li v-for="row in step.rows" :key="row.name">
                  <span class="ds-row-name">{{ row.name }}</span>
                  <span class="ds-row-meta">→ {{ row.meta }}</span>
                </li>
              </ul>
              <div class="ds-chips">
                <span>待办</span><span>计划</span><span>复习卡</span>
              </div>
            </div>

            <!-- 15:00 救援最小版 -->
            <div v-else-if="i === 3" class="ds-rescue">
              <ul class="ds-rows ds-rows--stuck">
                <li v-for="row in step.stuck" :key="row"><span class="ds-row-name">{{ row }}</span><span class="ds-row-meta">积压</span></li>
              </ul>
              <p class="ds-rescue-arrow">↓ 一键救援</p>
              <ul class="ds-rows ds-rows--saved">
                <li v-for="row in step.rows" :key="row.name">
                  <span class="ds-row-name">{{ row.name }}</span>
                  <span class="ds-row-meta">{{ row.meta }}</span>
                </li>
              </ul>
            </div>

            <!-- 20:00 复习卡 -->
            <div v-else-if="i === 4" class="ds-card">
              <p class="ds-card-q">abandon 是什么意思？</p>
              <p class="ds-card-a">放弃；抛弃 —— 昨天答对过一次</p>
              <div class="ds-card-btns">
                <span>忘了 · 明天再来</span>
                <span class="primary">想起来了 · 4 天后</span>
              </div>
            </div>

            <!-- 22:30 复盘草稿 -->
            <div v-else class="ds-review">
              <ul class="ds-rows">
                <li v-for="row in step.rows" :key="row.name">
                  <span class="ds-check done">✓</span>
                  <span class="ds-row-name">{{ row.name }}</span>
                </li>
              </ul>
              <p class="ds-panel-label">明天三件事</p>
              <div class="ds-chips">
                <span>单词复习</span><span>听力精听</span><span>错题整理</span>
              </div>
            </div>
          </section>
        </div>
        <div class="ds-dots-nav">
          <span v-for="(step, i) in steps" :key="step.time" :class="{ lit: i <= active }"></span>
        </div>
      </div>
    </div>

    <!-- 右侧滚动步 -->
    <ol class="ds-steps">
      <li
        v-for="(step, i) in steps"
        :key="step.time"
        :ref="(el) => setStepRef(el, i)"
        class="ds-step"
        :class="{ active: i === active, revealed: revealed[i] }"
        :data-index="i"
      >
        <p class="ds-time">{{ step.time }}</p>
        <h3>{{ step.title }}</h3>
        <p class="ds-body">{{ step.body }}</p>
        <p class="ds-next">下一步 → {{ step.next }}</p>
        <!-- 移动端小状态卡 -->
        <div class="ds-mini" aria-hidden="true">
          <div class="ds-mini-head"><span>{{ step.kicker }}</span><span class="ds-badge">示例</span></div>
          <ul>
            <li v-for="row in step.mini" :key="row.name">
              <span>{{ row.name }}</span><span class="ds-row-meta">{{ row.meta }}</span>
            </li>
          </ul>
        </div>
      </li>
    </ol>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps({
  timeline: { type: Array, required: true }
})

const sceneData = [
  {
    kicker: '晨间三件事', sceneTitle: '今天先做这三件',
    rows: [
      { name: '单词复习', meta: '25 分钟', done: false },
      { name: '听力精听', meta: '20 分钟', done: false },
      { name: '阅读真题', meta: '30 分钟', done: false }
    ],
    mini: [
      { name: '单词复习', meta: '25 分钟' },
      { name: '听力精听', meta: '20 分钟' },
      { name: '阅读真题', meta: '30 分钟' }
    ]
  },
  {
    kicker: '专注中', sceneTitle: '一块时间，只做一件事',
    rows: [],
    mini: [
      { name: '单词复习 · 专注块', meta: '24:36' },
      { name: '做完回写计划', meta: '自动' }
    ]
  },
  {
    kicker: '收集箱', sceneTitle: '先扔进来，再整理',
    rows: [
      { name: '「六级听力技巧」文章', meta: '复习卡' },
      { name: '周五交实验报告', meta: '待办' },
      { name: '想学吉他指弹', meta: '计划' }
    ],
    mini: [
      { name: '听力技巧文章', meta: '→ 复习卡' },
      { name: '周五交实验报告', meta: '→ 待办' }
    ]
  },
  {
    kicker: '失控救援', sceneTitle: '计划崩了？先别删。',
    stuck: ['单词复习', '听力精听', '阅读真题'],
    rows: [
      { name: '单词复习 · 最小版 10 分钟', meta: '今天' },
      { name: '听力精听 · 最小版 10 分钟', meta: '今天' },
      { name: '其余自动顺延', meta: '明天' }
    ],
    mini: [
      { name: '积压 5 项', meta: '→ 最小版 2 项' },
      { name: '其余顺延', meta: '明天' }
    ]
  },
  {
    kicker: '复习到期', sceneTitle: '学过的，回来考你',
    rows: [],
    mini: [
      { name: 'abandon = 放弃', meta: '想起来了' },
      { name: '下次复习', meta: '4 天后' }
    ]
  },
  {
    kicker: '晚间复盘', sceneTitle: '复盘草稿已生成',
    rows: [
      { name: '专注 2 块，共 50 分钟' },
      { name: '救援后最小版完成，节奏没断' },
      { name: '复习卡 12 张，答对 10 张' }
    ],
    mini: [
      { name: '专注 50 分钟', meta: '✓' },
      { name: '明天三件事已排', meta: '✓' }
    ]
  }
]

const steps = props.timeline.map((item, i) => ({ ...item, ...sceneData[i] }))
const active = ref(0)
const revealed = ref(steps.map(() => false))
const stepEls = []
let observer = null

function setStepRef(el, i) {
  if (el) stepEls[i] = el
}

onMounted(() => {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced || !('IntersectionObserver' in window)) {
    revealed.value = steps.map(() => true)
  }
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const i = Number(entry.target.dataset.index)
        if (entry.isIntersecting) {
          active.value = i
          revealed.value[i] = true
        }
      }
    },
    { rootMargin: '-42% 0px -42% 0px', threshold: 0 }
  )
  stepEls.forEach((el) => el && observer.observe(el))
})

onBeforeUnmount(() => observer?.disconnect())
</script>

<style scoped>
.day-story {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, .95fr);
  gap: clamp(32px, 5vw, 72px);
  align-items: start;
  margin-top: 40px;
}
.ds-visual { position: sticky; top: 108px; }
.ds-window {
  border: 1px solid var(--w-line, rgba(24,24,27,.12));
  border-radius: var(--radius-lg);
  background: var(--w-card, rgba(255,255,255,.9));
  box-shadow: var(--shadow-3);
  overflow: hidden;
}
.ds-chrome {
  display: flex; align-items: center; gap: 14px;
  padding: 12px 18px; border-bottom: 1px solid var(--w-line, rgba(24,24,27,.12));
}
.ds-dots { display: inline-flex; gap: 6px; }
.ds-dots i { width: 10px; height: 10px; border-radius: 999px; background: rgba(24,24,27,.16); }
.ds-dots i:nth-child(2) { background: var(--w-accent, var(--accent-strong)); opacity: .55; }
.ds-clock {
  font-family: "JetBrains Mono", Consolas, monospace;
  font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums;
  color: var(--w-muted, var(--ink-soft));
}
.ds-badge {
  margin-left: auto; font-size: 11px; letter-spacing: .08em;
  border: 1px solid var(--w-line, rgba(24,24,27,.12));
  border-radius: 999px; padding: 2px 10px; color: var(--w-muted, var(--ink-soft));
}
.ds-stage { position: relative; height: 468px; }
.ds-scene {
  position: absolute; inset: 0; padding: 30px 34px;
  opacity: 0; transform: translateY(8px); pointer-events: none;
  transition: opacity var(--motion-slow) var(--ease-out), transform var(--motion-slow) var(--ease-out);
}
.ds-scene.active { opacity: 1; transform: none; }
.ds-kicker { margin: 0; font-size: 12px; letter-spacing: .16em; color: var(--w-accent, var(--accent-strong)); font-weight: 700; }
.ds-scene-title {
  margin: 10px 0 24px; font-size: 27px; line-height: 1.25; letter-spacing: -.02em;
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
}
.ds-rows { list-style: none; margin: 0; padding: 0; display: grid; gap: 9px; }
.ds-rows li {
  display: flex; align-items: center; gap: 12px;
  padding: 11px 16px; border-radius: var(--radius-md); font-size: 15px;
  background: rgba(24,24,27,.045);
}
:global(.dark .ds-rows li) { background: rgba(255,255,255,.06); }
.ds-check {
  flex: none; display: grid; place-items: center;
  width: 20px; height: 20px; border-radius: 999px;
  border: 1.5px solid rgba(24,24,27,.3); font-size: 12px; color: var(--white);
}
.ds-check.done { background: #256b44; border-color: #256b44; }
.ds-row-name { flex: 1; min-width: 0; }
.ds-row-meta { font-size: 12px; color: var(--w-muted, var(--ink-soft)); white-space: nowrap; font-variant-numeric: tabular-nums; }
.ds-rows--stuck li { background: rgba(190,60,50,.08); color: var(--w-muted, var(--ink-soft)); }
.ds-rows--stuck .ds-row-meta { color: #b23a30; }
.ds-rows--saved li { background: rgba(46,125,80,.11); }
.ds-rows--saved .ds-row-meta { color: #256b44; font-weight: 700; }
.ds-rescue-arrow { text-align: center; font-weight: 800; margin: 10px 0; font-size: 14px; }
.ds-focus { display: flex; align-items: center; gap: 28px; padding-top: 12px; }
.ds-ring {
  flex: none; display: grid; place-items: center;
  width: 168px; height: 168px; border-radius: 999px;
  background: conic-gradient(var(--w-accent, var(--accent-strong)) 62%, rgba(24,24,27,.10) 62%);
  position: relative;
}
.ds-ring::before {
  content: ''; position: absolute; inset: 10px; border-radius: 999px;
  background: var(--w-card, var(--white));
}
:global(.dark .ds-ring::before) { background: #17171a; }
.ds-ring span {
  position: relative; font-family: "JetBrains Mono", Consolas, monospace;
  font-size: 30px; font-weight: 700; font-variant-numeric: tabular-nums;
}
.ds-focus-meta p { margin: 0 0 8px; font-size: 16px; font-weight: 700; }
.ds-focus-meta .ds-dim { font-size: 14px; font-weight: 400; color: var(--w-muted, var(--ink-soft)); line-height: 1.7; }
.ds-progress { height: 6px; border-radius: 999px; background: rgba(24,24,27,.10); margin-top: 16px; overflow: hidden; }
.ds-progress span { display: block; height: 100%; border-radius: 999px; background: var(--w-accent, var(--accent-strong)); }
.ds-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
.ds-chips span {
  border: 1px solid var(--w-line, rgba(24,24,27,.12)); border-radius: 999px;
  padding: 7px 14px; font-size: 13px; font-weight: 600;
}
.ds-card {
  border: 1px solid var(--w-line, rgba(24,24,27,.12)); border-radius: var(--radius-lg);
  padding: 26px; background: rgba(255,255,255,.55);
}
:global(.dark .ds-card) { background: rgba(255,255,255,.04); }
.ds-card-q { margin: 0; font-size: 21px; font-weight: 700; }
.ds-card-a { margin: 12px 0 0; color: var(--w-muted, var(--ink-soft)); line-height: 1.7; }
.ds-card-btns { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 22px; }
.ds-card-btns span {
  border: 1px solid var(--w-line, rgba(24,24,27,.12)); border-radius: 999px;
  padding: 9px 16px; font-size: 13px; font-weight: 600;
}
.ds-card-btns .primary { background: var(--w-dark, var(--ink)); color: var(--w-on-dark, var(--paper)); border-color: transparent; }
.ds-panel-label { margin: 22px 0 0; font-size: 12px; letter-spacing: .14em; color: var(--w-muted, var(--ink-soft)); font-weight: 700; }
.ds-dots-nav { display: flex; gap: 7px; justify-content: center; padding: 0 0 18px; }
.ds-dots-nav span { width: 7px; height: 7px; border-radius: 999px; background: rgba(24,24,27,.16); transition: background-color var(--motion-slow) ease; }
.ds-dots-nav span.lit { background: var(--w-accent, var(--accent-strong)); }

.ds-steps { list-style: none; margin: 0; padding: 0; }
.ds-step {
  min-height: 58vh; display: flex; flex-direction: column; justify-content: center;
  padding: 36px 0; opacity: .38;
  transition: opacity var(--motion-slow) var(--ease-out);
}
.ds-step.active { opacity: 1; }
.ds-time {
  margin: 0; font-family: "JetBrains Mono", Consolas, monospace;
  font-size: 14px; font-weight: 700; font-variant-numeric: tabular-nums;
  color: var(--w-accent, var(--accent-strong)); letter-spacing: .08em;
}
.ds-step h3 {
  margin: 12px 0 12px; font-size: clamp(24px, 3vw, 32px); letter-spacing: -.02em;
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
}
.ds-body { margin: 0; color: var(--w-muted, var(--ink-soft)); line-height: 1.85; font-size: 16px; max-width: 30em; }
.ds-next { margin: 16px 0 0; font-size: 14px; font-weight: 700; }
.ds-mini { display: none; }

@media (max-width: 1023px) {
  .day-story { grid-template-columns: 1fr; }
  .ds-visual { display: none; }
  .ds-step {
    min-height: 0; opacity: 1; padding: 30px 0;
    border-top: 1px solid var(--w-line, rgba(24,24,27,.12));
  }
  .ds-step:first-child { border-top: 0; }
  .ds-mini {
    display: block; margin-top: 20px;
    border: 1px solid var(--w-line, rgba(24,24,27,.12)); border-radius: var(--radius-lg);
    background: var(--w-card, rgba(255,255,255,.9)); padding: 16px 18px;
  }
  .ds-mini-head {
    display: flex; align-items: center; justify-content: space-between;
    font-size: 12px; letter-spacing: .12em; font-weight: 700; color: var(--w-accent, var(--accent-strong));
    margin-bottom: 12px;
  }
  .ds-mini ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .ds-mini li {
    display: flex; justify-content: space-between; gap: 12px;
    font-size: 14px; padding: 10px 12px; border-radius: var(--radius-md);
    background: rgba(24,24,27,.045);
  }
  :global(.dark .ds-mini li) { background: rgba(255,255,255,.06); }
}
@media (prefers-reduced-motion: reduce) {
  .ds-scene, .ds-step, .ds-dots-nav span { transition: none; }
  .ds-scene { transform: none; }
}
</style>
