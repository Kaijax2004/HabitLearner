<template>
  <AppLayout title="记录">
    <div class="records-shell">
      <header class="records-header">
        <div>
          <p class="records-eyebrow">Records</p>
          <p class="records-subtitle">想做的进计划，想留的进笔记，随手想到的进备忘。还没想清的，先放收集箱。</p>
        </div>
        <div class="records-create">
          <button
            v-for="option in typeOptions"
            :key="option.value"
            type="button"
            class="records-create-button"
            :disabled="creating"
            @click="createRecordOf(option.value)"
          >
            + {{ option.label }}
          </button>
        </div>
      </header>

      <div class="records-tabs" role="tablist">
        <button
          v-for="option in typeOptions"
          :key="option.value"
          type="button"
          role="tab"
          :aria-selected="activeType === option.value"
          class="records-tab"
          :class="{ 'is-active': activeType === option.value }"
          @click="switchType(option.value)"
        >
          {{ option.label }}
          <span class="records-tab-count">{{ counts[option.value] ?? 0 }}</span>
        </button>
        <router-link v-if="activeType === 'plan'" to="/plan" class="records-board-link">计划看板 / 日历 →</router-link>
      </div>

      <div class="records-search">
        <input
          v-model="keyword"
          type="search"
          placeholder="搜索标题或正文…"
          @input="onSearchInput"
        />
      </div>

      <div v-if="loading" class="records-skeleton"><ListSkeleton :rows="6" label="正在加载记录" /></div>
      <div v-else-if="errorMessage" class="records-empty records-error">{{ errorMessage }}</div>
      <div v-else-if="!records.length" class="records-empty">
        <p>{{ emptyText }}</p>
        <button type="button" class="records-create-button" @click="createRecordOf(activeType)">
          新建{{ activeLabel }}
        </button>
      </div>

      <!-- 备忘：卡片流，置顶优先，一键转笔记/计划/删除 -->
      <div v-else-if="activeType === 'memo'" class="memo-grid">
        <article v-for="record in records" :key="record.id" class="memo-card" :class="{ 'is-pinned': record.pinned }">
          <button type="button" class="memo-card-main" @click="openRecord(record)">
            <span class="memo-card-title">{{ record.title || '无标题' }}</span>
            <span v-if="record.summary" class="memo-card-summary">{{ record.summary }}</span>
            <span class="memo-card-time">{{ formatTime(record.updated_at || record.updatedAt) }}</span>
          </button>
          <div class="memo-card-actions">
            <button type="button" @click="togglePin(record)">{{ record.pinned ? '取消置顶' : '置顶' }}</button>
            <button type="button" @click="openHistory(record)">历史{{ record.history_count ? ` ${record.history_count}` : '' }}</button>
            <button type="button" @click="convertRecordTo(record, 'note')">转笔记</button>
            <button type="button" @click="convertRecordTo(record, 'plan')">转计划</button>
            <button type="button" class="is-danger" @click="removeRecord(record)">删除</button>
          </div>
        </article>
      </div>

      <!-- 计划 / 笔记：列表 -->
      <div v-else class="records-list">
        <article v-for="record in records" :key="record.id" class="record-row">
          <button type="button" class="record-row-main" @click="openRecord(record)">
            <span class="record-row-title">
              <span v-if="record.pinned" class="record-pin" title="已置顶">📌</span>{{ record.title || '无标题' }}
            </span>
            <span v-if="record.summary" class="record-row-summary">{{ record.summary }}</span>
            <span class="record-row-time">{{ formatTime(record.updated_at || record.updatedAt) }}</span>
          </button>
          <div class="record-row-actions">
            <button type="button" @click="togglePin(record)">{{ record.pinned ? '取消置顶' : '置顶' }}</button>
            <button type="button" @click="openHistory(record)">历史{{ record.history_count ? ` ${record.history_count}` : '' }}</button>
            <button v-if="activeType === 'note'" type="button" @click="convertRecordTo(record, 'plan')">转计划</button>
            <button v-if="activeType === 'note'" type="button" @click="convertRecordTo(record, 'memo')">转备忘</button>
            <button v-if="activeType === 'plan'" type="button" @click="convertRecordTo(record, 'note')">沉淀为笔记</button>
            <button type="button" class="is-danger" @click="removeRecord(record)">删除</button>
          </div>
        </article>
      </div>
    </div>

    <div v-if="historyRecord" class="history-mask" @click.self="historyRecord = null">
      <section class="history-panel" role="dialog" aria-label="版本历史">
        <header>
          <h3>版本历史 · {{ historyRecord.title || '无标题' }}</h3>
          <button type="button" @click="historyRecord = null">关闭</button>
        </header>
        <ListSkeleton v-if="historyLoading" :rows="3" label="正在加载版本历史" />
        <p v-else-if="!historyVersions.length" class="history-hint">还没有历史版本。编辑标题或正文后，旧版会自动留档（最多 20 版）。</p>
        <div v-for="version in historyVersions" :key="version.id" class="history-row">
          <div class="history-grow">
            <strong>{{ version.title || '无标题' }}</strong>
            <span v-if="version.preview">{{ version.preview }}</span>
            <small>{{ formatTime(version.at) }} · {{ version.blockCount }} 块{{ version.source === 'before-rollback' ? ' · 回滚前留档' : '' }}</small>
          </div>
          <button type="button" :disabled="rollingBack" @click="rollback(version)">回滚到此版</button>
        </div>
      </section>
    </div>
  </AppLayout>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppLayout from '@/components/AppLayout.vue'
