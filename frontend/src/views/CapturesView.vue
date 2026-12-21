<template>
  <AppLayout title="收集">
    <div class="captures-page w-full min-w-0 space-y-5">
      <section class="captures-hero w-full rounded-apple-hero border border-zinc-200/80 bg-white/90 p-5 shadow-sm backdrop-blur-xl dark:border-zinc-800 dark:bg-zinc-950/80 sm:p-6 lg:p-8">
        <div class="grid gap-6 xl:grid-cols-2 xl:items-end">
          <div>
            <p class="text-xs font-semibold uppercase tracking-display text-muted-foreground">Quick Capture</p>
            <h1 class="mt-3 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-white sm:text-4xl lg:text-5xl">
              先收进来，再决定去向
            </h1>
            <p class="mt-4 max-w-2xl text-sm leading-7 text-zinc-600 dark:text-zinc-300">
              收集箱是个人工作台的中转站。想法、任务、学习收获和习惯备注先统一记录，再转成计划、计划块、学习笔记、习惯备注、复盘草稿或归档。
            </p>
          </div>

          <div class="grid grid-cols-3 overflow-hidden rounded-apple-xl border border-zinc-200 bg-zinc-100 text-center dark:border-zinc-800 dark:bg-zinc-900">
            <div v-for="item in summaryCards" :key="item.label" class="min-w-0 bg-white px-2 py-3 dark:bg-zinc-950/80 sm:px-4">
              <p class="text-meta font-medium uppercase tracking-label text-muted-foreground">{{ item.label }}</p>
              <p class="mt-1 text-lg font-semibold text-zinc-950 dark:text-white sm:text-xl">{{ item.value }}</p>
            </div>
          </div>
        </div>
      </section>

      <section class="grid w-full gap-5 xl:grid-cols-2">
        <BaseCard class="border border-zinc-200/80 bg-white/90 dark:border-zinc-800 dark:bg-zinc-950/75" :hover="false">
          <div class="space-y-4">
            <div>
              <p class="text-xs font-medium uppercase tracking-label-lg text-muted-foreground">New Capture</p>
              <h2 class="mt-2 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-white">快速收集</h2>
              <p class="mt-2 text-sm leading-6 text-muted-foreground">先记录，不急着整理完美。处理时再决定它应该去哪里。</p>
            </div>

            <select v-model="draft.type" class="capture-field">
              <option value="idea">想法</option>
              <option value="task">任务</option>
              <option value="learning">学习</option>
              <option value="plan">计划</option>
              <option value="habit">习惯</option>
            </select>

            <textarea
              v-model="draft.content"
              class="capture-textarea"
              rows="6"
              maxlength="1200"
              placeholder="例如：把今天的学习收获转成一个 20 分钟行动"
            ></textarea>

            <div v-if="voiceState === 'recording'" class="voice-wave" aria-label="正在录音">
              <i v-for="(h, i) in voiceBars" :key="i" :style="{ height: h + 'px' }"></i>
              <span>正在听…说话波形会动</span>
            </div>
            <button class="capture-voice-button w-full" type="button" @click="toggleVoice">
              {{ voiceState === 'recording' ? '录音中…点一下结束（60 秒内）' : voiceState === 'transcribing' ? '转写整理中…' : voiceState === 'requesting' ? '申请麦克风权限中…请在弹窗点「允许」' : voiceState === 'unsupported' ? '此浏览器不支持语音速记' : '语音速记（说完自动整理成文）' }}
            </button>
            <div v-if="lastVoice" class="flex items-center gap-2 text-xs">
              <span class="text-muted-foreground">已智能整理</span>
              <button type="button" class="underline" @click="toggleVoiceRaw">{{ voiceShowRaw ? '看整理后' : '看原文' }}</button>
            </div>
            <button class="capture-primary-button w-full" type="button" :disabled="isCreating" @click="submitCapture">
              {{ isCreating ? '收集中...' : '加入收集箱' }}
            </button>

            <div class="rounded-apple-xl border border-zinc-200/80 bg-zinc-50/80 p-4 dark:border-zinc-800 dark:bg-white/5">
              <p class="text-xs font-semibold uppercase tracking-label-lg text-muted-foreground">整理原则</p>
              <div class="mt-3 space-y-2 text-sm leading-6 text-zinc-600 dark:text-zinc-300">
                <p>1. 明确要执行的内容，优先转成计划或计划块。</p>
                <p>2. 学习收获先沉淀为笔记，再决定是否转行动。</p>
                <p>3. 暂时想不清的内容可以先保留，晚上复盘时再处理。</p>
              </div>
            </div>
          </div>
        </BaseCard>

        <BaseCard class="border border-zinc-200/80 bg-white/90 dark:border-zinc-800 dark:bg-zinc-950/75" :hover="false">
          <div class="space-y-5">
            <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <p class="text-xs font-medium uppercase tracking-label-lg text-muted-foreground">Inbox</p>
                <h2 class="mt-2 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-white">待整理内容</h2>
                <p class="mt-1 text-sm text-muted-foreground">{{ activeStatusLabel }} · {{ captures.length }} 条</p>
              </div>

              <div class="flex flex-wrap gap-2">
                <button
                  v-for="option in statusFilters"
                  :key="option.value"
                  type="button"
                  class="capture-filter-button"
                  :class="{ 'is-active': activeStatus === option.value }"
                  @click="setStatus(option.value)"
                >
                  {{ option.label }}
                </button>
              </div>
            </div>

            <div v-if="errorMessage" class="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
              {{ errorMessage }}
            </div>

            <div v-if="selectedIds.length || batchClassifyItems.length || (activeStatus === 'pending' && captures.length)" class="capture-bulk-bar">
              <div>
                <p class="text-sm font-semibold text-zinc-950 dark:text-white">{{ selectedIds.length ? `已选择 ${selectedIds.length} 条` : '整理减负' }}</p>
                <p class="text-xs text-muted-foreground">小安先预选目的地（生成标注供应商，规则生成标注「习知-规则」），你核对后一键确认归档。</p>
              </div>
              <div class="flex flex-wrap gap-2">
                <button v-if="activeStatus === 'pending'" class="capture-secondary-button" type="button" :disabled="isBatchClassifying" @click="batchAiClassify">{{ isBatchClassifying ? '预选中...' : (selectedIds.length ? 'AI预选目的地' : '全部 AI预选目的地') }}</button>
                <button v-if="batchClassifyItems.length" class="capture-secondary-button" type="button" :disabled="isBatchClassifying" @click="confirmBatchClassify">一键确认归档 {{ batchClassifyItems.length }} 条</button>
                <button v-if="activeStatus !== 'archived'" class="capture-danger-button" type="button" :disabled="isBatchUpdating" @click="batchArchive">批量归档</button>
                <button v-if="activeStatus === 'archived'" class="capture-secondary-button" type="button" :disabled="isBatchUpdating" @click="batchRestore">恢复待处理</button>
                <button class="capture-secondary-button" type="button" @click="clearSelection">取消选择</button>
              </div>
            </div>

            <NextActionCard v-if="lastNextAction" :action="lastNextAction" />

            <div v-if="isLoading" class="space-y-3">
              <div v-for="index in 5" :key="index" class="h-28 animate-pulse rounded-apple-xl bg-zinc-100 dark:bg-zinc-900"></div>
            </div>

            <EmptyState
              v-else-if="!captures.length && activeStatus === 'pending'"
              mark="收"
              title="收集箱是空的，这是好事"
              description="脑子里冒出想法、任务、学习收获时，先丢到左边输入框，不用当场想清楚去向。之后点「AI整理」，它会建议转成计划、复习卡还是归档。"
              :steps="['在左侧写下一条想法', '点「加入收集箱」', '有空时点「AI整理」决定去向']"
              primary-label="去工作台看今天三件事"
              primary-to="/dashboard"
            />
            <EmptyState
              v-else-if="!captures.length && activeStatus === 'linked'"
              compact
              title="还没有转化过的内容"
              description="待处理里的收集整理后（转计划、复习卡、习惯等）会出现在这里，方便回头找。"
              primary-label="看待处理"
              @primary="setStatus('pending')"
            />
            <EmptyState
              v-else-if="!captures.length"
              compact
              title="归档里是空的"
              description="不想处理又舍不得删的收集，归档后会收在这里，不占待处理列表。"
              primary-label="看待处理"
              @primary="setStatus('pending')"
            />

            <div v-else class="space-y-3">
              <article
                v-for="capture in captures"
                :key="capture.id"
                class="capture-card"
                :class="{ 'is-selected': selectedIds.includes(capture.id) }"
              >
                <div class="flex flex-col gap-3">
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <label class="capture-check">
                        <input type="checkbox" :checked="selectedIds.includes(capture.id)" @change="toggleSelection(capture.id)" />
                        <span></span>
                      </label>
                      <span class="rounded-full bg-zinc-950 px-2.5 py-1 text-xs font-semibold text-white dark:bg-white dark:text-zinc-950">{{ typeLabel(capture.type) }}</span>
                      <span class="rounded-full bg-white px-2.5 py-1 text-xs text-muted-foreground dark:bg-zinc-950 dark:text-zinc-300">{{ statusLabel(capture.status) }}</span>
                      <span class="text-xs text-muted-foreground">{{ formatDateTime(capture.createdAt) }}</span>
                      <span v-if="capture.metadata?.source === 'share'" class="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-200">手机分享</span>
                    </div>

                    <textarea
                      v-if="editingId === capture.id"
                      v-model="editingContent"
                      class="capture-textarea mt-3"
                      rows="4"
                    ></textarea>
                    <p v-else class="mt-3 whitespace-pre-wrap break-words text-sm leading-7 text-zinc-700 dark:text-zinc-200">{{ capture.content }}</p>
                    <img v-if="capture.metadata?.imageUrl" :src="capture.metadata.imageUrl" alt="分享的图片" class="mt-3 max-h-56 rounded-2xl object-cover" loading="lazy" />
                    <a v-if="capture.metadata?.url" :href="capture.metadata.url" target="_blank" rel="noopener noreferrer" class="mt-2 block break-all text-xs font-medium text-amber-700 underline dark:text-amber-300">{{ capture.metadata.url }}</a>

                    <div v-if="capture.status === 'linked' || latestHistory(capture)" class="capture-history mt-3">
                      <p class="text-xs font-semibold uppercase tracking-label text-muted-foreground">处理历史</p>
                      <p class="mt-1 text-xs leading-5 text-muted-foreground">{{ historyText(capture) }}</p>
                      <button
                        v-if="linkedTargetRoute(capture)"
                        type="button"
                        class="capture-linked-target"
                        @click="router.push(linkedTargetRoute(capture))"
                      >
                        查看已转{{ targetTypeLabel(capture.linked_type) }}{{ linkedTargetTitle(capture) ? `：${linkedTargetTitle(capture)}` : '' }}
                      </button>
                    </div>

                    <div v-if="organizeSuggestion[capture.id] && capture.status === 'pending'" class="capture-suggestion mt-3">
                      <div class="min-w-0">
                        <p class="text-sm font-semibold text-zinc-950 dark:text-white">
                          {{ organizeSuggestion[capture.id].source === 'ai' ? `${organizeSuggestion[capture.id].providerName || '小安'} 建议` : '习知-规则建议' }}：{{ destActionLabel[organizeSuggestion[capture.id].destination] || '归档' }}
                        </p>
                        <p v-if="organizeSuggestion[capture.id].reason" class="mt-1 text-xs leading-5 text-muted-foreground">{{ organizeSuggestion[capture.id].reason }}</p>
                      </div>
                      <div class="flex shrink-0 flex-wrap gap-2">
                        <button class="capture-primary-button" type="button" :disabled="executingId === capture.id" @click="executeSuggestion(capture)">
                          {{ executingId === capture.id ? '执行中...' : '一键执行' }}
                        </button>
                        <button class="capture-secondary-button" type="button" :disabled="executingId === capture.id" @click="dismissSuggestion(capture)">忽略</button>
                      </div>
                    </div>

                    <div v-if="conversionTargetId === capture.id" class="capture-conversion-panel mt-4">
                      <div class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                        <div>
                          <p class="text-sm font-semibold text-zinc-950 dark:text-white">选择转换目标</p>
                          <p class="mt-1 text-xs leading-5 text-muted-foreground">
                            先选择去向，再补充必要目标。转换后会记录历史并标记为已转化。
                          </p>
                        </div>
                        <button class="capture-secondary-button" type="button" @click="closeConversionPanel">收起</button>
                      </div>

                      <div class="capture-conversion-options mt-4">
                        <button
                          v-for="option in conversionOptions"
                          :key="option.value"
                          type="button"
                          class="capture-conversion-tab"
                          :class="{ 'is-active': conversionType === option.value }"
                          @click="conversionType = option.value"
                        >
                          {{ option.label }}
                        </button>
                      </div>

                      <div v-if="conversionType === 'plan_block'" class="mt-4">
                        <label class="capture-label">目标计划</label>
                        <select v-model="selectedPlanId" class="capture-field mt-2">
                          <option value="">请选择要追加到哪个计划</option>
                          <option v-for="plan in availablePlans" :key="plan.id" :value="String(plan.id)">
                            {{ plan.title }}
                          </option>
                        </select>
                        <p v-if="!availablePlans.length" class="mt-2 text-xs text-muted-foreground">还没有可用计划，可以先转成新计划。</p>
                      </div>

                      <div v-if="conversionType === 'habit_comment'" class="mt-4">
                        <label class="capture-label">目标习惯</label>
                        <select v-model="selectedHabitId" class="capture-field mt-2">
                          <option value="">请选择要追加备注的习惯</option>
                          <option v-for="habit in habits" :key="habit.id" :value="String(habit.id)">
                            {{ habit.name }}
                          </option>
                        </select>
                        <p v-if="!habits.length" class="mt-2 text-xs text-muted-foreground">还没有可选择的习惯，可以先创建一个习惯。</p>
                      </div>

                      <div v-if="conversionType === 'habit'" class="mt-4 rounded-2xl border border-zinc-200/80 bg-zinc-50/80 p-4 text-sm leading-6 text-zinc-600 dark:border-zinc-800 dark:bg-white/5 dark:text-zinc-300">
                        会以第一行作为习惯名新建一个每日习惯，完整内容作为习惯描述，之后可在习惯页调整频率与目标。
                      </div>

                      <div v-if="conversionType === 'review_question'" class="mt-4 rounded-2xl border border-zinc-200/80 bg-zinc-50/80 p-4 text-sm leading-6 text-zinc-600 dark:border-zinc-800 dark:bg-white/5 dark:text-zinc-300">
                        会追加到今天复盘的“今天卡住了什么”里。转换后你可以进入复盘页继续整理成明天第一步。
                      </div>


                      <div class="mt-4 flex flex-wrap gap-2">
                        <button class="capture-primary-button" type="button" :disabled="isConverting" @click="submitConversion(capture)">
                          {{ isConverting ? '转换中...' : conversionSubmitLabel }}
                        </button>
                        <button class="capture-secondary-button" type="button" @click="closeConversionPanel">取消</button>
                      </div>
                    </div>
                  </div>

                  <div class="capture-actions flex shrink-0 flex-wrap gap-2">
                    <button v-if="editingId === capture.id" class="capture-secondary-button" type="button" @click="saveEdit(capture)">保存</button>
                    <button v-if="editingId === capture.id" class="capture-secondary-button" type="button" @click="cancelEdit">取消</button>
                    <button v-if="editingId !== capture.id" class="capture-secondary-button" type="button" @click="startEdit(capture)">编辑</button>
                    <button v-if="capture.status === 'pending'" class="capture-primary-button" type="button" @click="openConversionPanel(capture)">整理</button>
                    <button v-if="capture.status === 'pending'" class="capture-secondary-button" type="button" :disabled="archivingId === capture.id" @click="archiveToRecord(capture, 'note')">存笔记</button>
                    <button v-if="capture.status === 'pending'" class="capture-secondary-button" type="button" :disabled="archivingId === capture.id" @click="archiveToRecord(capture, 'memo')">存备忘</button>
                    <button v-if="capture.status === 'pending'" class="capture-secondary-button" type="button" :disabled="archivingId === capture.id" @click="archiveToRecord(capture, 'plan')">存计划</button>
                    <button v-if="capture.status === 'pending'" class="capture-secondary-button" type="button" :disabled="organizingId === capture.id" @click="aiOrganize(capture)">{{ organizingId === capture.id ? '整理中...' : organizeSuggestion[capture.id] ? '重新整理' : 'AI整理' }}</button>
                    <button v-if="capture.status !== 'archived'" class="capture-danger-button" type="button" @click="archiveCapture(capture)">归档</button>
                    <button v-if="capture.status === 'archived'" class="capture-secondary-button" type="button" @click="restoreCapture(capture)">恢复</button>
                    <button class="capture-delete-button" type="button" :disabled="deletingId === capture.id" @click="deleteCapture(capture)">
                      {{ deletingId === capture.id ? '删除中' : confirmDeleteId === capture.id ? '确认删除' : '删除' }}
                    </button>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </BaseCard>
      </section>
    </div>
  </AppLayout>
