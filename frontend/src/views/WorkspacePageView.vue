<template>
  <AppLayout :title="pageTitleLabel" :show-back-button="true" :on-back="goBack">
    <div class="workspace-page-shell">
      <div v-if="loading" class="workspace-page-loading"><ListSkeleton :rows="6" label="正在加载页面" /></div>
      <template v-else-if="page">
        <header class="workspace-page-header">
          <div class="workspace-page-icon">{{ page.icon || typeIcon }}</div>
          <input v-model="pageTitle" class="workspace-page-title" placeholder="无标题" @blur="savePage" @keydown.enter.prevent="savePage" />
          <EditorSaveStatus :status="saveStatus" :text="saveState" />
        </header>

        <div v-if="conflict && !conflict.show" class="save-conflict-banner">
          <span>有保存冲突待处理，你这边的修改还没同步。</span>
          <button type="button" @click="conflict.show = true">处理冲突</button>
        </div>

        <div class="record-toolbar">
          <span class="record-type-badge">{{ typeLabel }}</span>
          <button type="button" @click="togglePin">{{ page.pinned ? '取消置顶' : '置顶' }}</button>
          <span class="record-toolbar-sep" />
          <button
            v-for="option in convertOptions"
            :key="option.value"
            type="button"
            :disabled="busy"
            @click="convertTo(option.value)"
          >
            转{{ option.label }}
          </button>
          <span class="record-toolbar-sep" />
          <button type="button" :disabled="busy" @click="runSummarize">{{ busyAction === 'summarize' ? '总结中…' : 'AI 总结' }}</button>
          <button type="button" :disabled="busy" @click="runSplitTasks">{{ busyAction === 'split' ? '拆分中…' : '拆成待办' }}</button>
          <button type="button" :disabled="busy" @click="autoFormatPage">{{ busyAction === 'format' ? '排版中…' : '小安自动排版' }}</button>
          <template v-if="canReviewCards">
            <button type="button" :disabled="busy" @click="openManualCard()">手动建复习卡</button>
            <button type="button" :disabled="busy" @click="makeAiReviewCards()">{{ busyAction === 'cards' ? 'AI 生成中…' : 'AI 生成复习卡' }}</button>
          </template>
          <button v-if="page.source_plan_id" type="button" @click="router.push(`/plan/${page.source_plan_id}`)">打开计划编辑器</button>
        </div>

        <section v-if="children.length" class="record-children">
          <p class="record-children-title">子页面</p>
          <button
            v-for="child in children"
            :key="child.id"
            type="button"
            class="record-child"
            @click="openChild(child)"
          >
            <span>{{ typeLabelOf(child.page_type) }}</span>{{ child.title || '无标题' }}
          </button>
        </section>

        <main class="workspace-page-document" @mouseup="captureSelection" @keyup="captureSelection">
          <div v-for="(block, index) in blocks" :key="block.id" class="workspace-page-block">
            <button
              v-if="!NON_FORMATABLE_TYPES.includes(block.type)"
              type="button"
              class="record-format-btn"
              :disabled="busy"
              title="小安自动排版这一块（润色 + 按页型合理拆块）"
              @click="autoFormatBlock(index)"
            >自动排版</button>
            <RichTextBlock
              v-if="block.type === 'text' || block.type === 'heading'"
              :model-value="block.content"
              :block-id="block.id"
              @update:model-value="updateBlock(block, $event)"
              @create-new-block="createBlock(index + 1)"
              @delete-block="deleteBlock(block)"
            />
            <label v-else-if="block.type === 'todo'" class="record-todo">
              <input type="checkbox" :checked="Boolean(block.content?.done)" @change="toggleTodo(block, $event.target.checked)" />
              <span :class="{ 'is-done': block.content?.done }">{{ block.content?.text || '' }}</span>
            </label>
            <blockquote v-else-if="block.type === 'quote'" class="record-quote">{{ block.content?.text || '' }}</blockquote>
            <div v-else-if="block.type === 'callout'" class="record-callout">{{ block.content?.text || '' }}</div>
            <component :is="block.content?.listType === 'ordered' ? 'ol' : 'ul'" v-else-if="block.type === 'list'" class="record-list">
              <li v-for="(item, i) in block.content?.items || []" :key="i">{{ typeof item === 'string' ? item : item?.text || '' }}</li>
            </component>
            <hr v-else-if="block.type === 'divider'" class="record-divider" />
            <pre v-else-if="block.type === 'code'" class="record-code">{{ block.content?.code || block.content?.text || '' }}</pre>
            <a v-else-if="block.type === 'bookmark' && block.content?.url" class="record-bookmark" :href="block.content.url" target="_blank" rel="noopener noreferrer">
              {{ block.content?.title || block.content.url }}<span>{{ block.content.url }}</span>
            </a>
            <div v-else class="workspace-page-unsupported">
              {{ block.type }} 块{{ block.content?.text ? `：${block.content.text}` : '' }}
            </div>
          </div>
          <button type="button" class="workspace-page-add-block" @click="createBlock(blocks.length)">+ 添加一行</button>
        </main>

        <form v-if="showManualCard" class="manual-card-form" @submit.prevent="submitManualCard">
          <p>手动建复习卡（来源：本{{ typeLabel }}，明天首次到期）</p>
          <input v-model="manualCard.title" placeholder="标题（可空）" />
          <textarea v-model="manualCard.question" rows="2" placeholder="问题：如「请复述：核心要点」" required />
          <textarea v-model="manualCard.answer" rows="3" placeholder="答案：原文或要点" required />
          <div class="manual-card-actions">
            <button type="submit" :disabled="busy">建卡</button>
            <button type="button" @click="showManualCard = false">取消</button>
          </div>
        </form>

        <AutoFormatPreview
          :show="formatPreview.show"
          :loading="formatPreview.loading"
          :applying="formatPreview.applying"
          :title="formatPreview.title"
          :source-label="formatPreview.sourceLabel"
          :page-label="typeLabel"
          :before-count="formatPreview.beforeCount"
          :blocks="formatPreview.blocks"
          @accept="acceptAutoFormat"
          @reject="formatPreview.show = false"
        />

        <SaveConflictDialog
          :show="Boolean(conflict?.show)"
          :busy="Boolean(conflict?.busy)"
          :server-title="conflict?.kind === 'page' ? (conflict.server?.title || '') : ''"
          :server-text="conflict?.kind === 'block' ? blockTextOf(conflict.server) : ''"
          :server-updated-at="conflict?.server?.updatedAt || ''"
          :mine-title="conflict?.kind === 'page' ? (conflict.mineTitle || '') : ''"
          :mine-text="conflict?.kind === 'block' ? blockTextOf({ content: conflict.mineContent }) : ''"
          @keep-mine="resolveConflict('keep-mine')"
          @use-server="resolveConflict('use-server')"
          @merge="resolveConflict('merge')"
          @close="conflict.show = false"
        />

        <div v-if="selectedText" class="selection-bar">
          <span class="selection-preview">{{ selectedText.slice(0, 40) }}…</span>
          <button v-if="canReviewCards" type="button" :disabled="busy" @click="openManualCard(selectedText)">手动建复习卡</button>
          <button v-if="canReviewCards" type="button" :disabled="busy" @click="makeAiReviewCards(selectedText)">AI 生成复习卡</button>
          <button type="button" :disabled="busy" @click="selectionToTask">转任务</button>
          <button type="button" @click="selectedText = ''">关闭</button>
        </div>
      </template>
      <div v-else class="workspace-page-empty">页面不存在或已归档。</div>
    </div>
  </AppLayout>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppLayout from '@/components/AppLayout.vue'
