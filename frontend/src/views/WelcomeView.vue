<!--
落地页（未登录首屏卖点页）

上线前需产品确认；页脚亦有可见标注。示例卡片数据为示意，非真实用户数据。
-->
<template>
<div class="welcome">
<header class="w-nav">
<RouterLink class="w-brand" to="/welcome" aria-label="习知首页">
<span class="w-brand-mark"><Logo size="default" /></span>
<span class="w-brand-text"><strong>习知</strong><small>HabitLearner</small></span>
</RouterLink>
<nav class="w-nav-links" aria-label="页面导航">
<a href="#journey">新手路线</a>
<a href="#day">一天怎么过</a>
<a href="#compare">和待办有什么不同</a>
<a href="#faq">常见问题</a>
</nav>
<div class="w-nav-actions">
<RouterLink v-if="!isAuthenticated" class="w-btn w-btn-ghost" to="/auth">登录</RouterLink>
<RouterLink class="w-btn w-btn-dark":to="primaryCtaTo">{{ isAuthenticated? '进入工作台': '免费开始'}}</RouterLink>
</div>
</header>

<main>
<!-- 首屏 -->
<section class="w-hero">
<div class="w-hero-copy">
<!-- 主标题 -->
<p class="w-eyebrow">超级 AI 个人工作台</p>
<h1>计划崩了，<br>也能被捞回来。</h1>
<p class="w-lead">
<!-- -->
不用先想清楚整套系统。说一句目标，习知帮你排好未来 7 天；
哪天失控了，一键把积压压缩成最小版或顺延明天，而不是让它烂在列表里。
</p>
<form class="w-goal-form" @submit.prevent="startWithGoal">
<label class="sr-only" for="welcome-goal">你的目标</label>
<input
id="welcome-goal"
v-model.trim="goal"
type="text"
maxlength="80"
autocomplete="off"
placeholder="例如：3 个月过英语六级"
>
<button type="submit" class="w-btn w-btn-dark w-btn-lg">
{{ isAuthenticated? '用这个目标生成计划': '免费生成我的 7 天计划'}}
</button>
</form>
<div class="w-goal-presets" aria-label="示例目标，点一个填入">
<span>没想好？点一个示例：</span>
<button v-for="g in goalPresets":key="g" type="button" class="w-preset-chip"
:class="{ selected: goal === g}" @click="fillGoal(g)">{{ g}}</button>
</div>
<p class="w-hero-note">
<!-- -->
{{ isAuthenticated? '已登录，点上面直接进入新手问诊生成；目标留空也能进，进去再选示例。': '注册后先做 1 分钟问诊（目标 / 失控场景 / 可用时间），再一键生成；目标留空也能注册，进去再选。'}}
</p>
<ul class="w-trust-row" aria-label="新手保障">
<li>1 分钟问诊，可跳过</li>
<li>先看 7 天预览，再决定落库</li>
<li>计划随时可改、习惯可删</li>
<li>可一键填示例数据先逛</li>
<li>没配 AI 也能用（模板兜底）</li>
</ul>
<div class="w-hero-secondary">
<a class="w-btn w-btn-ghost" href="#day">先看一天怎么过 ↓</a>
<RouterLink v-if="!isAuthenticated" class="w-link" to="/auth">已有账号，直接登录</RouterLink>
</div>
</div>

<!-- 示意卡：失控救援前后（示例数据，非真实用户数据） -->
<aside class="w-demo-card" aria-label="失控救援示意（示例）">
<div class="w-demo-head">
<span>今天 · 15:04</span>
<span class="w-demo-badge">示例</span>
</div>
<p class="w-demo-title">计划崩了？先别删。</p>
<ul class="w-demo-list w-demo-list--stuck">
<li><span>单词复习</span><em>积压</em></li>
<li><span>听力精听</span><em>积压</em></li>
<li><span>阅读真题</span><em>积压</em></li>
<li><span>口语跟读</span><em>积压</em></li>
<li><span>错题整理</span><em>积压</em></li>
</ul>
<div class="w-demo-arrow" aria-hidden="true">↓ 一键救援</div>
<ul class="w-demo-list w-demo-list--saved">
<li><span>单词复习 · 最小版 10 分钟</span><em>今天</em></li>
<li><span>听力精听 · 最小版 10 分钟</span><em>今天</em></li>
<li><span>其余 3 项自动顺延</span><em>明天</em></li>
</ul>
<p class="w-demo-foot"><!-- -->断一天不等于清零。最小版保住节奏，明天还能接上。</p>
</aside>
</section>

