<template>
  <div class="archive-cards">
    <article
      v-for="(card, i) in cards"
      :key="card.index"
      class="ac-card"
      :class="[`ac-card--${card.tone}`, { expanded: expanded === i }]"
      @mouseenter="hoverExpand(i)"
      @mouseleave="hoverCollapse(i)"
    >
      <div class="ac-tray" aria-hidden="true">
        <div class="ac-paper">
          <!-- 01 七天计划预览 -->
          <template v-if="i === 0">
            <p class="ac-paper-title">未来 7 天 · 示例</p>
            <div class="ac-week">
              <span v-for="(d, di) in week" :key="d" :class="{ lit: di < 5 }">周{{ d }}</span>
            </div>
            <ul class="ac-paper-rows">
              <li><span>单词复习</span><em>每天 25 分钟</em></li>
              <li><span>听力精听</span><em>每天 20 分钟</em></li>
              <li class="ac-more"><span>复习卡到期</span><em>第 3 天起</em></li>
              <li class="ac-more"><span>里程碑 · 模拟卷</span><em>周日</em></li>
            </ul>
          </template>
          <!-- 02 积压到最小版 -->
          <template v-else-if="i === 1">
            <p class="ac-paper-title">今天 · 15:04</p>
            <ul class="ac-paper-rows ac-paper-rows--stuck">
              <li><span>阅读真题</span><em>积压</em></li>
              <li><span>口语跟读</span><em>积压</em></li>
            </ul>
            <p class="ac-paper-arrow">↓ 一键救援</p>
            <ul class="ac-paper-rows ac-paper-rows--saved">
              <li><span>最小版 10 分钟 ×2</span><em>今天</em></li>
              <li class="ac-more"><span>其余 3 项顺延</span><em>明天</em></li>
            </ul>
          </template>
          <!-- 03 周报卡 -->
          <template v-else>
            <p class="ac-paper-title">成长周报 · 示例</p>
            <div class="ac-bars" aria-hidden="true">
              <span v-for="(h, bi) in bars" :key="bi" :style="{ height: h + '%' }"></span>
            </div>
            <ul class="ac-paper-rows">
              <li><span>专注</span><em>5 小时 20 分</em></li>
              <li><span>复习正确率</span><em>83%</em></li>
              <li class="ac-more"><span>连续节奏</span><em>6 天没断</em></li>
            </ul>
          </template>
        </div>
      </div>

      <button
        type="button"
        class="ac-panel"
        :aria-expanded="expanded === i"
        @click="toggle(i)"
        @focus="expanded = i"
      >
        <span class="ac-tab" aria-hidden="true"></span>
        <span class="ac-index">{{ card.index }}</span>
        <span class="ac-title">{{ card.title }}</span>
        <span class="ac-body">{{ card.body }}</span>
        <span class="ac-hint">{{ expanded === i ? '收起 ↑' : '展开看 ↑' }}</span>
      </button>
    </article>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'

const tones = ['ink', 'paper', 'bronze']
const bodies = [
  '目标加天数和每天分钟数，生成习惯、时间块、里程碑和复习卡，确认后直接排好未来 7 天。',
  '断更那天不堆红色数字。先把今天救成最小版保住节奏，其余顺延，不丢事。',
  '打卡、专注、完成块、复习正确率汇成周报卡，一键生成图片，也能看见自己走了多远。'
]

const props = defineProps({ highlights: { type: Array, required: true } })
const cards = computed(() =>
  props.highlights.map((h, i) => ({ ...h, tone: tones[i], body: bodies[i] }))
)

const week = ['一', '二', '三', '四', '五', '六', '日']
const bars = [38, 55, 42, 70, 62, 88, 76]
const expanded = ref(-1)
let hovered = -1

function hoverExpand(i) {
  if (window.matchMedia('(hover: hover)').matches) {
    hovered = i
    expanded.value = i
  }
}
function hoverCollapse(i) {
  if (hovered === i && expanded.value === i) expanded.value = -1
  hovered = -1
}
function toggle(i) {
  expanded.value = expanded.value === i ? -1 : i
}
</script>

