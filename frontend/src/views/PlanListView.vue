<template>
  <AppLayout title="计划">
    <div class="workspace-page w-full min-w-0">
      <div class="workspace-header">
        <div class="workspace-header-copy">
          <p class="text-xs font-semibold uppercase tracking-label-lg text-muted-foreground">Plan System</p>
          <p class="workspace-page-subtitle">把目标拆成可执行的计划，并在看板、日历和归档中闭环管理。</p>
        </div>
        <div class="workspace-toolbar">
          <template v-if="selectedPlans.length">
            <span class="inline-flex min-h-[2.75rem] items-center rounded-full border border-zinc-200 bg-white/80 px-3 py-2 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-400">已选择 {{ selectedPlans.length }} 项</span>
            <button class="btn-secondary min-h-[2.75rem] px-3 py-2 text-sm text-red-600 hover:text-red-700 dark:text-red-300 dark:hover:text-red-200" @click="batchDelete">批量删除</button>
            <button class="btn-secondary min-h-[2.75rem] px-3 py-2 text-sm" @click="clearSelection">取消选择</button>
          </template>
          <button class="btn-primary min-h-[2.75rem] px-4 py-2.5" :disabled="isCreating" @click="createNew">
            {{ isCreating ? '创建中...' : '新建计划' }}
          </button>
        </div>
      </div>

      <div class="workspace-section-grid-4 grid-cols-2">
        <BaseCard v-for="metric in metrics" :key="metric.label" :hover="false" padding="small">
          <div class="flex items-baseline justify-between gap-2">
            <span class="text-xs font-medium uppercase tracking-label text-muted-foreground">{{ metric.label }}</span>
            <span class="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-white">{{ metric.value }}</span>
          </div>
        </BaseCard>
      </div>

      <NextActionCard v-if="!planStore.isLoading && planNextAction" :action="planNextAction" />

      <div class="plan-view-tabs">
        <button :class="tabClass('list')" @click="view = 'list'">列表</button>
        <button :class="tabClass('board')" @click="view = 'board'">看板</button>
        <button :class="tabClass('calendar')" @click="view = 'calendar'">日历</button>
        <button :class="tabClass('schedule')" @click="view = 'schedule'">日程</button>
        <button :class="tabClass('archive')" @click="view = 'archive'">归档</button>
      </div>

      <div class="workspace-toolbar">
        <button
          v-for="option in typeFilters"
          :key="option.value"
          class="min-h-[32px] rounded-md px-2.5 py-1 text-sm transition"
          :class="selectedTypeFilter === option.value
            ? 'bg-[var(--notion-active)] text-[var(--notion-text)] font-semibold'
            : 'text-[var(--notion-muted)] hover:bg-[var(--notion-hover)] hover:text-[var(--notion-text)]'"
          @click="selectedTypeFilter = option.value"
        >
          {{ option.label }}
        </button>
      </div>

      <BaseCard v-if="planStore.error" class="border border-red-200 dark:border-red-800">
        <div class="text-red-600 dark:text-red-300">{{ planStore.error }}</div>
      </BaseCard>

      <BaseCard v-if="planStore.isLoading">
        <div class="py-12 text-center text-muted-foreground">正在加载计划...</div>
      </BaseCard>

      <BaseCard v-else-if="view === 'list'">
        <EmptyState
          v-if="!filteredActivePlans.length && !activePlans.length"
          mark="计"
          title="还没有计划，这很正常"
          description="计划就是把一个目标拆成每天能做的一小块。不知道从哪开始，就做新手问诊，系统会帮你生成 7 天计划；想自己写，就新建一个空白计划。"
          :steps="['做新手问诊或新建计划', '把第一块排到今天', '去专注页做完第一块']"
          primary-label="做新手问诊，生成 7 天计划"
          primary-to="/onboarding"
          secondary-label="新建空白计划"
          @secondary="createNew"
        />
        <EmptyState
          v-else-if="!filteredActivePlans.length"
          compact
          title="这个类型下还没有计划"
          description="你有其他类型的计划，只是当前筛选下没有。切回全部就能看到。"
          primary-label="查看全部计划"
          @primary="selectedTypeFilter = 'all'"
        />
        <div v-else class="divide-y divide-zinc-100 dark:divide-zinc-800">
          <div class="flex items-center gap-3 rounded-2xl bg-zinc-50 px-4 py-2 dark:bg-zinc-900/60">
            <input type="checkbox" :checked="isAllSelected" class="checkbox" @change="toggleSelectAll" />
            <span class="text-sm text-zinc-600 dark:text-zinc-400">{{ isAllSelected ? '取消全选' : '全选' }}</span>
          </div>
          <div v-for="plan in filteredActivePlans" :key="plan.id" class="plan-row-item flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex items-start gap-3 min-w-0">
              <input v-model="selectedPlans" type="checkbox" :value="plan.id" class="checkbox mt-1" />
              <div class="min-w-0">
                <div class="truncate font-medium text-zinc-950 dark:text-white">{{ plan.title }}</div>
                <div class="flex flex-wrap items-center gap-2 mt-1">
                  <StatusBadge :status="plan.status" />
                  <span :class="priorityClass(plan.priority)">{{ priorityLabel(plan.priority) }}</span>
                  <span class="text-xs text-muted-foreground">{{ typeLabel(plan) }}</span>
                  <span v-if="plan.due_date" class="text-xs text-muted-foreground">截止 {{ formatDisplayDate(plan.due_date) }}</span>
                </div>
              </div>
            </div>
            <div class="plan-row-actions flex items-center justify-end gap-1">
              <router-link :to="`/plan/${plan.id}`" class="inline-flex min-h-[2.75rem] items-center px-2 text-sm font-semibold text-zinc-950 transition-colors hover:text-zinc-600 dark:text-white dark:hover:text-zinc-300">编辑</router-link>
              <button v-if="plan.status === 'completed'" class="inline-flex min-h-[2.75rem] items-center px-2 text-sm text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white" @click="archivePlan(plan)">归档</button>
              <button class="inline-flex min-h-[2.75rem] items-center px-2 text-sm text-muted-foreground hover:text-red-600" @click="deletePlan(plan)">删除</button>
            </div>
          </div>
        </div>
      </BaseCard>

      <BaseCard v-else-if="view === 'board'">
        <EmptyState
          v-if="!filteredActivePlans.length"
          mark="板"
          title="看板还是空的"
          description="先建一个计划，它就会出现在这里，按未开始、进行中、已完成分列，拖动就能改状态。"
          primary-label="新建计划"
          @primary="createNew"
          secondary-label="做新手问诊"
          secondary-to="/onboarding"
        />
        <div v-else class="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div
            v-for="column in boardColumns"
            :key="column.key"
            class="min-h-[160px] rounded-md bg-[var(--notion-sidebar)] p-2 md:min-h-[260px]"
            @dragover.prevent
            @drop="onBoardDrop(column.key)"
          >
            <div class="flex items-center justify-between mb-3">
              <div class="font-medium text-zinc-950 dark:text-white">{{ column.label }}</div>
              <div class="text-xs text-muted-foreground">{{ plansByStatus[column.key].length }}</div>
            </div>
            <div class="space-y-2">
              <div
                v-for="plan in plansByStatus[column.key]"
                :key="plan.id"
                class="cursor-grab rounded-md border border-[var(--notion-border)] bg-white p-3 shadow-[rgba(15,15,15,.05)_0_0_0_1px,rgba(15,15,15,.1)_0_2px_4px] hover:bg-[var(--notion-hover)] dark:bg-zinc-900"
                draggable="true"
                @dragstart="dragPlan = plan"
              >
                <div class="truncate text-sm font-medium text-zinc-950 dark:text-white">{{ plan.title }}</div>
                <div class="mt-2 flex flex-wrap items-center gap-2">
                  <StatusBadge :status="plan.status" />
                  <span class="text-meta text-muted-foreground">{{ typeLabel(plan) }}</span>
                  <span v-if="plan.due_date" class="text-xs text-muted-foreground">截止 {{ formatDisplayDate(plan.due_date) }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </BaseCard>

      <BaseCard v-else-if="view === 'calendar'">
        <EmptyState
          v-if="!filteredActivePlans.length"
          mark="历"
          title="日历上还没有计划"
          description="给计划设一个截止日期，它就会落到对应那天。先建一个计划试试。"
          primary-label="新建计划"
          @primary="createNew"
          secondary-label="做新手问诊"
          secondary-to="/onboarding"
        />
        <div v-else class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          <div v-for="date in dates" :key="date.value" class="min-h-[80px] rounded-md border border-[var(--notion-border)] p-2.5 sm:min-h-[96px] sm:p-3">
            <div class="mb-2 text-xs text-muted-foreground">{{ date.label }}</div>
            <div class="space-y-1">
              <router-link
                v-for="plan in plansDueOn(date.value)"
                :key="plan.id"
                :to="`/plan/${plan.id}`"
                class="block truncate rounded px-2 py-1 text-xs bg-[rgba(35,131,226,.14)] text-[var(--notion-text)] hover:bg-[rgba(35,131,226,.22)]"
              >
                {{ plan.title }}
              </router-link>
            </div>
          </div>
        </div>
      </BaseCard>

      <BaseCard v-else-if="view === 'schedule'">
        <div class="space-y-5">
          <div class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p class="text-xs font-semibold uppercase tracking-label-lg text-muted-foreground">Schedule Blocks</p>
              <h2 class="mt-2 text-xl font-semibold tracking-tight text-zinc-950 dark:text-white">计划日程</h2>
              <p class="mt-1 text-sm text-muted-foreground">查看已经安排到某天的计划块，并直接更新执行状态。</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <label class="schedule-filter-field">
                <span>日期</span>
                <input v-model="scheduleDate" type="date" @change="loadScheduleBlocks" />
              </label>
              <label class="schedule-filter-field">
                <span>状态</span>
                <select v-model="scheduleStatusFilter" @change="loadScheduleBlocks">
                  <option value="all">全部状态</option>
                  <option value="scheduled">待开始</option>
                  <option value="in_progress">进行中</option>
                  <option value="completed">已完成</option>
                  <option value="skipped">已跳过</option>
                </select>
              </label>
              <button type="button" class="schedule-refresh-button" :disabled="isScheduleLoading" @click="loadScheduleBlocks">
                {{ isScheduleLoading ? '同步中' : '刷新' }}
              </button>
            </div>
          </div>

          <div class="schedule-date-strip">
            <button
              v-for="day in scheduleDateStrip"
              :key="day.value"
              type="button"
              class="schedule-date-card"
              :class="{ 'schedule-date-card-active': scheduleDate === day.value }"
              @click="selectScheduleDate(day.value)"
            >
              <span class="schedule-date-card-week">{{ day.weekday }}</span>
              <strong>{{ day.day }}</strong>
              <span>{{ day.label }}</span>
            </button>
          </div>

          <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div v-for="metric in scheduleMetrics" :key="metric.label" class="rounded-2xl border border-zinc-200 bg-zinc-50/80 p-4 dark:border-zinc-800 dark:bg-zinc-900/60">
              <p class="text-xs text-muted-foreground">{{ metric.label }}</p>
              <p class="mt-1 text-2xl font-semibold text-zinc-950 dark:text-white">{{ metric.value }}</p>
            </div>
          </div>

          <div v-if="isScheduleLoading" class="rounded-3xl border border-dashed border-zinc-200 p-8 text-center text-sm text-muted-foreground dark:border-zinc-800 dark:text-zinc-400">
            正在同步日程...
          </div>

          <EmptyState
            v-else-if="!visibleScheduleBlocks.length"
            compact
            mark="程"
            :title="scheduleBlocks.length ? '当前筛选下没有日程' : '这一天还没有安排'"
            :description="scheduleEmptyText"
            primary-label="回今日工作台排三件事"
            primary-to="/dashboard"
            secondary-label="新建计划"
            @secondary="createNew"
          />

          <div v-else class="space-y-3">
            <article
              v-for="item in visibleScheduleBlocks"
              :key="`schedule-row-${item.id}`"
              class="rounded-apple-xl border border-zinc-200 bg-white p-4 transition hover:border-zinc-300 hover:shadow-sm dark:border-zinc-800 dark:bg-zinc-950/70 dark:hover:border-zinc-700"
            >
              <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="rounded-full px-2.5 py-1 text-meta font-semibold" :class="scheduleStatusClass(item.status)">
                      {{ scheduleStatusLabel(item.status) }}
                    </span>
                    <span class="text-xs text-muted-foreground">{{ formatScheduleMeta(item) }}</span>
                    <span
                      v-if="item.conflict_count"
                      class="rounded-full bg-amber-50 px-2.5 py-1 text-meta font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-200"
                    >
                      时间重叠 {{ item.conflict_count }}
                    </span>
                  </div>
                  <h3 class="mt-2 truncate text-base font-semibold text-zinc-950 dark:text-white">{{ item.title }}</h3>
                  <p class="mt-1 truncate text-xs text-muted-foreground">
                    {{ item.plan?.title ? `所属计划：${item.plan.title}` : '未绑定计划' }}
                  </p>
                </div>

                <div class="flex shrink-0 flex-wrap items-center gap-2">
                  <router-link
                    v-if="item.plan_id"
                    :to="`/plan/${item.plan_id}`"
                    class="schedule-action-link"
                  >
                    打开计划
                  </router-link>
                  <button
                    type="button"
                    class="schedule-action-button"
                    :disabled="updatingScheduleId === item.id || reschedulingScheduleId === item.id"
                    @click="openReschedulePanel(item)"
                  >
                    改期
                  </button>
                  <button
                    v-if="item.status !== 'completed'"
                    type="button"
                    class="schedule-action-button schedule-action-button-muted"
                    :disabled="updatingScheduleId === item.id"
                    @click="postponeSchedule(item)"
                  >
                    延期一天
                  </button>
                  <button
                    v-if="item.status !== 'in_progress' && item.status !== 'completed' && item.status !== 'skipped'"
                    type="button"
                    class="schedule-action-button"
                    :disabled="updatingScheduleId === item.id"
                    @click="changeScheduleStatus(item, 'in_progress')"
                  >
                    开始
                  </button>
                  <button
                    v-if="item.status !== 'completed'"
                    type="button"
                    class="schedule-action-button schedule-action-button-complete"
                    :disabled="updatingScheduleId === item.id"
                    @click="changeScheduleStatus(item, 'completed')"
                  >
                    完成
                  </button>
                  <button
                    v-if="item.status !== 'skipped' && item.status !== 'completed'"
                    type="button"
                    class="schedule-action-button schedule-action-button-muted"
                    :disabled="updatingScheduleId === item.id"
                    @click="changeScheduleStatus(item, 'skipped')"
                  >
                    跳过
                  </button>
                  <button
                    type="button"
                    class="schedule-action-button schedule-action-button-muted"
                    :disabled="updatingScheduleId === item.id"
                    @click="removeScheduleBlock(item)"
                  >
                    删除
                  </button>
                </div>
              </div>

              <div v-if="item.conflict_count" class="schedule-conflict-panel">
                <p class="text-xs font-semibold uppercase tracking-label text-amber-700 dark:text-amber-200">Time Conflict</p>
                <p class="mt-1 text-sm leading-6 text-zinc-600 dark:text-zinc-300">
                  这段时间与 {{ conflictTitles(item).join('、') }} 重叠。建议改期、缩短时长，或只保留一个重点任务。
                </p>
              </div>

              <div v-if="reschedulingScheduleId === item.id" class="schedule-reschedule-panel">
                <div class="grid gap-3 md:grid-cols-3">
                  <label class="schedule-filter-field">
                    <span>新日期</span>
                    <input v-model="rescheduleDraft.date" type="date" />
                  </label>
                  <label class="schedule-filter-field">
                    <span>开始时间</span>
                    <input v-model="rescheduleDraft.startTime" type="time" />
                  </label>
                  <label class="schedule-filter-field">
                    <span>持续分钟</span>
                    <input v-model.number="rescheduleDraft.durationMinutes" type="number" min="5" max="480" step="5" />
                  </label>
                </div>
                <div class="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    class="schedule-action-button schedule-action-button-complete"
                    :disabled="updatingScheduleId === item.id"
                    @click="submitReschedule(item)"
                  >
                    保存改期
                  </button>
                  <button type="button" class="schedule-action-button schedule-action-button-muted" @click="closeReschedulePanel">
                    取消
                  </button>
                </div>
              </div>
            </article>
          </div>
        </div>
      </BaseCard>

      <BaseCard v-else>
        <EmptyState
          v-if="!filteredArchivedPlans.length"
          compact
          mark="档"
          title="还没有归档的计划"
          description="计划做完后点「归档」，就会收进这里，不占日常列表。归档不是删除，随时能恢复。"
          primary-label="看进行中的计划"
          @primary="view = 'list'"
        />
        <div v-else class="space-y-5">
          <div v-for="category in archiveCategories" :key="category" class="space-y-2">
            <h3 class="text-lg font-medium text-zinc-800 dark:text-zinc-200">
              {{ category === 'default' ? '默认分类' : category }}
              <span class="text-sm text-muted-foreground">({{ getPlansByCategory(category).length }})</span>
            </h3>
            <div class="space-y-2">
              <div v-for="plan in getPlansByCategory(category)" :key="plan.id" class="flex items-center justify-between gap-3 rounded-apple-xl bg-zinc-50 px-4 py-2 dark:bg-zinc-900/60">
                <div class="min-w-0">
                  <div class="truncate font-medium text-zinc-950 dark:text-white">{{ plan.title }}</div>
                  <div class="text-xs text-muted-foreground">归档于 {{ formatDate(plan.archived_at) }}</div>
                </div>
                <div class="flex shrink-0 items-center gap-1">
                  <button class="inline-flex min-h-[2.75rem] items-center px-2 text-xs text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white" @click="restorePlan(plan)">恢复</button>
                  <button class="inline-flex min-h-[2.75rem] items-center px-2 text-xs text-muted-foreground hover:text-red-600" @click="deletePlan(plan)">删除</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </BaseCard>
    </div>

    <PromptModal
      v-model:show="archivePrompt.show"
      title="归档计划"
      :message="`为「${archivePrompt.plan?.title || ''}」选择归档分类，留空使用默认分类。`"
      placeholder="归档分类，如：已完成项目"
      :default-value="archivePrompt.defaultCategory"
      confirm-text="确认归档"
      cancel-text="取消"
      @confirm="confirmArchivePlan"
      @cancel="cancelArchivePlan"
      @close="cancelArchivePlan"
    />
  </AppLayout>
</template>

<script setup>
import { computed, defineComponent, h, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppLayout from '@/components/AppLayout.vue'
import BaseCard from '@/components/BaseCard.vue'
import PromptModal from '@/components/PromptModal.vue'
import EmptyState from '@/components/EmptyState.vue'
import NextActionCard from '@/components/NextActionCard.vue'
import { usePlanStore } from '@/stores/plan'
import { useToast } from '@/composables/useToast'
import { confirmDialog } from '@/composables/useGlobalDialog'
import { deleteScheduleBlock, listScheduleBlocks, updateScheduleBlock } from '@/api/scheduleBlocks'
import { formatDisplayDate, formatDisplayDateTime, formatLocalDateKey } from '@/utils/date'

const StatusBadge = defineComponent({
  props: { status: { type: String, default: 'not_started' } },
  setup(props) {
    const labels = { not_started: '未开始', in_progress: '进行中', completed: '已完成', archived: '已归档' }
    const classes = {
      not_started: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
      in_progress: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
      completed: 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900',
      archived: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
    }
    return () => h('span', { class: `inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${classes[props.status] || classes.not_started}` }, labels[props.status] || labels.not_started)
  }
})

const router = useRouter()
const planStore = usePlanStore()
const { success, error: showError } = useToast()

const view = ref('list')
const selectedPlans = ref([])
const dragPlan = ref(null)
const isCreating = ref(false)
const selectedTypeFilter = ref('all')
const scheduleDate = ref(formatLocalDateKey())
const scheduleStatusFilter = ref('all')
const scheduleBlocks = ref([])
const isScheduleLoading = ref(false)
const updatingScheduleId = ref(null)
const reschedulingScheduleId = ref(null)
const rescheduleDraft = ref({
  date: '',
  startTime: '',
  durationMinutes: 60
})

const activePlans = computed(() => planStore.plans.filter((plan) => plan.status !== 'archived'))
const archivedPlans = computed(() => planStore.plans.filter((plan) => plan.status === 'archived'))
const matchesTypeFilter = (plan) => selectedTypeFilter.value === 'all' || plan.type === selectedTypeFilter.value
const filteredActivePlans = computed(() => activePlans.value.filter(matchesTypeFilter))
const filteredArchivedPlans = computed(() => archivedPlans.value.filter(matchesTypeFilter))
const visibleScheduleBlocks = computed(() => scheduleBlocks.value.filter((item) => {
  if (selectedTypeFilter.value === 'all') return true
  return item.plan?.type === selectedTypeFilter.value
}))
const scheduleEmptyText = computed(() => {
  if (scheduleBlocks.value.length && !visibleScheduleBlocks.value.length) {
    return '当前类型筛选下没有日程任务，可以切回“全部”查看这一天的完整安排。'
  }
  return '当前日期还没有安排计划任务。进入计划编辑器后，可以从块菜单或待安排池把任务安排到这一天。'
})
const completedPlans = computed(() => filteredActivePlans.value.filter((plan) => plan.status === 'completed'))
const overduePlans = computed(() => filteredActivePlans.value.filter((plan) => plan.due_date && plan.due_date < new Date().toISOString().slice(0, 10) && plan.status !== 'completed'))
// 本页下一步：只根据真实数据推导（无计划→问诊；有逾期→先处理逾期），不假装完成
const planNextAction = computed(() => {
  if (!activePlans.value.length) {
    return { type: 'onboarding', title: '先生成你的第一个 7 天计划', description: '回答几个问题，系统帮你把目标拆成每天的一小块。', path: '/onboarding' }
  }
  if (overduePlans.value.length) {
    return { type: 'overdue', title: `有 ${overduePlans.value.length} 个计划已逾期，先处理最旧的一个`, description: '点开它改个新截止日期，或者去工作台用救援重排，不用硬扛。', path: '/dashboard' }
  }
  return null
})
const typeFilters = [
  { value: 'all', label: '全部' },
  { value: 'project', label: '项目' },
  { value: 'task', label: '任务' },
  { value: 'goal', label: '目标' },
  { value: 'custom', label: '自定义' }
]

const metrics = computed(() => [
  { label: '进行中', value: filteredActivePlans.value.filter((plan) => plan.status === 'in_progress').length },
  { label: '已完成', value: completedPlans.value.length },
  { label: '已逾期', value: overduePlans.value.length },
  { label: '归档', value: filteredArchivedPlans.value.length }
])

const scheduleMetrics = computed(() => [
  { label: '当日安排', value: visibleScheduleBlocks.value.filter((item) => item.status !== 'skipped').length },
  { label: '待开始', value: visibleScheduleBlocks.value.filter((item) => item.status === 'scheduled').length },
  { label: '进行中', value: visibleScheduleBlocks.value.filter((item) => item.status === 'in_progress').length },
  { label: '已完成', value: visibleScheduleBlocks.value.filter((item) => item.status === 'completed').length }
])

const boardColumns = [
  { key: 'not_started', label: '未开始' },
  { key: 'in_progress', label: '进行中' },
  { key: 'completed', label: '已完成' }
]

const plansByStatus = computed(() => ({
  not_started: filteredActivePlans.value.filter((plan) => plan.status === 'not_started'),
  in_progress: filteredActivePlans.value.filter((plan) => plan.status === 'in_progress'),
  completed: filteredActivePlans.value.filter((plan) => plan.status === 'completed')
}))

const isAllSelected = computed(() => filteredActivePlans.value.length > 0 && selectedPlans.value.length === filteredActivePlans.value.length)
const archiveCategories = computed(() => [...new Set(filteredArchivedPlans.value.map((plan) => plan.archive_category || 'default'))].sort())

const dates = computed(() => Array.from({ length: 14 }, (_, index) => {
  const date = new Date(`${formatLocalDateKey()}T00:00:00+08:00`)
  date.setUTCDate(date.getUTCDate() + index)
  return {
    value: formatLocalDateKey(date),
    label: index === 0 ? '今天' : `${date.getMonth() + 1}/${date.getDate()}`
  }
}))

const scheduleDateStrip = computed(() => Array.from({ length: 7 }, (_, index) => {
  const date = new Date(`${formatLocalDateKey()}T00:00:00+08:00`)
  date.setUTCDate(date.getUTCDate() + index)
  const value = formatLocalDateKey(date)
  const labels = ['今天', '明天', '后天']
  return {
    value,
    label: labels[index] || `${date.getMonth() + 1}/${date.getDate()}`,
    weekday: new Intl.DateTimeFormat('zh-CN', { weekday: 'short', timeZone: 'Asia/Shanghai' }).format(date),
    day: String(date.getDate()).padStart(2, '0')
  }
}))

const tabClass = (key) => `plan-view-tab ${view.value === key ? 'is-active' : ''}`
const priorityLabel = (priority) => ({ low: '低优先级', medium: '中优先级', high: '高优先级' }[priority] || '中优先级')
const typeLabel = (plan) => {
  if (plan?.type === 'custom') return plan?.custom_type_name || '自定义'
  return ({ project: '项目', task: '任务', goal: '目标', custom: '自定义' }[plan?.type] || '项目')
}
const priorityClass = (priority) => ({
  low: 'text-xs px-2 py-0.5 rounded bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
  medium: 'text-xs px-2 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
  high: 'text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
}[priority] || priorityClass('medium'))

const plansDueOn = (date) => filteredActivePlans.value.filter((plan) => plan.due_date === date)
const getPlansByCategory = (category) => filteredArchivedPlans.value.filter((plan) => (plan.archive_category || 'default') === category)
const formatDate = (dateString) => dateString ? formatDisplayDateTime(dateString) : '-'
const scheduleStatusLabel = (status) => ({
  scheduled: '待开始',
  in_progress: '进行中',
  completed: '已完成',
  skipped: '已跳过'
}[status] || '待开始')
const scheduleStatusClass = (status) => ({
  scheduled: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
  in_progress: 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-200',
  completed: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-200',
  skipped: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-200'
}[status] || 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300')
const formatScheduleMeta = (item) => {
  const time = item.start_time || '未定时间'
  const duration = Number(item.duration_minutes || 0)
  return duration > 0 ? `${item.scheduled_date} · ${time} · ${duration} 分钟` : `${item.scheduled_date} · ${time}`
}

const conflictTitles = (item) => {
  const conflicts = Array.isArray(item.conflicts) ? item.conflicts : []
  return conflicts.map((conflict) => conflict.title || '未命名日程').slice(0, 3)
}

const loadScheduleBlocks = async () => {
  isScheduleLoading.value = true
  const params = {
    date: scheduleDate.value,
    limit: 200
  }
  if (scheduleStatusFilter.value !== 'all') params.status = scheduleStatusFilter.value

  const response = await listScheduleBlocks(params)
  isScheduleLoading.value = false

  if (!response.success) {
    scheduleBlocks.value = []
    showError('日程加载失败', { description: response.error || '请稍后重试' })
    return
  }

  scheduleBlocks.value = Array.isArray(response.data) ? response.data : []
}

const selectScheduleDate = async (date) => {
  if (!date || scheduleDate.value === date) return
  scheduleDate.value = date
  await loadScheduleBlocks()
}

const changeScheduleStatus = async (item, status) => {
  if (!item?.id || updatingScheduleId.value) return
  updatingScheduleId.value = item.id
  const response = await updateScheduleBlock(item.id, { status })
  updatingScheduleId.value = null

  if (!response.success) {
    showError('日程状态更新失败', { description: response.error || '请稍后重试' })
    return
  }

  success(status === 'completed' ? '日程任务已完成' : '日程状态已更新')
  await loadScheduleBlocks()
}

const removeScheduleBlock = async (item) => {
  if (!item?.id || updatingScheduleId.value) return
  if (!(await confirmDialog(`确定要删除日程“${item.title || '未命名日程'}”吗？此操作不可撤销。`))) return
  updatingScheduleId.value = item.id
  const response = await deleteScheduleBlock(item.id)
  updatingScheduleId.value = null

  if (!response.success) {
    showError('日程删除失败', { description: response.error || '请稍后重试' })
    return
  }

  success('日程已删除')
  await loadScheduleBlocks()
}

const addDaysToDateKey = (dateKey, days) => {
  const date = new Date(`${dateKey || formatLocalDateKey()}T00:00:00+08:00`)
  date.setUTCDate(date.getUTCDate() + days)
  return formatLocalDateKey(date)
}

const openReschedulePanel = (item) => {
  reschedulingScheduleId.value = item.id
  rescheduleDraft.value = {
    date: item.scheduled_date || scheduleDate.value,
    startTime: item.start_time || '',
    durationMinutes: Number(item.duration_minutes || 60)
  }
}

const closeReschedulePanel = () => {
  reschedulingScheduleId.value = null
  rescheduleDraft.value = {
    date: '',
    startTime: '',
    durationMinutes: 60
  }
}

const submitReschedule = async (item) => {
  if (!item?.id || updatingScheduleId.value) return
  updatingScheduleId.value = item.id
  const response = await updateScheduleBlock(item.id, {
    scheduled_date: rescheduleDraft.value.date || item.scheduled_date,
    start_time: rescheduleDraft.value.startTime || null,
    duration_minutes: rescheduleDraft.value.durationMinutes || item.duration_minutes
  })
  updatingScheduleId.value = null

  if (!response.success) {
    showError('日程改期失败', { description: response.error || '请稍后重试' })
    return
  }

  closeReschedulePanel()
  success(response.data?.conflict_count ? '已改期，但仍有时间重叠' : '日程已改期', {
    description: response.data?.conflict_count ? '建议继续调整时间，避免同一时间段任务过载。' : response.message || ''
  })
  scheduleDate.value = response.data?.scheduled_date || rescheduleDraft.value.date || scheduleDate.value
  await loadScheduleBlocks()
}

const postponeSchedule = async (item) => {
  if (!item?.id || updatingScheduleId.value) return
  updatingScheduleId.value = item.id
  const nextDate = addDaysToDateKey(item.scheduled_date || scheduleDate.value, 1)
  const response = await updateScheduleBlock(item.id, {
    scheduled_date: nextDate,
    status: item.status === 'completed' ? item.status : 'scheduled'
  })
  updatingScheduleId.value = null

  if (!response.success) {
    showError('延期失败', { description: response.error || '请稍后重试' })
    return
  }

  success(response.data?.conflict_count ? '已延期，但新时间有重叠' : '已延期一天', {
    description: response.data?.conflict_count ? '新日期存在时间重叠，可以进入对应日期继续改期。' : `已移动到 ${nextDate}`
  })
  scheduleDate.value = nextDate
  await loadScheduleBlocks()
}

const createNew = async () => {
  isCreating.value = true
  const res = await planStore.addPlan({
    title: '新计划',
    status: 'not_started',
    priority: 'medium',
    type: 'project'
  })
  isCreating.value = false

  if (res.success && res.data?.id) {
    success('计划创建成功')
    router.push({
      name: 'PlanEditor',
      params: { id: res.data.id },
      query: res.data.editor_page_id ? { editorPageId: res.data.editor_page_id } : undefined
    })
    return
  }

  showError('新建计划失败', { description: res.error || '请稍后重试' })
}

const onBoardDrop = async (status) => {
  if (!dragPlan.value || dragPlan.value.status === status) return
  const res = await planStore.updatePlan(dragPlan.value.id, { status })
  if (!res.success) showError('更新状态失败', { description: res.error || '请稍后重试' })
  dragPlan.value = null
}

const deletePlan = async (plan) => {
  if (!(await confirmDialog(`确定要删除计划“${plan.title}”吗？此操作不可撤销。`))) return
  const res = await planStore.deletePlan(plan.id)
  if (res.success) {
    selectedPlans.value = selectedPlans.value.filter((id) => id !== plan.id)
    success('计划已删除')
  } else {
    showError('删除失败', { description: res.error || '请稍后重试' })
  }
}

// 自研弹窗替代原生 prompt:取消/关闭直接放弃,绝不归档
// (旧逻辑 prompt 取消返回 null 被 || 'default' 吞掉,取消也会归档)
const archivePrompt = ref({ show: false, plan: null, defaultCategory: 'default' })
const archivePlan = (plan) => {
  archivePrompt.value = {
    show: true,
    plan,
    defaultCategory: plan.archive_category && plan.archive_category !== 'default' ? plan.archive_category : ''
  }
}
const cancelArchivePlan = () => {
  archivePrompt.value = { show: false, plan: null, defaultCategory: 'default' }
}
const confirmArchivePlan = async (value) => {
  const plan = archivePrompt.value.plan
  cancelArchivePlan()
  if (!plan) return
  const category = String(value || '').trim() || 'default'
  const res = await planStore.archivePlan(plan.id, category)
  if (res.success) success('计划已归档')
  else showError('归档失败', { description: res.error || '请稍后重试' })
}

const restorePlan = async (plan) => {
  const res = await planStore.updatePlan(plan.id, { status: 'not_started', archived_at: null, archive_category: null })
  if (res.success) success('计划已恢复')
  else showError('恢复失败', { description: res.error || '请稍后重试' })
}

const batchDelete = async () => {
  if (!selectedPlans.value.length || !(await confirmDialog(`确定要删除选中的 ${selectedPlans.value.length} 个计划吗？`))) return
  const results = await Promise.all(selectedPlans.value.map((id) => planStore.deletePlan(id)))
  const failed = results.filter((item) => !item.success)
  selectedPlans.value = []
  if (failed.length) showError('部分计划删除失败', { description: `失败 ${failed.length} 个` })
  else success('批量删除成功')
}

const clearSelection = () => {
  selectedPlans.value = []
}

const toggleSelectAll = () => {
  selectedPlans.value = isAllSelected.value ? [] : filteredActivePlans.value.map((plan) => plan.id)
}

watch(filteredActivePlans, (plans) => {
  const visibleIds = new Set(plans.map((plan) => plan.id))
  selectedPlans.value = selectedPlans.value.filter((id) => visibleIds.has(id))
})

watch(view, (nextView) => {
  if (nextView === 'schedule') {
    loadScheduleBlocks()
  }
})

onMounted(() => {
  planStore.loadPlans()
  if (view.value === 'schedule') {
    loadScheduleBlocks()
  }
})
</script>

<style scoped>
.checkbox {
  @apply h-5 w-5 shrink-0 text-zinc-900 bg-zinc-100 border-zinc-300 rounded focus:ring-zinc-400 dark:focus:ring-zinc-500 dark:ring-offset-zinc-800 focus:ring-2 dark:bg-zinc-700 dark:border-zinc-600;
}

.schedule-filter-field {
  display: grid;
  flex: 1 1 8.5rem;
  gap: 0.4rem;
  min-width: 8.5rem;
  font-size: 0.75rem;
  font-weight: 700;
  color: rgb(82, 82, 91);
}

.schedule-filter-field input,
.schedule-filter-field select {
  min-height: 2.55rem;
  border: 1px solid rgba(212, 212, 216, 0.9);
  border-radius: var(--radius-lg);
  background: rgba(255, 255, 255, 0.92);
  padding: 0 0.85rem;
  color: rgb(24, 24, 27);
  font-size: 0.875rem;
  font-weight: 600;
  outline: none;
  transition: border-color var(--motion-base) ease, box-shadow var(--motion-base) ease;
}

.schedule-filter-field input:focus,
.schedule-filter-field select:focus {
  border-color: rgb(24, 24, 27);
  box-shadow: 0 0 0 4px rgba(24, 24, 27, 0.08);
}

.schedule-refresh-button,
.schedule-action-button,
.schedule-action-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 2.75rem;
  border-radius: 9999px;;
  border: 1px solid rgba(212, 212, 216, 0.9);
  background: rgba(255, 255, 255, 0.85);
  padding: 0 0.95rem;
  color: rgb(39, 39, 42);
  font-size: 0.8125rem;
  font-weight: 700;
  line-height: 1.35;
  transition: transform var(--motion-base) ease, border-color var(--motion-base) ease, background var(--motion-base) ease, opacity var(--motion-base) ease;
}

.schedule-refresh-button:hover:not(:disabled),
.schedule-action-button:hover:not(:disabled),
.schedule-action-link:hover {
  transform: translateY(-1px);
  border-color: rgba(113, 113, 122, 0.82);
  background: white;
}

.schedule-refresh-button:disabled,
.schedule-action-button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.schedule-date-strip {
  display: grid;
  grid-auto-columns: minmax(5.75rem, 1fr);
  grid-auto-flow: column;
  gap: 0.75rem;
  overflow-x: auto;
  padding-bottom: 0.25rem;
  scrollbar-width: thin;
  scrollbar-color: rgba(113, 113, 122, 0.45) transparent;
}

.schedule-date-card {
  display: grid;
  min-height: 5.4rem;
  min-width: 5.75rem;
  align-content: center;
  gap: 0.2rem;
  border: 1px solid rgba(212, 212, 216, 0.88);
  border-radius: var(--radius-lg);
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.95), rgba(244, 244, 245, 0.78));
  padding: 0.75rem;
  text-align: left;
  color: rgb(82, 82, 91);
  transition: transform var(--motion-base) ease, border-color var(--motion-base) ease, background var(--motion-base) ease, color var(--motion-base) ease, box-shadow var(--motion-base) ease;
}