import RichTextBlock from '@/views/plan/blocks/RichTextBlock.vue'
import AutoFormatPreview from '@/components/AutoFormatPreview.vue'
import ListSkeleton from '@/components/ListSkeleton.vue'
import EditorSaveStatus from '@/components/editor/EditorSaveStatus.vue'
import SaveConflictDialog from '@/components/SaveConflictDialog.vue'
import {
  blockTextOf,
  conflictServerOf,
  isOfflineFailure,
  mergeBlockContent,
  saveStatusText
} from '@/utils/saveConflict.js'
import {
  clearStashedConflict,
  flushOfflineQueue,
  queueOffline,
  readStashedConflicts
} from '@/composables/useOfflineQueue.js'
import { PAGE_TYPE_OPTIONS, canReviewCardsFor, pageTypeIcon, pageTypeLabel } from '@/utils/pageTypes.js'
import {
  NON_FORMATABLE_TYPES,
  PAGE_TYPE_LABEL,
  autoBlockText,
  autoFormatBlocks,
  blockToMarkdown,
  cleanAutoBlocks,
  isAutoFormatTarget,
  runAutoFormat
} from '@/utils/autoFormat.js'
import { useToast } from '@/composables/useToast'
import { goBack as navigateBack } from '@/composables/useBackNavigation.js'
import {
  createEditorBlock,
  deleteEditorBlock,
  getEditorPage,
  reorderEditorBlocks,
  updateEditorBlock,
  updateEditorPage
} from '@/api/editor'
import {
  convertRecord,
  createRecordReviewCards,
  getRecord,
  splitRecordTasks,
  summarizeRecord,
  updateRecord
} from '@/api/workspace.js'

