<!--
落地页（未登录首屏卖点页）

上线前需产品确认；页脚亦有可见标注。示例卡片数据为示意，非真实用户数据。
-->
<template>
<div class="welcome">
<MorphNav :is-authenticated="isAuthenticated" :primary-cta-to="primaryCtaTo" />

<main>
<!-- 首屏 P0：环境轨道点阵 + 对焦标题 + 目标输入 + 工作台演示窗 -->
<section class="w-hero">
<AmbientOrbit />
<div class="w-hero-inner">
<div class="w-hero-copy">
<p class="w-eyebrow w-enter" style="--i:0">超级 AI 个人工作台</p>
<FocusHeadline class="w-enter" style="--i:1" :paused="headlinePaused" />
<p class="w-lead w-enter" style="--i:2">说一句目标，习知排好未来 7 天；哪天失控，一键把积压救成最小版，而不是让它烂在列表里。</p>
<form class="w-goal-form w-enter" style="--i:3" @submit.prevent="startWithGoal">
<label class="sr-only" for="welcome-goal">你的目标</label>
<input
id="welcome-goal"
v-model.trim="goal"
type="text"
maxlength="80"
autocomplete="off"
placeholder="例如：3 个月过英语六级"
@focus="headlinePaused = true"
@input="headlinePaused = true"
>
<button type="submit" class="w-btn w-btn-dark w-btn-lg">
{{ isAuthenticated ? '用这个目标生成计划' : '免费生成我的 7 天计划' }}
</button>
</form>
<div class="w-goal-presets w-enter" style="--i:4" aria-label="示例目标，点一个填入">
<button v-for="g in goalPresets" :key="g" type="button" class="w-preset-chip"
:class="{ selected: goal === g }" @click="fillGoal(g)">{{ g }}</button>
</div>
<p class="w-trust-line w-enter" style="--i:5">1 分钟问诊可跳过 · 先预览再落库 · 没配 AI 也能用</p>
</div>
<div class="w-hero-demo w-enter" style="--i:6">
<HeroDemo :goal="goal" />
</div>
</div>
</section>

<!-- P1 一天闭环：粘性滚动叙事 -->
<section id="day" class="w-section" aria-labelledby="day-title">
<p class="w-eyebrow">一天闭环</p>
<h2 id="day-title">从早上睁眼，到晚上复盘</h2>
<p class="w-section-lead">不用在五个 App 之间来回跳：计划、专注、收集、救援、复习、复盘在同一张工作台上互相喂数据。</p>
<DayStory :timeline="timeline" />
</section>

<!-- P1 档案袋功能卡 -->
<section class="w-section" aria-labelledby="archive-title">
<p class="w-eyebrow">为什么不一样</p>
<h2 id="archive-title">三个别的工具很少一起做的事</h2>
<ArchiveCards :highlights="highlights" />
</section>

<!-- P1 一分钟开始：三步 + 完整新手路线折叠 -->
<section id="journey" class="w-section" aria-labelledby="journey-title">
<p class="w-eyebrow">一分钟开始</p>
<h2 id="journey-title">不用先想清楚整套系统</h2>
<p class="w-section-lead">说一句目标，看一眼未来 7 天，今天就能开始。完整新手路线在下面，每一步都能跳过。</p>
<QuickStart :journey="journey" :is-authenticated="isAuthenticated" :primary-cta-to="primaryCtaTo" />
</section>

<!-- 对比表 -->
<section id="compare" class="w-section" aria-labelledby="compare-title">
<p class="w-eyebrow">对比</p>
<h2 id="compare-title">和普通待办 / 打卡 App 有什么不同</h2>
<div class="w-table-wrap">
<table class="w-table">
<thead>
<tr><th scope="col">场景</th><th scope="col">普通待办 / 打卡</th><th scope="col">习知</th></tr>
</thead>
<tbody>
<tr v-for="row in compareRows":key="row.scene">
<th scope="row">{{ row.scene}}</th>
<td data-label="普通待办 / 打卡">{{ row.others}}</td>
<td class="w-table-us" data-label="习知">{{ row.us}}</td>
</tr>
</tbody>
</table>
</div>
<p class="w-fineprint"><!-- -->对比为功能取向描述，不针对具体产品；AI 相关能力需配置模型后效果更贴合，未配置时走模板/规则兜底，生成结果会标注来源。</p>
</section>

