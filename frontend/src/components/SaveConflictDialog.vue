<template>
  <div v-if="show" class="save-conflict-mask" role="dialog" aria-modal="true" aria-label="保存冲突">
    <div class="save-conflict-card">
      <h3>这条内容在其他设备上被改过</h3>
      <p class="save-conflict-sub">
        你这边的修改还没保存，不会丢。选一种处理方式{{ serverTimeText ? `（对方版保存于 ${serverTimeText}）` : '' }}：
      </p>

      <div class="save-conflict-choices">
        <button type="button" class="save-conflict-choice" @click="viewing = !viewing">
          <strong>看对方版</strong>
          <span>{{ viewing ? '收起对比' : '先看看对方改了什么，再决定' }}</span>
        </button>
        <button type="button" class="save-conflict-choice" :disabled="busy" @click="$emit('keep-mine')">
          <strong>保留我的</strong>
          <span>用我这版覆盖对方版</span>
        </button>
        <button type="button" class="save-conflict-choice is-merge" :disabled="busy" @click="$emit('merge')">
          <strong>合并</strong>
          <span>按块取新、两边文字都留</span>
        </button>
      </div>

      <div v-if="viewing" class="save-conflict-compare">
        <section>
          <h4>对方版{{ serverTitle ? `：${serverTitle}` : '' }}</h4>
          <pre>{{ serverText || '（对方版正文为空）' }}</pre>
          <button type="button" class="save-conflict-use-server" :disabled="busy" @click="$emit('use-server')">
            用对方版，放弃我这版
          </button>
        </section>
        <section>
          <h4>我的版{{ mineTitle ? `：${mineTitle}` : '' }}</h4>
          <pre>{{ mineText || '（我这版正文为空）' }}</pre>
        </section>
      </div>

      <button type="button" class="save-conflict-later" :disabled="busy" @click="$emit('close')">
        先不处理，继续编辑（保存会暂停，选完再同步）
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { formatSavedTime } from '@/utils/saveConflict.js'

const props = defineProps({
  show: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  serverTitle: { type: String, default: '' },
  serverText: { type: String, default: '' },
  serverUpdatedAt: { type: [String, Number, Date], default: '' },
  mineTitle: { type: String, default: '' },
  mineText: { type: String, default: '' }
})
defineEmits(['keep-mine', 'use-server', 'merge', 'close'])

const viewing = ref(false)
watch(() => props.show, (show) => { if (show) viewing.value = false })

const serverTimeText = computed(() => (
  props.serverUpdatedAt ? formatSavedTime(props.serverUpdatedAt) : ''
))
</script>

<style scoped>
.save-conflict-mask {
  position: fixed;
  inset: 0;
  z-index: 10050;
  display: grid;
  place-items: center;
  padding: 1rem;
  background: rgba(0, 0, 0, 0.45);
}
.save-conflict-card {
  width: min(100%, 36rem);
  max-height: calc(100vh - 2rem);
  overflow: auto;
  border-radius: var(--radius-lg, 1rem);
  background: var(--workbench-surface, #fff);
  color: var(--workbench-text, #18181b);
  padding: 1.25rem;
  box-shadow: var(--shadow-3, 0 20px 50px rgba(0, 0, 0, 0.25));
}
.save-conflict-card h3 { margin: 0 0 0.4rem; font-size: 1.05rem; }
.save-conflict-sub { margin: 0 0 1rem; color: var(--workbench-text-muted, #71717a); font-size: 0.88rem; line-height: 1.6; }
.save-conflict-choices { display: grid; gap: 0.6rem; }
.save-conflict-choice {
  display: grid;
  gap: 0.15rem;
  text-align: left;
  border: 1px solid var(--workbench-border, #e4e4e7);
  border-radius: var(--radius-md, 0.75rem);
  background: transparent;
  color: inherit;
  padding: 0.8rem 1rem;
  cursor: pointer;
}
.save-conflict-choice span { color: var(--workbench-text-muted, #71717a); font-size: 0.82rem; }
.save-conflict-choice.is-merge { border-color: var(--workbench-text, #18181b); }
.save-conflict-choice:disabled { opacity: 0.5; cursor: default; }
.save-conflict-compare { display: grid; gap: 1rem; margin-top: 1rem; }
@media (min-width: 640px) { .save-conflict-compare { grid-template-columns: 1fr 1fr; } }
.save-conflict-compare h4 { margin: 0 0 0.4rem; font-size: 0.85rem; }
.save-conflict-compare pre {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 14rem;
  overflow: auto;
  border: 1px solid var(--workbench-border, #e4e4e7);
  border-radius: var(--radius-md, 0.75rem);
  padding: 0.7rem 0.85rem;
  font: inherit;
  font-size: 0.86rem;
  line-height: 1.65;
}
.save-conflict-use-server {
  margin-top: 0.6rem;
  border: 0;
  background: transparent;
  color: #dc2626;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  padding: 0;
}
.save-conflict-later {
  margin-top: 1rem;
  border: 0;
  background: transparent;
  color: var(--workbench-text-muted, #71717a);
  font-size: 0.84rem;
  cursor: pointer;
  padding: 0;
}
</style>