</template>

<script setup>
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import AppLayout from '@/components/AppLayout.vue'
import BaseCard from '@/components/BaseCard.vue'
import EmptyState from '@/components/EmptyState.vue'
import NextActionCard from '@/components/NextActionCard.vue'
import {
  batchUpdateQuickCaptures,
  createQuickCapture,
  deleteQuickCapture,
  linkQuickCapture,
  archiveQuickCapture,
  listQuickCaptures,
  updateQuickCapture,
  runMascotAssistantAction
} from '@/api/workspace.js'
import { getHabits } from '@/api/habits.js'
import { organizeCapture, batchOrganizeCaptures, batchArchiveCaptures } from '@/api/workbench.js'
import { listPlans } from '@/api/plans.js'
import { useToast } from '@/composables/useToast'
import { ensureMicrophonePermission, isCloudRecordingSupported, startCloudRecording, transcribeCloudAudioFull, prewarmVoice } from '@/utils/voice.js'

const router = useRouter()
const { success, successWithUndo, error } = useToast()
const captures = ref([])
const totals = ref({ pending: 0, linked: 0, archived: 0 })
const habits = ref([])
const plans = ref([])
const isLoading = ref(false)
const isCreating = ref(false)
const isBatchUpdating = ref(false)
const isConverting = ref(false)
const deletingId = ref(null)
const confirmDeleteId = ref(null)
const errorMessage = ref('')
const activeStatus = ref('pending')
const editingId = ref(null)
const editingContent = ref('')
const selectedIds = ref([])
const conversionTargetId = ref(null)
const conversionType = ref('plan')
const selectedPlanId = ref('')
const selectedHabitId = ref('')
const draft = reactive({
  type: 'idea',
  content: ''
})
// 语音速记（v1.9.0）：录音 → 自托管转写（可在 AI 设置换自己的 AI）→ 智能整理成文
const voiceState = ref('idle') // idle|requesting|recording|transcribing|unsupported
const lastVoice = ref(null) // { rawText, polishedText, base }
const voiceShowRaw = ref(false)
const voiceStageText = ref('')
const voiceBars = ref(Array.from({ length: 28 }, () => 4))
let voiceLevelAt = 0
const onVoiceLevel = (level) => {
  const now = Date.now()
  if (now - voiceLevelAt < 70) return
  voiceLevelAt = now
  voiceBars.value = [...voiceBars.value.slice(1), 5 + Math.round(level * 38)]
}
let cloudRecorder = null
let voiceBase = ''

