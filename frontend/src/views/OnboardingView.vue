<!--
新手问诊五问（注册后，可跳过）
1 目标类型+目标 → 2 当前水平 → 3 失控场景 → 4 可用时间（按最差天）→ 5 作息时段
→ 6 生成 7 天梯度预览（每天最小版+正常版+救援预案，AI 个性化、规则兜底）→ 7 确认落库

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
<ol class="ob-progress":aria-label="`第 ${step} 步，共 7 步`">
<li v-for="n in 7":key="n":class="{ active: n <= step, done: n < step}">
<button v-if="n < step && !confirmed" type="button" class="ob-progress-btn"
:aria-label="`回到第 ${n} 步：${stepTitles[n - 1]}`" @click="goStep(n)" />
</li>
</ol>
<p class="ob-step-label">第 {{ step}} / 7 步 · {{ stepTitles[step - 1]}} · 已完成 {{ Math.round(((step - 1) / 7) * 100)}}%
<span v-if="step < 7">· 还剩 {{ 7 - step}} 步，约 {{ remainingMinutes}} 分钟</span>
<span v-else>· 最后一步</span>
</p>
<p v-if="draftRestored && step === 1" class="ob-draft-note" role="status">已恢复你上次填到一半的问诊草稿，接着填就行；想重来就直接改下面的内容。</p>

<!-- 1 目标 -->
<section v-if="step === 1">
<h1>先说一句：你想达成什么？</h1>
<p class="ob-lead"><!-- -->五问约 90 秒：先选目标类型，再用一句话说清目标。后面会按你的水平和最差那天的时间，生成未来 7 天梯度计划。</p>
<p class="ob-field-label">目标类型</p>
<div class="ob-chips" role="radiogroup" aria-label="目标类型">
<button v-for="t in goalTypes" :key="t.key" type="button" class="ob-chip" role="radio"
:aria-checked="goalType === t.key" :class="{ selected: goalType === t.key }" @click="goalType = t.key">{{ t.label}}<small class="ob-chip-hint">{{ t.hint}}</small></button>
</div>
<div v-for="group in goalPresetGroups":key="group.label" class="ob-preset-group">
<p class="ob-preset-label">{{ group.label}}</p>
<div class="ob-chips">
<button v-for="g in group.items":key="g" type="button" class="ob-chip"
:class="{ selected: goal === g}" @click="goal = g">{{ g}}</button>
</div>
</div>
<label class="ob-field">
<span>或自己写 <small class="ob-count">{{ goal.length}} / 80</small></span>
<input v-model.trim="goal" type="text" maxlength="80" autocomplete="off"
placeholder="例如：3 个月过英语六级" @keyup.enter="canNext && next()">
</label>
<p v-if="goal.length === 1" class="ob-hint" role="status">再多写一个字就能继续了——写成「多久 + 达成什么」效果最好。</p>
<p v-else-if="goal.length >= 2" class="ob-hint ob-hint-ok" role="status">好，这个目标够用了。点「下一步」说说你现在的水平。</p>
<p v-else class="ob-hint">实在没想好？<button type="button" class="ob-inline-btn" @click="fillExampleGoal">用示例目标走一遍流程</button>，生成后随时可改、可删，不会锁死你。</p>
<ol class="ob-roadmap" aria-label="接下来会发生什么">
<li v-for="(r, i) in roadmap":key="r.title"><span>{{ i + 1}}</span><div><strong>{{ r.title}}</strong><small>{{ r.body}}</small></div></li>
</ol>
<div class="ob-demo">
<p>还没想好？也可以先填示例数据逛一圈：</p>
<DemoDataButton />
</div>
</section>

<!-- 2 当前水平 -->
<section v-else-if="step === 2">
<h1>你现在到哪一步了？</h1>
<p class="ob-lead"><!-- -->水平决定 7 天梯度的起点：零基础前两天只做保底量，有基础直接接近目标量。</p>
<div class="ob-options">
<button v-for="l in levels" :key="l.key" type="button" class="ob-option"
:class="{ selected: level === l.key }" @click="level = l.key">
<strong>{{ l.label}}</strong>
<span>{{ l.hint}}</span>
<small class="ob-option-rescue">梯度：第 1 天约 {{ Math.round(l.factors[0] * 100)}}% 量 → 第 7 天 {{ Math.round(l.factors[6] * 100)}}% 量</small>
</button>
</div>
<p v-if="level" class="ob-hint ob-hint-ok" role="status">选好了。下一步选你最容易失控的场景。</p>
</section>

