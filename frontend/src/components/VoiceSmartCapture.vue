<template>
  <div class="voice-smart">
    <div v-if="state === 'recording'" class="voice-smart-wave" aria-label="正在录音">
      <i v-for="(h, i) in bars" :key="i" :style="{ height: h + 'px' }"></i>
      <span>正在听…说完点一下结束</span>
    </div>
    <div class="voice-smart-row">
      <button class="voice-smart-main" type="button" :disabled="busy" @click="toggleSmart">
        {{ mainLabel }}
      </button>
      <button class="voice-smart-text" type="button" :disabled="busy" @click="toggleTextOnly">
        只转文字
      </button>
    </div>
    <p v-if="stageText" class="voice-smart-stage">{{ stageText }}</p>

    <!-- 回执即确认：一键撤销 / 改时间 / 编辑内容（含提醒开关），不弹二次确认 -->
    <div v-if="receipt" class="voice-smart-receipt">
      <p class="voice-smart-receipt-title">
        {{ receipt.receipt_text }}
        <span v-if="receipt.needs_review" class="voice-smart-badge">待核对</span>
      </p>
      <p class="voice-smart-receipt-meta">
        {{ receipt.provider }} 安排
        <template v-if="hasReminder"> · 提醒将在手机上响</template>
        <template v-if="receipt.tier === 'C'"> · 可在收集箱里整理</template>
      </p>

      <div v-if="!editing" class="voice-smart-actions">
        <button type="button" :disabled="acting" @click="undo">撤销</button>
        <button v-if="isSchedule" type="button" :disabled="acting" @click="openEdit('time')">改时间</button>
        <button type="button" :disabled="acting" @click="openEdit('content')">编辑内容</button>
        <button type="button" class="is-quiet" @click="dismiss">知道了</button>
      </div>

      <form v-else class="voice-smart-edit" @submit.prevent="saveEdit">
        <label>
          标题
          <input v-model="edit.title" maxlength="80" required />
        </label>
        <label>
          内容
          <textarea v-model="edit.content" rows="2" maxlength="1200"></textarea>
        </label>
        <template v-if="isSchedule">
          <div class="voice-smart-edit-row">
            <label>
              日期
              <input v-model="edit.date" type="date" required />
            </label>
            <label>
              时间（可不填，只进当天计划）
              <input v-model="edit.time" type="time" />
            </label>
          </div>
          <div class="voice-smart-edit-row voice-smart-reminder">
            <label class="voice-smart-switch">
              <input v-model="edit.reminderEnabled" type="checkbox" :disabled="!edit.time" />
              提醒我
            </label>
            <label v-if="edit.reminderEnabled">
              提前
              <input v-model.number="edit.reminderMinutes" type="number" min="0" max="10080" step="1" />
              分钟
            </label>
            <span v-if="!edit.time" class="voice-smart-hint">先定时间才能提醒</span>
          </div>
        </template>
        <div class="voice-smart-actions">
          <button type="submit" :disabled="acting">{{ acting ? '保存中…' : '保存' }}</button>
          <button type="button" class="is-quiet" :disabled="acting" @click="editing = false">取消</button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup>
import { computed, onUnmounted, reactive, ref } from 'vue'
import {
  ensureMicrophonePermission, isCloudRecordingSupported,
  startCloudRecording, transcribeCloudAudioFull, prewarmVoice
} from '@/utils/voice.js'
import { voiceSmartCapture, undoSmartCapture, updateSmartCapture } from '@/api/workbench.js'
import { useToast } from '@/composables/useToast'

const props = defineProps({ source: { type: String, default: 'web' } })
const emit = defineEmits(['done', 'text'])

const { success, error } = useToast()
const state = ref('idle') // idle|requesting|recording|transcribing|arranging|unsupported
const mode = ref('smart') // smart|text
const stageText = ref('')
const bars = ref(Array.from({ length: 28 }, () => 4))
const receipt = ref(null)
const editing = ref(false)
const acting = ref(false)
const edit = reactive({ title: '', content: '', date: '', time: '', reminderEnabled: false, reminderMinutes: 10 })
let recorder = null
let levelAt = 0

const busy = computed(() => ['requesting', 'transcribing', 'arranging'].includes(state.value))
const isSchedule = computed(() => receipt.value?.intent === 'schedule' && receipt.value?.tier !== 'C')
const hasReminder = computed(() => isSchedule.value
  && receipt.value?.extraction?.reminder_minutes_before !== null
  && receipt.value?.extraction?.reminder_minutes_before !== undefined
  && !!receipt.value?.extraction?.time)
