<!--
成长周报分享卡：优先 GET /workbench/weekly-report；
接口不存在（当前后端未实现）时兜底 GET /workbench/growth + GET /stats/overview?range=7d。
图片在本地 canvas 生成下载，不上传。
-->
<template>
<section class="weekly-card-wrap">
<div class="weekly-card" aria-label="成长周报卡预览">
<header>
<div>
<p class="wc-brand">习知 · HabitLearner</p>
<h3>我的成长周报</h3>
<p class="wc-range">{{ rangeLabel}}</p>
</div>
<span class="wc-badge">{{ sourceLabel}}</span>
</header>

<p v-if="loading" class="wc-state">正在汇总这一周…</p>
<template v-else>
<div class="wc-grid">
<div v-for="stat in stats":key="stat.label" class="wc-stat">
<strong>{{ stat.value}}</strong>
<span>{{ stat.label}}</span>
</div>
</div>
<p v-if="topHabit" class="wc-top">本周最稳：{{ topHabit}}</p>
<p v-else-if="isEmpty" class="wc-top">这一周还没有记录——完成第一次打卡或专注，下周这张卡就有内容了。</p>
<p class="wc-slogan"><!-- -->计划崩了，也能被捞回来。</p>
</template>
</div>

<EmptyState
v-if="!loading && emptyState"
compact
mark="周"
:title="emptyState.title || '本周还没有记录'"
:description="emptyState.description || '不用补作业：今天打一次卡或专注 10 分钟，周报就会动起来。'"
:primary-label="nextAction?.title || '今天先打一次卡'"
:primary-to="nextAction?.path || '/dashboard'"
secondary-label="做新手问诊"
secondary-to="/onboarding"
/>
<NextActionCard v-else-if="!loading && nextAction" :action="nextAction" />
<p v-if="error" class="wc-error" role="alert">{{ error}}</p>
<div class="wc-actions">
<button type="button" class="wc-btn wc-btn-dark":disabled="loading || drawing" @click="downloadPng">
{{ drawing? '生成图片中…': '下载分享图 (PNG)'}}
</button>
<button type="button" class="wc-btn":disabled="loading" @click="copyText">{{ copied? '已复制 ✓': '复制周报文案'}}</button>
<button type="button" class="wc-btn":disabled="loading" @click="load">刷新数据</button>
</div>
<canvas ref="canvasRef" class="wc-canvas" width="1080" height="1350" aria-hidden="true" />
</section>
</template>

<script setup>
import { computed, onMounted, ref} from 'vue'
import api from '@/api/index.js'
import { getGrowth} from '@/api/workbench.js'
import { getStatsOverview} from '@/api/stats.js'
import EmptyState from '@/components/EmptyState.vue'
import NextActionCard from '@/components/NextActionCard.vue'

const loading = ref(true)
const drawing = ref(false)
const copied = ref(false)
const error = ref('')
const source = ref('fallback')
const report = ref(null)
const canvasRef = ref(null)
const emptyState = ref(null)
const nextAction = ref(null)
const emit = defineEmits(['state'])

const dayKey = (d) => {
const x = new Date(d)
x.setMinutes(x.getMinutes() - x.getTimezoneOffset())
return x.toISOString().slice(0, 10)
}
const rangeLabel = computed(() => {
const end = new Date()
const start = new Date(Date.now() - 6 * 86400000)
return report.value?.rangeLabel || `${dayKey(start)} ~ ${dayKey(end)}`
})
const sourceLabel = computed(() => (source.value === 'weekly-report'? '周报接口': '成长+统计兜底'))

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) && v!== null && v!== undefined? Number(v): fallback)

const normalizeWeekly = (d) => ({
checkIns: num(d.habits?.totalCheckIns?? d.checkIns?? d.totalCheckIns),
focusMinutes: num(d.focus?.focusMinutes?? d.focusMinutes),
completedBlocks: num(d.schedule?.completedBlocks?? d.completedBlocks),
reviews: num(d.reviews?.count?? (typeof d.reviews === 'number'? d.reviews: undefined)?? d.reviewCount),
cardAccuracy: d.cardAccuracy?? d.reviewCards?.accuracy?? null,
maxStreak: num(d.habits?.maxStreak?? d.maxStreak?? d.longestStreak),
growthLevel: num(d.growth?.level?? d.growthLevel, 1),
topHabit: (d.habits?.perHabit?.[0]?.checkIns? d.habits.perHabit[0].name: '') || d.topHabit?.name || '',
rangeLabel: d.period?.label || d.rangeLabel || (d.period? `${d.period.startDate} ~ ${d.period.endDate}`: '')
})