<!-- 3 失控场景 -->
<section v-else-if="step === 3">
<h1>你通常在哪一步失控？</h1>
<p class="ob-lead"><!-- -->选最像你的一个，计划会针对它留好「救援」余地。</p>
<div class="ob-options">
<button v-for="s in scenes":key="s.key" type="button" class="ob-option"
:class="{ selected: scene === s.key}" @click="scene = s.key">
<strong>{{ s.title}}</strong>
<span>{{ s.body}}</span>
<small class="ob-option-rescue">救援策略：{{ s.rescue}}</small>
</button>
</div>
<p class="ob-hint">都不太像、或还没感觉？
<button type="button" class="ob-inline-btn" @click="scene = 'none'">先不选，边用边看</button>
——之后在工作台的「失控救援」里随时能救，不影响生成计划。</p>
<p v-if="scene" class="ob-hint ob-hint-ok" role="status">选好了。下一步定每天投入多少时间，按最差的那天估。</p>
</section>

<!-- 4 可用时间（按最差天） -->
<section v-else-if="step === 4">
<h1>每天能挤出多少时间？</h1>
<p class="ob-lead"><!-- -->按最差的那天估，别按状态最好的那天。少而稳，比多而崩强。</p>
<div class="ob-chips">
<button v-for="m in minutePresets":key="m" type="button" class="ob-chip"
:class="{ selected: minutes === m}" @click="minutes = m">{{ m}} 分钟/天<template v-if="m === 30"> · 新手推荐</template></button>
</div>
<p class="ob-hint">{{ minuteHint}} 一周合计约 {{ clampedMinutes * 7}} 分钟（{{ (clampedMinutes * 7 / 60).toFixed(1)}} 小时）。</p>
<p v-if="clampedMinutes > 180" class="ob-hint ob-hint-warn" role="status">提醒：每天超过 3 小时对新手很容易第三天就崩。可以先填小一点，跑顺了再在计划里加量。</p>
<label class="ob-field">
<span>自定义（10–600 分钟）</span>
<input v-model.number="minutes" type="number" min="10" max="600" step="5" inputmode="numeric">
</label>
<p class="ob-hint">这是按最差那天估的量，7 天梯度不会超过它。下一步定作息时段。</p>
</section>

<!-- 5 作息时段 -->
<section v-else-if="step === 5">
<h1>你的作息是哪种？</h1>
<p class="ob-lead"><!-- -->计划会把每天那一块锚到你真正有空的时段，而不是理想时段。</p>
<div class="ob-options">
<button v-for="sc in schedules" :key="sc.key" type="button" class="ob-option"
:class="{ selected: schedule === sc.key }" @click="schedule = sc.key">
<strong>{{ sc.label}} · {{ sc.slot}} {{ sc.time}}</strong>
<span>{{ sc.hint}}</span>
</button>
</div>
<p class="ob-hint">下一步会按「{{ goalTypeLabel}} · {{ goal || '你的目标'}} · {{ levelLabel}} · 每天 {{ clampedMinutes}} 分钟（最差天）· {{ scheduleLabel}}」生成 7 天梯度预览，先看再决定落不落库。</p>
</section>