const route = useRoute()
const router = useRouter()
const { success, error } = useToast()
const page = ref(null)
const blocks = ref([])
const children = ref([])
const pageTitle = ref('')
const loading = ref(true)
// 保存状态机（双端同文案）：saved 已保存 HH:mm / saving 保存中… /
// offline 离线，联网自动同步 / conflict 有冲突，待选择 / error 保存失败
const saveStatus = ref('saved')
const lastSavedAt = ref(null)
const saveState = computed(() => saveStatusText(saveStatus.value, lastSavedAt.value))
const conflict = ref(null) // {show,busy,kind:'block'|'page',blockId,mineContent,mineTitle,server}
const markSaved = () => {
  lastSavedAt.value = new Date()
  if (!conflict.value) saveStatus.value = 'saved'
}
const busyAction = ref('')
const selectedText = ref('')

const busy = computed(() => Boolean(busyAction.value))
const typeOptions = PAGE_TYPE_OPTIONS
const typeLabelOf = (type) => pageTypeLabel(type)
const typeLabel = computed(() => typeLabelOf(page.value?.page_type))
const typeIcon = computed(() => pageTypeIcon(page.value?.page_type))
const pageTitleLabel = computed(() => (route.path.startsWith('/records') ? '记录' : '工作台页面'))
const convertOptions = computed(() => typeOptions.filter((option) => option.value !== (page.value?.page_type || 'plan')))
// 复习卡只从笔记/备忘生成，计划页不放入口
const canReviewCards = computed(() => canReviewCardsFor(page.value?.page_type))
const showManualCard = ref(false)
const manualCard = ref({ title: '', question: '', answer: '' })

const loadPage = async () => {
  loading.value = true
  const [editorResponse, recordResponse] = await Promise.all([
    getEditorPage(route.params.id),
    getRecord(route.params.id).catch(() => null)
  ])
  if (editorResponse.success) {
    page.value = {
      ...(editorResponse.data?.page || {}),
      ...(recordResponse?.success ? recordResponse.data.page : {})
    }
    blocks.value = editorResponse.data?.blocks || []
    children.value = recordResponse?.success ? (recordResponse.data.children || []) : []
    pageTitle.value = page.value?.title || ''
    lastSavedAt.value = page.value?.updatedAt || page.value?.updated_at || null
    saveStatus.value = conflict.value ? 'conflict' : 'saved'
    openStashedConflict()
  } else {
    page.value = null
  }
  loading.value = false
}

// 离线补发撞 409 留档的冲突：打开本页时弹三选，离线版不丢
const openStashedConflict = () => {
  if (conflict.value || !page.value) return
  const stashed = readStashedConflicts().find((item) => (
    item.dedupeKey === `editor-page-${page.value.id}`
    || blocks.value.some((block) => item.dedupeKey === `editor-block-${block.id}`)
  ))
  if (!stashed) return
  if (stashed.dedupeKey.startsWith('editor-page-')) {
    conflict.value = {
      show: true, busy: false, kind: 'page',
      mineTitle: stashed.body?.title || '', server: stashed.server
    }
  } else {
    conflict.value = {
      show: true, busy: false, kind: 'block',
      blockId: Number(stashed.dedupeKey.replace('editor-block-', '')),
      mineContent: stashed.body?.content || {}, server: stashed.server
    }
  }
  saveStatus.value = 'conflict'
}

const openConflict = (next) => {
  conflict.value = { show: true, busy: false, ...next }
  saveStatus.value = 'conflict'
}