.schedule-date-card:hover {
  transform: translateY(-1px);
  border-color: rgba(113, 113, 122, 0.7);
}

.schedule-date-card strong {
  color: rgb(24, 24, 27);
  font-size: 1.45rem;
  font-weight: 800;
  letter-spacing: -0.04em;
  line-height: 1;
}

.schedule-date-card span:last-child {
  font-size: 0.75rem;
  font-weight: 700;
}

.schedule-date-card-week {
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.18em;
  text-transform: uppercase;
}

.schedule-date-card-active {
  border-color: rgb(24, 24, 27);
  background: rgb(24, 24, 27);
  color: rgba(255, 255, 255, 0.72);
  box-shadow: var(--shadow-3);
}

.schedule-date-card-active strong {
  color: white;
}

.schedule-conflict-panel,
.schedule-reschedule-panel {
  margin-top: 1rem;
  border-radius: var(--radius-lg);
  padding: 1rem;
}

.schedule-conflict-panel {
  border: 1px solid rgba(245, 158, 11, 0.22);
  background:
    radial-gradient(circle at top right, rgba(245, 158, 11, 0.08), transparent 34%),
    rgba(255, 251, 235, 0.58);
}

.schedule-reschedule-panel {
  border: 1px solid rgba(212, 212, 216, 0.9);
  background: rgba(250, 250, 250, 0.82);
}