const toggleVoiceRaw = () => {
  if (!lastVoice.value) return
  voiceShowRaw.value = !voiceShowRaw.value
  draft.content = (lastVoice.value.base + (voiceShowRaw.value ? lastVoice.value.rawText : lastVoice.value.polishedText)).slice(0, 1200)
}

const appendVoiceText = (text) => {
  draft.content = (voiceBase + text).slice(0, 1200)
}

const finishCloudRecording = async (recordedPromise) => {
  voiceState.value = 'transcribing'
  try {
    const recorded = await recordedPromise
    const result = await transcribeCloudAudioFull(recorded, null, (stageName, extra) => {
      if (stageName === 'recorded') voiceStageText.value = '语音已录入'
      else if (stageName === 'transcribing') voiceStageText.value = extra?.total > 1 ? `正在转成文字 ${extra.done}/${extra.total}` : '正在转成文字…'
      // 真流式：转写原文先上屏，润色 delta 逐字替换进输入框
      else if (stageName === 'transcribed') { voiceStageText.value = '智能整理中…'; if (extra?.rawText) appendVoiceText(extra.rawText) }
      else if (stageName === 'polishing') { voiceStageText.value = extra?.mode === 'ai' ? 'AI 润色中…' : '智能整理中…'; if (extra?.delta) appendVoiceText(extra.delta) }
      else if (stageName === 'done') voiceStageText.value = '完成'
    })
    lastVoice.value = { rawText: result.rawText || result.text, polishedText: result.polishedText || result.text, base: voiceBase }
    voiceShowRaw.value = false
    appendVoiceText(result.text)
    voiceState.value = 'idle'
    success('已转成文字，确认后加入收集箱')
  } catch (e) {
    voiceState.value = 'idle'
    error(e.message || '转写失败', { description: e.hint || '请重试，或用输入法语音键输入' })
  } finally {
    cloudRecorder = null
  }
}

