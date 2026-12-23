<template>
  <div ref="rootRef" class="hero-demo">
    <div class="hd-segmented" role="tablist" aria-label="工作台演示场景">
      <span class="hd-indicator" :style="{ transform: `translateX(${scene * 100}%)` }" aria-hidden="true"></span>
      <button
        v-for="(label, i) in sceneLabels"
        :key="label"
        type="button"
        role="tab"
        :aria-selected="scene === i"
        class="hd-seg-btn"
        :class="{ active: scene === i }"
        @click="selectScene(i)"
      >{{ label }}</button>
    </div>

    <div class="hd-window">
      <div class="hd-chrome">
        <span class="hd-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="hd-url">habitlearner.cn/dashboard</span>
        <span class="hd-badge">{{ previewGoal ? '示例预览' : '示例' }}</span>
      </div>

      <div class="hd-body">
        <aside class="hd-sidebar" aria-hidden="true">
          <p class="hd-side-brand">习知工作台</p>
          <ul>
            <li v-for="item in sidebarItems" :key="item.label" :class="{ active: item.scene === scene }">
              <span class="hd-side-dot"></span>{{ item.label }}
            </li>
          </ul>
          <div class="hd-side-week">
            <p>本周节奏</p>
            <div class="hd-week-dots">
              <span v-for="(d, i) in weekDays" :key="d" :class="{ lit: weekLit[i] }">{{ d }}</span>
            </div>
          </div>
        </aside>

        <div class="hd-main">
          <!-- 场景一：生成计划 -->
          <section v-if="scene === 0" :key="`plan-${previewGoal}`" class="hd-scene" aria-label="生成计划演示">
            <header class="hd-scene-head">
              <div>
                <p class="hd-kicker">{{ previewGoal ? '模板预览 · 注册问诊后生成完整计划' : '一句话目标' }}</p>
                <h3>{{ plan.title }}</h3>
              </div>
              <span class="hd-chip">未来 7 天</span>
            </header>
            <div class="hd-plan-grid">
              <div class="hd-habits">
                <p class="hd-panel-label">每日习惯</p>
                <ul>
                  <li v-for="(h, i) in plan.habits" :key="h" class="hd-rise" :style="{ '--i': i }">
                    <span class="hd-check" aria-hidden="true">✓</span>{{ h }}
                  </li>
                </ul>
                <p class="hd-panel-note">确认后落库，习惯与时间块自动排好。</p>
              </div>
              <div class="hd-timeline">
                <p class="hd-panel-label">今天的时间块</p>
                <ul>
                  <li v-for="(b, i) in plan.blocks" :key="b.time" class="hd-block hd-rise" :style="{ '--i': i + 1 }">
                    <span class="hd-time">{{ b.time }}</span>
                    <span class="hd-block-name">{{ b.name }}</span>
                    <span class="hd-block-tag">{{ b.tag }}</span>
                  </li>
                </ul>
                <div class="hd-week-strip" aria-hidden="true">
                  <span v-for="(d, i) in weekDays" :key="d" :class="{ lit: weekLit[i] }">周{{ d }}</span>
                </div>
              </div>
            </div>
          </section>

          <!-- 场景二：失控救援 -->
          <section v-else-if="scene === 1" key="rescue" class="hd-scene" aria-label="失控救援演示">
            <header class="hd-scene-head">
              <div>
                <p class="hd-kicker">今天 · 15:04</p>
                <h3>计划崩了？先别删。</h3>
              </div>
              <span class="hd-chip">一键救援</span>
            </header>
            <div class="hd-rescue-grid">
              <ul class="hd-stuck">
                <li v-for="(item, i) in stuckItems" :key="item" class="hd-sink" :style="{ '--i': i }">
                  <span>{{ item }}</span><em>积压</em>
                </li>
              </ul>
              <div class="hd-rescue-arrow" aria-hidden="true">
                <span class="hd-orbit-sweep"></span>
                <span class="hd-arrow-glyph">→</span>
              </div>
              <ul class="hd-saved">
                <li v-for="(item, i) in savedItems" :key="item.name" class="hd-rise hd-saved-item" :style="{ '--i': i + 3 }">
                  <span>{{ item.name }}</span><em>{{ item.when }}</em>
                </li>
              </ul>
            </div>
            <p class="hd-scene-foot">断一天不等于清零。最小版保住节奏，明天还能接上。</p>
          </section>

          <!-- 场景三：晚间复盘 -->
          <section v-else key="review" class="hd-scene" aria-label="晚间复盘演示">
            <header class="hd-scene-head">
              <div>
                <p class="hd-kicker">今天 · 22:30</p>
                <h3>复盘草稿已生成</h3>
              </div>
              <span class="hd-chip">真实数据起草</span>
            </header>
            <ul class="hd-draft">
              <li v-for="(line, i) in draftLines" :key="line" class="hd-rise" :style="{ '--i': i }">
                <span class="hd-check" aria-hidden="true">✓</span>{{ line }}
              </li>
            </ul>
            <p class="hd-panel-label hd-tomorrow-label">明天三件事</p>
            <div class="hd-tomorrow">
              <span v-for="(item, i) in tomorrowItems" :key="item" class="hd-rise" :style="{ '--i': i + 3 }">{{ item }}</span>
            </div>
            <p class="hd-scene-foot">改两句就能存。没做完的，自动变成明天的候选。</p>
          </section>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps({
  goal: { type: String, default: '' }
})