<!-- 新手闭环路线：注册到周报，每步做什么、跳过会怎样 -->
<section id="journey" class="w-section" aria-labelledby="journey-title">
<p class="w-eyebrow">新手路线</p>
<h2 id="journey-title">从注册到第一张周报，一共 8 步</h2>
<p class="w-section-lead"><!-- -->每步都告诉你下一步点哪；任何一步都能跳过，之后在工作台补上，不会卡死在半路。</p>
<ol class="w-journey">
<li v-for="(j, i) in journey":key="j.title">
<span class="w-journey-num">{{ i + 1}}</span>
<div>
<h3>{{ j.title}} <small>{{ j.time}}</small></h3>
<p>{{ j.body}}</p>
<p class="w-journey-skip">跳过会怎样：{{ j.skip}}</p>
</div>
</li>
</ol>
<div class="w-hero-secondary">
<RouterLink class="w-btn w-btn-dark":to="primaryCtaTo">{{ isAuthenticated? '进入工作台走第一步': '免费开始第一步'}}</RouterLink>
<a class="w-btn w-btn-ghost" href="#faq">先看常见问题</a>
</div>
</section>

<!-- 一天时间线讲功能 -->
<section id="day" class="w-section" aria-labelledby="day-title">
<p class="w-eyebrow">一天时间线</p>
<h2 id="day-title">从早上睁眼，到晚上复盘</h2>
<p class="w-section-lead"><!-- -->不用在五个 App 之间来回跳：计划、专注、收集、复习、复盘在同一张工作台上互相喂数据。</p>
<ol class="w-timeline">
<li v-for="item in timeline":key="item.time">
<span class="w-time">{{ item.time}}</span>
<div>
<h3>{{ item.title}}</h3>
<p>{{ item.body}}</p>
<p class="w-timeline-next">下一步 → {{ item.next}}</p>
</div>
</li>
</ol>
</section>

<!-- 三个亮点 -->
<section class="w-section">
<p class="w-eyebrow">为什么不一样</p>
<h2>三个别的工具很少一起做的事</h2>
<div class="w-cards">
<article v-for="card in highlights":key="card.title" class="w-card">
<span class="w-card-index">{{ card.index}}</span>
<h3>{{ card.title}}</h3>
<p>{{ card.body}}</p>
</article>
</div>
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
<td>{{ row.others}}</td>
<td class="w-table-us">{{ row.us}}</td>
</tr>
</tbody>
</table>
</div>
<p class="w-fineprint"><!-- -->对比为功能取向描述，不针对具体产品；AI 相关能力需配置模型后效果更贴合，未配置时走模板/规则兜底，生成结果会标注来源。</p>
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
<div class="w-faq">
<details v-for="item in faqs":key="item.q">
<summary>{{ item.q}}</summary>
<p>{{ item.a}}</p>
</details>
</div>
</section>

<!-- 收尾 CTA -->
<section class="w-final">
<!-- -->
<h2>先生成未来 7 天，<br>剩下的交给每天的救援。</h2>
<RouterLink class="w-btn w-btn-light w-btn-lg":to="primaryCtaTo">
{{ isAuthenticated? '进入工作台': '免费生成计划'}}
</RouterLink>
<p>注册后 1 分钟问诊 · 可跳过 · 也可一键填入示例数据先逛逛</p>
<div class="w-final-secondary">
<a href="#journey">先看新手 8 步路线</a>
<RouterLink v-if="!isAuthenticated" to="/auth">已有账号，直接登录</RouterLink>
</div>
</section>
</main>

