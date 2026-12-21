<template>
  <span
    class="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300"
    role="status"
    aria-live="polite"
    :data-save-status="resolvedStatus"
  >
    <span class="h-2 w-2 shrink-0 rounded-full" :class="dotClass"></span>
    <span>{{ displayText }}</span>
  </span>
</template>

<script setup>
import { computed } from 'vue'

// 双编辑器统一保存状态（合并第一步）：计划编辑器与笔记/备忘编辑壳共用同一顶栏组件。
// 只负责展示，不持有保存逻辑：
// - 新代码传 status 枚举：saved | saving | unsaved | offline | conflict | error，
//   文案由调用方按双端同口径生成（已保存 HH:mm / 保存中… / 离线，联网自动同步）
// - 旧代码可继续传 text 中文文案（已保存/保存中/未保存/保存失败），组件反推状态点颜色，
//   这样接入时不用改任何保存赋值逻辑。
const props = defineProps({
  status: { type: String, default: '' },
  text: { type: String, default: '' }
})

const STATUS_TEXT = {
  saved: '已保存',
  saving: '保存中',
  unsaved: '未保存',
  error: '保存失败',
  offline: '离线，联网自动同步',
  conflict: '有冲突，待选择'
}

const STATUS_DOT = {
  saved: 'bg-zinc-950 dark:bg-white',
  saving: 'bg-zinc-400',
  unsaved: 'bg-amber-500',
  error: 'bg-red-500',
  offline: 'bg-amber-500',
  conflict: 'bg-red-500'
}

const TEXT_TO_STATUS = Object.fromEntries(
  Object.entries(STATUS_TEXT).map(([status, text]) => [text, status])
)

const resolvedStatus = computed(() => {
  if (props.status && STATUS_TEXT[props.status]) return props.status
  if (TEXT_TO_STATUS[props.text]) return TEXT_TO_STATUS[props.text]
  if (props.text.startsWith('已保存')) return 'saved'
  if (props.text.startsWith('保存中')) return 'saving'
  if (props.text.startsWith('离线')) return 'offline'
  if (props.text.startsWith('有冲突')) return 'conflict'
  if (props.text.startsWith('未保存')) return 'unsaved'
  return 'saved'
})

const displayText = computed(() => props.text || STATUS_TEXT[resolvedStatus.value])
const dotClass = computed(() => STATUS_DOT[resolvedStatus.value] || 'bg-zinc-500')
</script>