const sceneLabels = ['生成计划', '失控救援', '晚间复盘']
const scene = ref(0)
const rootRef = ref(null)
const reduced = typeof window !== 'undefined'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches

const sidebarItems = [
  { label: '今日', scene: 1 },
  { label: '计划', scene: 0 },
  { label: '专注', scene: -1 },
  { label: '复习', scene: -1 },
  { label: '复盘', scene: 2 }
]
const weekDays = ['一', '二', '三', '四', '五', '六', '日']
const stuckItems = ['单词复习', '听力精听', '阅读真题', '口语跟读', '错题整理']
const savedItems = [
  { name: '单词复习 · 最小版 10 分钟', when: '今天' },
  { name: '听力精听 · 最小版 10 分钟', when: '今天' },
  { name: '其余 3 项自动顺延', when: '明天' }
]
const draftLines = [
  '专注 2 块，共 65 分钟；救援后保住了最小版。',
  '复习卡答对 8 / 10，听力间隔拉长到 3 天。',
  '阅读真题顺延明天，不算断更。'
]
const tomorrowItems = ['单词复习 20 分钟', '阅读真题 25 分钟', '晚间复盘 5 分钟']

const previewGoal = computed(() => props.goal.trim())

function derivePlan(goal) {
  const rules = [
    [/英语|六级|四级|单词|听力/, ['单词复习 20 分钟', '听力精听 15 分钟', '阅读真题 25 分钟']],
    [/考研|高考|考试|上岸/, ['专业课 50 分钟', '英语阅读 30 分钟', '错题整理 15 分钟']],
    [/读|书/, ['阅读 30 分钟', '摘抄与复述 10 分钟', '晚间复盘 5 分钟']],
    [/减脂|健身|运动|跑步|体重/, ['运动 30 分钟', '饮食记录 5 分钟', '晚间复盘 5 分钟']],
    [/前端|编程|代码|开发|python|java/i, ['编码练习 50 分钟', '复盘笔记 10 分钟', '复习卡 10 分钟']]
  ]
  const habits = (rules.find(([re]) => re.test(goal)) || [null, ['每日推进 25 分钟', '复习巩固 10 分钟', '晚间复盘 5 分钟']])[1]
  const times = ['07:30', '09:00', '20:00']
  const tags = ['习惯', '专注', '复习']
  return {
    title: goal || '3 个月过英语六级',
    habits,
    blocks: habits.map((name, i) => ({ time: times[i], name, tag: tags[i] }))
  }
}