<!-- 6 生成预览 -->
<section v-else-if="step === 6">
<h1>你的 7 天计划长这样</h1>
<p class="ob-lead">
目标「{{ goal}}」· 每天 {{ clampedMinutes}} 分钟
<template v-if="preview">· {{ previewSource === 'ai' ? 'AI 在规则骨架上个性化' : (previewDegraded ? `规则生成（${previewDegraded}）` : '规则生成（配置 AI 后更贴合）')}}</template>
</p>
<div v-if="busy" class="ob-state" role="status" aria-live="polite">
<p>{{ loadingText}}</p>
<div class="ob-skeleton" aria-hidden="true"><span /><span /><span /></div>
<p class="ob-hint">生成的是预览，还没落库；不满意可以返回改目标或时间，重新生成。</p>
</div>
<div v-else-if="error" class="ob-error" role="alert">
<p>{{ error}}</p>
<div class="ob-done-actions">
<button type="button" class="ob-btn ob-btn-ghost" @click="generatePreview">重新生成</button>
<button type="button" class="ob-btn ob-btn-ghost" @click="goStep(1)">返回改目标</button>
<RouterLink class="ob-btn ob-btn-ghost" to="/plan">先手动建计划</RouterLink>
<RouterLink class="ob-btn ob-btn-ghost" to="/habit/create">先建一个习惯</RouterLink>
</div>
</div>
<div v-else-if="preview" class="ob-preview">
<p class="ob-preview-count" role="status">将为你建好：习惯 {{ preview.habits?.length || 0}} 个 · 每天时间块 {{ preview.dailyTemplate?.length || 0}} 块 · 复习卡 {{ preview.reviewCards?.length || 0}} 张。落库前什么都不会改动你的账号。</p>
<article>
<h2>要养成的习惯 <small>落库后在今日工作台打卡</small></h2>
<ul v-if="preview.habits?.length"><li v-for="h in preview.habits":key="h.name">{{ h.name}}</li></ul>
<EmptyState v-else mark="习" title="这次没生成习惯" description="没关系，落库后可在工作台点「建习惯」自己加一个最小的，比如每天 10 分钟。" primary-label="去建第一个习惯" primary-to="/habit/create" />
</article>
<article>
<h2>每天的时间块 <small>落库后排进未来 7 天，点开就能专注</small></h2>
<ul v-if="preview.dailyTemplate?.length">
<li v-for="(t, i) in preview.dailyTemplate":key="i">
{{ t.slot}} · {{ t.title}}（{{ t.duration}} 分钟）
</li>
</ul>
<EmptyState v-else mark="时" title="这次没排时间块" description="可以返回把每天分钟数调大一点重新生成，或落库后在计划页手动排。" primary-label="返回改时间" @primary="goStep(4)" />
</article>
<article v-if="preview.gradientDays?.length">
<h2>7 天梯度 <small>前 2 天保底、中间加量、末 2 天接近目标量；崩了做最小版+救援预案</small></h2>
<ol class="ob-gradient">
<li v-for="d in preview.gradientDays" :key="d.day">
<strong>第 {{ d.day}} 天 · {{ d.focus}}</strong>
<span>{{ d.slot}} {{ d.time}}</span>
<p>正常版：{{ d.normal.title}}（{{ d.normal.minutes}} 分钟）</p>
<p>最小版：{{ d.minimum.title}}（{{ d.minimum.minutes}} 分钟）</p>
<p class="ob-gradient-rescue">救援预案：{{ d.rescue}}</p>
</li>
</ol>
</article>
<article v-if="preview.weeks?.length">
<h2>第一周重点</h2>
<p>{{ preview.weeks[0].focus}}：{{ (preview.weeks[0].tasks || []).join('；')}}</p>
</article>
<article v-if="preview.reviewCards?.length">
<h2>复习卡</h2>
<p>{{ preview.reviewCards.map((c) => c.title).join('、')}}</p>
</article>
<p class="ob-note">确认后会落库：建习惯、排好未来 7 天时间块、生成复习卡。之后哪天崩了，在今日工作台往下找到「失控救援」捞回来；学过的内容会变成复习卡到期提醒你。</p>
<div class="ob-done-actions">
<button type="button" class="ob-btn ob-btn-ghost":disabled="busy" @click="generatePreview">不满意，重新生成一版</button>
<button type="button" class="ob-btn ob-btn-ghost" @click="goStep(1)">改目标</button>
<button type="button" class="ob-btn ob-btn-ghost" @click="goStep(4)">改时间</button>
</div>
</div>
</section>

