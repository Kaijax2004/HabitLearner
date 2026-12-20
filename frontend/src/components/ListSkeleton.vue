<template>
  <div class="list-skeleton" role="status" :aria-label="label">
    <div v-for="i in rows" :key="i" class="list-skeleton-row">
      <div v-if="avatar" class="skeleton list-skeleton-avatar"></div>
      <div class="list-skeleton-lines">
        <div class="skeleton list-skeleton-line" :style="{ width: widths[(i - 1) % widths.length] }"></div>
        <div v-if="twoLines" class="skeleton list-skeleton-line is-sub" :style="{ width: subWidths[(i - 1) % subWidths.length] }"></div>
      </div>
    </div>
  </div>
</template>

<script setup>
// 列表骨架屏：替代转圈/空白/「加载中」文字，形状贴近真实列表行（复用全局 .skeleton）
defineProps({
  rows: { type: Number, default: 4 },
  avatar: { type: Boolean, default: false },
  twoLines: { type: Boolean, default: true },
  label: { type: String, default: '正在加载' }
})
const widths = ['62%', '78%', '54%', '70%', '66%']
const subWidths = ['88%', '72%', '92%', '80%', '76%']
</script>

<style scoped>
.list-skeleton { display: grid; gap: 0.9rem; padding: 0.5rem 0; }
.list-skeleton-row { display: flex; align-items: center; gap: 0.75rem; }
.list-skeleton-avatar { width: 2.4rem; height: 2.4rem; border-radius: 999px; flex: none; }
.list-skeleton-lines { flex: 1; min-width: 0; display: grid; gap: 0.45rem; }
.list-skeleton-line { height: 0.95rem; }
.list-skeleton-line.is-sub { height: 0.75rem; opacity: 0.75; }
</style>