const plan = computed(() => derivePlan(previewGoal.value || '3 个月过英语六级'))
const weekLit = computed(() => {
  const seed = [...(previewGoal.value || '习知')].reduce((sum, ch) => sum + ch.charCodeAt(0), 0)
  return weekDays.map((_, i) => ((seed >> i) & 1) === 1 || i < 2)
})

// 自动轮播：用户点击 / 输入目标 / 离屏 / reduced-motion 时停止
let timer = 0
let userStopped = false
let visible = true
let observer = null

function stopAutoplay() {
  if (timer) window.clearInterval(timer)
  timer = 0
}
function startAutoplay() {
  stopAutoplay()
  if (reduced || userStopped || !visible || previewGoal.value) return
  timer = window.setInterval(() => {
    scene.value = (scene.value + 1) % sceneLabels.length
  }, 4500)
}
function selectScene(i) {
  userStopped = true
  stopAutoplay()
  scene.value = i
}

watch(previewGoal, (goal) => {
  if (goal) {
    userStopped = true
    stopAutoplay()
    scene.value = 0
  }
})

onMounted(() => {
  observer = new IntersectionObserver((entries) => {
    visible = entries[0]?.isIntersecting ?? true
    if (visible) startAutoplay()
    else stopAutoplay()
  }, { threshold: 0.15 })
  if (rootRef.value) observer.observe(rootRef.value)
  startAutoplay()
})
onBeforeUnmount(() => {
  stopAutoplay()
  observer?.disconnect()
})
</script>

<style scoped>
.hero-demo { width: 100%; }
.hd-segmented {
  position: relative;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  width: min(480px, 100%);
  margin: 0 auto 22px;
  padding: 4px;
  border: 1px solid var(--w-line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--w-ink) 5%, transparent);
}
.hd-indicator {
  position: absolute;
  top: 4px;
  left: 4px;
  width: calc((100% - 8px) / 3);
  height: calc(100% - 8px);
  border-radius: 999px;
  background: var(--w-card);
  box-shadow: var(--shadow-2);
  transition: transform var(--motion-base) var(--ease-out);
}
.hd-seg-btn {
  position: relative;
  z-index: 1;
  min-height: 44px;
  border: 0;
  background: transparent;
  color: var(--w-muted);
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  border-radius: 999px;
  transition: color var(--motion-base) ease;
}
.hd-seg-btn.active { color: var(--w-ink); }
.hd-seg-btn:focus-visible { outline: 2px solid var(--w-focus); outline-offset: 2px; }