let titleSaveInFlight = false
const savePage = async (overrides = {}) => {
  if (!page.value || titleSaveInFlight) return
  const title = overrides.title ?? pageTitle.value
  if (!overrides.force && title === page.value.title) return
  const baseUpdatedAt = overrides.baseUpdatedAt ?? page.value.updatedAt ?? page.value.updated_at
  const body = { title, ...(baseUpdatedAt ? { baseUpdatedAt } : {}) }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    queueOffline({ method: 'PUT', path: `/editor/pages/${page.value.id}`, body, dedupeKey: `editor-page-${page.value.id}` })
    saveStatus.value = 'offline'
    return { queued: true }
  }
  titleSaveInFlight = true
  saveStatus.value = 'saving'
  const response = await updateEditorPage(page.value.id, body)
  titleSaveInFlight = false
  const server = conflictServerOf(response)
  if (server) {
    openConflict({ kind: 'page', mineTitle: title, server })
    return response
  }
  if (isOfflineFailure(response)) {
    queueOffline({ method: 'PUT', path: `/editor/pages/${page.value.id}`, body, dedupeKey: `editor-page-${page.value.id}` })
    saveStatus.value = 'offline'
    return { ...response, queued: true }
  }
  if (response.success) {
    page.value = { ...page.value, ...response.data }
    markSaved()
  } else {
    saveStatus.value = 'error'
  }
  return response
}

// 块保存：带 expectedVersion 基线；同块防抖+串行，避免自己连打自冲突
const blockSaveStates = new Map()
const saveBlockNow = async (block, content, expectedVersion) => {
  const body = {
    content,
    ...(Number.isFinite(Number(expectedVersion)) ? { expectedVersion: Number(expectedVersion) } : {})
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    queueOffline({ method: 'PUT', path: `/editor/blocks/${block.id}`, body, dedupeKey: `editor-block-${block.id}` })
    saveStatus.value = 'offline'
    return { queued: true }
  }
  saveStatus.value = 'saving'
  const response = await updateEditorBlock(block.id, body)
  const server = conflictServerOf(response)
  if (server) {
    openConflict({ kind: 'block', blockId: block.id, mineContent: content, server })
    return response
  }
  if (isOfflineFailure(response)) {
    queueOffline({ method: 'PUT', path: `/editor/blocks/${block.id}`, body, dedupeKey: `editor-block-${block.id}` })
    saveStatus.value = 'offline'
    return response
  }
  if (response.success && response.data) {
    block.version = response.data.version
    block.updatedAt = response.data.updatedAt
    markSaved()
  } else {
    saveStatus.value = 'error'
  }
  return response
}

const queueBlockSave = (block, delay = 600) => {
  let state = blockSaveStates.get(block.id)
  if (!state) { state = { timer: null, inFlight: false, dirty: false }; blockSaveStates.set(block.id, state) }
  state.dirty = true
  if (saveStatus.value === 'saved') saveStatus.value = 'unsaved'
  if (state.timer) window.clearTimeout(state.timer)
  state.timer = window.setTimeout(async () => {
    state.timer = null
    if (state.inFlight) return
    // 冲突未处理时暂停该块保存，我的最新版留在本地不覆盖对方
    if (conflict.value?.kind === 'block' && String(conflict.value.blockId) === String(block.id)) return
    state.inFlight = true
    state.dirty = false
    await saveBlockNow(block, block.content, block.version)
    state.inFlight = false
    if (state.dirty) queueBlockSave(block, 0)
  }, delay)
}

const updateBlock = (block, content) => {
  block.content = content
  // 冲突处理中继续编辑：更新「我的版」，选完再同步
  if (conflict.value?.kind === 'block' && String(conflict.value.blockId) === String(block.id)) {
    conflict.value.mineContent = content
    return
  }
  queueBlockSave(block)
}

const toggleTodo = (block, done) => {
  block.content = { ...(block.content || {}), done }
  queueBlockSave(block, 0)
}

// 冲突三选：keep-mine 带对方基线重发 / use-server 采用对方 / merge 按块合并
const resolveConflict = async (choice) => {
  const current = conflict.value
  if (!current || current.busy) return
  current.busy = true
  try {
    if (current.kind === 'page') {
      if (choice === 'use-server') {
        page.value = { ...page.value, ...current.server }
        pageTitle.value = current.server?.title || ''
      } else {
        // 标题只有一处，合并即保留我的标题（对方其余字段已在 server 里，不回写覆盖）
        const response = await savePage({ title: current.mineTitle, baseUpdatedAt: current.server?.updatedAt, force: true })
        if (!response?.success && !response?.queued) return // 又冲突/失败：保留弹窗
      }
      clearStashedConflict(`editor-page-${page.value.id}`)
    } else {
      const block = blocks.value.find((item) => String(item.id) === String(current.blockId))
      if (choice === 'use-server') {
        if (block && current.server) {
          block.type = current.server.type || block.type
          block.content = current.server.content || {}
          block.version = current.server.version
          block.updatedAt = current.server.updatedAt
        }
      } else {
        const content = choice === 'merge'
          ? mergeBlockContent(current.mineContent, current.server?.content)
          : current.mineContent
        if (block) block.content = content
        const response = await saveBlockNow(block || { id: current.blockId }, content, current.server?.version)
        if (!response?.success && !response?.queued) return // 又冲突/失败：保留弹窗状态
      }
      clearStashedConflict(`editor-block-${current.blockId}`)
    }
    conflict.value = null
    if (saveStatus.value !== 'offline') markSaved()
  } finally {
    if (conflict.value) conflict.value.busy = false
  }
}

