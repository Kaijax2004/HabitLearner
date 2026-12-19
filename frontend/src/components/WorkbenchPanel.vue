<template>
  <section class="workbench-panel wb-panel">
    <div class="wb-head">
      <h2>晨间工作台</h2>
      <span v-if="growth" class="wb-pet">宠物 Lv.{{ growth.pet.level }} · 成长值 {{ growth.pet.xp }}（打卡自动喂养）</span>
      <span v-if="supply" class="wb-supply" :title="supplyLabel">AI 供给：{{ supplyLabel }}</span>
    </div>

    <div v-if="interventions.length" class="wb-alerts">
      <div v-for="ev in interventions" :key="ev.id" class="wb-alert">
        <strong>{{ ev.title }}</strong><span>{{ ev.suggestion }}</span>
        <button v-if="ev.action === 'start_focus'" @click="focusEvent(ev)">开始专注</button>
        <button v-else-if="ev.action === 'open_review'" @click="$router.push('/review')">去复盘</button>
        <button v-else-if="ev.action === 'review_cards'" @click="showCards = true">开始复习</button>
        <button class="wb-ghost" @click="dismiss(ev)">知道了</button>
      </div>
    </div>

    <div v-if="alerts.length && !interventions.length" class="wb-alerts">
      <div v-for="(a, i) in alerts" :key="i" class="wb-alert">
        <strong>{{ a.title }}</strong><span>{{ a.suggestion }}</span>
        <button v-if="a.action === 'open_review'" @click="$router.push('/review')">去复盘</button>
        <button v-else-if="a.action === 'review_cards'" @click="showCards = true">开始复习</button>
      </div>
    </div>

    <EmptyState
      v-if="loaded && !candidates.length && morningEmpty"
      compact
      :title="morningEmpty.title"
      :description="morningEmpty.description"
      :primary-label="morningNext?.path && morningNext.path !== '/dashboard' ? morningNext.title : ''"
      :primary-to="morningNext?.path || ''"
      secondary-label="去收集箱记一条"
      secondary-to="/captures"
    />
    <NextActionCard v-if="confirmNext" :action="confirmNext" class="wb-next" />

    <div v-if="candidates.length" class="wb-morning">
      <p class="wb-sub">今日三件事提议（勾选后一键排入今天时间线）</p>
      <label v-for="(c, i) in candidates" :key="i" class="wb-cand">
        <input type="checkbox" :value="i" v-model="selected" :disabled="selected.length >= 3 && !selected.includes(i)" />
        <span>{{ c.title }}</span><em>{{ c.reason }}</em>
        <button type="button" @click.prevent="startFocus(c)">开始专注</button>
      </label>
      <button class="wb-primary" :disabled="!selected.length || busy" @click="confirm">确认排入今天（{{ selected.length }}/3）</button>
      <span v-if="msg" class="wb-msg">{{ msg }}</span>
    </div>

    <div v-if="growth" class="wb-growth">
      <div><b>{{ growth.totalCheckIns }}</b><span>累计打卡</span></div>
      <div><b>{{ growth.activeDays }}</b><span>活跃天数</span></div>
      <div><b>{{ growth.maxStreak }}</b><span>最长连续</span></div>
      <div><b>{{ growth.focusMinutes }}</b><span>专注分钟</span></div>
      <div><b>{{ growth.completedBlocks }}</b><span>完成计划块</span></div>
      <div><b>{{ growth.cardAccuracy ?? '—' }}<template v-if="growth.cardAccuracy !== null">%</template></b><span>复习答对率</span></div>
    </div>

    <NextActionCard v-if="growth?.nextAction" :action="growth.nextAction" class="wb-next" />

    <EmptyState
      v-if="loaded && !dueCards.length && dueEmpty"
      compact
      mark="卡"
      :title="dueEmpty.title"
      :description="dueEmpty.description"
      :primary-label="dueNext?.title || ''"
      :primary-to="dueNext?.path || ''"
    />
    <NextActionCard v-if="answerNext" :action="answerNext" class="wb-next" />

    <div v-if="dueCards.length" class="wb-cards">
      <p class="wb-sub">到期复习卡 {{ dueCards.length }} 张</p>
      <div v-for="card in dueCards" :key="card.id" class="wb-card">
        <strong>{{ card.title }}</strong>
        <p>{{ card.question }}</p>
        <p v-if="revealed[card.id]" class="wb-answer">{{ card.answer }}</p>
        <button v-if="!revealed[card.id]" @click="revealed[card.id] = true">看答案</button>
        <template v-else>
          <button @click="answer(card, true)">答对了</button>
          <button @click="answer(card, false)">没记住</button>
        </template>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { getMorning, confirmMorning, getGrowth, getDueReviewCards, answerReviewCard, getInterventions, updateIntervention } from '@/api/workbench.js'
