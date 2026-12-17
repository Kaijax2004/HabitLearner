<!--
新手引导问诊（注册后 5 屏，可跳过）
1 目标 → 2 失控场景 → 3 可用时间 → 4 生成 7 天计划预览（已有 killer 接口）→ 5 确认落库
文案草案待确认。
-->
<template>
<div class="onboarding">
<header class="ob-nav">
<RouterLink class="ob-brand" to="/dashboard">
<span class="ob-brand-mark"><Logo size="default" /></span>
<span><strong>习知</strong><small>HabitLearner</small></span>
</RouterLink>
<button type="button" class="ob-skip" @click="skip">跳过，先逛逛 →</button>
</header>

<main class="ob-main">
<ol class="ob-progress":aria-label="`第 ${step} 步，共 5 步`">
<li v-for="n in 5":key="n":class="{ active: n <= step}" />
</ol>
<p class="ob-step-label">第 {{ step}} / 5 步 · {{ stepTitles[step - 1]}}</p>

<!-- 1 目标 -->
<section v-if="step === 1">
<h1>先说一句：你想达成什么？</h1>
<p class="ob-lead"><!-- -->不用写得完美，一句话就行。后面会用它生成未来 7 天的计划。</p>
<div class="ob-chips">
<button v-for="g in goalPresets":key="g" type="button" class="ob-chip"
:class="{ selected: goal === g}" @click="goal = g">{{ g}}</button>
</div>
<label class="ob-field">
<span>或自己写</span>
<input v-model.trim="goal" type="text" maxlength="80" autocomplete="off"
placeholder="例如：3 个月过英语六级" @keyup.enter="canNext && next()">
</label>
<div class="ob-demo">
<p>还没想好？也可以先填示例数据逛一圈：</p>
<DemoDataButton />
</div>
</section>

<!-- 2 失控场景 -->
<section v-else-if="step === 2">
<h1>你通常在哪一步失控？</h1>
<p class="ob-lead"><!-- -->选最像你的一个，计划会针对它留好「救援」余地。</p>
<div class="ob-options">
<button v-for="s in scenes":key="s.key" type="button" class="ob-option"
:class="{ selected: scene === s.key}" @click="scene = s.key">
<strong>{{ s.title}}</strong>
<span>{{ s.body}}</span>
</button>
</div>
</section>

<!-- 3 可用时间 -->
<section v-else-if="step === 3">
<h1>每天能挤出多少时间？</h1>
<p class="ob-lead"><!-- -->按最差的那天估，别按状态最好的那天。少而稳，比多而崩强。</p>
<div class="ob-chips">
<button v-for="m in minutePresets":key="m" type="button" class="ob-chip"
:class="{ selected: minutes === m}" @click="minutes = m">{{ m}} 分钟/天</button>
</div>
<label class="ob-field">
<span>自定义（10–600 分钟）</span>
<input v-model.number="minutes" type="number" min="10" max="600" step="5" inputmode="numeric">
</label>
<p class="ob-field-label">主要在哪个时段推进？</p>
<div class="ob-chips">
<button v-for="slot in slots":key="slot.key" type="button" class="ob-chip"
:class="{ selected: preferredSlot === slot.key}" @click="preferredSlot = slot.key">{{ slot.label}}</button>
</div>
</section>

<!-- 4 生成预览 -->
<section v-else-if="step === 4">
<h1>你的 7 天计划长这样</h1>
<p class="ob-lead">
目标「{{ goal}}」· 每天 {{ clampedMinutes}} 分钟
<template v-if="preview">· {{ previewSource === 'ai'? 'AI 生成': (previewDegraded? `模板生成（${previewDegraded}）`: '模板生成（配置 AI 后更贴合）')}}</template>
</p>
<p v-if="busy" class="ob-state">正在生成计划预览…</p>
<div v-else-if="error" class="ob-error" role="alert">
<p>{{ error}}</p>
<button type="button" class="ob-btn ob-btn-ghost" @click="generatePreview">重新生成</button>
</div>
<div v-else-if="preview" class="ob-preview">
<article>
<h2>要养成的习惯</h2>
<ul><li v-for="h in preview.habits || []":key="h.name">{{ h.name}}</li></ul>
</article>
<article>
<h2>每天的时间块</h2>
<ul>
<li v-for="(t, i) in preview.dailyTemplate || []":key="i">
{{ t.slot}} · {{ t.title}}（{{ t.duration}} 分钟）
</li>
</ul>
</article>
<article v-if="preview.weeks?.length">
<h2>第一周重点</h2>
<p>{{ preview.weeks[0].focus}}：{{ (preview.weeks[0].tasks || []).join('；')}}</p>
</article>
<article v-if="preview.reviewCards?.length">
<h2>复习卡</h2>
<p>{{ preview.reviewCards.map((c) => c.title).join('、')}}</p>
</article>
<p class="ob-note">确认后会落库：建习惯、排好未来 7 天时间块、生成复习卡。之后哪天崩了，用失控救援捞回来。</p>
</div>
</section>