const handleOnline = async () => {
  await flushOfflineQueue()
  window.setTimeout(() => {
    openStashedConflict()
    if (!conflict.value && saveStatus.value === 'offline') markSaved()
  }, 600)
}
const handleOffline = () => {
  if (saveStatus.value !== 'conflict') saveStatus.value = 'offline'
}

const createBlock = async (position) => {
  if (!page.value) return
  const response = await createEditorBlock(page.value.id, { type: 'text', content: { text: '' }, position: position + 1 })
  if (response.success && response.data) blocks.value.splice(position, 0, response.data)
}

const deleteBlock = async (block) => {
  const response = await deleteEditorBlock(block.id)
  if (response.success) blocks.value = blocks.value.filter((item) => item.id !== block.id)
}

const togglePin = async () => {
  const response = await updateRecord(page.value.id, { pinned: !page.value.pinned })
  if (response.success) page.value = { ...page.value, pinned: response.data.pinned }
}

const convertTo = async (targetType) => {
  busyAction.value = 'convert'
  const response = await convertRecord(page.value.id, { page_type: targetType })
  busyAction.value = ''
  if (!response.success) {
    error('转换失败', { description: response.error || '请稍后重试' })
    return
  }
  success(`已转为${typeLabelOf(targetType)}`)
  if (targetType === 'plan' && response.data.plan_id) {
    router.push(`/plan/${response.data.plan_id}`)
    return
  }
  await loadPage()
}

const runSummarize = async () => {
  busyAction.value = 'summarize'
  const response = await summarizeRecord(page.value.id)
  busyAction.value = ''
  if (!response.success) {
    error('总结失败', { description: response.error || '请稍后重试' })
    return
  }
  success(response.data.source === 'rule' ? '摘要已插入页首（习知-规则）' : '摘要已插入页首')
  await loadPage()
}

const runSplitTasks = async () => {
  busyAction.value = 'split'
  const response = await splitRecordTasks(page.value.id)
  busyAction.value = ''
  if (!response.success) {
    error('拆任务失败', { description: response.error || '请稍后重试' })
    return
  }
  success(`已拆出 ${response.data.tasks.length} 条待办`)
  await loadPage()
}

const openManualCard = (text) => {
  manualCard.value = {
    title: pageTitle.value || '',
    question: '',
    answer: text || ''
  }
  showManualCard.value = true
  selectedText.value = ''
}

const submitManualCard = async () => {
  busyAction.value = 'cards'
  const response = await createRecordReviewCards(page.value.id, {
    cards: [{ ...manualCard.value }],
    generation_source: 'manual'
  })
  busyAction.value = ''
  if (!response.success) {
    error('建卡失败', { description: response.error || '请稍后重试' })
    return
  }
  showManualCard.value = false
  success('复习卡已建，明天到期，可回看原文')
}

const makeAiReviewCards = async (text) => {
  busyAction.value = 'cards'
  const response = await createRecordReviewCards(page.value.id, { ai: true, ...(text ? { text } : {}) })
  busyAction.value = ''
  if (!response.success) {
    error('AI 生成失败', {
      description: response.code === 'AI_NOT_CONFIGURED'
        ? '还没配置 AI：去 AI 设置里配模型，或改手动建复习卡'
        : (response.error || '请稍后重试')
    })
    return
  }
  selectedText.value = ''
  success(`AI 已生成 ${response.data.count} 张复习卡，可在复习页编辑`)
}


// ---- 小安自动排版（与手机端同口径）：单块真 AI/规则兜底，整页规则拆大块，确认卡接受才替换，可撤销 ----
const formatPreview = ref({ show: false, loading: false, applying: false, title: '', sourceLabel: '', beforeCount: 1, blocks: [] })
let formatApply = null
const pageTypeOf = () => (['plan', 'note', 'memo'].includes(page.value?.page_type) ? page.value.page_type : 'note')

const showFormatPreview = ({ title, sourceLabel, beforeCount, blocks, apply }) => {
  formatApply = apply
  formatPreview.value = { show: true, loading: false, applying: false, title, sourceLabel, beforeCount, blocks }
}

