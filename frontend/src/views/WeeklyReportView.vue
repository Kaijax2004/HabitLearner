<!-- 成长周报页：分享卡 + 示例数据入口。 -->
<template>
<div class="weekly-page">
<header class="wp-nav">
<RouterLink class="wp-brand" to="/dashboard">
<span class="wp-brand-mark"><Logo size="default" /></span>
<span><strong>习知</strong><small>HabitLearner</small></span>
</RouterLink>
<button type="button" class="wp-back" @click="goBack">← 返回</button>
</header>
<main class="wp-main">
<p class="wp-eyebrow">成长周报</p>
<h1>这一周，你其实没白过。</h1>
<p class="wp-lead"><!-- -->打卡、专注、完成块和复习正确率汇成一张卡。图片在本地生成，点下载才离开你的设备。</p>
<WeeklyShareCard @state="onCardState" />
<section class="wp-adjust">
<h2>下周调整卡</h2>
<p>写一句本周完成和下周最重要的一件事，确认后复盘与调整一起落库（下周一排程）。</p>
<form @submit.prevent="applyAdjustment">
<input v-model="completed" placeholder="本周完成了什么" />
<input v-model="nextStep" placeholder="下周最重要的一件事" />
<button type="submit" :disabled="applying || !nextStep.trim()">{{ applying ? '落库中...' : '确认应用调整' }}</button>
</form>
<p v-if="adjustMsg" class="wp-adjust-msg">{{ adjustMsg }}
<button v-if="adjustUndo" type="button" class="wp-undo" @click="undoAdjustment">撤销这次调整</button></p>
</section>
<section v-if="showDemo" class="wp-demo">
<h2>卡片还是空的？</h2>
<p>先一键填入示例数据逛逛工作台，或者去做新手问诊生成你的 7 天计划。</p>
<div class="wp-demo-actions">
<DemoDataButton />
<RouterLink class="wp-btn" to="/onboarding">做新手问诊</RouterLink>
</div>
</section>
</main>
</div>
</template>

<script setup>
import Logo from '@/components/Logo.vue'
import WeeklyShareCard from '@/components/WeeklyShareCard.vue'
import DemoDataButton from '@/components/DemoDataButton.vue'
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { goBack as navigateBack } from '@/composables/useBackNavigation.js'
const router = useRouter()
const route = useRoute()
const goBack = () => navigateBack(router, route, '/dashboard')
import { rollbackWorkspaceEvent, runMascotAssistantAction } from '@/api/workspace.js'
const completed = ref('')
const nextStep = ref('')
const applying = ref(false)
const adjustMsg = ref('')
const adjustUndo = ref(null)
const undoAdjustment = async () => {
  if (!adjustUndo.value) return
  const eventId = adjustUndo.value
  adjustUndo.value = null
  try {
    const r = await rollbackWorkspaceEvent(eventId)
    adjustMsg.value = r?.success ? '已撤销这次调整' : (r?.error || '撤销失败')
  } catch (e) { adjustMsg.value = e?.message || '撤销失败' }
}
const applyAdjustment = async () => {
  applying.value = true
  try {
    const monday = new Date(); monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7 || 7))
    const date = monday.toISOString().slice(0, 10)
    const r = await runMascotAssistantAction({ action: 'apply_review_adjustment', payload: {
      review: { type: 'weekly', completed: completed.value, nextStep: nextStep.value },
      adjustments: [{ kind: 'add_block', title: nextStep.value, date, durationMinutes: 45 }]
    } })
    adjustMsg.value = r?.success ? (r.message || '调整已落库') : (r?.error || '落库失败')
    adjustUndo.value = r?.success && r.data?.undoable ? r.data.eventId : null
    if (r?.success) { completed.value = ''; nextStep.value = '' }
  } catch (e) { adjustMsg.value = e?.message || '落库失败' } finally { applying.value = false }
}

// 周报真有数据时不再推示例数据；空/出错/未加载完才显示
const showDemo = ref(true)
const onCardState = ({ empty, error }) => { showDemo.value = empty || error }
</script>

<style scoped>
.weekly-page {
--wp-bg: var(--paper-warm); --wp-ink: var(--ink); --wp-muted: var(--ink-soft); --wp-line: rgba(24,24,27,.14);
min-height: 100vh; background: var(--wp-bg); color: var(--wp-ink);
font-family: "Avenir Next", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}
:global(.dark).weekly-page { --wp-bg: #0c0c0e; --wp-ink: var(--paper-white); --wp-muted: #a1a1aa; --wp-line: rgba(255,255,255,.16);}
.wp-nav { display: flex; justify-content: space-between; align-items: center;
padding: 16px clamp(20px, 5vw, 48px); border-bottom: 1px solid var(--wp-line);}
.wp-brand { display: flex; gap: 10px; align-items: center; color: inherit; text-decoration: none;}
.wp-brand span:last-child { display: grid; line-height: 1.1;}
.wp-brand small { font-size: 11px; letter-spacing:.22em; text-transform: uppercase; color: var(--wp-muted);}
.wp-brand-mark { display: grid; place-items: center; width: 40px; height: 40px; border-radius: var(--radius-md); background: var(--ink); color: var(--white); overflow: hidden;}
.wp-back { color: var(--wp-muted); background: none; border: 0; cursor: pointer; font: inherit; text-decoration: none; font-weight: 600; font-size: 15px; min-height: 44px; min-width: 44px; padding: 0 8px; display: inline-flex; align-items: center; touch-action: manipulation;}
.wp-main { max-width: 760px; margin: 0 auto; padding: clamp(36px, 6vw, 64px) clamp(20px, 5vw, 40px) 80px; display: grid; gap: 8px;}
.wp-eyebrow { font-size: 12px; font-weight: 700; letter-spacing:.22em; text-transform: uppercase; color: var(--wp-muted); margin: 0;}
.wp-main h1 { font-size: clamp(30px, 5vw, 46px); margin: 10px 0 12px; letter-spacing: -.02em;
font-family: "Iowan Old Style", "Noto Serif SC", "Songti SC", serif;}
.wp-lead { color: var(--wp-muted); line-height: 1.85; margin: 0 0 32px; max-width: 36em;}
.wp-demo { margin-top: 44px; padding-top: 28px; border-top: 1px dashed var(--wp-line);}
.wp-demo h2 { font-size: 20px; margin: 0 0 10px;}
.wp-demo p { color: var(--wp-muted); line-height: 1.8; margin: 0 0 18px;}
.wp-demo-actions { display: flex; gap: 14px; align-items: flex-start; flex-wrap: wrap;}
.wp-btn { display: inline-flex; align-items: center; min-height: 44px; padding: 10px 22px; border-radius: 999px;
border: 1px solid var(--wp-line); color: var(--wp-ink); font-weight: 700; text-decoration: none; font-size: 15px;}
.wp-adjust { margin-top: 36px; display: grid; gap: 10px; }
.wp-adjust h2 { font-size: 20px; margin: 0; }
.wp-adjust p { color: var(--wp-muted); line-height: 1.8; margin: 0; }
.wp-adjust form { display: grid; gap: 10px; }
.wp-adjust input { border: 1px solid var(--wp-line); border-radius: var(--radius-md); padding: 12px 14px; font-size: 15px; background: transparent; color: var(--wp-ink); }
.wp-adjust button { min-height: 44px; border-radius: 999px; border: 1px solid var(--wp-ink); background: var(--wp-ink); color: var(--wp-bg); font-weight: 700; cursor: pointer; }
.wp-adjust button:disabled { opacity: .5; }
</style>