.hd-window {
  border: 1px solid var(--w-line);
  border-radius: var(--radius-lg);
  background: var(--w-card);
  box-shadow: var(--shadow-3);
  overflow: hidden;
  text-align: left;
}
.hd-chrome {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--w-line);
  background: color-mix(in srgb, var(--w-bg) 72%, transparent);
}
.hd-dots { display: inline-flex; gap: 7px; flex: none; }
.hd-dots i { width: 11px; height: 11px; border-radius: 999px; background: color-mix(in srgb, var(--w-ink) 16%, transparent); }
.hd-dots i:nth-child(2) { background: color-mix(in srgb, var(--w-accent) 55%, transparent); }
.hd-url {
  font-family: "JetBrains Mono", Consolas, monospace;
  font-size: 12px;
  color: var(--w-muted);
  background: color-mix(in srgb, var(--w-ink) 5%, transparent);
  border-radius: 999px;
  padding: 5px 14px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hd-badge {
  margin-left: auto;
  flex: none;
  font-size: 12px;
  color: var(--w-muted);
  border: 1px solid var(--w-line);
  border-radius: 999px;
  padding: 3px 10px;
}
.hd-body { display: grid; grid-template-columns: 188px minmax(0, 1fr); min-height: 404px; }
.hd-sidebar {
  border-right: 1px solid var(--w-line);
  padding: 24px 20px;
  background: color-mix(in srgb, var(--w-bg) 55%, transparent);
}
.hd-side-brand { font-weight: 700; font-size: 15px; margin: 0 0 20px; }
.hd-sidebar ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.hd-sidebar li {
  display: flex; align-items: center; gap: 10px;
  padding: 9px 12px; border-radius: var(--radius-md);
  color: var(--w-muted); font-size: 14px; font-weight: 600;
  transition: background-color var(--motion-base) ease, color var(--motion-base) ease;
}
.hd-sidebar li.active { background: color-mix(in srgb, var(--w-accent) 13%, transparent); color: var(--w-ink); }
.hd-side-dot { width: 7px; height: 7px; border-radius: 999px; background: color-mix(in srgb, var(--w-ink) 22%, transparent); flex: none; }
.hd-sidebar li.active .hd-side-dot { background: var(--w-accent); }
.hd-side-week { margin-top: 32px; }
.hd-side-week p { font-size: 12px; color: var(--w-muted); margin: 0 0 10px; letter-spacing: .08em; }
.hd-week-dots { display: flex; gap: 6px; }
.hd-week-dots span {
  width: 20px; height: 20px; border-radius: 999px;
  display: grid; place-items: center;
  font-size: 11px; color: var(--w-muted);
  border: 1px solid var(--w-line);
}
.hd-week-dots span.lit { background: var(--w-accent); border-color: transparent; color: var(--w-on-dark, var(--paper)); }

.hd-main { padding: clamp(22px, 3.4vw, 36px); min-width: 0; }
.hd-scene { animation: hd-scene-in var(--motion-slow) var(--ease-out) both; }
@keyframes hd-scene-in {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: none; }
}
.hd-scene-head {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
  margin-bottom: 24px;
}
.hd-kicker {
  font-family: "JetBrains Mono", Consolas, monospace;
  font-size: 12px; letter-spacing: .1em; color: var(--w-muted); margin: 0 0 8px;
}
.hd-scene-head h3 {
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", "Iowan Old Style", serif;
  font-size: clamp(22px, 3vw, 30px); font-weight: 600; margin: 0; line-height: 1.3;
  overflow-wrap: anywhere;
}
.hd-chip {
  flex: none; font-size: 12px; font-weight: 700; color: var(--w-accent);
  border: 1px solid color-mix(in srgb, var(--w-accent) 45%, transparent);
  border-radius: 999px; padding: 5px 12px; margin-top: 4px;
}
.hd-panel-label { font-size: 12px; letter-spacing: .1em; color: var(--w-muted); margin: 0 0 12px; }
.hd-panel-note, .hd-scene-foot { font-size: 13px; line-height: 1.7; color: var(--w-muted); margin: 16px 0 0; }

.hd-rise { animation: hd-rise 550ms var(--ease-out) both; animation-delay: calc(var(--i, 0) * 60ms); }
@keyframes hd-rise {
  from { opacity: 0; transform: translateY(14px); }
  to { opacity: 1; transform: none; }
}
.hd-plan-grid { display: grid; grid-template-columns: minmax(0, .9fr) minmax(0, 1.1fr); gap: clamp(20px, 3vw, 40px); }
.hd-habits ul, .hd-timeline ul, .hd-draft, .hd-stuck, .hd-saved {
  list-style: none; margin: 0; padding: 0; display: grid; gap: 9px;
}
.hd-habits li, .hd-draft li {
  display: flex; align-items: center; gap: 10px;
  padding: 12px 14px; border: 1px solid var(--w-line); border-radius: var(--radius-md);
  font-size: 14px; font-weight: 600;
}
.hd-check {
  flex: none; width: 20px; height: 20px; border-radius: 999px;
  display: grid; place-items: center;
  background: color-mix(in srgb, var(--w-accent) 16%, transparent);
  color: var(--w-accent); font-size: 12px; font-weight: 800;
}
.hd-block {
  display: flex; align-items: center; gap: 14px;
  padding: 13px 16px; border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--w-accent) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--w-accent) 22%, transparent);
  font-size: 14px;
}
.hd-time { font-family: "JetBrains Mono", Consolas, monospace; font-weight: 700; color: var(--w-muted); font-variant-numeric: tabular-nums; }
.hd-block-name { font-weight: 600; min-width: 0; }
.hd-block-tag { margin-left: auto; flex: none; font-size: 12px; color: var(--w-accent); font-weight: 700; }
.hd-week-strip { display: flex; gap: 7px; margin-top: 16px; flex-wrap: wrap; }
.hd-week-strip span {
  font-size: 12px; color: var(--w-muted);
  border: 1px solid var(--w-line); border-radius: 999px; padding: 5px 9px;
}
.hd-week-strip span.lit { color: var(--w-ink); border-color: color-mix(in srgb, var(--w-accent) 55%, transparent); background: color-mix(in srgb, var(--w-accent) 10%, transparent); }

