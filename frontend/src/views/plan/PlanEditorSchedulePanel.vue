<template>
  <Teleport to="body">
    <div v-if="showUnscheduledPanel" class="fixed inset-0 z-[1240] flex justify-end bg-black/35 backdrop-blur-sm" @click="$emit('close-unscheduled')">
      <aside class="flex h-full w-full max-w-md flex-col border-l border-zinc-200 bg-white/95 p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950/95" @click.stop>
        <div class="flex items-start justify-between gap-4">
          <div>
            <p class="text-xs font-semibold uppercase tracking-label-lg text-muted-foreground">Unscheduled</p>
            <h3 class="mt-2 text-xl font-semibold tracking-tight text-zinc-950 dark:text-white">待安排池</h3>
            <p class="mt-2 text-sm leading-6 text-muted-foreground">点快捷按钮一键安排到日程（默认 1 小时），或点「自定义」自己选时间。安排后进入今日工作台。</p>
          </div>
          <button type="button" class="rounded-full border border-zinc-200 px-3 py-1.5 text-xs font-medium text-muted-foreground dark:border-zinc-700 dark:text-zinc-300" @click="$emit('close-unscheduled')">关闭</button>
        </div>

        <div class="mt-5 flex items-center justify-between rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm dark:border-zinc-800 dark:bg-zinc-900/70">
          <span class="text-muted-foreground">当前未安排</span>
          <strong class="text-lg font-semibold text-zinc-950 dark:text-white">{{ filteredUnscheduledBlocks.length }}</strong>
        </div>

        <div class="mt-4 grid gap-3 sm:grid-cols-2">
          <label class="unscheduled-filter-field">
            <span>搜索</span>
            <input :value="unscheduledSearch" type="search" placeholder="搜索计划块内容" @input="$emit('update-search', $event.target.value)" />
          </label>
          <label class="unscheduled-filter-field">
            <span>类型</span>
            <select :value="unscheduledTypeFilter" @change="$emit('update-type', $event.target.value)">
              <option value="all">全部类型</option>
              <option v-for="option in unscheduledTypeOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
          </label>
        </div>

        <div v-if="filteredUnscheduledBlocks.length" class="mt-4 rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/70">
          <div class="flex items-center justify-between gap-3 text-xs">
            <span class="font-semibold text-zinc-700 dark:text-zinc-200">批量安排{{ selectedBlocks.length ? ` · 已选 ${selectedBlocks.length}` : '' }}</span>
            <span class="flex gap-2">
              <button type="button" class="batch-link" @click="selectAllFiltered">全选当前</button>
              <button v-if="selectedBlocks.length" type="button" class="batch-link" @click="clearSelection">清空</button>
            </span>
          </div>
          <p v-if="!selectedBlocks.length" class="mt-1.5 text-xs leading-5 text-muted-foreground">勾选下面的计划块后，可一次性排到同一时段起、依次顺延。</p>
          <div v-else class="mt-2.5 flex flex-wrap gap-1.5">
            <button
              v-for="preset in quickPresets"
              :key="`batch-${preset.key}`"
              type="button"
              class="quick-chip quick-chip--batch"
              :disabled="batchScheduling"
              :title="`从 ${formatSlotLabel(preset.date, preset.startTime, preset.durationMinutes)} 起依次排开`"
              @click="$emit('batch-quick-schedule', { blocks: selectedBlocks, preset })"
            >{{ batchScheduling ? '安排中…' : `${preset.label} ${preset.startTime} 起` }}</button>
          </div>
        </div>

        <div class="mt-5 min-h-0 flex-1 overflow-y-auto pr-1">
          <div v-if="scheduleBlocksLoading" class="rounded-3xl border border-dashed border-zinc-200 p-6 text-sm text-muted-foreground dark:border-zinc-800 dark:text-zinc-400">正在同步日程状态...</div>
          <div v-else-if="!filteredUnscheduledBlocks.length" class="rounded-3xl border border-dashed border-zinc-200 p-6 text-sm leading-6 text-muted-foreground dark:border-zinc-800 dark:text-zinc-400">{{ unscheduledEmptyText }}</div>
          <div v-else class="space-y-3">
            <article v-for="block in filteredUnscheduledBlocks" :key="`unscheduled-${block.id}`" class="rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
              <div class="flex items-start gap-3">
                <input
                  type="checkbox"
                  class="mt-1 shrink-0"
                  :checked="selectedIds.has(String(block.id))"
                  :aria-label="`选择「${getBlockTextContent(block) || '未命名计划块'}」批量安排`"
                  @change="toggleSelected(block)"
                />
                <div class="min-w-0 flex-1">
                  <p class="line-clamp-2 text-sm font-semibold leading-6 text-zinc-950 dark:text-white">{{ getBlockTextContent(block) || '未命名计划块' }}</p>
                  <p class="mt-1 text-xs text-muted-foreground">{{ blockTypeLabel(block.type) }}</p>
                </div>
                <button type="button" class="shrink-0 rounded-2xl border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-700 dark:border-zinc-700 dark:text-zinc-200" @click="$emit('schedule', block)">自定义</button>
              </div>
              <div class="mt-3 flex flex-wrap gap-1.5">
                <button
                  v-for="preset in quickPresets"
                  :key="`${block.id}-${preset.key}`"
                  type="button"
                  class="quick-chip"
                  :disabled="isQuickScheduling(block) || batchScheduling"
                  :title="`安排到 ${formatSlotLabel(preset.date, preset.startTime, preset.durationMinutes)}`"
                  @click="$emit('quick-schedule', { block, preset })"
                >{{ isQuickScheduling(block) ? '安排中…' : `${preset.label} ${preset.startTime}` }}</button>
              </div>
            </article>
          </div>
        </div>
      </aside>
    </div>

    <div v-if="scheduleDialog.show" class="fixed inset-0 z-[1250] flex items-center justify-center bg-black/45 px-4 backdrop-blur-sm" @click="$emit('close-dialog')">
      <div class="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-apple-hero border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950" @click.stop>
        <div class="flex items-start justify-between gap-4">
          <div>
            <p class="text-xs font-semibold uppercase tracking-label-lg text-muted-foreground">Schedule Block</p>
            <h3 class="mt-2 text-xl font-semibold tracking-tight text-zinc-950 dark:text-white">安排到日程</h3>
            <p class="mt-2 text-sm leading-6 text-muted-foreground">这只会创建一次执行安排，不会删除或改写原计划块。</p>
          </div>
          <button type="button" class="rounded-full border border-zinc-200 px-3 py-1.5 text-xs font-medium text-muted-foreground dark:border-zinc-700 dark:text-zinc-300" @click="$emit('close-dialog')">关闭</button>
        </div>

        <div class="mt-5 grid gap-4">
          <label class="grid gap-2 text-sm font-medium text-zinc-700 dark:text-zinc-200">
            <span>执行标题</span>
            <input v-model="scheduleDialog.title" class="schedule-input" maxlength="255" placeholder="这次要执行什么" />
          </label>

          <div class="grid gap-2">
            <span class="chip-group-label">快捷日期</span>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="preset in datePresets"
                :key="`date-${preset.key}`"
                type="button"
                class="quick-chip"
                :class="{ 'quick-chip--on': scheduleDialog.date === preset.date }"
                @click="scheduleDialog.date = preset.date"
              >{{ preset.label }}</button>
            </div>
          </div>

          <div class="grid gap-2">
            <span class="chip-group-label">开始时段</span>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="preset in timePresets"
                :key="`time-${preset.key}`"
                type="button"
                class="quick-chip"
                :class="{ 'quick-chip--on': scheduleDialog.startTime === preset.startTime }"
                @click="scheduleDialog.startTime = preset.startTime"
              >{{ preset.label }}</button>
              <button
                type="button"
                class="quick-chip"
                :class="{ 'quick-chip--on': !scheduleDialog.startTime }"
                @click="scheduleDialog.startTime = ''"
              >不限时段</button>
            </div>
          </div>

          <div class="grid gap-2">
            <span class="chip-group-label">持续时长</span>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="preset in DURATION_PRESETS"
                :key="`duration-${preset.minutes}`"
                type="button"
                class="quick-chip"
                :class="{ 'quick-chip--on': Number(scheduleDialog.durationMinutes) === preset.minutes }"
                @click="scheduleDialog.durationMinutes = preset.minutes"
              >{{ preset.label }}</button>
            </div>
          </div>

          <div class="grid gap-4 md:grid-cols-3">
            <label class="grid gap-2 text-sm font-medium text-zinc-700 dark:text-zinc-200">
              <span>日期</span>
              <input v-model="scheduleDialog.date" type="date" class="schedule-input" />
            </label>
            <label class="grid gap-2 text-sm font-medium text-zinc-700 dark:text-zinc-200">
              <span>开始时间</span>
              <input v-model="scheduleDialog.startTime" type="time" class="schedule-input" />
            </label>
            <label class="grid gap-2 text-sm font-medium text-zinc-700 dark:text-zinc-200">
              <span>持续分钟</span>
              <input v-model.number="scheduleDialog.durationMinutes" type="number" min="5" max="480" step="5" class="schedule-input" />
            </label>
          </div>

          <p v-if="scheduleDialog.date" class="rounded-2xl bg-zinc-50 px-4 py-3 text-sm text-zinc-700 dark:bg-zinc-900/70 dark:text-zinc-200">
            将安排：<strong>{{ formatSlotLabel(scheduleDialog.date, scheduleDialog.startTime, scheduleDialog.durationMinutes) }}</strong>
          </p>
        </div>

        <div class="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
          <button type="button" class="rounded-2xl border border-zinc-200 px-5 py-3 text-sm font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-200" @click="$emit('close-dialog')">取消</button>
          <button type="button" class="rounded-2xl bg-zinc-950 px-5 py-3 text-sm font-semibold text-white dark:bg-white dark:text-zinc-950" :disabled="scheduleDialog.isSubmitting" @click="$emit('submit')">
            {{ scheduleDialog.isSubmitting ? '安排中...' : '确认安排' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { buildDatePresets, buildQuickPresets, buildTimePresets, DURATION_PRESETS, formatSlotLabel } from '@/utils/schedulePresets'

const props = defineProps({
  showUnscheduledPanel: { type: Boolean, default: false },
  scheduleDialog: { type: Object, required: true },
  filteredUnscheduledBlocks: { type: Array, default: () => [] },
  scheduleBlocksLoading: { type: Boolean, default: false },
  unscheduledSearch: { type: String, default: '' },
  unscheduledTypeFilter: { type: String, default: 'all' },
  unscheduledTypeOptions: { type: Array, default: () => [] },
  unscheduledEmptyText: { type: String, default: '' },
  quickSchedulingIds: { type: Array, default: () => [] },
  batchScheduling: { type: Boolean, default: false },
  getBlockTextContent: { type: Function, required: true },
  blockTypeLabel: { type: Function, required: true }
})

defineEmits(['close-unscheduled', 'update-search', 'update-type', 'schedule', 'quick-schedule', 'batch-quick-schedule', 'close-dialog', 'submit'])

// 预设依赖当前时刻：每次打开池子/弹窗时刷新，避免长会话里「今天」时间过期
const presetNow = ref(new Date())
watch(() => [props.showUnscheduledPanel, props.scheduleDialog.show], ([panel, dialog]) => {
  if (panel || dialog) presetNow.value = new Date()
})
const quickPresets = computed(() => buildQuickPresets(presetNow.value))
const datePresets = computed(() => buildDatePresets(presetNow.value))
const timePresets = computed(() => buildTimePresets(presetNow.value))

const isQuickScheduling = (block) => props.quickSchedulingIds.some((id) => String(id) === String(block.id))

const selectedIds = ref(new Set())
const selectedBlocks = computed(() => props.filteredUnscheduledBlocks.filter((block) => selectedIds.value.has(String(block.id))))
const toggleSelected = (block) => {
  const next = new Set(selectedIds.value)
  const id = String(block.id)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selectedIds.value = next
}
const selectAllFiltered = () => {
  selectedIds.value = new Set(props.filteredUnscheduledBlocks.map((block) => String(block.id)))
}
const clearSelection = () => { selectedIds.value = new Set() }
// 已安排掉/被筛选掉的块不再留在选择里，避免批量按钮计数与实际不一致
watch(() => props.filteredUnscheduledBlocks, (blocks) => {
  const visible = new Set(blocks.map((block) => String(block.id)))
  if ([...selectedIds.value].some((id) => !visible.has(id))) {
    selectedIds.value = new Set([...selectedIds.value].filter((id) => visible.has(id)))
  }
})
</script>

<style scoped>
.unscheduled-filter-field {
  display: grid;
  gap: 0.4rem;
  color: var(--zinc-500);
  font-size: 0.68rem;
  font-weight: 700;
}

.unscheduled-filter-field input,
.unscheduled-filter-field select,
.schedule-input {
  width: 100%;
  border: 1px solid #e4e4e7;
  border-radius: var(--radius-lg);
  background: white;
  color: var(--ink);
  padding: 0.7rem 0.8rem;
  font-size: 0.8rem;
  outline: none;
}

.dark .unscheduled-filter-field input,
.dark .unscheduled-filter-field select,
.dark .schedule-input {
  border-color: #3f3f46;
  background: var(--ink);
  color: var(--zinc-100);
}

.chip-group-label {
  font-size: 0.68rem;
  font-weight: 700;
  color: var(--zinc-500);
}

.quick-chip {
  border: 1px solid #e4e4e7;
  border-radius: 999px;
  background: transparent;
  color: inherit;
  padding: 0.38rem 0.7rem;
  font-size: 0.72rem;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  transition: background var(--motion-base), color var(--motion-base), transform var(--motion-fast);
}

.quick-chip:hover:not(:disabled) {
  background: #f4f4f5;
}

.quick-chip:active:not(:disabled) {
  transform: scale(0.97);
}

.quick-chip:disabled {
  opacity: 0.45;
  cursor: wait;
}

.quick-chip--on,
.quick-chip--batch {
  background: #09090b;
  border-color: #09090b;
  color: #fff;
}

.quick-chip--on:hover:not(:disabled),
.quick-chip--batch:hover:not(:disabled) {
  background: #27272a;
}

.dark .quick-chip {
  border-color: #3f3f46;
}

.dark .quick-chip:hover:not(:disabled) {
  background: #27272a;
}

.dark .quick-chip--on,
.dark .quick-chip--batch {
  background: #fff;
  border-color: #fff;
  color: #09090b;
}

.dark .quick-chip--on:hover:not(:disabled),
.dark .quick-chip--batch:hover:not(:disabled) {
  background: #e4e4e7;
}

.batch-link {
  border: none;
  background: none;
  padding: 0;
  font-size: 0.72rem;
  font-weight: 600;
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
</style>