const acceptAutoFormat = async () => {
  if (!formatApply || formatPreview.value.applying) return
  formatPreview.value.applying = true
  try {
    await formatApply()
    formatPreview.value.show = false
  } finally {
    formatPreview.value.applying = false
    formatApply = null
  }
}

// 把 plans（[{index, blocks}]）落库：原块改成第一块，其余新建插入，随后整页重排；撤销靠快照还原
const applyFormatPlans = async (plans) => {
  const snapshot = JSON.parse(JSON.stringify(blocks.value))
  const next = [...blocks.value]
  for (const plan of [...plans].sort((a, b) => b.index - a.index)) {
    const original = blocks.value[plan.index]
    const [first, ...rest] = plan.blocks
    const updated = await updateEditorBlock(original.id, { type: first.type, content: first.content, expectedVersion: original.version })
    if (!updated.success) { error('排版替换失败', { description: updated.error || '请稍后重试' }); return }
    const inserted = [{ ...original, type: first.type, content: first.content, version: updated.data?.version ?? original.version, updatedAt: updated.data?.updatedAt }]
    for (const item of rest) {
      const created = await createEditorBlock(page.value.id, { type: item.type, content: item.content, position: plan.index + inserted.length + 1 })
      if (created.success && created.data) inserted.push(created.data)
    }
    next.splice(plan.index, 1, ...inserted)
  }
  blocks.value = next
  await reorderEditorBlocks(page.value.id, next.map((b) => b.id))
  markSaved()
  success('已自动排版', {
    duration: 8000,
    actionLabel: '撤销',
    action: async () => {
      const keepIds = new Set(snapshot.map((b) => String(b.id)))
      for (const b of blocks.value) {
        if (!keepIds.has(String(b.id))) await deleteEditorBlock(b.id)
      }
      for (const b of snapshot) {
        const restored = await updateEditorBlock(b.id, { type: b.type, content: b.content })
        if (restored.success && restored.data) { b.version = restored.data.version; b.updatedAt = restored.data.updatedAt }
      }
      blocks.value = snapshot
      await reorderEditorBlocks(page.value.id, snapshot.map((b) => b.id))
      success('已撤销排版，原文回来')
    }
  })
}

const autoFormatBlock = async (index) => {
  const block = blocks.value[index]
  if (!block || busy.value) return
  if (NON_FORMATABLE_TYPES.includes(block.type)) {
    error('这一块是链接/图片/代码，不用排版', { description: '点正文块再排' })
    return
  }
  const raw = blockToMarkdown(block).trim()
  if (!raw) { error('这一块还是空的', { description: '先写点内容再排版' }); return }
  busyAction.value = 'format'
  formatPreview.value = { show: true, loading: true, applying: false, title: '', sourceLabel: PAGE_TYPE_LABEL[pageTypeOf()], beforeCount: 1, blocks: [] }
  try {
    const { blocks: clean, sourceLabel } = await runAutoFormat(raw, pageTypeOf())
    if (!clean.length) { formatPreview.value.show = false; error('没拆出结构，原文没动'); return }
    if (clean.length === 1 && clean[0].type === block.type && autoBlockText(clean[0]) === autoBlockText(block)) {
      formatPreview.value.show = false
      success('这一块已经很整齐了，不用排')
      return
    }
    showFormatPreview({
      title: '排成这样可以吗？', sourceLabel, beforeCount: 1, blocks: clean,
      apply: () => applyFormatPlans([{ index, blocks: clean }])
    })
  } finally {
    busyAction.value = ''
  }
}

const autoFormatPage = () => {
  if (busy.value) return
  const targets = blocks.value.map((b, i) => ({ b, i })).filter(({ b }) => isAutoFormatTarget(b))
  if (!targets.length) {
    // 没有大块时退到唯一有内容的正文块（润色），再没有就提示
    const only = blocks.value.map((b, i) => ({ b, i })).filter(({ b }) => !NON_FORMATABLE_TYPES.includes(b.type) && autoBlockText(b))
    if (only.length === 1) return autoFormatBlock(only[0].i)
    error('整页没有需要拆的大块', { description: '某一块想排，点它右上角的自动排版' })
    return
  }
  if (targets.length === 1) return autoFormatBlock(targets[0].i)
  const plans = targets
    .map(({ b, i }) => ({ index: i, blocks: cleanAutoBlocks(autoFormatBlocks(blockToMarkdown(b), pageTypeOf())) }))
    .filter((x) => x.blocks.length > 1)
  if (!plans.length) { success('整页已经很整齐了，不用排'); return }
  showFormatPreview({
    title: `整页 ${plans.length} 个大块拆开`, sourceLabel: '习知-规则',
    beforeCount: plans.length, blocks: plans.flatMap((x) => x.blocks),
    apply: () => applyFormatPlans(plans)
  })
}

