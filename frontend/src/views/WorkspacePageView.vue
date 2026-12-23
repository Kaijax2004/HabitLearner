<template>
  <AppLayout :title="pageTitleLabel" :show-back-button="true" :on-back="goBack">
    <div class="workspace-page-shell">
      <div v-if="loading" class="workspace-page-loading"><ListSkeleton :rows="6" label="正在加载页面" /></div>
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
          <button type="button" :disabled="busy" @click="autoFormatPage">{{ busyAction === 'format' ? '排版中…' : '小安自动排版' }}</button>
          <template v-if="canReviewCards">
            <button type="button" :disabled="busy" @click="openManualCard()">手动建复习卡</button>
            <button type="button" :disabled="busy" @click="makeAiReviewCards()">{{ busyAction === 'cards' ? 'AI 生成中…' : 'AI 生成复习卡' }}</button>
          </template>
          <button v-if="page.source_plan_id" type="button" @click="router.push(`/plan/${page.source_plan_id}`)">打开计划编辑器</button>
          <button type="button" class="record-xiaoan-btn" @click="xiaoanOpen = !xiaoanOpen"><img class="xiaoan-entry-avatar" src="/xiaoan-avatar-128.webp" alt="" /><span>{{ xiaoanOpen ? '收起小安' : '问小安' }}</span></button>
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
          <div
            v-for="(block, index) in blocks"
            :key="block.id"
            class="workspace-page-block"
            :class="{ 'xiaoan-highlight': highlightBlockIds.includes(String(block.id)) }"
            :data-block-id="block.id"
          >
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
    <XiaoanChatPanel
      v-if="page"
      :open="xiaoanOpen"
      :page-ref="xiaoanPageRef"
      source="web-panel"
      @close="xiaoanOpen = false"
      @inserted="onXiaoanInserted"
      @locate="onXiaoanLocate"
      @changed="onXiaoanChanged"
    />
  </AppLayout>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppLayout from '@/components/AppLayout.vue'
import RichTextBlock from '@/views/plan/blocks/RichTextBlock.vue'
import AutoFormatPreview from '@/components/AutoFormatPreview.vue'
import XiaoanChatPanel from '@/components/XiaoanChatPanel.vue'
import ListSkeleton from '@/components/ListSkeleton.vue'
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
// 小安 v2 记录页聊天面板：记住上次开关，首次收起只露「问小安」按钮
const xiaoanOpen = ref(localStorage.getItem('xiaoanPanelOpen') === '1')
const highlightBlockIds = ref([])
let highlightTimer = null
watch(xiaoanOpen, (open) => localStorage.setItem('xiaoanPanelOpen', open ? '1' : '0'))
const xiaoanPageRef = computed(() => (page.value ? {
  pageId: page.value.id,
  planId: page.value.source_plan_id || null,
  pageType: pageTypeOf(),
  title: pageTitle.value || page.value.title || '',
  blockCount: blocks.value.length,
  charCount: blocks.value.reduce((sum, b) => sum + blockToMarkdown(b).length, 0)
} : null))
const flashBlocks = (ids) => {
  highlightBlockIds.value = ids.map(String)
  clearTimeout(highlightTimer)
  highlightTimer = setTimeout(() => { highlightBlockIds.value = [] }, 2600)
  const first = ids[0]
  if (first) {
    requestAnimationFrame(() => {
      document.querySelector(`[data-block-id="${first}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }
}
// 小安插入/撤销后：刷新编辑器并定位高亮新块，让用户亲眼看到落在哪
const onXiaoanInserted = async (cards = []) => {
  const ids = cards.flatMap((c) => c.entity?.blockIds || [])
  await loadPage()
  if (ids.length) flashBlocks(ids)
}
const onXiaoanLocate = (card) => {
  const ids = card?.entity?.blockIds || []
  if (ids.length) flashBlocks(ids)
  else if (card?.entity?.pageId && Number(card.entity.pageId) !== Number(page.value?.id)) {
    router.push(`/records/${card.entity.pageId}`)
  }
}
const onXiaoanChanged = async (data) => {
  const cards = data?.cards || []
  if (cards.some((c) => ['summarize_page', 'split_page_tasks', 'insert_page_blocks', 'fill_plan_outline'].includes(c.action))) {
    await onXiaoanInserted(cards)
  }
}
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
    const updated = await updateEditorBlock(original.id, { type: first.type, content: first.content })
    if (!updated.success) { error('排版替换失败', { description: updated.error || '请稍后重试' }); return }
    const inserted = [{ ...original, type: first.type, content: first.content }]
    for (const item of rest) {
      const created = await createEditorBlock(page.value.id, { type: item.type, content: item.content, position: plan.index + inserted.length + 1 })
      if (created.success && created.data) inserted.push(created.data)
    }
    next.splice(plan.index, 1, ...inserted)
  }
  blocks.value = next
  await reorderEditorBlocks(page.value.id, next.map((b) => b.id))
  saveState.value = '已保存'
  success('已自动排版', {
    duration: 8000,
    actionLabel: '撤销',
    action: async () => {
      const keepIds = new Set(snapshot.map((b) => String(b.id)))
      for (const b of blocks.value) {
        if (!keepIds.has(String(b.id))) await deleteEditorBlock(b.id)
      }
      for (const b of snapshot) await updateEditorBlock(b.id, { type: b.type, content: b.content })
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
.record-toolbar .record-xiaoan-btn {
  margin-left: auto; border: 1px solid var(--accent-strong, #18181b); color: var(--accent-strong, #18181b);
  border-radius: 999px; padding: 0.32rem 0.9rem; font-weight: 700;
}
.record-xiaoan-btn{display:inline-flex;align-items:center;gap:.45rem}
.xiaoan-entry-avatar{width:1.55rem;height:1.55rem;border-radius:50%;object-fit:cover;border:1.5px solid var(--accent-strong,#18181b);background:#050914}
.workspace-page-block.xiaoan-highlight {
  background: color-mix(in srgb, var(--accent-strong, #18181b) 14%, transparent);
  border-radius: var(--radius-md);
  transition: background 0.4s ease;
}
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