<!-- P2 可信证据：可验证事实，不编用户数/评价 -->
<section class="w-section w-section--trust" aria-labelledby="trust-title">
<p class="w-eyebrow">为什么可信</p>
<h2 id="trust-title">不靠口号，靠能查证的事</h2>
<TrustEvidence />
</section>

<!-- 三端同步（预留推广位：网页/移动/桌面） -->
<section id="apps" class="w-section" aria-labelledby="apps-title">
<p class="w-eyebrow">三端同步</p>
<h2 id="apps-title">网页、手机、桌面，同一个习知</h2>
<p class="w-section-lead">一个账号，三端同数据：网页深度规划，手机随身打卡提醒，桌面常驻专注。计划、习惯、收集、记录、复习实时同步，换设备不丢进度。</p>
<div class="w-cards">
<article class="w-card"><span class="w-card-index">WEB</span><h3>网页端</h3><p>完整工作台，计划编辑、复盘与小安强关联填充，打开浏览器就能用。</p></article>
<article class="w-card"><span class="w-card-index">APP</span><h3>移动端</h3><p>今日作战台、习惯提醒、语音速记与沉浸专注，下载安装包覆盖更新。</p><p><a href="/mobile/update.json">查看最新版本</a></p></article>
<article class="w-card"><span class="w-card-index">PC</span><h3>桌面端</h3><p>常驻托盘、全局快捷键与专注小窗，筹备中，与网页/手机同账号同步。</p></article>
</div>
</section>

<!-- FAQ -->
<section id="faq" class="w-section" aria-labelledby="faq-title">
<p class="w-eyebrow">FAQ</p>
<h2 id="faq-title">常见问题</h2>
<FaqAccordion :faqs="faqs" />
</section>

<!-- P2 收尾 CTA：与首屏共用 goal 与 startWithGoal -->
<FinalCta v-model:goal="goal" :is-authenticated="isAuthenticated" @submit="startWithGoal" />
</main>

<footer class="w-footer">
<div class="w-footer-top">
<span class="w-footer-brand"><span class="w-footer-mark"><Logo size="default" /></span>习知 HabitLearner · 知易行难，习以为常。</span>
<nav class="w-footer-links" aria-label="页脚链接">
<TermsConsent readonly label="用户协议" />
<TermsConsent readonly label="隐私政策" />
<a href="https://github.com/Kaijax2004/HabitLearner" target="_blank" rel="noopener">GitHub</a>
<a href="https://www.kaijax.cn/" target="_blank" rel="noopener">作者博客</a>
<a href="#faq">常见问题</a>
</nav>
</div>
<div class="w-footer-legal">
<span>© {{ year }} 习知 HabitLearner · 保留所有权利</span>
<a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener">京ICP备2025144366号-1</a>
</div>
</footer>
</div>
</template>

<script setup>
import { computed, ref} from 'vue'
import { useRouter} from 'vue-router'
import { useAuthStore} from '@/stores/auth'
import MorphNav from '@/components/welcome/MorphNav.vue'
import AmbientOrbit from '@/components/welcome/AmbientOrbit.vue'
import FocusHeadline from '@/components/welcome/FocusHeadline.vue'
import HeroDemo from '@/components/welcome/HeroDemo.vue'
import DayStory from '@/components/welcome/DayStory.vue'
import ArchiveCards from '@/components/welcome/ArchiveCards.vue'
import QuickStart from '@/components/welcome/QuickStart.vue'
import TrustEvidence from '@/components/welcome/TrustEvidence.vue'
import FaqAccordion from '@/components/welcome/FaqAccordion.vue'
import FinalCta from '@/components/welcome/FinalCta.vue'
import Logo from '@/components/Logo.vue'
import TermsConsent from '@/components/TermsConsent.vue'

const router = useRouter()
const authStore = useAuthStore()
const isAuthenticated = computed(() => authStore.isAuthenticated)
const goal = ref('')
const year = new Date().getFullYear()
const headlinePaused = ref(false)
if (typeof window !== 'undefined') {
  const pauseOnScroll = () => {
    if (window.scrollY > 40) {
      headlinePaused.value = true
      window.removeEventListener('scroll', pauseOnScroll)
    }
  }
  window.addEventListener('scroll', pauseOnScroll, { passive: true })
}