const mainLabel = computed(() => ({
  recording: mode.value === 'smart' ? '录音中…点一下结束并安排' : '录音中…点一下结束',
  transcribing: '转写整理中…',
  arranging: '小安安排中…',
  requesting: '申请麦克风权限中…请在弹窗点「允许」',
  unsupported: '此浏览器不支持语音'
}[state.value] || '语音智能安排（说完就落）'))

const onLevel = (level) => {
  const now = Date.now()
  if (now - levelAt < 70) return
  levelAt = now
  bars.value = [...bars.value.slice(1), 5 + Math.round(level * 38)]
}

const finish = async (recordedPromise) => {
  state.value = 'transcribing'
  try {
    const recorded = await recordedPromise
    const result = await transcribeCloudAudioFull(recorded, null, (stageName, extra) => {
      if (stageName === 'recorded') stageText.value = '语音已录入'
      else if (stageName === 'transcribing') stageText.value = extra?.total > 1 ? `正在转成文字 ${extra.done}/${extra.total}` : '正在转成文字…'
      else if (stageName === 'transcribed') stageText.value = '智能整理中…'
      else if (stageName === 'polishing') stageText.value = extra?.mode === 'ai' ? 'AI 润色中…' : '智能整理中…'
      else if (stageName === 'done') stageText.value = ''
    })
    if (mode.value === 'text') {
      emit('text', result)
      state.value = 'idle'
      stageText.value = ''
      return
    }
    state.value = 'arranging'
    stageText.value = '小安安排中…'
    const res = await voiceSmartCapture({
      transcript: result.text,
      transcript_raw: result.rawText || result.text,
      source: props.source,
      idempotency_key: `voice_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
    })
    if (!res.success) throw new Error(res.error || res.message || '智能安排失败')
    receipt.value = res.data
    editing.value = false
    state.value = 'idle'
    stageText.value = ''
    emit('done', res.data)
    window.dispatchEvent(new CustomEvent('habitlearner-captures-changed'))
  } catch (e) {
    state.value = 'idle'
    stageText.value = ''
    error(e.message || '语音失败', { description: e.hint || '请重试，或用输入法语音键输入' })
  } finally {
    recorder = null
  }
}

const start = async (nextMode) => {
  if (state.value === 'recording') {
    const r = recorder
    if (r) finish(r.stop())
    return
  }
  if (busy.value) return
  if (!isCloudRecordingSupported()) {
    state.value = 'unsupported'
    error('此浏览器不支持录音', { description: '可用 Chrome/Edge 打开本站，或用手机端 App / 输入法语音键' })
    return
  }
  mode.value = nextMode
  state.value = 'requesting'
  const perm = await ensureMicrophonePermission()
  if (!perm.ok) { state.value = 'idle'; error(perm.title, { description: perm.description }); return }
  try {
    prewarmVoice()
    bars.value = Array.from({ length: 28 }, () => 4)
    recorder = await startCloudRecording({ maxMs: 60000, onAutoStop: (p) => finish(p), onLevel })
    state.value = 'recording'
  } catch (e) {
    state.value = 'idle'
    error('录音启动失败', { description: e.message || '请确认麦克风权限后重试' })
  }
}
const toggleSmart = () => start('smart')
const toggleTextOnly = () => start('text')

const undo = async () => {
  if (!receipt.value || acting.value) return
  acting.value = true
  const res = await undoSmartCapture(receipt.value.capture_id)
  acting.value = false
  if (!res.success) { error('撤销失败', { description: res.error || '请稍后重试' }); return }
  success(res.data.receipt_text)
  receipt.value = null
  editing.value = false
  emit('done', res.data)
  window.dispatchEvent(new CustomEvent('habitlearner-captures-changed'))
}

const openEdit = () => {
  const e = receipt.value.extraction || {}
  edit.title = e.title || ''
  edit.content = e.content || ''
  edit.date = e.date || ''
  edit.time = e.time || ''
  edit.reminderEnabled = e.reminder_minutes_before !== null && e.reminder_minutes_before !== undefined
  edit.reminderMinutes = e.reminder_minutes_before ?? 10
  editing.value = true
}

const saveEdit = async () => {
  if (!receipt.value || acting.value) return
  acting.value = true
  const payload = { title: edit.title, content: edit.content }
  if (isSchedule.value) {
    payload.date = edit.date
    payload.time = edit.time || null
    payload.reminder_enabled = !!edit.time && edit.reminderEnabled
    payload.reminder_minutes_before = edit.reminderMinutes
  }
  const res = await updateSmartCapture(receipt.value.capture_id, payload)
  acting.value = false
  if (!res.success) { error('保存失败', { description: res.error || res.message || '请稍后重试' }); return }
  receipt.value = {
    ...receipt.value,
    receipt_text: res.data.receipt_text,
    extraction: res.data.extraction,
    needs_review: false
  }
  editing.value = false
  success('已改好')
  emit('done', res.data)
  window.dispatchEvent(new CustomEvent('habitlearner-captures-changed'))
}

const dismiss = () => { receipt.value = null; editing.value = false }

onUnmounted(() => recorder?.cancel())
</script>

<style scoped>
.voice-smart { display: grid; gap: 0.5rem; }
.voice-smart-row { display: flex; gap: 0.5rem; }
.voice-smart-main {
  flex: 1; padding: 0.65rem 1rem; border-radius: var(--radius-md, 0.75rem);
  border: 1px dashed rgba(120, 113, 100, 0.55); background: transparent;
  color: inherit; cursor: pointer; font-weight: 700;
}
.voice-smart-text {
  padding: 0.65rem 0.8rem; border-radius: var(--radius-md, 0.75rem);
  border: 1px solid rgba(120, 113, 100, 0.35); background: transparent;
  color: inherit; cursor: pointer; font-size: 0.8rem; opacity: 0.85;
}
.voice-smart-main:disabled, .voice-smart-text:disabled { opacity: 0.55; cursor: wait; }
.voice-smart-wave {
  display: flex; align-items: center; gap: 3px; height: 56px;
  padding: 6px 12px; border-radius: var(--radius-md, 0.75rem);
  background: rgba(120, 113, 100, 0.10);
}
.voice-smart-wave i { width: 4px; border-radius: 2px; background: #e5484d; opacity: 0.92; transition: height 0.07s linear; }
.voice-smart-wave span { margin-left: 8px; font-size: 12px; opacity: 0.65; white-space: nowrap; }
.voice-smart-stage { font-size: 0.75rem; opacity: 0.7; margin: 0; }
.voice-smart-receipt {
  border: 1px solid rgba(120, 113, 100, 0.35);
  border-radius: var(--radius-md, 0.75rem);
  padding: 0.8rem 0.9rem; display: grid; gap: 0.45rem;
  background: rgba(120, 113, 100, 0.06);
}
.voice-smart-receipt-title { margin: 0; font-weight: 700; font-size: 0.92rem; }
.voice-smart-badge {
  font-size: 0.68rem; font-weight: 800; padding: 0.1rem 0.45rem;
  border-radius: 9999px; border: 1px solid rgba(217, 119, 6, 0.6); color: rgb(217, 119, 6);
  vertical-align: 2px; margin-left: 0.35rem;
}
.voice-smart-receipt-meta { margin: 0; font-size: 0.75rem; opacity: 0.7; }
.voice-smart-actions { display: flex; flex-wrap: wrap; gap: 0.45rem; }
.voice-smart-actions button {
  padding: 0.4rem 0.85rem; border-radius: 9999px; cursor: pointer;
  border: 1px solid rgba(120, 113, 100, 0.45); background: transparent;
  color: inherit; font-size: 0.8rem; font-weight: 700;
}
.voice-smart-actions button.is-quiet { border-color: transparent; opacity: 0.7; font-weight: 500; }
.voice-smart-actions button:disabled { opacity: 0.55; cursor: wait; }
.voice-smart-edit { display: grid; gap: 0.6rem; }
.voice-smart-edit label { display: grid; gap: 0.25rem; font-size: 0.78rem; opacity: 0.95; }
.voice-smart-edit input, .voice-smart-edit textarea {
  padding: 0.5rem 0.65rem; border-radius: 0.6rem;
  border: 1px solid rgba(120, 113, 100, 0.4); background: transparent; color: inherit;
  font-size: 0.88rem; width: 100%; box-sizing: border-box;
}
.voice-smart-edit-row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; }
.voice-smart-reminder { align-items: end; }
.voice-smart-switch { display: flex !important; align-items: center; gap: 0.45rem; font-size: 0.88rem !important; }
.voice-smart-switch input { width: auto; }
.voice-smart-hint { font-size: 0.72rem; opacity: 0.65; }
</style>