const normalizeFallback = (growth, overview) => {
const habit = overview?.habit || {}
const pomodoro = overview?.pomodoro || {}
return {
checkIns: num(habit.totalCheckIns, num(growth?.totalCheckIns)),
focusMinutes: num(
pomodoro.totalFocusSeconds!= null? Math.round(pomodoro.totalFocusSeconds / 60): undefined,
num(growth?.focusMinutes)
),
completedBlocks: num(growth?.completedBlocks),
reviews: num(growth?.reviews),
cardAccuracy: growth?.cardAccuracy?? null,
maxStreak: num(habit.longestStreak, num(growth?.maxStreak)),
growthLevel: num(growth?.growth?.level, 1),
topHabit: habit.rankedHabits?.[0]?.name || '',
rangeLabel: overview?.period? `${overview.period.startDate} ~ ${overview.period.endDate}`: ''
}
}

const load = async () => {
loading.value = true
error.value = ''
try {
const weekly = await api.get('/workbench/weekly-report')
if (weekly?.success && weekly.data) {
source.value = 'weekly-report'
report.value = normalizeWeekly(weekly.data)
emptyState.value = weekly.data.emptyState || null
nextAction.value = weekly.data.nextAction || null
return
}
// 接口不存在/失败 → 现有 growth + stats 兜底（不把 404 当错误打扰用户）
const [growthRes, statsRes] = await Promise.all([getGrowth(), getStatsOverview({ range: '7d'})])
const growth = growthRes?.success? growthRes.data: null
const overview = statsRes?.success? statsRes.data: null
if (!growth &&!overview) {
throw new Error(growthRes?.error || statsRes?.error || '周报数据暂时拿不到，请稍后重试。')
}
source.value = 'fallback'
report.value = normalizeFallback(growth, overview)
emptyState.value = null
nextAction.value = growth?.nextAction || null
} catch (e) {
error.value = e?.message || '周报数据暂时拿不到，请稍后重试。'
report.value = normalizeFallback(null, null)
} finally {
loading.value = false
emit('state', { empty: !!emptyState.value || isEmpty.value, error: !!error.value })
}
}

const stats = computed(() => {
const r = report.value || {}
return [
{ label: '本周打卡', value: `${num(r.checkIns)} 次`},
{ label: '专注时长', value: `${num(r.focusMinutes)} 分钟`},
{ label: '完成时间块', value: `${num(r.completedBlocks)} 个`},
{ label: '复盘', value: `${num(r.reviews)} 篇`},
{ label: '复习正确率', value: r.cardAccuracy == null? '—': `${r.cardAccuracy}%`},
{ label: '最长连续', value: `${num(r.maxStreak)} 天`}
]
})
const topHabit = computed(() => report.value?.topHabit || '')
const isEmpty = computed(() => stats.value.every((s) => /^0/.test(s.value) || s.value === '—'))

const shareText = computed(() => {
const lines = stats.value.map((s) => `${s.label} ${s.value}`).join(' · ')
return `${lines}${topHabit.value? ` · 本周最稳：${topHabit.value}`: ''}。计划崩了，也能被捞回来。`
})

const copyText = async () => {
try {
await navigator.clipboard.writeText(shareText.value)
copied.value = true
window.setTimeout(() => { copied.value = false}, 2000)
} catch {
error.value = '复制失败，请手动选中卡片文字复制。'
}
}

