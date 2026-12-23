<template>
  <section class="dashboard-footer-grid">
    <BaseCard class="dashboard-72-card" :hover="false">
      <div class="dashboard-section-heading">
        <div>
          <p class="workbench-eyebrow">未来三天</p>
          <h2>接下来 72 小时</h2>
          <p v-if="!expanded" class="dashboard-72-summary">{{ totalItems ? `共 ${totalItems} 项安排` : '暂无明确安排' }}，展开查看明细</p>
        </div>
        <button type="button" class="workbench-secondary" :aria-expanded="expanded" @click="expanded = !expanded">
          {{ expanded ? '收起' : '展开' }}
        </button>
      </div>
      <div v-if="expanded" class="dashboard-72-list">
        <button v-for="day in days" :key="day.date" type="button" class="dashboard-72-row" @click="$emit('open-plan')">
          <span>
            <strong>{{ day.label }}</strong>
            <small>{{ day.date }}</small>
          </span>
          <span class="dashboard-72-items">{{ (day.plans?.length || 0) + (day.scheduleBlocks?.length || 0) }} 项</span>
          <span class="dashboard-72-preview">{{ previewItems(day).map((item) => item.title).join(' · ') || '暂无明确安排' }}</span>
          <span>→</span>
        </button>
        <button type="button" class="workbench-secondary dashboard-72-plan-link" @click="$emit('open-plan')">查看计划</button>
      </div>
    </BaseCard>

    <BaseCard class="dashboard-review-card" :class="{ 'is-evening': isEvening, 'is-daytime': !isEvening && !hasReview }" :hover="false">
      <div class="dashboard-section-heading">
        <div>
          <p class="workbench-eyebrow">晚间收口</p>
          <h2>晚间复盘</h2>
        </div>
        <span class="dashboard-review-state">{{ hasReview ? '已记录' : isEvening ? '待收口' : '晚间再写' }}</span>
      </div>
      <p class="dashboard-review-text">{{ reviewText }}</p>
      <button
        type="button"
        :class="isEvening || hasReview ? 'workbench-primary' : 'workbench-secondary'"
        @click="$emit('open-review')"
      >{{ hasReview ? '查看 / 补充复盘' : '写今日复盘' }}</button>
    </BaseCard>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import BaseCard from '@/components/BaseCard.vue'

const props = defineProps({
  days: { type: Array, default: () => [] },
  hasReview: { type: Boolean, default: false },
  reviewSummary: { type: String, default: '' },
  previewItems: { type: Function, required: true }
})

defineEmits(['open-plan', 'open-review'])

// 72 小时非今日核心：默认折叠，只露总量
const expanded = ref(false)
const totalItems = computed(() => props.days.reduce(
  (sum, day) => sum + (day.plans?.length || 0) + (day.scheduleBlocks?.length || 0), 0
))

// 复盘全页只留这一个主入口：18 点前弱化，晚间才强调
const isEvening = computed(() => new Date().getHours() >= 18)
const reviewText = computed(() => {
  if (props.hasReview) return props.reviewSummary || '已有今日复盘记录，可以继续补充。'
  return isEvening.value
    ? '把今天收好：完成了什么、卡住什么、明天第一步是什么。'
    : '白天先推进，18 点后再回来收口复盘。'
})
</script>

<style>
.dashboard-footer-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: stretch;
  gap: var(--workbench-content-gap);
  min-width: 0;
}

.dashboard-72-card,
.dashboard-review-card {
  min-width: 0;
  border: 1px solid var(--workbench-border);
  border-radius: var(--workbench-radius);
  background: var(--workbench-surface);
  box-shadow: var(--shadow-3);
}

.dashboard-section-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
}

.dashboard-section-heading h2 {
  margin-top: 0.45rem;
  color: var(--workbench-text);
  font-size: 1.35rem;
  font-weight: 750;
  letter-spacing: -0.045em;
}

.dashboard-72-list {
  display: grid;
  gap: 0.2rem;
  margin-top: 1rem;
}

.dashboard-72-row {
  display: grid;
  grid-template-columns: 4.5rem 3rem minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.8rem;
  width: 100%;
  border: 0;
  border-bottom: 1px solid var(--workbench-border);
  background: transparent;
  padding: 0.75rem 0;
  text-align: left;
}

.dashboard-72-row strong,
.dashboard-72-row small {
  display: block;
}

.dashboard-72-row strong {
  color: var(--workbench-text);
  font-size: 0.78rem;
}

.dashboard-72-row small,
.dashboard-72-items,
.dashboard-72-preview,
.dashboard-72-row > span:last-child {
  color: var(--workbench-text-muted);
  font-size: 0.68rem;
}

.dashboard-72-preview {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}


@media (max-width: 767px) {
  .dashboard-footer-grid {
    grid-template-columns: 1fr;
  }
}
.dashboard-72-summary {
  margin-top: 0.35rem;
  color: var(--workbench-text-muted);
  font-size: 0.72rem;
}

.dashboard-72-plan-link {
  justify-self: start;
  margin-top: 0.8rem;
}

.dashboard-review-card {
  display: grid;
  align-content: start;
  gap: 0.85rem;
}

.dashboard-review-card.is-daytime {
  opacity: 0.72;
}

.dashboard-review-card.is-evening {
  border-color: color-mix(in srgb, var(--workbench-accent, var(--accent-soft)) 45%, var(--workbench-border));
}

.dashboard-review-state {
  color: var(--workbench-text-muted);
  font-size: 0.72rem;
  font-weight: 700;
  white-space: nowrap;
}

.dashboard-review-text {
  color: var(--workbench-text-muted);
  font-size: 0.82rem;
  line-height: 1.7;
}

.dashboard-review-card > button {
  justify-self: start;
}
</style>
