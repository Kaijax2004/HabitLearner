<!--
  一键体验示例数据：写入带「示例」标记的习惯 / 今日时间块 / 收集箱条目。
  幂等：已存在示例习惯时不重复写入。文案草案待确认。
-->
<template>
  <div class="demo-data">
    <button type="button" class="demo-btn" :disabled="busy || seeded" @click="seed">
      {{ busy ? '正在填入示例…' : seeded ? '示例数据已填入 ✓' : label }}
    </button>
    <p v-if="message" class="demo-msg" role="status">{{ message }}</p>
    <p v-else class="demo-hint">示例都带「示例」标记，逛完可自行删除，不影响你的真实记录。</p>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { createHabit, getHabits } from '@/api/habits.js'
import { createScheduleBlock } from '@/api/scheduleBlocks.js'
import { createQuickCapture } from '@/api/workspace.js'

defineProps({
  label: { type: String, default: '一键体验：填入示例数据' }
})
const emit = defineEmits(['done'])

const busy = ref(false)
const seeded = ref(false)
const message = ref('')

const DEMO_HABITS = [
  { name: '示例 · 每日背单词 20 个', description: '示例习惯：体验打卡与连续天数，逛完可删除。', frequency: 'daily', target: 1, category: '示例' },
  { name: '示例 · 晚间复盘 5 分钟', description: '示例习惯：体验复盘闭环，逛完可删除。', frequency: 'daily', target: 1, category: '示例' }
]

const todayKey = () => {
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 10)
}

const demoBlocks = () => [
  { title: '示例 · 晨间三件事', start_time: '07:30', duration_minutes: 10 },
  { title: '示例 · 专注推进核心任务', start_time: '09:00', duration_minutes: 50 },
  { title: '示例 · 复习卡到期练习', start_time: '20:00', duration_minutes: 15 }
].map((b) => ({ ...b, scheduled_date: todayKey(), source_type: 'manual', status: 'scheduled' }))

const DEMO_CAPTURES = [
  { type: 'idea', content: '示例收集：把课表粘贴进来，一键转成日程试试。' },
  { type: 'task', content: '示例待办：体验失控救援——把今天的积压压成最小版。' }
]

const unwrap = (r) => {
  if (!r?.success) throw new Error(r?.error || r?.message || '操作失败')
  return r
}

const checkSeeded = async () => {
  try {
    const r = await getHabits()
    const list = r?.data?.habits || r?.data || []
    if (Array.isArray(list) && list.some((h) => String(h?.name || '').startsWith('示例 ·'))) {
      seeded.value = true
    }
  } catch { /* 查不到就允许点击，写入时再报错 */ }
}

const seed = async () => {
  if (busy.value || seeded.value) return
  busy.value = true
  message.value = ''
  const done = { habits: 0, blocks: 0, captures: 0 }
  const failures = []
  try {
    await checkSeeded()
    if (seeded.value) {
      message.value = '示例数据已经在了，去今日工作台看看吧。'
      return
    }
    for (const habit of DEMO_HABITS) {
      try { unwrap(await createHabit(habit)); done.habits += 1 } catch (e) { failures.push(`习惯：${e.message}`) }
    }
    for (const block of demoBlocks()) {
      try { unwrap(await createScheduleBlock(block)); done.blocks += 1 } catch (e) { failures.push(`时间块：${e.message}`) }
    }
    for (const capture of DEMO_CAPTURES) {
      try { unwrap(await createQuickCapture(capture)); done.captures += 1 } catch (e) { failures.push(`收集：${e.message}`) }
    }
    seeded.value = done.habits > 0
    message.value = failures.length
      ? `已填入习惯 ${done.habits}、时间块 ${done.blocks}、收集 ${done.captures}；部分失败：${failures[0]}`
      : `示例就绪：${done.habits} 个习惯、今日 ${done.blocks} 个时间块、${done.captures} 条收集。去今日工作台逛逛吧。`
    emit('done', { ...done, failures })
  } finally {
    busy.value = false
  }
}

onMounted(checkSeeded)
</script>

<style scoped>
.demo-data { display: grid; gap: 8px; justify-items: start; }
.demo-btn { min-height: 44px; padding: 10px 22px; border-radius: 999px; cursor: pointer;
  border: 1px dashed rgba(127,127,127,.55); background: transparent; color: inherit;
  font-weight: 700; font-size: 15px; }
.demo-btn:hover:not(:disabled) { border-style: solid; }
.demo-btn:disabled { opacity: .55; cursor: default; }
.demo-msg { margin: 0; font-size: 14px; line-height: 1.7; }
.demo-hint { margin: 0; font-size: 13px; opacity: .65; line-height: 1.7; }
</style>