import EmptyState from '@/components/EmptyState.vue'
import NextActionCard from '@/components/NextActionCard.vue'

const router = useRouter()
const candidates = ref([]); const selected = ref([]); const alerts = ref([])
const growth = ref(null); const dueCards = ref([]); const revealed = ref({})
const busy = ref(false); const msg = ref(''); const showCards = ref(false)
const interventions = ref([]); const supply = ref(null)
const loaded = ref(false)
const morningEmpty = ref(null); const morningNext = ref(null)
const dueEmpty = ref(null); const dueNext = ref(null)
const confirmNext = ref(null); const answerNext = ref(null)
const supplyLabel = computed(() => supply.value?.label || '规则常驻')

const load = async () => {
  try {
    const [m, g, d, iv] = await Promise.all([getMorning(), getGrowth(), getDueReviewCards(), getInterventions().catch(() => null)])
    interventions.value = iv?.data?.events || []
    supply.value = iv?.data?.supply || null
    candidates.value = m.data?.candidates || []
    morningEmpty.value = m.data?.emptyState || null
    morningNext.value = m.data?.nextAction || null
    selected.value = candidates.value.slice(0, 3).map((_, i) => i)
    alerts.value = m.data?.alerts || []
    growth.value = g.data || null
    dueCards.value = d.data?.cards || []
    dueEmpty.value = d.data?.emptyState || null
    dueNext.value = d.data?.nextAction || null
    loaded.value = true
  } catch { /* 工作台面板失败不阻塞驾驶舱 */ }
}
const emit = defineEmits(['morning-confirmed', 'schedule-changed'])
const confirm = async () => {
  busy.value = true
  try {
    const items = selected.value.map(i => candidates.value[i])
    const r = await confirmMorning({ items })
    msg.value = r.message || '已排入今天'
    confirmNext.value = r.data?.nextAction || null
    candidates.value = []; selected.value = []
    // 通知今日页立即刷新时间线，不再等手动刷新页面
    emit('morning-confirmed', r.data || { items })
    emit('schedule-changed')
    load()
  } catch (e) { msg.value = e?.message || '排入失败' } finally { busy.value = false }
}
const startFocus = (c) => router.push({ path: '/focus', query: { workspace: '1', title: c.title, duration: 25 } })
const answer = async (card, correct) => {
  const r = await answerReviewCard(card.id, correct)
  answerNext.value = r?.data?.nextAction || null
  dueCards.value = dueCards.value.filter(x => x.id !== card.id)
  load()
}
const dismiss = async (ev) => { interventions.value = interventions.value.filter(x => x.id !== ev.id); updateIntervention(ev.id, 'dismissed').catch(() => {}) }
const focusEvent = (ev) => { updateIntervention(ev.id, 'done').catch(() => {}); router.push({ path: '/focus', query: { workspace: '1', title: ev.payload?.title || ev.title, duration: ev.payload?.duration || 25, scheduleBlockId: ev.payload?.scheduleBlockId } }) }
// 统计滞后修复：同页完成计划块/打卡后 Dashboard 派发事件即刷新；切回页面也刷新
let lastLoadAt = 0
const refresh = () => { if (Date.now() - lastLoadAt < 800) return; lastLoadAt = Date.now(); load() }
const onVisible = () => { if (document.visibilityState === 'visible') refresh() }
onMounted(() => {
  load()
  window.addEventListener('habitlearner:stats-refresh', refresh)
  window.addEventListener('focus', refresh)
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  window.removeEventListener('habitlearner:stats-refresh', refresh)
  window.removeEventListener('focus', refresh)
  document.removeEventListener('visibilitychange', onVisible)
})
</script>

<style scoped>
/* 全站 token 玻璃拟态:表面/边框/阴影/模糊来自 main.css .workbench-panel,
   颜色全部走 --workbench-* 变量,html.dark 自动切换 */