const primaryCtaTo = computed(() => (isAuthenticated.value
? '/dashboard'
: { path: '/auth', query: { mode: 'register', redirect: '/onboarding'}}))

const goalPresets = ['3 个月过英语六级', '考研上岸', '每天读书 30 分钟']
const fillGoal = (g) => {
goal.value = g
document.getElementById('welcome-goal')?.focus()
}

const journey = [
{ title: '注册 / 登录', time: '约 30 秒', body: '注册后直接进入新手问诊，不用先研究设置页。', skip: '已有账号直接登录，目标会带进问诊。'},
{ title: '1 分钟问诊', time: '约 1 分钟', body: '说一句目标、选最容易失控的场景、定每天能挤出的时间（按最差那天估）。填到一半关掉也会存草稿。', skip: '点「跳过，先逛逛」进工作台，之后点新手引导里的「做问诊生成 7 天」补上。'},
{ title: '看 7 天计划预览', time: '约 20 秒', body: '习惯、每天时间块、复习卡先预览，不满意可改目标/时间重新生成，确认了才落库。', skip: '不落库什么都不会改你的账号；也可以去计划页手动建。'},
{ title: '建第一个计划 / 习惯', time: '落库即完成', body: '确认后习惯和未来 7 天时间块自动排好，今天就能在工作台看到第一块。只想手动来也行：计划页建计划、习惯页建习惯。', skip: '先一键填示例数据逛一圈，示例都带标记，逛完可删。'},
{ title: '开始第一次专注', time: '10–50 分钟', body: '点开今天的时间块进番茄专注，标题和时长自动带过去，做完回写计划。', skip: '直接在工作台把时间块标完成也算推进，不必等状态好。'},
{ title: '崩了先救援', time: '约 1 分钟', body: '积压了别删计划：工作台「失控救援」把今天压成能做完的最小版，其余顺延明天，断一天不清零。', skip: '没积压时救援会告诉你状态很好，不会乱改计划；方案要你确认才执行。'},
{ title: '复习 + 晚上复盘', time: '约 5 分钟', body: '复习卡到期在工作台提醒，答对拉长间隔；晚上用真实数据生成复盘草稿，改两句就存，没做完的变明天候选。', skip: '漏一天没关系，复习卡会顺延到期，复盘随时补写。'},
{ title: '看成长周报', time: '一周后', body: '打卡、专注、完成块、复习正确率汇成周报卡，可生成图片分享；第一天也能先打开看看它长什么样。', skip: '不看也不影响使用，它只是让你看见自己走了多远。'}
]

const startWithGoal = () => {
const text = goal.value.trim()
if (text) {
try { window.localStorage.setItem('habitlearner_onboarding_goal', text)} catch { /* ignore */}
}
if (isAuthenticated.value) {
router.push({ path: '/onboarding', query: text? { goal: text}: {}})
return
}
router.push({
path: '/auth',
query: { mode: 'register', redirect: '/onboarding',...(text? { goal: text}: {})}
})
}

// 时间线/亮点/对比/FAQ
const timeline = [
{ time: '07:30', title: '晨间三件事', body: '起床先看到今天最重要的三件事，一键排进时间线或直接开始专注，不用对着空白列表发呆。', next: '点第一块，开始专注'},
{ time: '09:00', title: '专注块承接计划', body: '时间线上的块点开就能进番茄专注，标题和时长自动带过去；做完回写计划，不用重复记录。', next: '做完打勾，休息一下再下一块'},
{ time: '13:00', title: '随手收集，AI 整理', body: '灵感、待办、要学的东西先扔进收集箱，AI 帮你拆成待办、计划或复习卡（无模型时规则兜底）。', next: '晚上复盘时一起处理收集箱'},
{ time: '15:00', title: '计划崩了，一键救援', body: '会议拖堂、状态全无？把积压压缩成今天能做完的最小版，其余顺延明天，节奏不断。', next: '只做最小版，今天就算没断'},
{ time: '20:00', title: '复习卡到期提醒', body: '学过的内容按遗忘曲线回来考你，答对拉长间隔、答错缩短，不靠意志力记着复习。', next: '答完到期卡，去写复盘'},
{ time: '22:30', title: '复盘草稿 + 明日安排', body: 'AI 用今天的真实数据起草复盘，你改两句就能存；没做完的自动变成明天的候选。', next: '存好复盘，明天打开就是晨间三件事'}
]