<!-- 7 确认 / 完成 -->
<section v-else>
<template v-if="!confirmed">
<h1>确认就开跑？</h1>
<p class="ob-lead"><!-- -->落库后今天就能在工作台看到第一块。不满意也没关系，计划随时可改，习惯可删。</p>
<ul class="ob-summary">
<li>目标：{{ goalTypeLabel}} · {{ goal}}</li>
<li>当前水平：{{ levelLabel}}</li>
<li>失控场景：{{ sceneTitle}}</li>
<li>投入：每天 {{ clampedMinutes}} 分钟（按最差天）· {{ scheduleLabel}}（一周约 {{ (clampedMinutes * 7 / 60).toFixed(1)}} 小时）</li>
</ul>
<ol class="ob-roadmap" aria-label="确认后会发生什么">
<li v-for="(r, i) in afterConfirm":key="r.title"><span>{{ i + 1}}</span><div><strong>{{ r.title}}</strong><small>{{ r.body}}</small></div></li>
</ol>
<p class="ob-hint">后悔了也没关系：计划随时可改、习惯可删、时间块可顺延。先跑起来，比排得完美重要。</p>
<p v-if="error" class="ob-error" role="alert">{{ error}}</p>
</template>
<template v-else>
<div class="ob-celebrate" aria-hidden="true"><span v-for="n in 14":key="n" :style="{ '--i': n }" /></div>
<p class="ob-done-badge" role="status">✓ 第一个闭环已建好</p>
<h1>计划已落库，今天就能开始。</h1>
<p class="ob-lead">{{ confirmMessage}}</p>
<p class="ob-hint">不用一次全做完。按下面顺序走，今天只做第 1 件就够了：</p>
<ol class="ob-next-cards">
<li v-for="(c, i) in nextCards":key="c.title">
<span class="ob-next-num">{{ i + 1}}</span>
<div><strong>{{ c.title}}</strong><p>{{ c.body}}</p></div>
<RouterLink class="ob-btn" :class="i === 0 ? 'ob-btn-dark' : 'ob-btn-ghost'" :to="c.to">{{ c.cta}}</RouterLink>
</li>
</ol>
<div class="ob-done-actions">
<button type="button" class="ob-btn ob-btn-ghost" @click="restart">再为另一个目标生成一版</button>
<RouterLink class="ob-btn ob-btn-ghost" to="/guide">看 3 分钟上手指南</RouterLink>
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
<span v-if="step < 6 && !canNext" class="ob-footer-hint">{{ nextBlockedHint}}</span>
<button v-if="step < 6" type="button" class="ob-btn ob-btn-dark":disabled="!canNext || busy" @click="next">
{{ nextLabel}}
</button>
<button v-else-if="step === 6" type="button" class="ob-btn ob-btn-dark":disabled="!preview || busy" @click="step = 5">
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
import { computed, onBeforeUnmount, onMounted, ref, watch} from 'vue'
import { useRoute, useRouter} from 'vue-router'
import Logo from '@/components/Logo.vue'
import DemoDataButton from '@/components/DemoDataButton.vue'
import EmptyState from '@/components/EmptyState.vue'
import { goalPlanPreview, goalPlanConfirm} from '@/api/workbench.js'
import { markOnboardingComplete} from '@/api/index.js'
import { GOAL_TYPES, LEVELS, SCHEDULES, buildRulePlan } from '@/utils/onboardingPlan.js'

const route = useRoute()
const router = useRouter()

const step = ref(1)
const stepTitles = ['目标类型', '当前水平', '失控场景', '可用时间', '作息时段', '7 天梯度预览', '确认落库']
const goal = ref('')
const goalType = ref('habit')
const level = ref('')
const scene = ref('')
const minutes = ref(30)
const schedule = ref('evening')
const goalTypes = GOAL_TYPES
const levels = LEVELS
const schedules = SCHEDULES
const preview = ref(null)
const previewSource = ref('')
const previewDegraded = ref('')
const busy = ref(false)
const error = ref('')
const confirmed = ref(false)
const confirmMessage = ref('')
const draftRestored = ref(false)
const loadingStage = ref(0)
let loadingTimer = null
const loadingTexts = ['正在把目标拆成 7 天能做完的小块…', '正在给失控场景留救援余地…', '正在排每天的时间块和复习卡…', '快好了，预览马上出来…']
const loadingText = computed(() => loadingTexts[Math.min(loadingStage.value, loadingTexts.length - 1)])
const remainingMinutes = computed(() => Math.max(1, Math.ceil((7 - step.value) / 2)))