.schedule-action-button-complete {
  border-color: rgba(16, 185, 129, 0.28);
  background: rgba(236, 253, 245, 0.86);
  color: rgb(4, 120, 87);
}

.schedule-action-button-muted {
  color: rgb(113, 113, 122);
}

.dark .schedule-filter-field {
  color: var(--workbench-text-muted);
}

.dark .schedule-filter-field input,
.dark .schedule-filter-field select {
  border-color: rgba(63, 63, 70, 0.9);
  background: rgba(24, 24, 27, 0.82);
  color: white;
}

.dark .schedule-filter-field input:focus,
.dark .schedule-filter-field select:focus {
  border-color: white;
  box-shadow: 0 0 0 4px rgba(255, 255, 255, 0.08);
}

.dark .schedule-refresh-button,
.dark .schedule-action-button,
.dark .schedule-action-link {
  border-color: rgba(63, 63, 70, 0.9);
  background: rgba(39, 39, 42, 0.72);
  color: rgb(244, 244, 245);
}

.dark .schedule-refresh-button:hover:not(:disabled),
.dark .schedule-action-button:hover:not(:disabled),
.dark .schedule-action-link:hover {
  border-color: rgba(161, 161, 170, 0.7);
  background: rgba(63, 63, 70, 0.85);
}