const startCloudVoice = async () => {
  if (!isCloudRecordingSupported()) {
    voiceState.value = 'unsupported'
    error('此浏览器不支持录音', { description: '可用 Chrome/Edge 打开本站，或用手机端 App / 输入法语音键' })
    return
  }
  voiceBase = draft.content ? `${draft.content.trim()} ` : ''
  try {
    prewarmVoice()
    voiceBars.value = Array.from({ length: 28 }, () => 4)
    cloudRecorder = await startCloudRecording({ maxMs: 60000, onAutoStop: (p) => finishCloudRecording(p), onLevel: onVoiceLevel })
    voiceState.value = 'recording'
  } catch (e) {
    voiceState.value = 'idle'
    error('录音启动失败', { description: e.message || '请确认麦克风权限后重试，或用输入法语音键' })
  }
}

const toggleVoice = async () => {
  if (voiceState.value === 'recording') { const r = cloudRecorder; if (r) finishCloudRecording(r.stop()); return }
  if (voiceState.value === 'requesting' || voiceState.value === 'transcribing') return
  voiceState.value = 'requesting'
  const perm = await ensureMicrophonePermission()
  if (!perm.ok) { voiceState.value = 'idle'; error(perm.title, { description: perm.description }); return }
  voiceState.value = 'idle'
  await startCloudVoice()
}

onUnmounted(() => {
  cloudRecorder?.cancel()
})


const statusFilters = [
  { label: '待处理', value: 'pending' },
  { label: '已转化', value: 'linked' },
  { label: '已归档', value: 'archived' }
]