const captureSelection = () => {
  const text = window.getSelection?.()?.toString().trim() || ''
  if (text.length >= 4) selectedText.value = text
}

const selectionToTask = async () => {
  busyAction.value = 'split'
  const response = await splitRecordTasks(page.value.id, { text: selectedText.value })
  busyAction.value = ''
  if (!response.success) {
    error('转任务失败', { description: response.error || '请稍后重试' })
    return
  }
  selectedText.value = ''
  success(`已转 ${response.data.tasks.length} 条待办`)
  await loadPage()
}

const openChild = (child) => {
  if (child.page_type === 'plan' && child.source_plan_id) {
    router.push(`/plan/${child.source_plan_id}`)
    return
  }
  router.push(`/records/${child.id}`)
}

// 有站内上一页回真实来处（保留筛选 query）；直达时 replace 到对应类型记录列表，不再 push 打转
const goBack = () => navigateBack(router, route, page.value?.page_type ? `/records?type=${page.value.page_type}` : '/records')

watch(() => route.params.id, loadPage)
onMounted(() => {
  loadPage()
  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)
})
onBeforeUnmount(() => {
  window.removeEventListener('online', handleOnline)
  window.removeEventListener('offline', handleOffline)
  blockSaveStates.forEach((state) => { if (state.timer) window.clearTimeout(state.timer) })
})
</script>