.dark .schedule-date-strip {
  scrollbar-color: rgba(161, 161, 170, 0.36) transparent;
}

.dark .schedule-date-card {
  border-color: rgba(63, 63, 70, 0.9);
  background: linear-gradient(145deg, rgba(39, 39, 42, 0.78), rgba(24, 24, 27, 0.82));
  color: var(--workbench-text-muted);
}

.dark .schedule-date-card:hover {
  border-color: rgba(161, 161, 170, 0.58);
}

.dark .schedule-date-card strong {
  color: white;
}

.dark .schedule-date-card-active {
  border-color: white;
  background: white;
  color: rgba(24, 24, 27, 0.62);
  box-shadow: var(--shadow-3);
}

.dark .schedule-date-card-active strong {
  color: rgb(24, 24, 27);
}

.dark .schedule-conflict-panel {
  border-color: rgba(245, 158, 11, 0.24);
  background:
    radial-gradient(circle at top right, rgba(245, 158, 11, 0.12), transparent 34%),
    rgba(24, 24, 27, 0.72);
}

.dark .schedule-reschedule-panel {
  border-color: rgba(63, 63, 70, 0.9);
  background: rgba(24, 24, 27, 0.72);
}

.dark .schedule-action-button-complete {
  border-color: rgba(52, 211, 153, 0.3);
  background: rgba(16, 185, 129, 0.13);
  color: rgb(167, 243, 208);
}