.wb-panel { padding: 1rem; color: var(--workbench-text); }
@media (min-width: 640px) { .wb-panel { padding: 1.25rem; } }
@media (min-width: 1024px) { .wb-panel { padding: 1.5rem; } }
.wb-head { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; }
.wb-head h2 { font-size: 1.0625rem; font-weight: 700; letter-spacing: -0.02em; }
.wb-pet { font-size: 0.75rem; color: var(--workbench-text-muted); }
.wb-supply { font-size: 0.75rem; font-weight: 600; padding: 0.25rem 0.625rem; border-radius: 999px; border: 1px solid rgb(var(--workbench-accent-rgb) / 0.3); background: rgb(var(--workbench-accent-rgb) / 0.12); color: var(--workbench-text); }
.wb-ghost { color: var(--workbench-text-muted); }
.wb-alerts { margin-top: 0.75rem; display: grid; gap: 0.5rem; }
.wb-alert { display: flex; gap: 0.625rem; align-items: center; flex-wrap: wrap; padding: 0.625rem 0.75rem; border-radius: calc(var(--workbench-radius) - 0.35rem); border: 1px solid rgb(var(--workbench-accent-rgb) / 0.28); background: rgb(var(--workbench-accent-rgb) / 0.1); font-size: 0.8125rem; line-height: 1.6; }
.wb-alert span { color: var(--workbench-text-muted); }
.wb-sub { font-size: 0.8125rem; font-weight: 600; color: var(--workbench-text-muted); margin: 1rem 0 0.5rem; }
.wb-cand { display: flex; gap: 0.5rem; align-items: center; min-height: 2.75rem; padding: 0.25rem 0; font-size: 0.875rem; cursor: pointer; }
.wb-cand em { font-style: normal; font-size: 0.75rem; color: var(--workbench-text-muted); }
.wb-cand button, .wb-alert button, .wb-card button { margin-left: auto; min-height: 2.75rem; font-size: 0.75rem; font-weight: 600; padding: 0 0.875rem; border-radius: 999px; border: 1px solid var(--workbench-border); background: var(--workbench-surface-muted); color: var(--workbench-text); cursor: pointer; transition: border-color var(--workbench-motion-duration) var(--workbench-ease), background var(--workbench-motion-duration) var(--workbench-ease); }
.wb-cand button:hover, .wb-alert button:hover, .wb-card button:hover { border-color: rgb(var(--workbench-accent-rgb) / 0.4); }
.wb-primary { margin-top: 0.625rem; min-height: 2.75rem; padding: 0 1.125rem; border-radius: 999px; background: var(--workbench-text); color: var(--workbench-page); font-weight: 700; font-size: 0.875rem; border: none; cursor: pointer; box-shadow: inset 0 1px 0 color-mix(in srgb, var(--workbench-glass-highlight) 62%, transparent); transition: transform var(--workbench-motion-duration) var(--workbench-ease), opacity var(--workbench-motion-duration) var(--workbench-ease); }
.wb-primary:hover:not(:disabled) { transform: translateY(-1px); opacity: 0.92; }
.wb-primary:active:not(:disabled) { transform: scale(0.98); }
.wb-primary:disabled { opacity: 0.4; cursor: not-allowed; }
.wb-msg { margin-left: 0.625rem; font-size: 0.8125rem; font-weight: 600; color: var(--workbench-accent); }
.wb-next { margin-top: 0.75rem; }
.wb-growth { display: grid; grid-template-columns: repeat(auto-fit, minmax(90px, 1fr)); gap: 0.625rem; margin-top: 1rem; }
.wb-growth div { text-align: center; padding: 0.75rem 0.25rem; border-radius: calc(var(--workbench-radius) - 0.35rem); border: 1px solid var(--workbench-border); background: var(--workbench-surface-muted); }
.wb-growth b { display: block; font-size: 1.25rem; letter-spacing: -0.02em; }
.wb-growth span { font-size: 0.75rem; color: var(--workbench-text-muted); }
.wb-card { padding: 0.75rem 1rem; border-radius: calc(var(--workbench-radius) - 0.35rem); border: 1px solid var(--workbench-border); background: var(--workbench-surface-muted); margin-bottom: 0.5rem; font-size: 0.875rem; line-height: 1.65; }
.wb-card p { color: var(--workbench-text-muted); }
.wb-answer { color: var(--workbench-text) !important; }
</style>