// 预设与场景文案
const goalPresetGroups = [
{ label: '学习考试', items: ['3 个月过英语六级', '考研上岸', '每天背 30 个单词', '读完一本专业书']},
{ label: '健康生活', items: ['减脂 5 公斤', '每天运动 20 分钟', '23 点前睡觉']},
{ label: '技能工作', items: ['学会前端开发', '每天读书 30 分钟', '写完毕业论文初稿']}
]
const roadmap = [
{ title: '五问问诊', body: '目标类型、水平、失控场景、最差天时间、作息，约 90 秒'},
{ title: '看 7 天梯度', body: '每天最小版 + 正常版 + 救援预案，先看再定'},
{ title: '确认落库', body: '今天就能在工作台开始第一块'}
]
const afterConfirm = [
{ title: '习惯建好', body: '今天起在今日工作台打卡，断一天也不清零'},
{ title: '未来 7 天排好', body: '时间块点开就能进专注，时长自动带过去'},
{ title: '复习卡生成', body: '到期会在工作台提醒你，答对拉长间隔'},
{ title: '崩了有救援', body: '工作台「失控救援」把积压压成最小版或顺延'}
]
const nextCards = [
{ title: '去今日工作台，看今天第一块', body: '只做今天这一小块，做完打勾，节奏就起来了。', cta: '去今日工作台', to: '/dashboard'},
{ title: '开始第一次专注', body: '把第一块带进番茄专注，做完自动回写计划，不用重复记录。', cta: '开始专注', to: '/focus'},
{ title: '晚上花 2 分钟复盘', body: '用今天的真实数据起草，你改两句就能存；没做完的变成明天候选。', cta: '去复盘', to: '/review'},
{ title: '哪天崩了，先救援别删计划', body: '回今日工作台往下找「失控救援」，把积压压成最小版或顺延明天。', cta: '回工作台救援', to: '/dashboard'},
{ title: '一周后看成长周报', body: '打卡、专注、复习正确率汇成一张卡，现在也可以先看它长什么样。', cta: '看成长周报', to: '/weekly-report'}
]
const scenes = [
{ key: 'streak', title: '断一天就全放弃', body: '连续记录一断，就觉得「反正都崩了」', rescue: '断了不清零，先用 10 分钟最小版把节奏接上'},
{ key: 'backlog', title: '积压越堆越不敢看', body: '逾期列表越长，越不想打开 App', rescue: '积压自动压缩 + 顺延，不让你对着红字发呆'},
{ key: 'fragment', title: '时间太碎，排不进去', body: '整块时间很少，只有零碎间隙', rescue: '拆成 10–15 分钟小块，塞进间隙也能推进'},
{ key: 'forget', title: '学完就忘，白学', body: '当时懂了，过一周全还回去', rescue: '学完生成复习卡，按遗忘曲线回来考你'},
{ key: 'perfect', title: '计划太满，执行不了', body: '排的时候很燃，做的时候崩盘', rescue: '每天只排保底量，状态好再加，不预支明天'}
]
const minutePresets = [15, 30, 60, 90]
const minuteHint = computed(() => {
const m = clampedMinutes.value
if (m <= 15) return '保底档：再忙也能做完，适合先把习惯立住。'
if (m <= 30) return '新手推荐档：一个番茄钟左右，坚持一周就能看到节奏。'
if (m <= 60) return '进阶档：适合有明确考试/截止日期时。'
return '冲刺档：确认这是最差那天也能做到的量，再继续。'
})
const nextLabel = computed(() => ['下一步：当前水平', '下一步：失控场景', '下一步：可用时间', '下一步：作息时段', '生成我的 7 天梯度'][step.value - 1] || '下一步')
const nextBlockedHint = computed(() => {
if (step.value === 1) return '先选目标类型，再选示例或自己写至少 2 个字'
if (step.value === 2) return '选最接近你现状的水平'
if (step.value === 3) return '选一个最像你的，或点「先不选」'
return ''
})

const clampedMinutes = computed(() => Math.min(600, Math.max(10, Number(minutes.value) || 30)))
const sceneTitle = computed(() => (scene.value === 'none' ? '先不选，边用边看' : scenes.find((s) => s.key === scene.value)?.title || '未选'))
const goalTypeLabel = computed(() => goalTypes.find((t) => t.key === goalType.value)?.label || '')
const levelLabel = computed(() => levels.find((l) => l.key === level.value)?.label || '未选')
const scheduleLabel = computed(() => {
const sc = schedules.find((item) => item.key === schedule.value)
return sc ? `${sc.label} · ${sc.slot} ${sc.time}` : ''
})
const canNext = computed(() => {
if (step.value === 1) return Boolean(goalType.value) && goal.value.trim().length >= 2
if (step.value === 2) return Boolean(level.value)
if (step.value === 3) return Boolean(scene.value)
if (step.value === 4) return clampedMinutes.value >= 10
if (step.value === 5) return Boolean(schedule.value)
return true
})