.dark .schedule-action-button-muted {
  color: var(--workbench-text-muted);
}

/* 14px inputs trigger iOS focus zoom */
@media (max-width: 767px) {
  .schedule-filter-field input,
  .schedule-filter-field select {
    font-size: 1rem;
  }
}

/* Notion 数据库视图对标：下划线页签/行hover/幽灵操作/看板灰列 */
.plan-view-tabs{display:flex;gap:2px;border-bottom:1px solid var(--notion-border);overflow-x:auto}
.plan-view-tab{min-height:32px;padding:6px 10px;border:0;border-bottom:2px solid transparent;background:transparent;font-size:14px;color:var(--notion-muted);cursor:pointer;white-space:nowrap;border-radius:6px 6px 0 0}
.plan-view-tab:hover{background:var(--notion-hover);color:var(--notion-text)}
.plan-view-tab.is-active{color:var(--notion-text);font-weight:600;border-bottom-color:var(--notion-text)}
.plan-row-item{border-radius:var(--radius-sm);padding:6px 8px!important;transition:background 20ms ease-in}
.plan-row-item:hover{background:var(--notion-hover)}
.plan-row-item .plan-row-actions{opacity:0;transition:opacity var(--motion-fast)}
.plan-row-item:hover .plan-row-actions,.plan-row-item:focus-within .plan-row-actions{opacity:1}
@media(pointer:coarse){.plan-row-item .plan-row-actions{opacity:1}}
.plan-row-item .checkbox{opacity:0}
.plan-row-item:hover .checkbox,.plan-row-item .checkbox:checked{opacity:1}
.schedule-date-card{border-radius:var(--radius-sm);background:transparent;box-shadow:none;min-height:64px}
.schedule-date-card:hover{transform:none;background:var(--notion-hover);border-color:var(--notion-border)}
.schedule-date-card-active{background:var(--notion-active);border-color:transparent;color:var(--notion-text);box-shadow:none}
.schedule-date-card-active strong{color:var(--notion-text)}
.schedule-refresh-button,.schedule-action-button,.schedule-action-link{border-radius:var(--radius-sm)!important;box-shadow:none!important}
.checkbox{width:16px;height:16px;accent-color:var(--notion-blue)}

</style>