import ListSkeleton from '@/components/ListSkeleton.vue'
import { useToast } from '@/composables/useToast'
import {
  convertRecord,
  createRecord,
  deleteRecord,
  listRecordHistory,
  listRecords,
  rollbackRecord,
  updateRecord
} from '@/api/workspace.js'

const route = useRoute()
const router = useRouter()
const { success, error } = useToast()

const typeOptions = [
  { label: '计划', value: 'plan' },
  { label: '笔记', value: 'note' },
  { label: '备忘', value: 'memo' }
]

const activeType = ref(
  typeOptions.some((option) => option.value === route.query.type) ? route.query.type : 'plan'
)
const records = ref([])
const counts = ref({ plan: 0, note: 0, memo: 0 })
const keyword = ref('')
const loading = ref(true)
const creating = ref(false)
const errorMessage = ref('')
let searchTimer = null

const activeLabel = computed(() => typeOptions.find((option) => option.value === activeType.value)?.label || '记录')
const emptyText = computed(() => ({
  plan: '还没有计划。把一个目标拆成每天能做的一小块，就是计划。',
  note: '还没有笔记。要长期留的知识、资料、心得放这里，可挂到计划下。',
  memo: '还没有备忘。随手想到的零碎想法存这里，不提醒、不催办。'
}[activeType.value]))

const load = async () => {
  loading.value = true
  errorMessage.value = ''
  const response = await listRecords({ type: activeType.value, q: keyword.value.trim() || undefined })
  loading.value = false
  if (!response.success) {
    errorMessage.value = response.error || '记录加载失败'
    records.value = []
    return
  }
  records.value = response.data || []
  if (response.counts) counts.value = response.counts
}

const switchType = (type) => {
  activeType.value = type
  router.replace({ path: '/records', query: { type } })
  load()
}

const onSearchInput = () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(load, 300)
}

const openRecord = (record) => {
  if (record.page_type === 'plan' && record.source_plan_id) {
    router.push(`/plan/${record.source_plan_id}`)
    return
  }
  router.push(`/records/${record.id}`)
}

const createRecordOf = async (type) => {
  if (creating.value) return
  creating.value = true
  const response = await createRecord({ page_type: type, title: '' })
  creating.value = false
  if (!response.success) {
    error('创建失败', { description: response.error || '请稍后重试' })
    return
  }
  const record = response.data
  if (type === 'plan' && record.plan_id) {
    router.push(`/plan/${record.plan_id}`)
    return
  }
  router.push(`/records/${record.id}`)
}

const togglePin = async (record) => {
  const response = await updateRecord(record.id, { pinned: !record.pinned })
  if (!response.success) {
    error('操作失败', { description: response.error || '请稍后重试' })
    return
  }
  await load()
}

const convertRecordTo = async (record, targetType) => {
  const response = await convertRecord(record.id, { page_type: targetType })
  if (!response.success) {
    error('转换失败', { description: response.error || '请稍后重试' })
    return
  }
  success(`已转为${typeOptions.find((option) => option.value === targetType)?.label}`)
  await load()
}

const removeRecord = async (record) => {
  const response = await deleteRecord(record.id)
  if (!response.success) {
    error('删除失败', { description: response.error || '请稍后重试' })
    return
  }
  success('已删除')
  await load()
}

const historyRecord = ref(null)
const historyVersions = ref([])
const historyLoading = ref(false)
const rollingBack = ref(false)
const openHistory = async (record) => {
  historyRecord.value = record
  historyVersions.value = []
  historyLoading.value = true
  try {
    const response = await listRecordHistory(record.id)
    historyVersions.value = response.data?.versions || []
  } catch {
    error('版本历史加载失败')
  } finally {
    historyLoading.value = false
  }
}
const rollback = async (version) => {
  if (!historyRecord.value || rollingBack.value) return
  rollingBack.value = true
  try {
    const response = await rollbackRecord(historyRecord.value.id, version.id)
    if (!response.success) throw new Error(response.error || '回滚失败')
    success('已回滚到该版本', { description: '回滚前的版本也已留档，可再滚回来' })
    historyRecord.value = null
    await load()
  } catch (e) {
    error('回滚失败', { description: e.message })
  } finally {
    rollingBack.value = false
  }
}

const formatTime = (value) => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

watch(() => route.query.type, (type) => {
  if (typeOptions.some((option) => option.value === type) && type !== activeType.value) {
    activeType.value = type
    load()
  }
})

onMounted(load)
</script>