<!-- 5 确认 / 完成 -->
<section v-else>
<template v-if="!confirmed">
<h1>确认就开跑？</h1>
<p class="ob-lead"><!-- -->落库后今天就能在工作台看到第一块。不满意也没关系，计划随时可改，习惯可删。</p>
<ul class="ob-summary">
<li>目标：{{ goal}}</li>
<li>失控场景：{{ sceneTitle}}</li>
<li>投入：每天 {{ clampedMinutes}} 分钟 · {{ slotLabel}}</li>
</ul>
<p v-if="error" class="ob-error" role="alert">{{ error}}</p>
</template>
<template v-else>
<h1>计划已落库，今天就能开始。</h1>
<p class="ob-lead">{{ confirmMessage}}</p>
<div class="ob-done-actions">
<RouterLink class="ob-btn ob-btn-dark" to="/dashboard">去今日工作台</RouterLink>
<RouterLink class="ob-btn ob-btn-ghost" to="/weekly-report">看看成长周报卡</RouterLink>
</div>
<div class="ob-demo">
<p>想先看有数据的样子？</p>
<DemoDataButton />
</div>
</template>
</section>

<footer v-if="!confirmed" class="ob-footer">
<button v-if="step > 1" type="button" class="ob-btn ob-btn-ghost":disabled="busy" @click="step -= 1">上一步</button>
<span class="ob-spacer" />
<button v-if="step < 4" type="button" class="ob-btn ob-btn-dark":disabled="!canNext || busy" @click="next">
下一步
</button>
<button v-else-if="step === 4" type="button" class="ob-btn ob-btn-dark":disabled="!preview || busy" @click="step = 5">
就按这个来
</button>
<button v-else type="button" class="ob-btn ob-btn-dark":disabled="!preview || busy" @click="confirmPlan">
{{ busy? '落库中…': '确认落库，开始 7 天'}}
</button>
</footer>
</main>
</div>
</template>

<script setup>
import { computed, onMounted, ref} from 'vue'
import { useRoute, useRouter} from 'vue-router'
import Logo from '@/components/Logo.vue'
import DemoDataButton from '@/components/DemoDataButton.vue'
import { goalPlanPreview, goalPlanConfirm} from '@/api/workbench.js'
import { markOnboardingComplete} from '@/api/index.js'

const route = useRoute()
const router = useRouter()

const step = ref(1)
const stepTitles = ['目标', '失控场景', '可用时间', '7 天计划预览', '确认落库']
const goal = ref('')
const scene = ref('')
const minutes = ref(30)
const preferredSlot = ref('evening')
const preview = ref(null)
const previewSource = ref('')
const previewDegraded = ref('')
const busy = ref(false)
const error = ref('')
const confirmed = ref(false)
const confirmMessage = ref('')

// 预设与场景文案
const goalPresets = ['3 个月过英语六级', '考研上岸', '减脂 5 公斤', '学会前端开发', '每天读书 30 分钟']
const scenes = [
{ key: 'streak', title: '断一天就全放弃', body: '连续记录一断，就觉得「反正都崩了」'},
{ key: 'backlog', title: '积压越堆越不敢看', body: '逾期列表越长，越不想打开 App'},
{ key: 'fragment', title: '时间太碎，排不进去', body: '整块时间很少，只有零碎间隙'},
{ key: 'forget', title: '学完就忘，白学', body: '当时懂了，过一周全还回去'},
{ key: 'perfect', title: '计划太满，执行不了', body: '排的时候很燃，做的时候崩盘'}
]
const minutePresets = [15, 30, 60, 90]
const slots = [
{ key: 'morning', label: '早上'},
{ key: 'noon', label: '午间'},
{ key: 'evening', label: '晚上'}
]