const conversionOptions = [
  { label: '转新计划', value: 'plan' },
  { label: '转计划块', value: 'plan_block' },
  { label: '转新习惯', value: 'habit' },
  { label: '转习惯备注', value: 'habit_comment' },
  { label: '转复盘草稿', value: 'review_question' }
]

const summaryCards = computed(() => [
  { label: '待处理', value: totals.value.pending },
  { label: '已转化', value: totals.value.linked },
  { label: '已归档', value: totals.value.archived }
])

const activeStatusLabel = computed(() => statusFilters.find((item) => item.value === activeStatus.value)?.label || '收集箱')

const availablePlans = computed(() => plans.value.filter((plan) => !['completed', 'done', 'archived'].includes(plan.status)))

const conversionSubmitLabel = computed(() => ({
  plan: '转为新计划',
  plan_block: '追加到计划块',
  habit: '转为新习惯',
  habit_comment: '转为习惯备注',
  review_question: '转入复盘'
})[conversionType.value] || '确认转换')

const typeLabel = (type) => ({
  idea: '想法',
  task: '任务',
  learning: '学习',
  plan: '计划',
  habit: '习惯'
})[type] || '收集'

const statusLabel = (status) => ({
  pending: '待处理',
  linked: '已转化',
  archived: '已归档'
})[status] || '待处理'

const targetTypeLabel = (type) => ({
  plan: '计划',
  plan_block: '计划块',
  habit_comment: '习惯备注',
  habit: '习惯',
  review_question: '复盘草稿',
  review: '复盘',
  note: '笔记',
  memo: '备忘',
  track_note: '轨道沉淀'
})[type] || '目标'

const formatDateTime = (value) => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

const latestHistory = (capture) => {
  const history = Array.isArray(capture.metadata?.history) ? capture.metadata.history : []
  return history[history.length - 1] || null
}

const historyText = (capture) => {
  const latest = latestHistory(capture)
  if (capture.status === 'linked') {
    const type = targetTypeLabel(capture.linked_type)
    const target = capture.linked_id ? ` #${capture.linked_id}` : ''
    const time = formatDateTime(latest?.at || capture.updatedAt)
    return `已转化为${type}${target}${time ? ` · ${time}` : ''}`
  }
  if (!latest) return '暂无处理历史'
  const actionLabel = {
    archived: '已归档',
    batch_archived: '批量归档',
    batch_restored: '恢复为待处理',
    status_changed: '状态已更新',
    linked: '已转化'
  }[latest.action] || '已处理'
  const time = formatDateTime(latest.at || capture.updatedAt)
  return `${actionLabel}${time ? ` · ${time}` : ''}`
}

const linkedTargetTitle = (capture) => String(capture.metadata?.linkedTitle || '').trim()

const linkedTargetRoute = (capture) => {
  if (capture.status !== 'linked' || !capture.linked_id) return ''
  const metadata = capture.metadata || {}
  switch (capture.linked_type) {
    case 'plan':
      return `/plan/${capture.linked_id}`
    case 'plan_block':
      return metadata.planId ? `/plan/${metadata.planId}` : ''
    case 'habit_comment':
      return metadata.habitId ? `/habit/${metadata.habitId}` : ''
    case 'habit':
      return `/habit/${capture.linked_id}`
    case 'review_question':
    case 'review':
      return '/review'
    default:
      return ''
  }
}

const refreshTotals = async () => {
  const responses = await Promise.all(statusFilters.map((item) => listQuickCaptures({ status: item.value, limit: 1 })))
  const nextTotals = { pending: 0, linked: 0, archived: 0 }
  responses.forEach((response, index) => {
    if (response.success) nextTotals[statusFilters[index].value] = Number(response.total || response.data?.length || 0)
  })
  totals.value = nextTotals
}

const loadConversionTargets = async () => {
  const [habitResponse, planResponse] = await Promise.all([
    getHabits(),
    listPlans()
  ])

  if (habitResponse.success) {
    habits.value = Array.isArray(habitResponse.data) ? habitResponse.data : []
  }

  if (planResponse.success) {
    plans.value = Array.isArray(planResponse.data) ? planResponse.data : []
  }
}

const loadCaptures = async () => {
  isLoading.value = true
  errorMessage.value = ''
  selectedIds.value = []
  confirmDeleteId.value = null
  closeConversionPanel()
  const response = await listQuickCaptures({ status: activeStatus.value, limit: 100 })
  isLoading.value = false

  if (!response.success) {
    errorMessage.value = response.error || '收集箱加载失败'
    return
  }

  captures.value = Array.isArray(response.data) ? response.data : []
  captures.value.forEach((capture) => {
    const saved = capture.metadata?.organize
    if (capture.status === 'pending' && saved?.destination && !organizeSuggestion[capture.id]) {
      organizeSuggestion[capture.id] = saved
    }
  })
  await refreshTotals()
}

const setStatus = async (status) => {
  activeStatus.value = status
  await loadCaptures()
}

const submitCapture = async () => {
  const content = draft.content.trim()
  if (!content) {
    error('收集内容不能为空')
    return
  }

  isCreating.value = true
  const response = await createQuickCapture({ type: draft.type, content })
  isCreating.value = false

  if (!response.success) {
    error('收集失败', { description: response.error || '请稍后重试' })
    return
  }

  draft.content = ''
  activeStatus.value = 'pending'
  success('已加入收集箱')
  await loadCaptures()
}

const toggleSelection = (id) => {
  if (selectedIds.value.includes(id)) {
    selectedIds.value = selectedIds.value.filter((item) => item !== id)
  } else {
    selectedIds.value = [...selectedIds.value, id]
  }
}

const clearSelection = () => {
  selectedIds.value = []
  confirmDeleteId.value = null
}

const startEdit = (capture) => {
  confirmDeleteId.value = null
  editingId.value = capture.id
  editingContent.value = capture.content || ''
}

const cancelEdit = () => {
  editingId.value = null
  editingContent.value = ''
}