.hd-rescue-grid {
  display: grid; grid-template-columns: minmax(0, 1fr) 56px minmax(0, 1fr);
  gap: 8px; align-items: center;
}
.hd-stuck li, .hd-saved li {
  display: flex; justify-content: space-between; gap: 12px;
  padding: 11px 14px; border-radius: var(--radius-md); font-size: 14px;
}
.hd-stuck li { background: rgba(190,60,50,.08); color: var(--w-muted); }
.hd-stuck em { font-style: normal; font-size: 12px; color: #b23a30; flex: none; }
.hd-saved li { background: rgba(46,125,80,.11); font-weight: 600; }
.hd-saved em { font-style: normal; font-size: 12px; color: #256b44; font-weight: 700; flex: none; }
.hd-sink { animation: hd-sink 550ms var(--ease-out) both; animation-delay: calc(var(--i, 0) * 50ms); }
@keyframes hd-sink {
  from { opacity: 1; transform: none; }
  to { opacity: .62; transform: translateY(3px); }
}
.hd-rescue-arrow { position: relative; display: grid; place-items: center; height: 100%; min-height: 120px; overflow: hidden; }
.hd-arrow-glyph { font-size: 22px; color: var(--w-accent); font-weight: 700; }
.hd-orbit-sweep {
  position: absolute; top: 8%; bottom: 8%; left: 0; width: 34px;
  background: linear-gradient(to right, transparent, color-mix(in srgb, var(--w-accent) 34%, transparent), transparent);
  animation: hd-sweep 650ms var(--ease-out) var(--motion-slow) both;
}
@keyframes hd-sweep {
  from { transform: translateX(-40px); opacity: 0; }
  30% { opacity: 1; }
  to { transform: translateX(70px); opacity: 0; }
}

.hd-draft li { font-weight: 500; line-height: 1.65; }
.hd-tomorrow-label { margin-top: 24px; }
.hd-tomorrow { display: flex; gap: 9px; flex-wrap: wrap; }
.hd-tomorrow span {
  font-size: 14px; font-weight: 600;
  border: 1px solid color-mix(in srgb, var(--w-accent) 40%, transparent);
  background: color-mix(in srgb, var(--w-accent) 8%, transparent);
  border-radius: 999px; padding: 9px 16px;
}

@media (max-width: 860px) {
  .hd-body { grid-template-columns: minmax(0, 1fr); min-height: 0; }
  .hd-sidebar { display: none; }
  .hd-plan-grid { grid-template-columns: minmax(0, 1fr); }
  .hd-rescue-grid { grid-template-columns: minmax(0, 1fr); }
  .hd-rescue-arrow { min-height: 44px; }
  .hd-arrow-glyph { transform: rotate(90deg); }
  .hd-url { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .hd-scene, .hd-rise, .hd-sink, .hd-orbit-sweep { animation: none; }
  .hd-indicator, .hd-seg-btn, .hd-sidebar li { transition: none; }
}
</style>
