<template>
  <AppLayout :title="pageTitleLabel" :show-back-button="true" :on-back="goBack">
    <div class="workspace-page-shell">
      <div v-if="loading" class="workspace-page-empty">正在加载页面...</div>
      <template v-else-if="page">
        <header class="workspace-page-header">
          <div class="workspace-page-icon">{{ page.icon || typeIcon }}</div>
          <input v-model="pageTitle" class="workspace-page-title" placeholder="无标题" @blur="savePage" @keydown.enter.prevent="savePage" />
          <span class="workspace-page-save">{{ saveState }}</span>
        </header>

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
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppLayout from '@/components/AppLayout.vue'
import RichTextBlock from '@/views/plan/blocks/RichTextBlock.vue'
import { useToast } from '@/composables/useToast'
import { goBack as navigateBack } from '@/composables/useBackNavigation.js'
import {
  createEditorBlock,
  deleteEditorBlock,
  getEditorPage,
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
const saveState = ref('已保存')
const busyAction = ref('')
const selectedText = ref('')

const busy = computed(() => Boolean(busyAction.value))
const typeOptions = [
  { label: '计划', value: 'plan' },
  { label: '笔记', value: 'note' },
  { label: '备忘', value: 'memo' }
]
const typeLabelOf = (type) => typeOptions.find((option) => option.value === type)?.label || '计划'
const typeLabel = computed(() => typeLabelOf(page.value?.page_type))
const typeIcon = computed(() => ({ plan: '计', note: '记', memo: '备' }[page.value?.page_type] || 'P'))
const pageTitleLabel = computed(() => (route.path.startsWith('/records') ? '记录' : '工作台页面'))
const convertOptions = computed(() => typeOptions.filter((option) => option.value !== (page.value?.page_type || 'plan')))
// 复习卡只从笔记/备忘生成，计划页不放入口
const canReviewCards = computed(() => ['note', 'memo'].includes(page.value?.page_type))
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
  } else {
    page.value = null
  }
  loading.value = false
}

const savePage = async () => {
  if (!page.value) return
  saveState.value = '保存中'
  const response = await updateEditorPage(page.value.id, { title: pageTitle.value })
  saveState.value = response.success ? '已保存' : '保存失败'
  if (response.success) page.value = { ...page.value, ...response.data }
}

const updateBlock = async (block, content) => {
  block.content = content
  saveState.value = '保存中'
  const response = await updateEditorBlock(block.id, { content })
  saveState.value = response.success ? '已保存' : '保存失败'
}

const toggleTodo = async (block, done) => {
  block.content = { ...(block.content || {}), done }
  await updateEditorBlock(block.id, { content: block.content })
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
  success(response.data.source === 'rule' ? '摘要已插入页首（规则兜底）' : 'AI 摘要已插入页首')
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
onMounted(loadPage)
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
.workspace-page-save {
  color: var(--workbench-text-muted);
  font-size: 0.72rem;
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
.workspace-page-block { min-height: 2.5rem; }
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