const saveEdit = async (capture) => {
  const content = editingContent.value.trim()
  if (!content) {
    error('收集内容不能为空')
    return
  }

  const response = await updateQuickCapture(capture.id, { content })
  if (!response.success) {
    error('保存失败', { description: response.error || '请稍后重试' })
    return
  }

  capture.content = content
  cancelEdit()
  success('已更新')
}

const openConversionPanel = async (capture) => {
  confirmDeleteId.value = null
  conversionTargetId.value = capture.id
  conversionType.value = capture.content?.includes('复盘问题')
    ? 'review_question'
    : capture.type === 'habit'
      ? 'habit'
      : capture.type === 'task'
        ? 'plan_block'
        : 'plan'
  selectedPlanId.value = ''
  selectedHabitId.value = ''
  await loadConversionTargets()
}

const closeConversionPanel = () => {
  conversionTargetId.value = null
  conversionType.value = 'plan'
  selectedPlanId.value = ''
  selectedHabitId.value = ''
}

const submitConversion = async (capture) => {
  const payload = { targetType: conversionType.value }

  if (conversionType.value === 'plan_block') {
    if (!selectedPlanId.value) {
      error('请选择目标计划', { description: '转为计划块需要选择要追加到哪个计划。' })
      return
    }
    payload.planId = Number(selectedPlanId.value)
  }

  if (conversionType.value === 'habit_comment') {
    if (!selectedHabitId.value) {
      error('请选择习惯', { description: '习惯备注需要选择一个目标习惯。' })
      return
    }
    payload.habitId = Number(selectedHabitId.value)
  }


  isConverting.value = true
  const response = await linkQuickCapture(capture.id, payload)
  isConverting.value = false

  if (!response.success) {
    error('转换失败', { description: response.error || '请稍后重试' })
    return
  }

  success(response.message || '转换成功')
  if (conversionType.value === 'review_question') {
    router.push('/review')
    return
  }
  await loadCaptures()
}

const archivingId = ref(null)
const archiveToRecord = async (capture, destination) => {
  if (archivingId.value) return
  archivingId.value = capture.id
  const response = await archiveQuickCapture(capture.id, { destination })
  archivingId.value = null
  if (!response.success) {
    error('归档失败', { description: response.error || '请稍后重试' })
    return
  }
  success({ plan: '已存为计划', note: '已存为笔记', memo: '已存为备忘' }[destination])
  await loadCaptures()
}

const archiveCapture = async (capture) => {
  const response = await updateQuickCapture(capture.id, { status: 'archived' })
  if (!response.success) {
    error('归档失败', { description: response.error || '请稍后重试' })
    return
  }

  success('已归档')
  await loadCaptures()
}

const restoreCapture = async (capture) => {
  const response = await updateQuickCapture(capture.id, { status: 'pending' })
  if (!response.success) {
    error('恢复失败', { description: response.error || '请稍后重试' })
    return
  }

  success('已恢复为待处理')
  await loadCaptures()
}

const deleteCapture = async (capture) => {
  if (!capture?.id || deletingId.value) return

  if (confirmDeleteId.value !== capture.id) {
    confirmDeleteId.value = capture.id
    return
  }

  deletingId.value = capture.id
  const response = await deleteQuickCapture(capture.id)
  deletingId.value = null

  if (!response.success) {
    error('删除失败', { description: response.error || '请稍后重试' })
    return
  }

  confirmDeleteId.value = null
  success('已删除收集项')
  await loadCaptures()
}

const batchUpdate = async (status) => {
  if (!selectedIds.value.length) return
  isBatchUpdating.value = true
  const response = await batchUpdateQuickCaptures({ ids: selectedIds.value, status })
  isBatchUpdating.value = false

  if (!response.success) {
    error('批量操作失败', { description: response.error || '请稍后重试' })
    return
  }

  success(response.message || '批量操作完成')
  await loadCaptures()
}

const batchArchive = () => batchUpdate('archived')
const batchRestore = () => batchUpdate('pending')


const lastNextAction = ref(null)
const organizeSuggestion = reactive({})
const organizingId = ref(null)
const executingId = ref(null)
const cardResult = reactive({})
const destActionLabel = { review_card: '存笔记', plan: '转新计划', note: '存笔记', memo: '存备忘', habit: '转新习惯', review: '转复盘草稿', archive: '归档' }
const aiOrganize = async (capture) => {
  if (organizingId.value) return
  organizingId.value = capture.id
  try {
    const r = await organizeCapture(capture.id)
    if (!r?.success || !r.data?.destination) throw new Error(r?.error || '整理失败')
    lastNextAction.value = r.data.nextAction || null
    organizeSuggestion[capture.id] = {
      destination: r.data.destination,
      reason: r.data.reason || '',
      source: r.data.source || 'rule'
    }
  } catch (e) {
    error('AI 整理失败', { description: e?.message || '请稍后重试' })
  } finally {
    organizingId.value = null
  }
}
const dismissSuggestion = (capture) => { delete organizeSuggestion[capture.id] }
// 一键执行 AI 建议:plan/habit/review 走 link 转换(标记已转化),
// 收集不直接生成复习卡：归档到计划/笔记/备忘，archive 直接归档;执行完都离开待处理
const executeSuggestion = async (capture) => {
  const suggestion = organizeSuggestion[capture.id]
  if (!suggestion || executingId.value) return
  executingId.value = capture.id
  try {
    const destination = suggestion.destination
    if (destination === 'review_card' || destination === 'note' || destination === 'memo' || destination === 'plan') {
      // 复习卡不直接从收集生成：先存笔记，再从笔记手动/AI 生成
      const archiveDestination = destination === 'review_card' ? 'note' : destination
      const r = await archiveQuickCapture(capture.id, { destination: archiveDestination })
      if (!r.success) throw new Error(r.error || '归档失败')
      success(`已${destActionLabel[archiveDestination]}`)
    } else if (destination === 'archive') {
      const r = await updateQuickCapture(capture.id, { status: 'archived' })
      if (!r.success) throw new Error(r.error || '归档失败')
      success('已归档')
    } else {
      const targetType = { plan: 'plan', habit: 'habit', review: 'review_question' }[destination]
      if (!targetType) throw new Error('未知的整理建议')
      const r = await linkQuickCapture(capture.id, { targetType })
      if (!r.success) throw new Error(r.error || '转换失败')
      success(r.message || `已${destActionLabel[destination]}`)
    }
    delete organizeSuggestion[capture.id]
    await loadCaptures()
  } catch (e) {
    error('执行建议失败', { description: e?.message || '请稍后重试' })
  } finally {
    executingId.value = null
  }
}