const clampedMinutes = computed(() => Math.min(600, Math.max(10, Number(minutes.value) || 30)))
const sceneTitle = computed(() => scenes.find((s) => s.key === scene.value)?.title || '未选')
const slotLabel = computed(() => slots.find((s) => s.key === preferredSlot.value)?.label || '')
const canNext = computed(() => {
if (step.value === 1) return goal.value.trim().length >= 2
if (step.value === 2) return Boolean(scene.value)
if (step.value === 3) return clampedMinutes.value >= 10
return true
})

const composedGoal = computed(() => {
const parts = [goal.value.trim()]
if (sceneTitle.value!== '未选') parts.push(`（我的失控场景：${sceneTitle.value}，请留救援余地）`)
parts.push(`（主要在${slotLabel.value}推进）`)
return parts.join('')
})

const unwrap = (r) => {
if (!r?.success) throw new Error(r?.error || r?.message || '操作失败，请稍后重试。')
return r
}

const generatePreview = async () => {
busy.value = true
error.value = ''
preview.value = null
try {
const r = unwrap(await goalPlanPreview({
goal: composedGoal.value,
days: 7,
minutesPerDay: clampedMinutes.value
}))
preview.value = r.data.preview
previewSource.value = r.data.source || ''
previewDegraded.value = r.data.degraded || ''
} catch (e) {
error.value = `计划生成失败：${e.message} 可以重试，或先跳过问诊，之后在工作台的「一句话生成计划」里再生成。`
} finally {
busy.value = false
}
}

const next = () => {
if (!canNext.value) return
step.value += 1
if (step.value === 4) generatePreview()
}

const finishOnboarding = () => {
try {
markOnboardingComplete()
window.localStorage.setItem('habitlearner_onboarding_done', 'true')
window.localStorage.removeItem('habitlearner_onboarding_goal')
} catch { /* ignore */}
}

const confirmPlan = async () => {
if (!preview.value || busy.value) return
busy.value = true
error.value = ''
try {
const r = unwrap(await goalPlanConfirm(preview.value))
confirmed.value = true
confirmMessage.value = `${r.message || '计划已落库'}（习惯 ${r.data?.habits?.length?? 0} 个、时间块 ${r.data?.scheduledBlocks?? 0} 个、复习卡 ${r.data?.reviewCards?? 0} 张）。`
finishOnboarding()
} catch (e) {
error.value = `落库失败：${e.message} 预览还在，可以再点一次确认；或先跳过去工作台手动建。`
} finally {
busy.value = false
}
}

const skip = () => {
finishOnboarding()
const redirect = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
? route.query.redirect
: '/dashboard'
router.push(redirect)
}

onMounted(() => {
const fromQuery = typeof route.query.goal === 'string'? route.query.goal: ''
let fromStorage = ''
try { fromStorage = window.localStorage.getItem('habitlearner_onboarding_goal') || ''} catch { /* ignore */}
goal.value = (fromQuery || fromStorage).slice(0, 80)
})
</script>