<style scoped>
.archive-cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
  margin-top: 36px;
  align-items: start;
}
.ac-card {
  border-radius: var(--radius-lg);
  overflow: hidden;
  border: 1px solid var(--w-line, rgba(24,24,27,.12));
  box-shadow: var(--shadow-3);
}
.ac-tray {
  position: relative;
  height: 224px;
  background: rgba(24,24,27,.055);
  overflow: hidden;
}
:global(.dark .ac-tray) { background: rgba(255,255,255,.05); }
.ac-paper {
  position: absolute;
  left: 18px; right: 18px; top: 34px;
  border-radius: var(--radius-md);
  background: #fffdf8;
  color: var(--ink);
  padding: 16px 18px 20px;
  box-shadow: var(--shadow-3);
  transform: rotate(-1.6deg) translateY(38px);
  transition: transform var(--motion-slow) var(--ease-out);
}
.ac-card:nth-child(2) .ac-paper { transform: rotate(1.4deg) translateY(38px); }
.ac-card.expanded .ac-paper { transform: rotate(0deg) translateY(-14px); }
.ac-paper-title {
  margin: 0 0 12px; font-size: 12px; letter-spacing: .12em; font-weight: 700; color: var(--copper);
}
.ac-week { display: flex; gap: 5px; margin-bottom: 12px; }
.ac-week span {
  flex: 1; text-align: center; font-size: 11px; padding: 5px 0;
  border-radius: var(--radius-sm); background: rgba(24,24,27,.06); color: var(--ink-soft);
}
.ac-week span.lit { background: rgba(122,95,61,.18); color: var(--copper); font-weight: 700; }
.ac-paper-rows { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.ac-paper-rows li {
  display: flex; justify-content: space-between; gap: 10px;
  font-size: 13px; padding: 8px 11px; border-radius: var(--radius-md);
  background: rgba(24,24,27,.045);
}
.ac-paper-rows em { font-style: normal; font-size: 12px; color: var(--ink-soft); white-space: nowrap; }
.ac-paper-rows--stuck li { background: rgba(190,60,50,.08); color: var(--ink-soft); }
.ac-paper-rows--stuck em { color: #b23a30; }
.ac-paper-rows--saved li { background: rgba(46,125,80,.11); }
.ac-paper-rows--saved em { color: #256b44; font-weight: 700; }
.ac-paper-arrow { text-align: center; font-size: 12px; font-weight: 800; margin: 9px 0; }
.ac-more {
  opacity: 0; transform: translateY(6px);
  transition: opacity var(--motion-slow) var(--ease-out) 60ms, transform var(--motion-slow) var(--ease-out) 60ms;
}
.ac-card.expanded .ac-more { opacity: 1; transform: none; }
.ac-bars {
  display: flex; align-items: flex-end; gap: 7px; height: 56px;
  margin-bottom: 12px; padding: 0 2px;
}
.ac-bars span {
  flex: 1; border-radius: var(--radius-sm) var(--radius-sm) 2px 2px;
  background: rgba(122,95,61,.55);
}
.ac-bars span:last-child { background: var(--copper); }

.ac-panel {
  position: relative;
  display: block; width: 100%; text-align: left;
  border: 0; cursor: pointer; font: inherit;
  padding: 26px 26px 22px;
  min-height: 44px;
}
.ac-panel:focus-visible { outline: 2px solid var(--w-focus, var(--copper)); outline-offset: -2px; }
.ac-tab {
  position: absolute; top: -1px; left: 26px;
  width: 64px; height: 10px;
  border-radius: 0 0 var(--radius-sm) var(--radius-sm);
  background: rgba(24,24,27,.14);
}
.ac-card--ink .ac-panel { background: var(--ink); color: var(--paper); }
.ac-card--ink .ac-tab { background: rgba(250,247,241,.22); }
.ac-card--paper .ac-panel { background: var(--w-card, rgba(255,255,255,.9)); color: var(--w-ink, var(--ink)); }
.ac-card--bronze .ac-panel { background: #e6dbc7; color: #2b2113; }
:global(.dark .ac-card--bronze .ac-panel) { background: #3a3122; color: #f3ead8; }
:global(.dark .ac-card--ink .ac-panel) { background: #f2ede2; color: var(--ink); }
:global(.dark .ac-card--ink .ac-tab) { background: rgba(24,24,27,.18); }
.ac-index {
  display: block;
  font-family: "JetBrains Mono", Consolas, monospace;
  font-size: 12px; letter-spacing: .16em; opacity: .62;
}
.ac-title {
  display: block; margin-top: 12px;
  font-size: 21px; line-height: 1.35; letter-spacing: -.01em; font-weight: 700;
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
}
.ac-body { display: block; margin-top: 10px; font-size: 14.5px; line-height: 1.8; opacity: .78; }
.ac-hint { display: block; margin-top: 16px; font-size: 12px; letter-spacing: .1em; opacity: .6; font-weight: 700; }

@media (max-width: 1023px) {
  .archive-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ac-card:last-child { grid-column: span 2; }
}
@media (max-width: 640px) {
  .archive-cards { grid-template-columns: 1fr; }
  .ac-card:last-child { grid-column: auto; }
}
@media (prefers-reduced-motion: reduce) {
  .ac-paper, .ac-more { transition: none; }
  .ac-paper, .ac-card:nth-child(2) .ac-paper { transform: none; }
  .ac-card.expanded .ac-paper { transform: translateY(-14px); }
}
</style>
