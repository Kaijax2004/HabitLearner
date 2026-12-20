<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-card adapt-card">
      <header class="adapt-head">
        <div>
          <h3>用这个方案</h3>
          <p v-if="preview" class="adapt-muted">
            「{{ preview.template.title }}」· 方案来自 {{ preview.template.author?.nickname || preview.template.author?.username }}
            @{{ preview.template.author?.username }}
          </p>
          <p class="adapt-muted">小安先按你的作息适配，确认后才落库；作者只看到匿名聚合。</p>
        </div>
        <button type="button" class="adapt-close" @click="$emit('close')">✕</button>
      </header>

      <div class="adapt-controls">
        <label>你的起床时间
          <input v-model="wakeTime" type="time" @change="load" />
        </label>
        <label>强度
          <select v-model="intensity" @change="load">
            <option value="light">轻一点</option>
            <option value="normal">照原样</option>
            <option value="strong">强一点</option>
          </select>
        </label>
        <span v-if="preview" class="adapt-chip">{{ preview.source === 'byok' ? '小安语义适配（BYOK）' : '规则引擎适配' }}</span>
      </div>
      <p v-if="preview?.degraded" class="adapt-muted">{{ preview.degraded }}</p>
      <p v-if="loading" class="adapt-muted">小安适配中…</p>
      <p v-else-if="error" class="adapt-error">{{ error }}</p>

      <ul v-else-if="preview" class="adapt-list">
        <li v-for="item in preview.items" :key="item.key" :class="['adapt-item', 'is-' + item.action]">
          <label>
            <input type="checkbox" :checked="!skipped.has(item.key)" :disabled="item.action === 'merge'" @change="toggle(item.key, $event.target.checked)" />
            <span class="adapt-item-main">
              <strong>{{ item.aiName || item.name }}</strong>
              <span class="adapt-tag">{{ actionLabel(item.action) }}</span>
              <small>
                {{ item.kind === 'habit' ? '习惯' : '计划块' }} · 原 {{ item.before.relativeText }}{{ item.before.time ? ` ${item.before.time}` : '' }}
                → {{ item.after.date ? `${item.after.date} ` : '' }}{{ item.after.time || '全天' }}
                <template v-if="item.after.target"> · 目标 {{ item.after.target }}</template>
                <template v-if="item.after.durationMinutes"> · {{ item.after.durationMinutes }} 分钟</template>
              </small>
              <small class="adapt-reason">{{ item.reason }}</small>
              <small v-if="item.description" class="adapt-reason">{{ item.description }}</small>
            </span>
          </label>
        </li>
      </ul>

      <footer class="adapt-actions">
        <button type="button" class="btn-secondary" @click="$emit('close')">取消</button>
        <button v-if="imported" type="button" class="btn-secondary" :disabled="busy" @click="thank">
          {{ thanked ? '已感谢作者' : '感谢作者（实名）' }}
        </button>
        <button v-else type="button" class="btn-primary" :disabled="busy || loading || !preview" @click="doImport">
          {{ busy ? '落库中…' : '确认导入' }}
        </button>
      </footer>
    </div>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { adaptPreviewTemplate, importTemplate, thankTemplate } from '@/api/social.js'
import { useToast } from '@/composables/useToast'

const props = defineProps({ templateId: { type: [Number, String], required: true } })
const emit = defineEmits(['close', 'imported'])
const toast = useToast()
const wakeTime = ref('07:00')
const intensity = ref('normal')
const preview = ref(null)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const skipped = ref(new Set())
const imported = ref(false)
const thanked = ref(false)

const actionLabel = (action) => ({
  keep: '保留', shift: '时间平移', merge: '与已有合并', conflict: '时间冲突', scale: '强度缩放'
}[action] || action)

const load = async () => {
  loading.value = true
  error.value = ''
  try {
    const r = await adaptPreviewTemplate(props.templateId, { wakeTime: wakeTime.value, intensity: intensity.value })
    if (!r?.success) { error.value = r?.error || '适配预览失败'; return }
    preview.value = r.data
    skipped.value = new Set(r.data.items.filter((i) => !i.selected).map((i) => i.key))
  } catch (e) {
    error.value = e?.message || '网络不太稳'
  } finally { loading.value = false }
}
const toggle = (key, checked) => {
  const next = new Set(skipped.value)
  if (checked) next.delete(key); else next.add(key)
  skipped.value = next
}
const doImport = async () => {
  busy.value = true
  try {
    const r = await importTemplate(props.templateId, {
      wakeTime: wakeTime.value, intensity: intensity.value, skipKeys: [...skipped.value]
    })
    if (!r?.success) { toast.error(r?.error || '导入失败'); return }
    imported.value = true
    toast.success('已导入，习惯与计划块已落库（带方案来源标记）')
    emit('imported', r.data)
  } finally { busy.value = false }
}
const thank = async () => {
  busy.value = true
  try {
    const r = await thankTemplate(props.templateId)
    if (!r?.success) { toast.error(r?.error || '感谢失败'); return }
    thanked.value = true
    toast.success('已实名感谢作者')
  } finally { busy.value = false }
}
onMounted(load)
</script>

<style scoped>
.adapt-card { max-width: 640px; width: calc(100vw - 2rem); max-height: 88vh; overflow: auto; padding: 1.4rem; display: grid; gap: 1rem; }
.adapt-head { display: flex; justify-content: space-between; gap: 1rem; }
.adapt-head h3 { margin: 0 0 0.3rem; }
.adapt-muted { opacity: 0.65; font-size: 0.88rem; margin: 0.2rem 0; }
.adapt-error { color: #b91c1c; }
.adapt-close { background: none; border: 0; cursor: pointer; color: inherit; font-size: 1rem; height: fit-content; }
.adapt-controls { display: flex; gap: 1rem; flex-wrap: wrap; align-items: end; }
.adapt-controls label { display: grid; gap: 0.3rem; font-size: 0.88rem; }
.adapt-controls input, .adapt-controls select { padding: 0.5rem 0.7rem; border-radius: var(--radius-md); border: 1px solid var(--workbench-border, var(--sand)); background: transparent; color: inherit; }
.adapt-chip { font-size: 0.78rem; padding: 0.2rem 0.6rem; border-radius: 999px; border: 1px solid var(--workbench-border, var(--sand)); }
.adapt-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.6rem; }
.adapt-item { border: 1px solid var(--workbench-border, var(--paper-line)); border-radius: var(--radius-md); padding: 0.8rem 0.9rem; }
.adapt-item.is-conflict { border-color: #dc2626; }
.adapt-item.is-merge { opacity: 0.75; }
.adapt-item label { display: flex; gap: 0.7rem; align-items: flex-start; cursor: pointer; }
.adapt-item-main { display: grid; gap: 0.2rem; }
.adapt-item-main small { opacity: 0.7; }
.adapt-tag { font-size: 0.74rem; margin-left: 0.4rem; padding: 0.1rem 0.45rem; border-radius: 999px; background: rgb(180 83 9 / 0.12); }
.adapt-actions { display: flex; gap: 0.6rem; justify-content: flex-end; }
</style>