const highlights = [
{ index: '01', title: '一句话生成全套计划', body: '目标 + 天数 + 每天分钟数，生成习惯、每日时间块、周计划、里程碑和复习卡，确认后直接落库排好未来 7 天。'},
{ index: '02', title: '失控救援，而不是清零', body: '普通工具在你断更那天只会把红色数字越堆越高。习知先帮你把今天救回来：最小版保节奏，顺延不丢事。'},
{ index: '03', title: '成长看得见、发得出', body: '打卡、专注、完成块、复习正确率汇成成长值和周报卡，一键生成图片分享，也喂给你的工作台宠物。'}
]

const compareRows = [
{ scene: '计划从哪来', others: '自己一条条建，建完就累了', us: '一句话目标生成习惯 + 时间块 + 复习卡，确认即落库'},
{ scene: '断了一天', others: '连续天数清零，红色逾期越堆越多', us: '救援把积压压成最小版或顺延，节奏不断'},
{ scene: '学到的东西', others: '记在笔记里，再也不打开', us: '变成复习卡，按间隔回来考你'},
{ scene: '晚上复盘', others: '对着空白页想今天干了啥', us: '用真实数据生成复盘草稿，改两句就存'},
{ scene: '一周之后', others: '只剩一串打卡记录', us: '成长周报卡：专注、打卡、正确率一图看清'}
]

const faqs = [
{ q: '免费吗？需要先付费才能生成计划吗？', a: '注册后即可免费做新手问诊并生成 7 天计划。AI 生成效果取决于你配置的模型；未配置时走模板/规则兜底，同样能落库使用，页面会标注来源。'},
{ q: '我还没想清楚目标，能先看看吗？', a: '可以。注册后问诊可跳过，也可以一键填入示例数据（示例习惯、今日时间块、收集箱条目，带「示例」标记），先逛一圈再决定。'},
{ q: '计划崩了具体怎么「捞」？', a: '失控救援会扫描今天的积压安排，给出压缩成最小版或顺延明天的方案，你确认后才执行，不会擅自改你的计划。'},
{ q: '和我现在用的待办 / 打卡 App 冲突吗？', a: '不冲突。习知更像把计划、专注、收集、复习、复盘串起来的工作台；课表、会议通知等文本也能粘贴进来转成日程。'},
{ q: '问诊填到一半关掉、或跳过了，之后在哪补？', a: '问诊草稿会自动保存，下次打开会恢复到你填的那步。跳过后进今日工作台，新手引导里有「做问诊生成 7 天计划」入口；也可以直接去计划页手动建、习惯页建第一个习惯，不必补问诊。'},
{ q: '生成的计划不满意，能改吗？', a: '能。预览阶段就可以返回改目标或每天时间重新生成；落库后计划随时可编辑、习惯可删、时间块可顺延或标跳过。先跑起来，再慢慢调成你的节奏。'},
{ q: '每天到底要花多少时间维护？', a: '问诊时你自己定（新手推荐 30 分钟/天，按最差那天估）。日常维护只有三件小事：早上看三件事、崩了点救援、晚上 2 分钟复盘；复习卡到期才出现。'},
{ q: '示例数据会不会污染我的真实记录？', a: '示例习惯、时间块、收集条目都带「示例」标记，逛完自行删除即可；不点填入就不会写入任何东西。'},
{ q: '数据会不会被拿去训练或分享？', a: '成长周报卡由你在本地浏览器生成图片，点下载/分享才离开设备；不点就不会发出去。具体隐私条款以注册页协议为准。'},
{ q: '手机端和网页端是同一个账号吗？', a: '是同一个账号。用同一账号登录后，头像、账号资料与习惯、计划、记录、复盘等数据在手机端和网页端同步，任一端修改，另一端都能看到。'}
]
</script>