const composedGoal = computed(() => {
const parts = [`【${goalTypeLabel.value}】${goal.value.trim()}`]
parts.push(`（当前水平：${levelLabel.value}）`)
if (scene.value && scene.value !== 'none') parts.push(`（我的失控场景：${sceneTitle.value}，请留救援余地）`)
parts.push(`（可用时间按最差天估，每天 ${clampedMinutes.value} 分钟；作息：${scheduleLabel.value}）`)
parts.push('（请生成 7 天梯度：前 2 天最小版保底、中间加量、末 2 天接近目标量，每天带最小版+正常版+救援预案）')
return parts.join('')
})

const rulePreview = () => buildRulePlan({
goal: goal.value.trim(),
goalType: goalType.value,
level: level.value || 'beginner',
scene: scene.value || 'none',
minutes: clampedMinutes.value,
schedule: schedule.value
})

const unwrap = (r) => {
if (!r?.success) throw new Error(r?.error || r?.message || '操作失败，请稍后重试。')
return r
}

const generatePreview = async () => {
busy.value = true
error.value = ''
preview.value = null
loadingStage.value = 0
clearInterval(loadingTimer)
loadingTimer = setInterval(() => { loadingStage.value += 1 }, 1600)
const skeleton = rulePreview()
try {
const r = unwrap(await goalPlanPreview({
goal: composedGoal.value,
days: 7,
minutesPerDay: clampedMinutes.value,
goalType: goalType.value,
level: level.value,
scene: scene.value,
schedule: schedule.value,
ruleSkeleton: skeleton.gradientDays
}))
// AI 在规则骨架上个性化：梯度结构以规则为准，习惯/时间块/复习卡用 AI 版（缺失则补规则版）
preview.value = {
...skeleton,
...(r.data.preview || {}),
gradientDays: r.data.preview?.gradientDays?.length ? r.data.preview.gradientDays : skeleton.gradientDays,
habits: r.data.preview?.habits?.length ? r.data.preview.habits : skeleton.habits,
dailyTemplate: r.data.preview?.dailyTemplate?.length ? r.data.preview.dailyTemplate : skeleton.dailyTemplate,
reviewCards: r.data.preview?.reviewCards?.length ? r.data.preview.reviewCards : skeleton.reviewCards
}
previewSource.value = r.data.source || ''
previewDegraded.value = r.data.degraded || ''
} catch (e) {
// 规则兜底同结构：AI 不可用也能预览并落库，不把新手卡在生成失败
preview.value = skeleton
previewSource.value = 'rule'
previewDegraded.value = `AI 暂不可用（${e.message}），已用规则引擎生成`
} finally {
busy.value = false
clearInterval(loadingTimer)
}
}

const goStep = (n) => {
if (busy.value || confirmed.value) return
error.value = ''
step.value = n
}

const fillExampleGoal = () => { goal.value = '3 个月过英语六级' }

const restart = () => {
confirmed.value = false
confirmMessage.value = ''
preview.value = null
error.value = ''
goal.value = ''
goalType.value = 'habit'
level.value = ''
scene.value = ''
schedule.value = 'evening'
step.value = 1
}

const next = () => {
if (!canNext.value) return
step.value += 1
if (step.value === 6) generatePreview()
}

const DRAFT_KEY = 'habitlearner_onboarding_draft'
const saveDraft = () => {
try {
window.localStorage.setItem(DRAFT_KEY, JSON.stringify({
goal: goal.value, goalType: goalType.value, level: level.value, scene: scene.value,
minutes: minutes.value, schedule: schedule.value, step: Math.min(step.value, 5)
}))
} catch { /* ignore */}
}
watch([goal, goalType, level, scene, minutes, schedule, step], () => { if (!confirmed.value) saveDraft() })

const finishOnboarding = (clearDraft = false) => {
try {
markOnboardingComplete()
window.localStorage.setItem('habitlearner_onboarding_done', 'true')
window.localStorage.removeItem('habitlearner_onboarding_goal')
if (clearDraft) window.localStorage.removeItem(DRAFT_KEY)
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
finishOnboarding(true)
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
if (!goal.value) {
try {
const draft = JSON.parse(window.localStorage.getItem(DRAFT_KEY) || 'null')
if (draft && (draft.goal || draft.scene)) {
goal.value = String(draft.goal || '').slice(0, 80)
goalType.value = draft.goalType || 'habit'
level.value = draft.level || ''
scene.value = draft.scene || ''
minutes.value = Number(draft.minutes) || 30
schedule.value = draft.schedule || draft.preferredSlot || 'evening'
step.value = Math.min(Math.max(Number(draft.step) || 1, 1), 5)
draftRestored.value = true
}
} catch { /* ignore */}
}
})