<style scoped>
.records-skeleton { padding: 1.25rem 0; }
.records-shell {
  width: min(100%, 72rem);
  margin: 0 auto;
  padding: 1.5rem clamp(1rem, 4vw, 3rem) 6rem;
}
.records-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1rem;
}
.records-eyebrow {
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--workbench-text-muted);
}
.records-subtitle {
  margin-top: 0.35rem;
  color: var(--workbench-text-muted);
  font-size: 0.9rem;
}
.records-create {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.records-create-button {
  border: 1px solid var(--workbench-border);
  border-radius: 999px;
  background: var(--workbench-surface-muted);
  color: var(--workbench-text);
  padding: 0.5rem 1rem;
  font-size: 0.85rem;
  cursor: pointer;
}
.records-create-button:hover { border-color: var(--workbench-text-muted); }
.records-create-button:disabled { opacity: 0.5; cursor: default; }
.records-tabs {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-top: 1.5rem;
  border-bottom: 1px solid var(--workbench-border);
  padding-bottom: 0.75rem;
  flex-wrap: wrap;
}
.records-tab {
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--workbench-text-muted);
  padding: 0.45rem 1rem;
  font-size: 0.95rem;
  font-weight: 600;
  cursor: pointer;
}
.records-tab.is-active {
  background: var(--workbench-surface-muted);
  border-color: var(--workbench-border);
  color: var(--workbench-text);
}
.records-tab-count {
  margin-left: 0.35rem;
  font-size: 0.75rem;
  font-weight: 500;
  opacity: 0.75;
}
.records-board-link {
  margin-left: auto;
  font-size: 0.82rem;
  color: var(--workbench-text-muted);
}
.records-search { margin-top: 1rem; }
.records-search input {
  width: 100%;
  border: 1px solid var(--workbench-border);
  border-radius: var(--radius-md);
  background: var(--workbench-surface-muted);
  color: var(--workbench-text);
  padding: 0.65rem 1rem;
  font-size: 0.9rem;
  outline: none;
}
.records-empty {
  padding: 3.5rem 1rem;
  text-align: center;
  color: var(--workbench-text-muted);
  display: grid;
  gap: 1rem;
  justify-items: center;
}
.records-error { color: #dc2626; }
.memo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
  gap: 1rem;
  margin-top: 1.25rem;
}
.memo-card {
  border: 1px solid var(--workbench-border);
  border-radius: var(--radius-lg);
  background: var(--workbench-surface-muted);
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.memo-card.is-pinned { border-color: var(--workbench-text-muted); }
.memo-card-main {
  text-align: left;
  background: transparent;
  border: 0;
  cursor: pointer;
  display: grid;
  gap: 0.4rem;
  color: var(--workbench-text);
  padding: 0;
}
.memo-card-title { font-weight: 700; font-size: 1rem; }
.memo-card-summary {
  color: var(--workbench-text-muted);
  font-size: 0.85rem;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.memo-card-time, .record-row-time { color: var(--workbench-text-muted); font-size: 0.72rem; }
.memo-card-actions, .record-row-actions {
  display: flex;
  gap: 0.75rem;
  flex-wrap: wrap;
  margin-top: auto;
}
.memo-card-actions button, .record-row-actions button {
  background: transparent;
  border: 0;
  padding: 0;
  font-size: 0.8rem;
  color: var(--workbench-text-muted);
  cursor: pointer;
}
.memo-card-actions button:hover, .record-row-actions button:hover { color: var(--workbench-text); }
.memo-card-actions .is-danger:hover, .record-row-actions .is-danger:hover { color: #dc2626; }
.records-list { margin-top: 0.5rem; }
.record-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 1rem 0.25rem;
  border-bottom: 1px solid var(--workbench-border);
}
.record-row-main {
  text-align: left;
  background: transparent;
  border: 0;
  cursor: pointer;
  display: grid;
  gap: 0.25rem;
  min-width: 0;
  color: var(--workbench-text);
  padding: 0;
}
.record-row-title { font-weight: 650; font-size: 1rem; }
.record-pin { margin-right: 0.3rem; font-size: 0.8rem; }
.record-row-summary {
  color: var(--workbench-text-muted);
  font-size: 0.85rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 38rem;
}
.record-row-actions { flex-shrink: 0; margin-top: 0; }
.history-mask{position:fixed;inset:0;z-index:1200;background:rgba(20,18,14,.45);display:flex;justify-content:center;align-items:flex-start;padding:8vh 16px 16px}.history-panel{width:min(600px,100%);max-height:80vh;overflow:auto;background:var(--surface,var(--white));border-radius:var(--radius-lg);padding:18px}.history-panel header{display:flex;justify-content:space-between;align-items:center}.history-panel h3{margin:0;font-size:16px}.history-panel button{padding:6px 14px;border-radius:999px;border:1px solid rgba(120,113,100,.4);background:transparent;color:inherit;cursor:pointer}.history-hint{opacity:.65;font-size:14px}.history-row{display:flex;gap:12px;align-items:center;padding:12px 0;border-top:1px solid rgba(120,113,100,.18)}.history-grow{flex:1;min-width:0}.history-grow strong,.history-grow span,.history-grow small{display:block}.history-grow span{font-size:13px;opacity:.7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.history-grow small{font-size:12px;opacity:.5;margin-top:2px}
</style>