<style scoped>
.welcome {
--w-bg: var(--paper-warm); --w-ink: var(--ink); --w-muted: var(--ink-soft); --w-line: rgba(24,24,27,.12);
--w-card: rgba(255,255,255,.9); --w-gold: var(--copper); --w-focus: var(--copper); --w-dark: var(--ink); --w-on-dark: var(--paper);
min-height: 100vh; background: var(--w-bg); color: var(--w-ink);
font-family: "Avenir Next", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}
:global(.dark .welcome) {
--w-bg: #0c0c0e; --w-ink: var(--paper-white); --w-muted: #b8b4ac; --w-line: rgba(255,255,255,.14);
--w-card: rgba(255,255,255,.05); --w-gold: var(--copper-light); --w-focus: var(--copper-light); --w-dark: var(--paper-white); --w-on-dark: var(--ink);
}
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0);}
.w-nav { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; gap: 24px;
padding: 14px clamp(20px, 5vw, 56px); border-bottom: 1px solid var(--w-line);
background: color-mix(in srgb, var(--w-bg) 88%, transparent); backdrop-filter: blur(12px);}
.w-brand { display: flex; align-items: center; gap: 10px; color: inherit; text-decoration: none;}
.w-brand-mark { display: grid; place-items: center; width: 40px; height: 40px; border-radius: var(--radius-md);
background: var(--ink); color: var(--white); overflow: hidden;}
.w-brand-text { display: grid; line-height: 1.1;}
.w-brand-text small { font-size: 11px; letter-spacing:.16em; text-transform: uppercase; color: var(--w-muted);}
.w-nav-links { display: flex; gap: 22px; margin-left: auto;}
.w-nav-links a { color: var(--w-muted); text-decoration: none; font-size: 14px; display: inline-flex; align-items: center; min-height: 44px; padding: 0 4px; }
.w-nav-links a:hover { color: var(--w-ink);}
.w-nav-actions { display: flex; gap: 10px; align-items: center;}
.w-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px;
padding: 10px 20px; border-radius: 999px; border: 1px solid var(--w-line);
font-weight: 700; font-size: 15px; text-decoration: none; cursor: pointer; white-space: nowrap;
transition: background-color var(--motion-fast) ease, border-color var(--motion-fast) ease, opacity var(--motion-fast) ease;}
.w-btn:hover { opacity: .92; }
.w-btn:active { transform: scale(.98); }
.w-btn:focus-visible, .w-nav-links a:focus-visible, .w-link:focus-visible,
.w-preset-chip:focus-visible, .w-faq summary:focus-visible, .w-final-secondary a:focus-visible {
outline: 2px solid var(--w-focus); outline-offset: 2px; }
.w-btn-ghost:hover { border-color: var(--w-muted); opacity: 1; }
.w-btn-dark { background: var(--w-dark); color: var(--w-on-dark); border-color: transparent;}
.w-btn-light { background: var(--paper); color: var(--ink); border-color: transparent;}
.w-btn-ghost { background: transparent; color: var(--w-ink);}
.w-btn-lg { min-height: 52px; padding: 13px 28px; font-size: 16px;}
.w-link { color: var(--w-muted); font-size: 14px; display: inline-flex; align-items: center; min-height: 44px; }
.w-hero { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(300px,.85fr);
gap: clamp(28px, 5vw, 72px); align-items: center; max-width: 1240px; margin: 0 auto;
padding: clamp(48px, 8vw, 96px) clamp(20px, 5vw, 56px) clamp(40px, 6vw, 72px);}
.w-eyebrow { font-size: 12px; font-weight: 700; letter-spacing:.14em; text-transform: uppercase; color: var(--w-muted);}
.w-hero h1,.w-section h2,.w-final h2 {
font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", "Iowan Old Style", serif;
letter-spacing: -.03em; line-height: 1.08;}
.w-hero h1 { font-size: clamp(42px, 6.4vw, 76px); margin: 18px 0 22px;}
.w-lead { font-size: clamp(16px, 2vw, 19px); line-height: 1.85; color: var(--w-muted); max-width: 34em;}
.w-goal-form { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 30px;}
.w-goal-form input { flex: 1 1 260px; min-height: 52px; padding: 13px 20px; border-radius: 999px;
border: 1px solid rgba(24,24,27,.28); background: var(--w-card); color: var(--w-ink); font-size: 16px;}
.w-goal-form input::placeholder { color: #6b665c; }
.w-goal-form input:focus { outline: 2px solid var(--w-focus); outline-offset: 2px;}
.w-hero-note { margin-top: 14px; font-size: 13px; color: var(--w-muted);}
.w-hero-secondary { display: flex; gap: 18px; align-items: center; margin-top: 22px; flex-wrap: wrap;}
.w-demo-card { border: 1px solid var(--w-line); border-radius: var(--radius-lg); background: var(--w-card);
padding: 26px; box-shadow: var(--shadow-3);}
.w-demo-head { display: flex; justify-content: space-between; font-size: 12px; color: var(--w-muted); letter-spacing:.08em;}
.w-demo-badge { border: 1px solid var(--w-line); border-radius: 999px; padding: 2px 10px;}
.w-demo-title { font-size: 22px; font-weight: 800; margin: 14px 0 16px;}
.w-demo-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px;}
.w-demo-list li { display: flex; justify-content: space-between; gap: 12px; padding: 10px 14px;
border-radius: var(--radius-md); font-size: 14px;}
.w-demo-list em { font-style: normal; font-size: 12px; white-space: nowrap;}
.w-demo-list--stuck li { background: rgba(190,60,50,.09); color: var(--w-muted);}
.w-demo-list--stuck em { color: #b23a30;}
.w-demo-list--saved li { background: rgba(46,125,80,.12);}
.w-demo-list--saved em { color: #256b44; font-weight: 700;}
.w-demo-arrow { text-align: center; font-weight: 800; margin: 14px 0;}
.w-demo-foot { margin-top: 16px; font-size: 13px; line-height: 1.7; color: var(--w-muted);}
.w-section { scroll-margin-top: 92px; max-width: 1240px; margin: 0 auto; padding: clamp(40px, 6vw, 72px) clamp(20px, 5vw, 56px);}
.w-section h2 { font-size: clamp(30px, 4.4vw, 48px); margin: 14px 0 16px;}
.w-section-lead { color: var(--w-muted); line-height: 1.85; max-width: 44em;}
.w-timeline { list-style: none; margin: 36px 0 0; padding: 0; display: grid;
grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 0 40px;}
.w-timeline li { display: grid; grid-template-columns: 64px 1fr; gap: 16px; padding: 20px 0; border-top: 1px solid var(--w-line);}
.w-time { font-family: "JetBrains Mono", Consolas, monospace; font-weight: 700; color: var(--w-muted); padding-top: 3px; font-variant-numeric: tabular-nums;}
.w-timeline h3,.w-card h3 { font-size: 18px; margin: 0 0 8px;}
.w-timeline p,.w-card p { color: var(--w-muted); line-height: 1.8; font-size: 15px; margin: 0;}
.w-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 18px; margin-top: 32px;}
.w-card { border: 1px solid var(--w-line); border-radius: var(--radius-lg); background: var(--w-card); padding: 28px;}
.w-card-index { font-family: "JetBrains Mono", Consolas, monospace; font-size: 12px; letter-spacing:.14em; color: var(--w-muted);}
.w-card h3 { margin-top: 14px;}
.w-table-wrap { overflow-x: auto; margin-top: 28px; border: 1px solid var(--w-line); border-radius: var(--radius-lg); background: var(--w-card);}
.w-table { width: 100%; border-collapse: collapse; min-width: 640px; font-size: 15px;}
.w-table th,.w-table td { text-align: left; padding: 16px 20px; border-top: 1px solid var(--w-line); line-height: 1.7; vertical-align: top;}
.w-table thead th { border-top: none; font-size: 13px; letter-spacing:.1em; color: var(--w-muted);}
.w-table tbody th { white-space: nowrap;}
.w-table td { color: var(--w-muted);}
.w-table td.w-table-us { color: var(--w-ink); font-weight: 600;}
.w-fineprint { margin-top: 14px; font-size: 13px; color: var(--w-muted); line-height: 1.7;}
.w-faq { margin-top: 24px; border-top: 1px solid var(--w-line);}
.w-faq details { border-bottom: 1px solid var(--w-line); padding: 6px 0;}
.w-faq summary { cursor: pointer; font-weight: 700; font-size: 17px; padding: 14px 4px; min-height: 44px;}
.w-faq p { color: var(--w-muted); line-height: 1.85; padding: 0 4px 18px; margin: 0; max-width: 52em;}
.w-final { max-width: 1240px; margin: 24px auto 72px; padding: clamp(44px, 7vw, 80px) clamp(24px, 5vw, 64px);
border-radius: var(--radius-lg); background: var(--ink); color: var(--paper); text-align: center; width: calc(100% - clamp(40px, 10vw, 112px));}
.w-final h2 { font-size: clamp(30px, 4.6vw, 52px); margin: 0 0 30px;}
.w-final p { color: rgba(250,247,241,.72); font-size: 14px; margin-top: 18px;}
.w-footer { display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap;
padding: 26px clamp(20px, 5vw, 56px); border-top: 1px solid var(--w-line); font-size: 13px; color: var(--w-muted);}
@media (max-width: 900px) {
.w-nav-links { display: none;}
.w-hero { grid-template-columns: 1fr;}
.w-demo-card { transform: none;}
.w-nav-actions { margin-left: auto;}
}
.w-goal-presets { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 16px; font-size: 13px; color: var(--w-muted);}
.w-preset-chip { min-height: 44px; padding: 10px 16px; border-radius: 999px; cursor: pointer;
border: 1px solid var(--w-line); background: var(--w-card); color: var(--w-ink); font-size: 13px; font-weight: 600;}
.w-preset-chip.selected { background: var(--w-dark); color: var(--w-on-dark); border-color: transparent;}
.w-trust-row { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0 0; padding: 0;}
.w-trust-row li { border: 1px solid var(--w-line); border-radius: 999px; padding: 6px 12px; font-size: 12px; color: var(--w-muted);}
.w-trust-row li::before { content: '✓ '; color: #256b44; font-weight: 800;}
.w-journey { list-style: none; margin: 36px 0 8px; padding: 0; display: grid;
grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 18px;}
.w-journey li { display: flex; gap: 14px; border: 1px solid var(--w-line); border-radius: var(--radius-lg);
background: var(--w-card); padding: 22px;}
.w-journey-num { flex: none; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 999px;
background: var(--w-dark); color: var(--w-on-dark); font-weight: 800;}
.w-journey h3 { margin: 4px 0 8px; font-size: 17px;}
.w-journey h3 small { color: var(--w-muted); font-size: 12px; font-weight: 600; margin-left: 6px;}
.w-journey p { margin: 0; color: var(--w-muted); line-height: 1.8; font-size: 14px;}
.w-journey .w-journey-skip { margin-top: 10px; font-size: 13px; border-top: 1px dashed var(--w-line); padding-top: 10px;}
.w-timeline .w-timeline-next { margin-top: 8px; font-size: 13px; font-weight: 700; color: var(--w-ink);}
.w-final-secondary { display: flex; gap: 22px; justify-content: center; flex-wrap: wrap; margin-top: 16px;}
.w-final-secondary a { color: rgba(250,247,241,.85); font-size: 14px;}
@media (prefers-reduced-motion: reduce) {.w-demo-card { transform: none;}}

/* ===== P0 首屏样板（覆盖旧 hero 布局，下方区块样式不动） ===== */
.welcome { overflow-x: clip; }
.w-hero {
  position: relative;
  display: block;
  max-width: none;
  margin: 0;
  padding: clamp(124px, 15vh, 168px) clamp(20px, 5vw, 56px) clamp(36px, 5vw, 56px);
}
.w-hero-inner { position: relative; max-width: 1080px; margin: 0 auto; }
.w-hero-copy { max-width: 800px; margin: 0 auto; text-align: center; }
.w-hero .w-eyebrow { letter-spacing: .22em; margin: 0 0 22px; }
.w-hero .w-lead { margin: 26px auto 0; max-width: 36em; font-size: clamp(16px, 2vw, 18px); line-height: 1.85; }
.w-goal-form {
  display: flex; gap: 6px; flex-wrap: nowrap; align-items: center;
  max-width: 640px; margin: 34px auto 0; padding: 6px;
  border: 1px solid rgba(24,24,27,.22); border-radius: 999px;
  background: var(--w-card);
  box-shadow: var(--shadow-3);
}
:global(.dark .w-goal-form) { border-color: rgba(255,255,255,.22); }
.w-goal-form input {
  flex: 1 1 auto; min-width: 0; min-height: 52px; padding: 13px 20px;
  border: 0; border-radius: 999px; background: transparent;
  color: var(--w-ink); font-size: 16px;
}
.w-goal-form input:focus { outline: none; }
.w-goal-form:focus-within { outline: 2px solid var(--w-focus); outline-offset: 2px; }
.w-goal-form .w-btn-lg { flex: none; }
.w-goal-presets { justify-content: center; margin-top: 18px; }
.w-trust-line { margin: 20px 0 0; font-size: 13px; color: var(--w-muted); letter-spacing: .04em; }
.w-hero-demo { max-width: 980px; margin: clamp(40px, 6vw, 60px) auto 0; }
.w-enter { animation: w-enter 550ms var(--ease-out) both; animation-delay: calc(var(--i, 0) * 70ms); }
@keyframes w-enter {
  from { opacity: 0; transform: translateY(16px); }
  to { opacity: 1; transform: none; }
}
@media (max-width: 640px) {
  .w-hero { padding-top: 112px; }
  .w-goal-form { flex-direction: column; align-items: stretch; border-radius: var(--radius-xl); padding: 8px; }
  .w-goal-form input { text-align: center; }
  .w-goal-form .w-btn-lg { width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .w-enter { animation: none; }
}

/* ===== P2 收尾段：对比表极简化 / 可信证据 / 页脚 ===== */
.w-table-wrap { overflow: visible; margin-top: 36px; border: 0; border-radius: 0; background: transparent; }
.w-table { min-width: 0; font-size: 15px; }
.w-table th, .w-table td { padding: 20px 24px 20px 0; border-top: 1px solid var(--w-line); }
.w-table th:last-child, .w-table td:last-child { padding-right: 0; }
.w-table thead th {
  border-top: 0; padding-top: 0; padding-bottom: 14px;
  font-size: 12px; font-weight: 700; letter-spacing: .14em; color: var(--w-muted);
}
.w-table thead th:last-child { color: var(--w-gold); }
.w-table tbody th {
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
  font-size: 18px; font-weight: 600; letter-spacing: -.01em; color: var(--w-ink);
  width: 18%;
}
.w-table td { color: var(--w-muted); width: 38%; }
.w-table td.w-table-us { color: var(--w-ink); font-weight: 700; width: 44%; }
.w-fineprint { margin-top: 18px; }
.w-section--trust { padding-top: clamp(16px, 3vw, 32px); }
.w-footer { flex-direction: column; align-items: stretch; padding-top: 30px; padding-bottom: 34px; }
.w-footer-top { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
.w-footer-legal {
  display: flex; justify-content: space-between; gap: 8px 24px; flex-wrap: wrap;
  margin-top: 22px; padding-top: 18px; border-top: 1px solid var(--w-line);
  font-size: 12.5px; color: var(--w-muted);
}
.w-footer-legal a { color: var(--w-muted); text-decoration: none; }
.w-footer-legal a:hover { color: var(--w-ink); text-decoration: underline; text-underline-offset: 3px; }
.w-footer-links :deep(.terms-consent__trigger) {
  display: inline-flex; align-items: center; min-height: 44px; padding: 0 10px;
  color: var(--w-muted); font-size: 13px; cursor: pointer;
  transition: color var(--motion-fast) ease;
}
.w-footer-links :deep(.terms-consent__trigger:hover) { color: var(--w-ink); }
@media (max-width: 640px) {
  .w-footer-legal { flex-direction: column; }
}
.w-footer-brand { display: inline-flex; align-items: center; gap: 12px; color: var(--w-ink); font-weight: 600; }
.w-footer-mark {
  display: grid; place-items: center; width: 34px; height: 34px;
  border-radius: var(--radius-md); background: var(--ink); color: var(--white); overflow: hidden; flex: none;
}
.w-footer-links { display: flex; gap: 8px; flex-wrap: wrap; }
.w-footer-links a {
  display: inline-flex; align-items: center; min-height: 44px; padding: 0 10px;
  color: var(--w-muted); text-decoration: none; font-size: 13px;
  transition: color var(--motion-fast) ease;
}
.w-footer-links a:hover { color: var(--w-ink); }
.w-footer-links a:focus-visible { outline: 2px solid var(--w-focus); outline-offset: 2px; }
@media (max-width: 720px) {
  .w-table, .w-table tbody, .w-table tr, .w-table th, .w-table td { display: block; width: auto; }
  .w-table thead { display: none; }
  .w-table tbody tr { padding: 20px 0 6px; border-top: 1px solid var(--w-line); }
  .w-table tbody th { border-top: 0; padding: 0 0 12px; font-size: 19px; }
  .w-table td { border-top: 0; padding: 0 0 12px; }
  .w-table td::before {
    content: attr(data-label);
    display: block; margin-bottom: 4px;
    font-size: 11px; font-weight: 700; letter-spacing: .14em; color: var(--w-muted);
  }
  .w-table td.w-table-us::before { color: var(--w-gold); }
}
</style>
