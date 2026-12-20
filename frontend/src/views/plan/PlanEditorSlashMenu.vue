<template>
  <div v-if="commandMenu.show" class="slash-backdrop" @mousedown.self="$emit('close')">
    <div class="slash-panel" :style="{ top: `${commandMenu.top}px`, left: `${commandMenu.left}px` }" @mousedown.stop>
      <div v-if="commandMenu.mode !== 'inline'" class="slash-search-wrap">
        <input
          ref="inputRef"
          :value="commandMenu.query"
          class="slash-search"
          type="text"
          placeholder="搜索块类型…"
          @input="$emit('query', $event.target.value)"
          @keydown="$emit('keydown', $event)"
        />
      </div>
      <div v-if="visibleCommandItems.length" ref="listRef" class="slash-list">
        <template v-for="group in groups" :key="group.category">
          <div class="slash-group-label">{{ group.category }}</div>
          <button
            v-for="item in group.items"
            :key="item.key"
            type="button"
            class="slash-item"
            :class="{ 'slash-item-active': visibleCommandItems[commandMenu.highlight]?.key === item.key }"
            @mouseenter="$emit('highlight', visibleCommandItems.findIndex((c) => c.key === item.key))"
            @mousedown.prevent="$emit('select', item)"
          >
            <span class="slash-item-icon">{{ item.icon }}</span>
            <span class="slash-item-text">
              <span>{{ item.label }}</span>
              <span>{{ item.description }}</span>
            </span>
          </button>
        </template>
      </div>
      <div v-else class="slash-empty">没有匹配的块</div>
      <div class="slash-footer">↑↓ 选择 · Enter 确认 · Esc 关闭</div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'

const props = defineProps({
  commandMenu: { type: Object, required: true },
  commandCategories: { type: Array, default: () => [] },
  visibleCommandItems: { type: Array, default: () => [] },
  pagedCommandItems: { type: Array, default: () => [] },
  currentPage: { type: Number, default: 0 },
  totalPages: { type: Number, default: 1 },
  pageItemRangeText: { type: String, default: '' }
})
defineEmits(['close', 'query', 'keydown', 'category', 'highlight', 'select', 'page'])

const inputRef = ref(null)
const listRef = ref(null)
const groups = computed(() => {
  const map = new Map()
  for (const item of props.visibleCommandItems) {
    if (!map.has(item.category)) map.set(item.category, [])
    map.get(item.category).push(item)
  }
  return [...map.entries()].map(([category, items]) => ({ category, items }))
})
watch(() => props.commandMenu.show, (show) => {
  if (show && props.commandMenu.mode !== 'inline') nextTick(() => inputRef.value?.focus())
})
watch(() => [props.commandMenu.highlight, props.commandMenu.show], async () => {
  if (!props.commandMenu.show) return
  await nextTick()
  listRef.value?.querySelector('.slash-item-active')?.scrollIntoView({ block: 'nearest' })
})
</script>

<style>
.slash-backdrop { position: fixed; inset: 0; z-index: 1200; }
.slash-panel {
  position: fixed; z-index: 1201; width: 324px; max-height: min(440px, 70vh);
  display: flex; flex-direction: column;
  border: 1px solid rgba(228,228,231,.95); border-radius: var(--radius-md);
  background: rgba(255,255,255,.98); padding: 6px;
  box-shadow: var(--shadow-3);
}
.dark .slash-panel { border-color: rgb(39 39 42); background: rgba(9,9,11,.98); }
.slash-search-wrap { padding: 4px 4px 8px; }
.slash-search {
  width: 100%; border: 1px solid rgba(228,228,231,.95); border-radius: var(--radius-sm);
  background: transparent; color: inherit; padding: 8px 10px; font-size: 14px; outline: none;
}
.dark .slash-search { border-color: rgb(63 63 70); }
.slash-list { overflow-y: auto; min-height: 0; }
.slash-group-label { padding: 10px 10px 4px; font-size: 11px; font-weight: 600; color: var(--workbench-text-muted); }
.slash-item {
  display: flex; width: 100%; align-items: center; gap: 10px; border: 0;
  border-radius: var(--radius-sm); background: transparent; padding: 6px 8px; text-align: left; cursor: pointer;
}
.slash-item:hover, .slash-item-active { background: rgba(244,244,245,1); }
.dark .slash-item:hover, .dark .slash-item-active { background: rgb(39 39 42); }
.slash-item-icon {
  display: inline-flex; width: 40px; height: 40px; flex-shrink: 0; align-items: center; justify-content: center;
  border: 1px solid rgba(228,228,231,.95); border-radius: var(--radius-sm); background: white;
  font-size: 11px; font-weight: 700; color: rgb(63 63 70);
}
.dark .slash-item-icon { border-color: rgb(63 63 70); background: rgb(24 24 27); color: rgb(212 212 216); }
.slash-item-text { display: flex; min-width: 0; flex: 1; flex-direction: column; }
.slash-item-text span:first-child { font-size: 14px; color: rgb(24 24 27); }
.slash-item-text span:last-child { font-size: 12px; color: rgb(113 113 122); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dark .slash-item-text span:first-child { color: white; }
.slash-empty { padding: 24px; text-align: center; font-size: 14px; color: rgb(113 113 122); }
.slash-footer { padding: 8px 10px 4px; font-size: 11px; color: var(--workbench-text-muted); border-top: 1px solid rgba(228,228,231,.7); margin-top: 4px; }
.dark .slash-footer { border-color: rgb(39 39 42); }

/* Notion slash 菜单 */
.slash-panel{border-radius:var(--radius-sm);box-shadow: var(--shadow-3);border-color:var(--notion-border)}
.slash-item{border-radius:var(--radius-sm);padding:5px 8px}
.slash-item:hover,.slash-item-active{background:var(--notion-hover)}
.slash-item-icon{width:44px;height:44px;border-radius:var(--radius-sm);border-color:var(--notion-border)}
.slash-search{border-radius:6px}
.slash-search:focus{border-color:rgba(35,131,226,.6);box-shadow:0 0 0 2px rgba(35,131,226,.25)}

</style>