const downloadPng = async () => {
const canvas = canvasRef.value
if (!canvas) return
drawing.value = true
try {
const ctx = canvas.getContext('2d')
const W = canvas.width
const H = canvas.height
ctx.fillStyle = '#f7f2ea'
ctx.fillRect(0, 0, W, H)
ctx.fillStyle = '#18181b'
ctx.fillRect(0, 0, W, 14)
ctx.fillStyle = '#d8c5a1'
ctx.beginPath(); ctx.arc(W - 150, 190, 110, 0, Math.PI * 2); ctx.fill()

ctx.fillStyle = '#5f5a52'
ctx.font = '600 34px "PingFang SC", "Microsoft YaHei", sans-serif'
ctx.fillText('习知 · HabitLearner', 90, 130)
ctx.fillStyle = '#18181b'
ctx.font = '700 84px "Noto Serif SC", "Songti SC", serif'
ctx.fillText('我的成长周报', 90, 240)
ctx.fillStyle = '#5f5a52'
ctx.font = '400 36px "PingFang SC", "Microsoft YaHei", sans-serif'
ctx.fillText(rangeLabel.value, 90, 310)

const cellW = (W - 180 - 30) / 2
stats.value.forEach((stat, i) => {
const x = 90 + (i % 2) * (cellW + 30)
const y = 390 + Math.floor(i / 2) * 215
ctx.fillStyle = 'rgba(255,255,255,.78)'
ctx.beginPath(); ctx.roundRect(x, y, cellW, 180, 28); ctx.fill()
ctx.fillStyle = '#18181b'
ctx.font = '800 58px "PingFang SC", "Microsoft YaHei", sans-serif'
ctx.fillText(stat.value, x + 36, y + 82)
ctx.fillStyle = '#5f5a52'
ctx.font = '400 34px "PingFang SC", "Microsoft YaHei", sans-serif'
ctx.fillText(stat.label, x + 36, y + 138)
})

let y = 390 + 3 * 215 + 30
if (topHabit.value) {
ctx.fillStyle = '#18181b'
ctx.font = '600 40px "PingFang SC", "Microsoft YaHei", sans-serif'
ctx.fillText(`本周最稳：${topHabit.value}`.slice(0, 24), 90, y)
y += 76
}
ctx.fillStyle = '#5f5a52'
ctx.font = '400 38px "Noto Serif SC", "Songti SC", serif'
ctx.fillText('计划崩了，也能被捞回来。', 90, Math.min(y + 20, H - 80))

const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
if (!blob) throw new Error('图片生成失败，请重试。')
const url = URL.createObjectURL(blob)
const a = document.createElement('a')
a.href = url
a.download = `habitlearner-weekly-${dayKey(new Date())}.png`
a.click()
window.setTimeout(() => URL.revokeObjectURL(url), 4000)
} catch (e) {
error.value = e?.message || '图片生成失败，请重试。'
} finally {
drawing.value = false
}
}

onMounted(load)
defineExpose({ load})
</script>

<style scoped>
.weekly-card-wrap { display: grid; gap: 16px; max-width: 560px;}
.weekly-card { border-radius: var(--radius-xl); padding: 30px; color: var(--ink);
background: linear-gradient(150deg, #fbf7ef, #f1e8d8); border: 1px solid rgba(24,24,27,.12);
box-shadow: var(--shadow-3);}
.weekly-card header { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start;}
.wc-brand { margin: 0; font-size: 12px; font-weight: 700; letter-spacing:.18em; color: var(--ink-soft);}
.weekly-card h3 { margin: 10px 0 6px; font-size: 32px;
font-family: "Iowan Old Style", "Noto Serif SC", "Songti SC", serif;}
.wc-range { margin: 0; color: var(--ink-soft); font-size: 14px;}
.wc-badge { font-size: 12px; border: 1px solid rgba(24,24,27,.18); border-radius: 999px; padding: 4px 12px; white-space: nowrap;}
.wc-state { color: var(--ink-soft); padding: 32px 0;}
.wc-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 24px;}
.wc-stat { background: rgba(255,255,255,.72); border-radius: var(--radius-lg); padding: 16px 18px; display: grid; gap: 4px;}
.wc-stat strong { font-size: 24px;}
.wc-stat span { font-size: 13px; color: var(--ink-soft);}
.wc-top { margin: 18px 0 0; font-weight: 600; line-height: 1.7;}
.wc-slogan { margin: 22px 0 0; color: var(--ink-soft);
font-family: "Iowan Old Style", "Noto Serif SC", "Songti SC", serif; font-size: 17px;}
.wc-error { margin: 0; color: #b23a30; font-size: 14px;}
.wc-actions { display: flex; gap: 10px; flex-wrap: wrap;}
.wc-btn { min-height: 44px; padding: 10px 20px; border-radius: 999px; cursor: pointer;
border: 1px solid rgba(127,127,127,.45); background: transparent; color: inherit; font-weight: 700; font-size: 14px;}
.wc-btn-dark { background: var(--ink); color: var(--paper); border-color: transparent;}
.wc-btn:disabled { opacity:.5; cursor: default;}
.wc-canvas { display: none;}
@media (max-width: 480px) {.wc-grid { grid-template-columns: 1fr 1fr;}.weekly-card { padding: 22px;}}
</style>