const isBatchClassifying = ref(false)
const batchClassifyItems = ref([])
const batchAiClassify = async () => {
  // 减负：选中优先、没选就全部待处理（上限 50），一次请求预选目的地，不再逐条点
  const pending = captures.value.filter((c) => c.status === 'pending')
  const targets = (selectedIds.value.length ? pending.filter((c) => selectedIds.value.includes(c.id)) : pending).slice(0, 50)
  if (!targets.length) return
  isBatchClassifying.value = true
  batchClassifyItems.value = []
  try {
    const r = await batchOrganizeCaptures(targets.map((c) => c.id))
    if (!r?.success) throw new Error(r?.error || '预选失败')
    for (const item of r.data?.items || []) {
      organizeSuggestion[item.captureId] = { destination: item.destination, reason: item.reason || '', source: item.source || 'rule' }
      batchClassifyItems.value.push({ captureId: item.captureId, destination: item.destination })
    }
    if (batchClassifyItems.value.length) success(`已预选 ${batchClassifyItems.value.length} 条目的地，核对卡片后一键确认归档`)
    else error('没有给出预选建议')
  } catch (e) {
    error('AI 预选失败', { description: e?.message || '请稍后重试' })
  } finally { isBatchClassifying.value = false }
}
const confirmBatchClassify = async () => {
  if (!batchClassifyItems.value.length || isBatchClassifying.value) return
  isBatchClassifying.value = true
  try {
    // plan/note/memo 一次批量归档；archive 直接归档；habit/review 留在卡片上单条确认（需选目标）
    const archivable = batchClassifyItems.value.filter((i) => ['plan', 'note', 'memo'].includes(i.destination))
    const directArchive = batchClassifyItems.value.filter((i) => i.destination === 'archive')
    const rest = batchClassifyItems.value.filter((i) => !['plan', 'note', 'memo', 'archive'].includes(i.destination))
    let done = 0
    if (archivable.length) {
      const r = await batchArchiveCaptures(archivable.map((i) => ({ id: i.captureId, destination: i.destination })))
      if (!r?.success) throw new Error(r?.error || '批量归档失败')
      done += r.data?.doneCount || 0
      if (r.data?.failedCount) error(`${r.data.failedCount} 条没归档成`, { description: '已成功的已落库，失败的留在收集箱' })
    }
    if (directArchive.length) {
      const r = await batchUpdateQuickCaptures({ ids: directArchive.map((i) => i.captureId), status: 'archived' })
      if (r?.success) done += directArchive.length
    }
    batchClassifyItems.value = rest
    selectedIds.value = []
    success(rest.length ? `已归档 ${done} 条，剩 ${rest.length} 条习惯/复盘建议在卡片上确认` : `已一键归档 ${done} 条`)
    await loadCaptures()
  } catch (e) {
    error('批量归档失败', { description: e?.message || '请稍后重试' })
  } finally { isBatchClassifying.value = false }
}

onMounted(async () => {
  prewarmVoice()
  await Promise.all([loadCaptures(), loadConversionTargets()])
})
</script>

<style scoped>
.captures-hero {
  position: relative;
  overflow: hidden;
}

.captures-hero::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(circle at 82% 12%, rgba(24, 24, 27, 0.08), transparent 30%),
    linear-gradient(180deg, rgba(255, 255, 255, 0.35), transparent);
}

.captures-hero > * {
  position: relative;
}

.capture-field,
.capture-textarea {
  width: 100%;
  border: 1px solid rgba(212, 212, 216, 0.9);
  border-radius: 1rem;
  background: rgba(255, 255, 255, 0.9);
  color: rgb(24, 24, 27);
  font-size: 0.875rem;
  outline: none;
}

.capture-field {
  min-height: 2.75rem;
  padding: 0 1rem;
}

.capture-textarea {
  min-height: 6rem;
  resize: vertical;
  padding: 0.9rem 1rem;
  line-height: 1.65;
}

.capture-label {
  color: rgb(82, 82, 91);
  font-size: 0.75rem;
  font-weight: 700;
}

.capture-primary-button,
.capture-secondary-button,
.capture-danger-button,
.capture-delete-button,
.capture-filter-button,
.capture-conversion-tab {
  min-height: 2.75rem;
  border-radius: 1rem;
  padding: 0 1rem;
  font-size: 0.8125rem;
  font-weight: 700;
  transition: transform var(--motion-base) ease, background var(--motion-base) ease, border-color var(--motion-base) ease, opacity var(--motion-base) ease;
}

.capture-primary-button {
  background: rgb(24, 24, 27);
  color: white;
}

.capture-secondary-button,
.capture-danger-button,
.capture-delete-button,
.capture-filter-button,
.capture-conversion-tab {
  border: 1px solid rgba(212, 212, 216, 0.9);
  background: rgba(255, 255, 255, 0.9);
  color: rgb(63, 63, 70);
}

.capture-filter-button {
  border-radius: 9999px;
}

.capture-conversion-options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(7.5rem, 1fr));
  gap: 0.5rem;
}

.capture-conversion-tab {
  min-width: 0;
  padding: 0.35rem 0.75rem;
  border-radius: 1rem;
  line-height: 1.35;
}

