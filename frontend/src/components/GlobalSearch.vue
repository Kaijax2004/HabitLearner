<template>
  <div v-if="open" class="gs-mask" @click.self="close">
    <section class="gs-panel" role="dialog" aria-label="全域搜索">
      <div class="gs-head">
        <input
          ref="inputRef"
          v-model="keyword"
          type="search"
          placeholder="搜记录、收集、复习卡、习惯…"
          @input="onInput"
          @keydown.esc="close"
          @keydown.enter="openFirst"
        />
        <button type="button" class="gs-close" @click="close">关闭</button>
      </div>
      <p v-if="loading" class="gs-hint">搜索中…</p>
      <p v-else-if="keyword.trim() && !total" class="gs-hint">没有找到「{{ keyword.trim() }}」相关内容</p>
      <p v-else-if="!keyword.trim()" class="gs-hint">输入关键词，跨记录 / 收集 / 复习 / 习惯一起找。快捷键 Ctrl/⌘ + K</p>
      <div v-else class="gs-groups">
        <div v-for="group in visibleGroups" :key="group.key" class="gs-group">
          <h3>{{ group.label }} · {{ group.items.length }}</h3>
          <button
            v-for="item in group.items"
            :key="`${item.type}-${item.id}`"
            type="button"
            class="gs-item"
            @click="go(item)"
          >
            <strong>{{ item.title || '无标题' }}</strong>
            <span v-if="item.snippet && item.snippet !== item.title">{{ item.snippet }}</span>
            <small>{{ itemMeta(item) }}</small>
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { globalSearch } from '@/api/workspace.js'

const router = useRouter()
const open = ref(false)
const keyword = ref('')
const loading = ref(false)
const groups = ref({ records: [], captures: [], reviewCards: [], habits: [] })
const inputRef = ref(null)
let timer = null
let seq = 0

const total = computed(() => Object.values(groups.value).reduce((sum, list) => sum + list.length, 0))
const visibleGroups = computed(() => [
  { key: 'records', label: '记录', items: groups.value.records },
  { key: 'captures', label: '收集', items: groups.value.captures },
  { key: 'reviewCards', label: '复习卡', items: groups.value.reviewCards },
  { key: 'habits', label: '习惯', items: groups.value.habits }
].filter((group) => group.items.length))

const itemMeta = (item) => {
  if (item.type === 'record') return { plan: '计划', note: '笔记', memo: '备忘' }[item.page_type] || '记录'
  if (item.type === 'capture') return item.status === 'pending' ? '收集箱 · 待整理' : '收集箱'
  if (item.type === 'review_card') return `复习卡 · ${item.next_review_date} 到期`
  return '习惯'
}

const show = async () => {
  open.value = true
  await nextTick()
  inputRef.value?.focus()
}
const close = () => { open.value = false }
const onKeydown = (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    open.value ? close() : show()
  }
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

const onInput = () => {
  clearTimeout(timer)
  const q = keyword.value.trim()
  if (!q) {
    groups.value = { records: [], captures: [], reviewCards: [], habits: [] }
    return
  }
  timer = setTimeout(async () => {
    const current = ++seq
    loading.value = true
    try {
      const response = await globalSearch({ q })
      if (current !== seq) return
      groups.value = response.data?.groups || { records: [], captures: [], reviewCards: [], habits: [] }
    } catch {
      if (current === seq) groups.value = { records: [], captures: [], reviewCards: [], habits: [] }
    } finally {
      if (current === seq) loading.value = false
    }
  }, 250)
}

const go = (item) => {
  close()
  if (item.type === 'record') router.push(`/records/${item.id}`)
  else if (item.type === 'capture') router.push('/captures')
  else if (item.type === 'review_card') router.push(item.source_page_id ? `/records/${item.source_page_id}` : '/review-cards')
  else if (item.type === 'habit') router.push(`/habit/${item.id}`)
}
const openFirst = () => {
  const first = visibleGroups.value[0]?.items[0]
  if (first) go(first)
}

defineExpose({ show })
</script>

<style scoped>
.gs-mask{position:fixed;inset:0;z-index:1200;background:rgba(20,18,14,.45);display:flex;justify-content:center;align-items:flex-start;padding:8vh 16px 16px}
.gs-panel{width:min(640px,100%);max-height:80vh;overflow:auto;background:var(--surface,var(--white));color:inherit;border-radius:var(--radius-lg);padding:16px;box-shadow:0 24px 60px rgba(0,0,0,.25)}
.gs-head{display:flex;gap:10px}
.gs-head input{flex:1;padding:12px 14px;border-radius:var(--radius-md);border:1px solid rgba(120,113,100,.35);font-size:16px;background:transparent;color:inherit}
.gs-close{padding:0 14px;border-radius:var(--radius-md);border:1px solid rgba(120,113,100,.35);background:transparent;color:inherit;cursor:pointer}
.gs-hint{opacity:.65;font-size:14px;margin:16px 2px}
.gs-group h3{font-size:13px;opacity:.6;margin:16px 2px 8px}
.gs-item{display:block;width:100%;text-align:left;padding:10px 12px;border-radius:var(--radius-md);border:0;background:transparent;color:inherit;cursor:pointer}
.gs-item:hover{background:rgba(150,130,90,.12)}
.gs-item strong{display:block;font-size:15px}
.gs-item span{display:block;font-size:13px;opacity:.7;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gs-item small{font-size:12px;opacity:.5}
</style>