<style scoped>
.workspace-page-shell {
  width: min(100%, 72rem);
  margin: 0 auto;
  padding: 2rem clamp(1rem, 4vw, 4rem) 6rem;
}
.workspace-page-header {
  display: flex;
  align-items: center;
  gap: 0.8rem;
  border-bottom: 1px solid var(--workbench-border);
  padding-bottom: 1.2rem;
}
.workspace-page-icon {
  display: grid;
  width: 2.4rem;
  height: 2.4rem;
  place-items: center;
  border: 1px solid var(--workbench-border);
  border-radius: var(--radius-md);
  color: var(--workbench-text-muted);
}
.workspace-page-title {
  min-width: 0;
  flex: 1;
  border: 0;
  background: transparent;
  color: var(--workbench-text);
  font-size: clamp(1.8rem, 4vw, 3rem);
  font-weight: 750;
  letter-spacing: -0.06em;
  outline: none;
}
.save-conflict-banner {
  display: flex;
  align-items: center;
  gap: 0.8rem;
  margin-top: 0.9rem;
  border: 1px solid #f59e0b;
  border-radius: var(--radius-md);
  padding: 0.6rem 0.9rem;
  font-size: 0.86rem;
  color: var(--workbench-text);
}
.save-conflict-banner button {
  border: 0;
  background: transparent;
  font-weight: 700;
  color: inherit;
  cursor: pointer;
  padding: 0;
}
.record-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem;
  padding: 0.9rem 0;
  border-bottom: 1px solid var(--workbench-border);
}
.record-type-badge {
  border: 1px solid var(--workbench-border);
  border-radius: 999px;
  background: var(--workbench-surface-muted);
  padding: 0.25rem 0.7rem;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--workbench-text);
}
.record-toolbar button {
  background: transparent;
  border: 0;
  padding: 0;
  font-size: 0.82rem;
  color: var(--workbench-text-muted);
  cursor: pointer;
}
.record-toolbar button:hover { color: var(--workbench-text); }
.record-toolbar button:disabled { opacity: 0.5; cursor: default; }
.record-toolbar-sep {
  width: 1px;
  height: 1rem;
  background: var(--workbench-border);
}
.record-children {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
  padding: 0.9rem 0 0;
}
.record-children-title {
  font-size: 0.78rem;
  color: var(--workbench-text-muted);
  width: 100%;
}
.record-child {
  border: 1px solid var(--workbench-border);
  border-radius: 999px;
  background: var(--workbench-surface-muted);
  color: var(--workbench-text);
  padding: 0.35rem 0.8rem;
  font-size: 0.82rem;
  cursor: pointer;
}
.record-child span { color: var(--workbench-text-muted); margin-right: 0.4rem; font-size: 0.72rem; }
.workspace-page-document {
  width: min(100%, 52rem);
  margin: 1.5rem auto 0;
}
.workspace-page-block { min-height: 2.5rem; position: relative; }
.workspace-page-loading { width: min(100%, 52rem); margin: 2rem auto 0; }
.record-format-btn {
  position: absolute; top: 0.2rem; right: 0; z-index: 2;
  border: 1px solid var(--workbench-border); border-radius: 999px;
  background: var(--workbench-surface-muted); color: var(--workbench-text-muted);
  font-size: 0.72rem; padding: 0.15rem 0.6rem; cursor: pointer;
  opacity: 0; transition: opacity 0.15s ease;
}
.workspace-page-block:hover .record-format-btn, .record-format-btn:focus-visible { opacity: 1; }
.record-format-btn:hover { color: var(--workbench-text); }
.record-format-btn:disabled { cursor: default; }
@media (pointer: coarse) { .record-format-btn { opacity: 0.85; } }
.record-callout {
  border: 1px solid var(--workbench-border); border-radius: var(--radius-md);
  background: var(--workbench-surface-muted); padding: 0.7rem 1rem; margin: 0.5rem 0;
  color: var(--workbench-text); line-height: 1.6;
}
.record-list { margin: 0.5rem 0; padding-left: 1.4rem; color: var(--workbench-text); line-height: 1.7; }
.record-divider { border: none; border-top: 1px solid var(--workbench-border); margin: 1rem 0; }
.record-code {
  white-space: pre-wrap; font-size: 0.85rem; margin: 0.5rem 0;
  background: var(--workbench-surface-muted); border-radius: var(--radius-md); padding: 0.8rem 1rem;
  color: var(--workbench-text);
}
.record-bookmark {
  display: block; border: 1px solid var(--workbench-border); border-radius: var(--radius-md);
  padding: 0.7rem 1rem; margin: 0.5rem 0; color: var(--workbench-text); text-decoration: none;
}
.record-bookmark span { display: block; color: var(--workbench-text-muted); font-size: 0.78rem; margin-top: 0.15rem; }
.record-todo {
  display: flex;
  gap: 0.6rem;
  align-items: flex-start;
  padding: 0.45rem 0;
  color: var(--workbench-text);
  cursor: pointer;
}
.record-todo .is-done { text-decoration: line-through; color: var(--workbench-text-muted); }
.record-quote {
  border-left: 3px solid var(--workbench-border);
  margin: 0.5rem 0;
  padding: 0.4rem 0 0.4rem 1rem;
  color: var(--workbench-text-muted);
  line-height: 1.6;
}
.workspace-page-unsupported {
  border: 1px dashed var(--workbench-border);
  color: var(--workbench-text-muted);
  padding: 0.8rem;
  font-size: 0.8rem;
}
.workspace-page-add-block {
  width: 100%;
  border: 1px dashed var(--workbench-border);
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--workbench-text-muted);
  padding: 0.8rem;
  text-align: left;
  cursor: pointer;
}
.workspace-page-empty {
  padding: 5rem 1rem;
  color: var(--workbench-text-muted);
  text-align: center;
}
.manual-card-form {
  width: min(100%, 52rem);
  margin: 1rem auto 0;
  border: 1px solid var(--workbench-border);
  border-radius: var(--radius-lg);
  background: var(--workbench-surface-muted);
  padding: 1rem;
  display: grid;
  gap: 0.6rem;
  color: var(--workbench-text-muted);
  font-size: 0.85rem;
}
.manual-card-form input, .manual-card-form textarea {
  border: 1px solid var(--workbench-border);
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--workbench-text);
  padding: 0.6rem 0.8rem;
  font-size: 0.9rem;
  outline: none;
  box-sizing: border-box;
}
.manual-card-actions { display: flex; gap: 0.75rem; }
.manual-card-actions button {
  border: 1px solid var(--workbench-border);
  border-radius: 999px;
  background: transparent;
  color: var(--workbench-text);
  padding: 0.45rem 1.1rem;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
}
.selection-bar {
  position: fixed;
  left: 50%;
  bottom: 1.5rem;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 0.9rem;
  border: 1px solid var(--workbench-border);
  border-radius: 999px;
  background: var(--workbench-surface-muted);
  padding: 0.6rem 1.1rem;
  box-shadow: var(--shadow-3);
  z-index: 60;
  max-width: calc(100vw - 2rem);
}
.selection-preview {
  color: var(--workbench-text-muted);
  font-size: 0.8rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 14rem;
}
.selection-bar button {
  background: transparent;
  border: 0;
  padding: 0;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--workbench-text);
  cursor: pointer;
  white-space: nowrap;
}
</style>