.capture-linked-target {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  overflow-wrap: anywhere;
  text-align: left;
  color: rgb(24, 24, 27);
  font-size: 0.75rem;
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.dark .capture-linked-target {
  color: white;
}

.capture-filter-button.is-active,
.capture-conversion-tab.is-active {
  border-color: rgb(24, 24, 27);
  background: rgb(24, 24, 27);
  color: white;
}

.capture-danger-button {
  color: rgb(185, 28, 28);
}

.capture-delete-button {
  border-color: rgba(248, 113, 113, 0.45);
  background: rgba(254, 242, 242, 0.92);
  color: rgb(153, 27, 27);
}

.capture-primary-button:hover:not(:disabled),
.capture-secondary-button:hover:not(:disabled),
.capture-danger-button:hover:not(:disabled),
.capture-delete-button:hover:not(:disabled),
.capture-filter-button:hover:not(:disabled),
.capture-conversion-tab:hover:not(:disabled) {
  transform: translateY(-1px);
}

.capture-primary-button:disabled,
.capture-secondary-button:disabled,
.capture-danger-button:disabled,
.capture-delete-button:disabled,
.capture-conversion-tab:disabled {
  cursor: not-allowed;
  opacity: 0.58;
}

.capture-bulk-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  border: 1px solid rgba(24, 24, 27, 0.12);
  border-radius: var(--radius-xl);
  background: rgba(250, 250, 250, 0.92);
  padding: 1rem;
}

.capture-card {
  border: 1px solid rgba(212, 212, 216, 0.86);
  border-radius: var(--radius-xl);
  background: rgba(250, 250, 250, 0.82);
  padding: 1rem;
  transition: border-color var(--motion-base) ease, background var(--motion-base) ease, box-shadow var(--motion-base) ease;
}

.capture-card.is-selected {
  border-color: rgb(24, 24, 27);
  background: white;
  box-shadow: var(--shadow-3);
}

.capture-check {
  display: inline-flex;
  cursor: pointer;
  align-items: center;
  padding: 0.75rem;
  margin: -0.75rem;
}

.capture-check input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.capture-check span {
  display: block;
  width: 1.25rem;
  height: 1.25rem;
  border: 1px solid rgba(161, 161, 170, 0.9);
  border-radius: 9999px;
  background: white;
}

.capture-check input:checked + span {
  border-color: rgb(24, 24, 27);
  background: radial-gradient(circle, rgb(24, 24, 27) 42%, white 46%);
}

.capture-suggestion {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  border: 1px solid rgb(var(--workbench-accent-rgb) / 0.3);
  border-radius: calc(var(--workbench-radius) - 0.35rem);
  background: rgb(var(--workbench-accent-rgb) / 0.1);
  padding: 0.75rem 1rem;
}

.capture-history {
  border-top: 1px solid rgba(228, 228, 231, 0.9);
  padding-top: 0.75rem;
}

.capture-conversion-panel {
  border: 1px solid rgba(212, 212, 216, 0.9);
  border-radius: var(--radius-xl);
  background:
    radial-gradient(circle at top right, rgba(24, 24, 27, 0.06), transparent 36%),
    rgba(255, 255, 255, 0.78);
  padding: 1rem;
}

.dark .capture-field,
.dark .capture-textarea,
.dark .capture-secondary-button,
.dark .capture-danger-button,
.dark .capture-delete-button,
.dark .capture-filter-button,
.dark .capture-conversion-tab {
  border-color: rgba(63, 63, 70, 0.9);
  background: rgba(24, 24, 27, 0.82);
  color: white;
}

.dark .capture-label {
  color: rgb(212, 212, 216);
}

.dark .capture-primary-button,
.dark .capture-filter-button.is-active,
.dark .capture-conversion-tab.is-active {
  background: white;
  color: rgb(24, 24, 27);
}

.dark .capture-danger-button,
.dark .capture-delete-button {
  color: rgb(252, 165, 165);
}

.dark .capture-delete-button {
  border-color: rgba(248, 113, 113, 0.35);
  background: rgba(127, 29, 29, 0.18);
}

.dark .capture-bulk-bar,
.dark .capture-card,
.dark .capture-conversion-panel {
  border-color: rgba(63, 63, 70, 0.9);
  background: rgba(24, 24, 27, 0.72);
}

.dark .capture-card.is-selected {
  border-color: white;
  background: rgba(39, 39, 42, 0.82);
  box-shadow: var(--shadow-3);
}

.dark .capture-check span {
  border-color: rgba(113, 113, 122, 0.9);
  background: rgb(24, 24, 27);
}

.dark .capture-check input:checked + span {
  border-color: white;
  background: radial-gradient(circle, white 42%, rgb(24, 24, 27) 46%);
}

.dark .capture-history {
  border-color: rgba(63, 63, 70, 0.9);
}

@media (max-width: 767px) {
  /* 14px inputs trigger iOS focus zoom */
  .capture-field,
  .capture-textarea {
    font-size: 1rem;
  }

  /* action buttons share the row evenly instead of ragged wrapping */
  .capture-actions > button {
    flex: 1 1 28%;
  }
}

@media (max-width: 640px) {
  .capture-bulk-bar {
    align-items: stretch;
    flex-direction: column;
  }
}
.voice-wave{display:flex;align-items:center;gap:3px;height:56px;padding:6px 12px;margin-bottom:8px;border-radius:var(--radius-md);background:rgba(120,113,100,.10)}
.voice-wave i{width:4px;border-radius:2px;background:#e5484d;opacity:.92;transition:height .07s linear}
.voice-wave span{margin-left:8px;font-size:12px;opacity:.65;white-space:nowrap}
.capture-voice-button{padding:10px;border-radius:var(--radius-md);border:1px dashed rgba(120,113,100,.5);background:transparent;color:inherit;cursor:pointer;margin-bottom:10px}
</style>