<style scoped>
.onboarding {
--ob-bg: #f7f2ea; --ob-ink: #18181b; --ob-muted: #5f5a52; --ob-line: rgba(24,24,27,.14);
--ob-card: rgba(255,255,255,.72); --ob-dark: #18181b; --ob-on-dark: #faf7f1;
min-height: 100vh; background: var(--ob-bg); color: var(--ob-ink);
font-family: "Avenir Next", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}
:global(.dark).onboarding {
--ob-bg: #0c0c0e; --ob-ink: #fafafa; --ob-muted: #b8b4ac; --ob-line: rgba(255,255,255,.16);
--ob-card: rgba(255,255,255,.05); --ob-dark: #fafafa; --ob-on-dark: #18181b;
}
.ob-nav { display: flex; justify-content: space-between; align-items: center;
padding: 16px clamp(20px, 5vw, 48px); border-bottom: 1px solid var(--ob-line);}
.ob-brand { display: flex; gap: 10px; align-items: center; color: inherit; text-decoration: none;}
.ob-brand span:last-child { display: grid; line-height: 1.1;}
.ob-brand small { font-size: 10px; letter-spacing:.22em; text-transform: uppercase; color: var(--ob-muted);}
.ob-brand-mark { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 12px; background: #18181b; color: #fff; overflow: hidden;}
.ob-skip { min-height: 44px; padding: 10px 16px; border: none; background: transparent; color: var(--ob-muted);
font-size: 15px; font-weight: 600; cursor: pointer;}
.ob-skip:hover { color: var(--ob-ink);}
.ob-main { max-width: 760px; margin: 0 auto; padding: clamp(32px, 6vw, 64px) clamp(20px, 5vw, 40px) 72px;}
.ob-progress { list-style: none; display: flex; gap: 8px; margin: 0 0 12px; padding: 0;}
.ob-progress li { flex: 1; height: 5px; border-radius: 999px; background: var(--ob-line);}
.ob-progress li.active { background: #d8c5a1;}
.ob-step-label { font-size: 13px; letter-spacing:.12em; color: var(--ob-muted); margin: 0 0 28px;}
.ob-main h1 { font-size: clamp(30px, 5vw, 44px); line-height: 1.15; letter-spacing: -.02em; margin: 0 0 16px;
font-family: "Iowan Old Style", "Noto Serif SC", "Songti SC", serif;}
.ob-lead { color: var(--ob-muted); line-height: 1.85; font-size: 16px; margin: 0 0 28px;}
.ob-chips { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 24px;}
.ob-chip { min-height: 44px; padding: 10px 18px; border-radius: 999px; cursor: pointer;
border: 1px solid var(--ob-line); background: var(--ob-card); color: var(--ob-ink); font-size: 15px; font-weight: 600;}
.ob-chip.selected { background: var(--ob-dark); color: var(--ob-on-dark); border-color: transparent;}
.ob-field { display: grid; gap: 8px; font-size: 14px; font-weight: 600; margin-bottom: 24px;}
.ob-field input { min-height: 52px; padding: 13px 18px; border-radius: 16px; border: 1px solid var(--ob-line);
background: var(--ob-card); color: var(--ob-ink); font-size: 16px;}
.ob-field input:focus { outline: 2px solid #d8c5a1; outline-offset: 2px;}
.ob-field-label { font-size: 14px; font-weight: 600; margin: 0 0 12px;}
.ob-options { display: grid; gap: 12px;}
.ob-option { display: grid; gap: 5px; text-align: left; padding: 18px 20px; border-radius: 20px; cursor: pointer;
border: 1px solid var(--ob-line); background: var(--ob-card); color: var(--ob-ink); min-height: 44px;}
.ob-option strong { font-size: 17px;}
.ob-option span { color: var(--ob-muted); font-size: 14px; line-height: 1.6;}
.ob-option.selected { border-color: var(--ob-ink); box-shadow: inset 0 0 0 1px var(--ob-ink);}
.ob-demo { margin-top: 36px; padding-top: 24px; border-top: 1px dashed var(--ob-line); display: grid; gap: 12px;}
.ob-demo p { margin: 0; color: var(--ob-muted); font-size: 14px;}
.ob-state { color: var(--ob-muted); padding: 32px 0;}
.ob-error { border: 1px solid rgba(178,58,48,.4); background: rgba(178,58,48,.08); border-radius: 16px;
padding: 16px 18px; line-height: 1.7; display: grid; gap: 12px; justify-items: start;}
.ob-error p { margin: 0;}
.ob-preview { display: grid; gap: 14px;}
.ob-preview article { border: 1px solid var(--ob-line); border-radius: 20px; background: var(--ob-card); padding: 20px 22px;}
.ob-preview h2 { font-size: 16px; margin: 0 0 10px;}
.ob-preview ul { margin: 0; padding-left: 20px; line-height: 1.9;}
.ob-preview p { margin: 0; line-height: 1.85; color: var(--ob-muted);}
.ob-note { color: var(--ob-muted); font-size: 14px; line-height: 1.8;}
.ob-summary { line-height: 2; font-size: 16px; padding-left: 20px;}
.ob-done-actions { display: flex; gap: 12px; flex-wrap: wrap;}
.ob-footer { display: flex; gap: 12px; align-items: center; margin-top: 40px;}
.ob-spacer { flex: 1;}
.ob-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 48px;
padding: 12px 26px; border-radius: 999px; border: 1px solid var(--ob-line); background: transparent;
color: var(--ob-ink); font-weight: 700; font-size: 15px; cursor: pointer; text-decoration: none;}
.ob-btn-dark { background: var(--ob-dark); color: var(--ob-on-dark); border-color: transparent;}
.ob-btn:disabled { opacity:.45; cursor: default;}
</style>