<footer class="w-footer">
<span>习知 HabitLearner · 知易行难，习以为常。</span>
<span>计划崩了，也能被捞回来。</span>
</footer>
</div>
</template>

<script setup>
import { computed, ref} from 'vue'
import { useRouter} from 'vue-router'
import { useAuthStore} from '@/stores/auth'
import Logo from '@/components/Logo.vue'

const router = useRouter()
const authStore = useAuthStore()
const isAuthenticated = computed(() => authStore.isAuthenticated)
const goal = ref('')

const primaryCtaTo = computed(() => (isAuthenticated.value
? '/dashboard'
: { path: '/auth', query: { mode: 'register', redirect: '/onboarding'}}))

const goalPresets = ['3 个月过英语六级', '考研上岸', '减脂 5 公斤', '学会前端开发', '每天读书 30 分钟']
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
{ q: '数据会不会被拿去训练或分享？', a: '成长周报卡由你在本地浏览器生成图片，点下载/分享才离开设备；不点就不会发出去。具体隐私条款以注册页协议为准。'}
]
</script>

<style scoped>
.welcome {
--w-bg: #f7f2ea; --w-ink: #18181b; --w-muted: #5f5a52; --w-line: rgba(24,24,27,.12);
--w-card: rgba(255,255,255,.9); --w-gold: #7a5f3d; --w-focus: #7a5f3d; --w-dark: #18181b; --w-on-dark: #faf7f1;
min-height: 100vh; background: var(--w-bg); color: var(--w-ink);
font-family: "Avenir Next", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}
:global(.dark).welcome {
--w-bg: #0c0c0e; --w-ink: #fafafa; --w-muted: #b8b4ac; --w-line: rgba(255,255,255,.14);
--w-card: rgba(255,255,255,.05); --w-dark: #fafafa; --w-on-dark: #18181b;
}
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0);}
.w-nav { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; gap: 24px;
padding: 14px clamp(20px, 5vw, 56px); border-bottom: 1px solid var(--w-line);
background: color-mix(in srgb, var(--w-bg) 88%, transparent); backdrop-filter: blur(12px);}
.w-brand { display: flex; align-items: center; gap: 10px; color: inherit; text-decoration: none;}
.w-brand-mark { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 12px;
background: #18181b; color: #fff; overflow: hidden;}
.w-brand-text { display: grid; line-height: 1.1;}
.w-brand-text small { font-size: 11px; letter-spacing:.16em; text-transform: uppercase; color: var(--w-muted);}
.w-nav-links { display: flex; gap: 22px; margin-left: auto;}
.w-nav-links a { color: var(--w-muted); text-decoration: none; font-size: 14px; display: inline-flex; align-items: center; min-height: 44px; padding: 0 4px; }
.w-nav-links a:hover { color: var(--w-ink);}
.w-nav-actions { display: flex; gap: 10px; align-items: center;}
.w-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px;
padding: 10px 20px; border-radius: 999px; border: 1px solid var(--w-line);
font-weight: 700; font-size: 15px; text-decoration: none; cursor: pointer; white-space: nowrap;
transition: background-color 150ms ease, border-color 150ms ease, opacity 150ms ease;}
.w-btn:hover { opacity: .92; }
.w-btn:active { transform: scale(.98); }
.w-btn:focus-visible, .w-nav-links a:focus-visible, .w-link:focus-visible,
.w-preset-chip:focus-visible, .w-faq summary:focus-visible, .w-final-secondary a:focus-visible {
outline: 2px solid var(--w-focus); outline-offset: 2px; }
.w-btn-ghost:hover { border-color: var(--w-muted); opacity: 1; }
.w-btn-dark { background: var(--w-dark); color: var(--w-on-dark); border-color: transparent;}
.w-btn-light { background: #faf7f1; color: #18181b; border-color: transparent;}
.w-btn-ghost { background: transparent; color: var(--w-ink);}
.w-btn-lg { min-height: 52px; padding: 13px 28px; font-size: 16px;}
.w-link { color: var(--w-muted); font-size: 14px; display: inline-flex; align-items: center; min-height: 44px; }
.w-hero { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(300px,.85fr);
gap: clamp(28px, 5vw, 72px); align-items: center; max-width: 1240px; margin: 0 auto;
padding: clamp(48px, 8vw, 96px) clamp(20px, 5vw, 56px) clamp(40px, 6vw, 72px);}
.w-eyebrow { font-size: 12px; font-weight: 700; letter-spacing:.14em; text-transform: uppercase; color: var(--w-muted);}
.w-hero h1,.w-section h2,.w-final h2 {
font-family: "Iowan Old Style", "Palatino Linotype", "Noto Serif SC", "Songti SC", serif;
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
.w-demo-card { border: 1px solid var(--w-line); border-radius: 18px; background: var(--w-card);
padding: 26px; box-shadow: 0 4px 8px rgba(41,37,32,.05), 0 12px 24px rgba(41,37,32,.08);}
.w-demo-head { display: flex; justify-content: space-between; font-size: 12px; color: var(--w-muted); letter-spacing:.08em;}
.w-demo-badge { border: 1px solid var(--w-line); border-radius: 999px; padding: 2px 10px;}
.w-demo-title { font-size: 22px; font-weight: 800; margin: 14px 0 16px;}
.w-demo-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px;}
.w-demo-list li { display: flex; justify-content: space-between; gap: 12px; padding: 10px 14px;
border-radius: 14px; font-size: 14px;}
.w-demo-list em { font-style: normal; font-size: 12px; white-space: nowrap;}
.w-demo-list--stuck li { background: rgba(190,60,50,.09); color: var(--w-muted);}
.w-demo-list--stuck em { color: #b23a30;}
.w-demo-list--saved li { background: rgba(46,125,80,.12);}
.w-demo-list--saved em { color: #256b44; font-weight: 700;}
.w-demo-arrow { text-align: center; font-weight: 800; margin: 14px 0;}
.w-demo-foot { margin-top: 16px; font-size: 13px; line-height: 1.7; color: var(--w-muted);}
.w-section { max-width: 1240px; margin: 0 auto; padding: clamp(40px, 6vw, 72px) clamp(20px, 5vw, 56px);}
.w-section h2 { font-size: clamp(30px, 4.4vw, 48px); margin: 14px 0 16px;}
.w-section-lead { color: var(--w-muted); line-height: 1.85; max-width: 44em;}
.w-timeline { list-style: none; margin: 36px 0 0; padding: 0; display: grid;
grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 0 40px;}
.w-timeline li { display: grid; grid-template-columns: 64px 1fr; gap: 16px; padding: 20px 0; border-top: 1px solid var(--w-line);}
.w-time { font-family: "JetBrains Mono", Consolas, monospace; font-weight: 700; color: var(--w-muted); padding-top: 3px; font-variant-numeric: tabular-nums;}
.w-timeline h3,.w-card h3 { font-size: 18px; margin: 0 0 8px;}
.w-timeline p,.w-card p { color: var(--w-muted); line-height: 1.8; font-size: 15px; margin: 0;}
.w-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 18px; margin-top: 32px;}
.w-card { border: 1px solid var(--w-line); border-radius: 16px; background: var(--w-card); padding: 28px;}
.w-card-index { font-family: "JetBrains Mono", Consolas, monospace; font-size: 12px; letter-spacing:.14em; color: var(--w-muted);}
.w-card h3 { margin-top: 14px;}
.w-table-wrap { overflow-x: auto; margin-top: 28px; border: 1px solid var(--w-line); border-radius: 16px; background: var(--w-card);}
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
border-radius: 20px; background: #18181b; color: #faf7f1; text-align: center; width: calc(100% - clamp(40px, 10vw, 112px));}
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
.w-journey li { display: flex; gap: 14px; border: 1px solid var(--w-line); border-radius: 16px;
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
</style>
