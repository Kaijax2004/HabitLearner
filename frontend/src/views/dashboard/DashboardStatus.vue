<template>
  <BaseCard class="dashboard-status-card" :hover="false">
    <div class="dashboard-section-heading">
      <div>
        <p class="workbench-eyebrow">今日打卡</p>
        <h2>习惯打卡</h2>
        <p v-if="habits.length" class="dashboard-habit-progress">{{ doneCount }}/{{ habits.length }} 已完成{{ doneCount < habits.length ? '，未达标的排在前面' : '，今天全部达标' }}</p>
      </div>
      <button type="button" class="workbench-secondary" @click="$emit('manage-habits')">管理习惯</button>
    </div>

    <div class="dashboard-habit-list">
      <ListSkeleton v-if="habitLoading" :rows="3" label="正在同步习惯" />
      <template v-else-if="habits.length">
        <div v-for="habit in sortedHabits" :key="habit.id" class="dashboard-habit-row">
          <button type="button" class="dashboard-habit-main" @click="$emit('open-habit', habit.id)">
            <span class="habit-preview-dot" :style="{ backgroundColor: habit.color || '#18181b' }"></span>
            <span class="min-w-0 flex-1 text-left">
              <strong>{{ habit.name }}</strong>
              <small>{{ habit.count }}/{{ habit.target }} · 连续 {{ habit.streak || 0 }} 天</small>
            </span>
          </button>
          <button
            type="button"
            class="dashboard-check-button"
            :class="{ 'is-completed': habit.done }"
            :disabled="habit.done || checkingId === habit.id"
            @click.stop="$emit('check-habit', habit)"
          >{{ checkingId === habit.id ? '记录中' : habit.done ? '已完成' : '打卡' }}</button>
        </div>
      </template>
      <div v-else class="dashboard-empty">
        <p>还没有习惯记录。</p>
        <button type="button" class="workbench-secondary" @click="$emit('create-habit')">创建习惯</button>
      </div>
    </div>


    <div class="dashboard-ai-entry">
      <div>
        <p class="workbench-eyebrow">小安建议</p>
        <strong>问 小安：今天先做什么？</strong>
        <span>{{ aiStatusText }}</span>
      </div>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="workbench-primary" :disabled="aiLoading" @click="$emit('ask-ai')">
          {{ aiLoading ? '生成中' : '问 小安' }}
        </button>
        <button v-if="aiErrorCode === 'AI_NOT_CONFIGURED'" type="button" class="workbench-secondary" @click="$emit('configure-ai')">
          配置
        </button>
      </div>
    </div>
    <p v-if="aiReply" class="dashboard-ai-reply">{{ aiReply }}</p>
  </BaseCard>
</template>

<script setup>
import { computed } from 'vue'
import BaseCard from '@/components/BaseCard.vue'
import ListSkeleton from '@/components/ListSkeleton.vue'

const props = defineProps({
  habits: { type: Array, default: () => [] },
  habitLoading: { type: Boolean, default: false },
  checkingId: { type: [String, Number, null], default: null },
  aiLoading: { type: Boolean, default: false },
  aiErrorCode: { type: String, default: '' },
  aiStatusText: { type: String, default: '' },
  aiReply: { type: String, default: '' }
})

defineEmits([
  'manage-habits',
  'open-habit',
  'check-habit',
  'create-habit',
  'ask-ai',
  'configure-ai'
])
const sortedHabits = computed(() => [...props.habits].sort((a, b) => Number(Boolean(a.done)) - Number(Boolean(b.done))))
const doneCount = computed(() => props.habits.filter((habit) => habit.done).length)
</script>

<style scoped>
.dashboard-status-card {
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

.dashboard-habit-progress {
  margin-top: 0.35rem;
  color: var(--workbench-text-muted);
  font-size: 0.72rem;
}

.dashboard-habit-list {
  display: grid;
  gap: 0.35rem;
  margin-top: 1.2rem;
}

.dashboard-habit-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  border-bottom: 1px solid var(--workbench-border);
  padding: 0.65rem 0;
}

.dashboard-habit-main {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 0.65rem;
  border: 0;
  background: transparent;
}

.dashboard-habit-main strong,
.dashboard-habit-main small {
  display: block;
}

.dashboard-habit-main strong {
  overflow: hidden;
  color: var(--workbench-text);
  font-size: 0.8rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dashboard-habit-main small,
.dashboard-ai-entry span {
  color: var(--workbench-text-muted);
  font-size: 0.68rem;
  line-height: 1.5;
}

.dashboard-check-button {
  border: 1px solid var(--workbench-border);
  border-radius: var(--radius-md);
  background: var(--workbench-surface);
  color: var(--workbench-text-muted);
  padding: 0.4rem 0.65rem;
  font-size: 0.68rem;
}

.dashboard-check-button.is-completed {
  border-color: #86efac;
  color: #15803d;
}

.dashboard-ai-entry {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1rem;
  margin-top: 1rem;
  border: 1px solid var(--workbench-border);
  border-radius: calc(var(--workbench-radius) - 0.2rem);
  background: var(--workbench-surface-muted);
  padding: 0.9rem;
}

.dashboard-ai-entry > div {
  min-width: 0;
}

.dashboard-ai-entry strong,
.dashboard-ai-entry span {
  display: block;
  overflow-wrap: anywhere;
}

.dashboard-ai-entry strong {
  margin-top: 0.35rem;
  color: var(--workbench-text);
  font-size: 0.78rem;
}

.dashboard-ai-entry span {
  margin-top: 0.25rem;
}

.dashboard-ai-reply {
  margin-top: 0.7rem;
  color: var(--workbench-text-muted);
  font-size: 0.76rem;
  line-height: 1.7;
}

.dashboard-empty {
  display: grid;
  gap: 0.8rem;
  color: var(--workbench-text-muted);
  font-size: 0.82rem;
}
</style>