onBeforeUnmount(() => clearInterval(loadingTimer))
</script>

<style scoped>
.onboarding {
--ob-bg: var(--paper-warm); --ob-ink: var(--ink); --ob-muted: var(--ink-soft); --ob-line: rgba(24,24,27,.14);
--ob-card: rgba(255,255,255,.72); --ob-dark: var(--ink); --ob-on-dark: var(--paper);
min-height: 100vh; background: var(--ob-bg); color: var(--ob-ink);
font-family: "Avenir Next", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}
:global(.dark).onboarding {
--ob-bg: #0c0c0e; --ob-ink: var(--paper-white); --ob-muted: #b8b4ac; --ob-line: rgba(255,255,255,.16);
--ob-card: rgba(255,255,255,.05); --ob-dark: var(--paper-white); --ob-on-dark: var(--ink);
}
.ob-nav { display: flex; justify-content: space-between; align-items: center;
padding: 16px clamp(20px, 5vw, 48px); border-bottom: 1px solid var(--ob-line);}
.ob-brand { display: flex; gap: 10px; align-items: center; color: inherit; text-decoration: none;}
.ob-brand span:last-child { display: grid; line-height: 1.1;}
.ob-brand small { font-size: 11px; letter-spacing:.22em; text-transform: uppercase; color: var(--ob-muted);}
.ob-brand-mark { display: grid; place-items: center; width: 40px; height: 40px; border-radius: var(--radius-md); background: var(--ink); color: var(--white); overflow: hidden;}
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
.ob-field input { min-height: 52px; padding: 13px 18px; border-radius: var(--radius-lg); border: 1px solid var(--ob-line);
background: var(--ob-card); color: var(--ob-ink); font-size: 16px;}
.ob-field input:focus { outline: 2px solid #d8c5a1; outline-offset: 2px;}
.ob-field-label { font-size: 14px; font-weight: 600; margin: 0 0 12px;}
.ob-options { display: grid; gap: 12px;}
.ob-option { display: grid; gap: 5px; text-align: left; padding: 18px 20px; border-radius: var(--radius-lg); cursor: pointer;
border: 1px solid var(--ob-line); background: var(--ob-card); color: var(--ob-ink); min-height: 44px;}
.ob-option strong { font-size: 17px;}
.ob-option span { color: var(--ob-muted); font-size: 14px; line-height: 1.6;}
.ob-option.selected { border-color: var(--ob-ink); box-shadow: inset 0 0 0 1px var(--ob-ink);}
.ob-demo { margin-top: 36px; padding-top: 24px; border-top: 1px dashed var(--ob-line); display: grid; gap: 12px;}
.ob-demo p { margin: 0; color: var(--ob-muted); font-size: 14px;}
.ob-state { color: var(--ob-muted); padding: 32px 0;}
.ob-error { border: 1px solid rgba(178,58,48,.4); background: rgba(178,58,48,.08); border-radius: var(--radius-lg);
padding: 16px 18px; line-height: 1.7; display: grid; gap: 12px; justify-items: start;}
.ob-error p { margin: 0;}
.ob-preview { display: grid; gap: 14px;}
.ob-preview article { border: 1px solid var(--ob-line); border-radius: var(--radius-lg); background: var(--ob-card); padding: 20px 22px;}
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
.ob-progress li { position: relative;}
.ob-progress-btn { position: absolute; inset: -10px 0; width: 100%; border: none; background: transparent; cursor: pointer;}
.ob-draft-note { border: 1px dashed var(--ob-line); border-radius: var(--radius-md); padding: 12px 16px; font-size: 14px; line-height: 1.7; margin: -12px 0 24px;}
.ob-preset-group { margin-bottom: 6px;}
.ob-preset-label { font-size: 13px; font-weight: 700; letter-spacing:.1em; color: var(--ob-muted); margin: 0 0 10px;}
.ob-count { color: var(--ob-muted); font-weight: 500;}
.ob-hint { color: var(--ob-muted); font-size: 14px; line-height: 1.8; margin: 0 0 20px;}
.ob-hint-ok { color: #2e7d50;}
.ob-hint-warn { color: #b26a00;}
.ob-inline-btn { border: none; background: none; padding: 2px 0; font: inherit; font-weight: 700;
color: var(--ob-ink); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; min-height: 32px;}
.ob-roadmap { list-style: none; margin: 28px 0 8px; padding: 20px; display: grid; gap: 14px;
border: 1px solid var(--ob-line); border-radius: var(--radius-lg); background: var(--ob-card);}
.ob-roadmap li { display: flex; gap: 12px; align-items: flex-start;}
.ob-roadmap li > span { flex: none; display: grid; place-items: center; width: 26px; height: 26px;
border-radius: 999px; background: var(--ob-dark); color: var(--ob-on-dark); font-size: 13px; font-weight: 800;}
.ob-roadmap strong { display: block; font-size: 15px;}
.ob-roadmap small { color: var(--ob-muted); line-height: 1.6;}
.ob-option-rescue { color: #2e7d50; font-size: 13px; line-height: 1.6;}
.ob-skeleton { display: grid; gap: 10px; margin: 18px 0;}
.ob-skeleton span { height: 56px; border-radius: var(--radius-lg); background: var(--ob-card); border: 1px solid var(--ob-line);
animation: ob-pulse 1.4s ease-in-out infinite;}
.ob-skeleton span:nth-child(2) { animation-delay:.2s;}
.ob-skeleton span:nth-child(3) { animation-delay:.4s;}
@keyframes ob-pulse { 50% { opacity:.45;}}
.ob-preview-count { font-weight: 700; line-height: 1.8; margin: 0;}
.ob-preview h2 small { color: var(--ob-muted); font-weight: 500; font-size: 13px; margin-left: 8px;}
.ob-done-badge { display: inline-block; border: 1px solid rgba(46,125,80,.45); color: #2e7d50;
border-radius: 999px; padding: 6px 14px; font-weight: 800; font-size: 14px; margin: 0 0 18px;}
.ob-celebrate { position: relative; height: 0;}
.ob-celebrate span { position: absolute; left: calc(var(--i) * 6.5%); top: -6px; width: 8px; height: 8px;
border-radius: 2px; background: #d8c5a1; opacity: 0; animation: ob-pop 1.1s ease-out forwards;
animation-delay: calc(var(--i) * 45ms);}
.ob-celebrate span:nth-child(3n) { background: #2e7d50; border-radius: 999px;}
.ob-celebrate span:nth-child(4n) { background: #b26a00;}
@keyframes ob-pop { 0% { opacity: 0; transform: translateY(0) rotate(0);} 25% { opacity: 1;} 100% { opacity: 0; transform: translateY(46px) rotate(220deg);}}
.ob-next-cards { list-style: none; margin: 0 0 28px; padding: 0; display: grid; gap: 12px;}
.ob-next-cards li { display: flex; gap: 14px; align-items: center; border: 1px solid var(--ob-line);
border-radius: var(--radius-lg); background: var(--ob-card); padding: 18px 20px;}
.ob-next-cards li > div { flex: 1; min-width: 0;}
.ob-next-cards strong { font-size: 16px;}
.ob-next-cards p { margin: 5px 0 0; color: var(--ob-muted); font-size: 14px; line-height: 1.7;}
.ob-next-num { flex: none; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 999px;
border: 1px solid var(--ob-line); font-weight: 800;}
.ob-footer-hint { color: var(--ob-muted); font-size: 13px;}
.ob-chip-hint { display: block; font-size: 11px; font-weight: 500; opacity: .72; margin-top: 2px;}
.ob-gradient { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px;}
.ob-gradient li { border: 1px dashed var(--ob-line); border-radius: var(--radius-md); padding: 12px 14px; display: grid; gap: 3px;}
.ob-gradient li > span { color: var(--ob-muted); font-size: 12px;}
.ob-gradient p { font-size: 13.5px;}
.ob-gradient-rescue { color: #2e7d50 !important;}
@media (max-width: 640px) {
.ob-next-cards li { flex-wrap: wrap;}
.ob-next-cards .ob-btn { width: 100%;}
.ob-footer { flex-wrap: wrap;}
}
@media (prefers-reduced-motion: reduce) {
.ob-skeleton span,.ob-celebrate span { animation: none;}
}
</style>
