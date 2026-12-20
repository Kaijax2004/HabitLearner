<template>
  <Teleport to="body">
    <div v-if="show" class="auto-format-mask" @click.self="$emit('reject')">
      <section class="auto-format-panel" role="dialog" aria-label="小安自动排版确认">
        <p class="auto-format-eyebrow">小安自动排版 · {{ sourceLabel }}</p>
        <h3>{{ loading ? '正在润色排版…' : title }}</h3>
        <p v-if="loading" class="auto-format-meta">
          按{{ pageLabel }}的结构理顺分段，结果先给你看，接受才替换。
        </p>
        <template v-else>
          <p class="auto-format-meta">
            {{ beforeCount }} 块 → {{ blocks.length }} 块。先看润色排版结果，接受才替换，替换后可撤销；事实不增删，拿不准就不用。
          </p>
          <div class="auto-format-blocks">
            <div v-for="(block, i) in blocks" :key="i" class="auto-format-row">
              <span class="auto-format-tag">{{ AUTO_BLOCK_LABEL[block.type] || block.type }}</span>
              <div class="auto-format-body">
                <hr v-if="block.type === 'divider'" class="auto-format-divider" />
                <template v-else-if="block.type === 'list'">
                  <div v-for="(item, j) in block.content.items || []" :key="j">
                    {{ block.content.listType === 'ordered' ? `${j + 1}.` : '•' }}
                    <span v-html="inlineMdHtml(item)" />
                  </div>
                </template>
                <div v-else-if="block.type === 'todo'">
                  {{ block.content.done ? '☑' : '☐' }} <span v-html="inlineMdHtml(block.content.text || '')" />
                </div>
                <div v-else-if="block.type === 'bookmark'">
                  {{ block.content.title || block.content.url }}
                  <span class="auto-format-url">{{ block.content.url }}</span>
                </div>
                <pre v-else-if="block.type === 'code'" class="auto-format-code">{{ block.content.code }}</pre>
                <div
                  v-else
                  :class="{ 'auto-format-heading': block.type === 'heading', 'auto-format-quote': block.type === 'quote' || block.type === 'callout' }"
                  v-html="inlineMdHtml(block.content.text || '').replace(/\n/g, '<br>')"
                />
              </div>
            </div>
          </div>
          <div class="auto-format-actions">
            <button type="button" class="auto-format-accept" :disabled="applying" @click="$emit('accept')">
              {{ applying ? '替换中…' : '接受排版' }}
            </button>
            <button type="button" class="auto-format-reject" :disabled="applying" @click="$emit('reject')">
              不用了，保留原文
            </button>
          </div>
        </template>
        <div v-if="loading" class="auto-format-loading" aria-hidden="true">
          <div class="skeleton auto-format-sk w-2/5"></div>
          <div class="skeleton auto-format-sk"></div>
          <div class="skeleton auto-format-sk w-5/6"></div>
          <div class="skeleton auto-format-sk w-3/5"></div>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<script setup>
import { AUTO_BLOCK_LABEL, inlineMdHtml } from '@/utils/autoFormat.js'

defineProps({
  show: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  applying: { type: Boolean, default: false },
  title: { type: String, default: '排成这样可以吗？' },
  sourceLabel: { type: String, default: '' },
  pageLabel: { type: String, default: '' },
  beforeCount: { type: Number, default: 1 },
  blocks: { type: Array, default: () => [] }
})
defineEmits(['accept', 'reject'])
</script>

<style scoped>
.auto-format-mask {
  position: fixed; inset: 0; z-index: 1200;
  background: rgba(0, 0, 0, 0.35);
  display: grid; place-items: center; padding: 1rem;
}
.auto-format-panel {
  width: min(100%, 40rem); max-height: min(86vh, 52rem); overflow: auto;
  border: 1px solid var(--workbench-border); border-radius: var(--radius-lg);
  background: var(--workbench-surface, #fff); color: var(--workbench-text);
  padding: 1.25rem; box-shadow: var(--shadow-3);
}
.auto-format-eyebrow {
  font-size: 0.72rem; font-weight: 700; letter-spacing: 0.12em;
  color: var(--workbench-text-muted); text-transform: uppercase;
}
.auto-format-panel h3 { margin: 0.35rem 0 0.25rem; font-size: 1.15rem; }
.auto-format-meta { color: var(--workbench-text-muted); font-size: 0.85rem; line-height: 1.6; }
.auto-format-blocks { margin: 0.75rem 0; }
.auto-format-row {
  display: flex; gap: 0.65rem; padding: 0.55rem 0;
  border-bottom: 1px solid var(--workbench-border);
}
.auto-format-tag {
  flex: none; height: fit-content; font-size: 0.72rem; font-weight: 600;
  border: 1px solid var(--workbench-border); border-radius: 999px;
  padding: 0.1rem 0.55rem; color: var(--workbench-text-muted);
}
.auto-format-body { flex: 1; min-width: 0; font-size: 0.92rem; line-height: 1.65; word-break: break-word; }
.auto-format-heading { font-weight: 700; font-size: 1.02rem; }
.auto-format-quote { border-left: 3px solid var(--workbench-border); padding-left: 0.75rem; color: var(--workbench-text-muted); }
.auto-format-divider { border: none; border-top: 1px solid var(--workbench-border); margin: 0.5rem 0; }
.auto-format-url { color: var(--workbench-text-muted); font-size: 0.8rem; margin-left: 0.4rem; }
.auto-format-code {
  margin: 0; white-space: pre-wrap; font-size: 0.82rem;
  background: var(--workbench-surface-muted); border-radius: var(--radius-md); padding: 0.6rem 0.8rem;
}
.auto-format-actions { display: flex; flex-wrap: wrap; gap: 0.6rem; margin-top: 1rem; }
.auto-format-accept, .auto-format-reject {
  border-radius: 999px; padding: 0.55rem 1.2rem; font-size: 0.88rem; font-weight: 600; cursor: pointer;
}
.auto-format-accept { border: 0; background: var(--workbench-text); color: var(--workbench-surface, #fff); }
.auto-format-reject { border: 1px solid var(--workbench-border); background: transparent; color: var(--workbench-text); }
.auto-format-accept:disabled, .auto-format-reject:disabled { opacity: 0.55; cursor: default; }
.auto-format-loading { display: grid; gap: 0.6rem; margin-top: 1rem; }
.auto-format-sk { height: 1rem; }
</style>
