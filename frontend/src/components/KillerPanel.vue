<template>
  <section class="workbench-panel killer-panel">
    <div class="killer-head">
      <h2>一句话，计划就绪</h2>
      <span>生成计划 · 导入日程 · 语音速记 · 失控救援</span>
    </div>
    <div class="killer-tabs">
      <button v-for="t in tabs" :key="t.key" :class="{ active: tab === t.key }" @click="tab = t.key">{{ t.label }}</button>
    </div>

    <!-- 1 一句话生成计划 -->
    <div v-if="tab === 'goal'" class="killer-body">
      <div class="killer-row">
        <input v-model="goal" class="killer-input grow" placeholder="例如：3个月过英语六级" @keyup.enter="previewGoal" />
        <label>天数 <input v-model.number="days" type="number" min="7" max="365" class="killer-num" /></label>
        <label>每天分钟 <input v-model.number="minutes" type="number" min="10" max="600" step="10" class="killer-num" /></label>
        <button class="killer-primary" :disabled="busy || !goal.trim()" @click="previewGoal">{{ busy ? '生成中…' : '生成全套计划' }}</button>
      </div>
      <div v-if="planPreview" class="killer-preview">
        <p><b>{{ planPreview.goal }}</b> · {{ planPreview.totalDays }}天 · 每天{{ planPreview.minutesPerDay }}分钟 <em>（{{ planSource === 'ai' ? 'AI 生成' : (planDegraded ? `模板生成：${planDegraded}` : '模板生成，配置 AI 后更贴合') }}）</em></p>
        <p>习惯：{{ planPreview.habits.map(h => h.name).join('、') }}</p>
        <p>每日时间块：{{ planPreview.dailyTemplate.map(t => `${t.slot} ${t.title} ${t.duration}分钟`).join('；') }}</p>
        <details><summary>周计划（{{ planPreview.weeks.length }}周）</summary>
          <p v-for="w in planPreview.weeks" :key="w.week">第{{ w.week }}周 {{ w.focus }}：{{ (w.tasks || []).join('；') }}</p>
        </details>
        <p>里程碑：{{ planPreview.milestones.map(m => `第${m.day}天 ${m.title}`).join('；') }}</p>
        <p>复习卡：{{ planPreview.reviewCards.map(c => c.title).join('、') }}</p>
        <button class="killer-primary" :disabled="busy" @click="confirmGoal">确认落库：建习惯+排未来7天+生成复习卡</button>
      </div>
    </div>

    <!-- 2 导入转日程 -->
    <div v-if="tab === 'import'" class="killer-body">
      <textarea v-model="importText" rows="4" class="killer-input" placeholder="粘贴课表/会议通知，每行一条，例如：&#10;明天 09:00-10:30 高数课&#10;12月20日 下午3点 项目评审"></textarea>
      <div class="killer-row">
        <label class="killer-file">上传文本/图片<input type="file" accept=".txt,.md,image/*" hidden @change="onFile" /></label>
        <button class="killer-primary" :disabled="busy" @click="previewImport">识别日程</button>
      </div>
      <div v-if="importItems.length" class="killer-preview">
        <label v-for="(i, idx) in importItems" :key="idx" class="killer-check">
          <input type="checkbox" :value="idx" v-model="importSelected" />
          <span>{{ i.date }} {{ i.start_time || '待定' }} · {{ i.title }}（{{ i.duration_minutes }}分钟）</span>
        </label>
        <button class="killer-primary" :disabled="busy || !importSelected.length" @click="confirmImport">确认导入 {{ importSelected.length }} 条</button>
      </div>
    </div>

    <!-- 3 语音速记 -->
    <div v-if="tab === 'voice'" class="killer-body">
      <div class="killer-row">
        <button class="killer-primary" :disabled="!speechSupported || requestingMic" @click="toggleVoice">{{ listening ? '停止录音' : requestingMic ? '申请麦克风权限中…' : '开始语音速记' }}</button>
        <span v-if="!speechSupported" class="killer-note">当前浏览器不支持语音识别，可直接打字粘贴</span>
        <span v-else-if="requestingMic" class="killer-note">请在浏览器弹窗里点「允许」使用麦克风</span>
        <span v-else-if="listening" class="killer-note">正在听…说完点停止</span>
      </div>
      <textarea v-model="transcript" rows="3" class="killer-input" placeholder="语音转文字会出现在这里，也可以直接输入：明天记得交周报。然后想到一个选题灵感"></textarea>
      <button class="killer-primary" :disabled="busy || !transcript.trim()" @click="previewVoice">拆分收集/待办</button>
      <div v-if="voiceResult" class="killer-preview">
        <p v-if="voiceResult.captures.length">收集：{{ voiceResult.captures.join('；') }}</p>
        <p v-if="voiceResult.todos.length">待办：{{ voiceResult.todos.map(t => `${t.when === 'tomorrow' ? '明天' : '今天'} ${t.title}`).join('；') }}</p>
        <button class="killer-primary" :disabled="busy" @click="confirmVoice">确认保存</button>
      </div>
    </div>

    <!-- 5 失控救援 -->
    <div v-if="tab === 'rescue'" class="killer-body">
      <p class="killer-note">计划全乱了？一键把积压安排压缩成最小版或顺延明天，重新排好。</p>
      <button class="killer-primary" :disabled="busy" @click="previewRescue">救我：生成救援方案</button>
      <div v-if="rescueItems.length" class="killer-preview">
        <p v-for="p in rescueItems" :key="p.blockId">{{ p.title }}：{{ p.from }} → <b>{{ p.to }}</b>（{{ p.reason }}）</p>
        <button class="killer-primary" :disabled="busy" @click="confirmRescue">确认执行救援</button>
      </div>
      <EmptyState v-else-if="rescueChecked" compact mark="✓" title="今天没有积压安排" description="状态很好，不用救援。按今天的安排往前走，或者开始一块专注。" primary-label="开始一块专注" primary-to="/focus?workspace=1" />
    </div>

    <p v-if="msg" class="killer-msg">{{ msg }}</p>
    <NextActionCard v-if="lastNext" :action="lastNext" class="killer-next" />
  </section>
</template>

<script setup>
import { ref } from 'vue'
import { goalPlanPreview, goalPlanConfirm, importSchedulePreview, importScheduleConfirm, voicePreview, voiceConfirm, rescuePreview, rescueConfirm } from '@/api/workbench.js'
import EmptyState from '@/components/EmptyState.vue'
import NextActionCard from '@/components/NextActionCard.vue'
import { ensureMicrophonePermission, getSpeechRecognition } from '@/utils/voice.js'

const tabs = [
  { key: 'goal', label: '一句话生成计划' },
  { key: 'import', label: '截图/文件转日程' },
  { key: 'voice', label: '语音速记' },
  { key: 'rescue', label: '失控救援' }
]
const tab = ref('goal'); const busy = ref(false); const msg = ref('')
const goal = ref(''); const days = ref(90); const minutes = ref(60)
const planPreview = ref(null); const planSource = ref(''); const planDegraded = ref('')
const importText = ref(''); const importItems = ref([]); const importSelected = ref([]); const hasImage = ref(false)
const transcript = ref(''); const voiceResult = ref(null); const listening = ref(false); const requestingMic = ref(false)
const rescueItems = ref([]); const rescueChecked = ref(false)
const lastNext = ref(null)
const SpeechRecognition = getSpeechRecognition()
const speechSupported = !!SpeechRecognition
let recognition = null

const notifyScheduleChanged = (source) => window.dispatchEvent(new CustomEvent('habitlearner:schedule-changed', { detail: { source } }))
const unwrap = (r) => { if (!r?.success) throw new Error(r?.error || r?.message || '操作失败'); return r }
const run = async (fn) => { busy.value = true; msg.value = ''; try { await fn() } catch (e) { msg.value = e?.response?.data?.error || e?.message || '操作失败' } finally { busy.value = false } }

const previewGoal = () => run(async () => {
  const r = unwrap(await goalPlanPreview({ goal: goal.value, days: days.value, minutesPerDay: minutes.value }))
  planPreview.value = r.data.preview;
  lastNext.value = r.data?.nextAction || null; planSource.value = r.data.source; planDegraded.value = r.data.degraded || ''; msg.value = r.message
})
const confirmGoal = () => run(async () => {
  const r = unwrap(await goalPlanConfirm(planPreview.value))
  msg.value = `${r.message}（计划#${r.data.planId}，时间块${r.data.scheduledBlocks}个）`
  lastNext.value = r.data?.nextAction || null
  planPreview.value = null
  notifyScheduleChanged('goal-confirm')
})
const onFile = async (e) => {
  const file = e.target.files?.[0]; if (!file) return
  if (file.type.startsWith('image/')) { hasImage.value = true; msg.value = '已选择图片，点「识别日程」试试（需视觉模型）'; return }
  hasImage.value = false; importText.value = await file.text()
}
const previewImport = () => run(async () => {
  const r = unwrap(await importSchedulePreview({ text: importText.value, hasImage: hasImage.value }))
  hasImage.value = false; importItems.value = r.data.items; importSelected.value = r.data.items.map((_, i) => i); msg.value = r.message
})
const confirmImport = () => run(async () => {
  const r = unwrap(await importScheduleConfirm(importSelected.value.map(i => importItems.value[i])))
  msg.value = r.message; importItems.value = []; importSelected.value = []
  notifyScheduleChanged('import-confirm')
})
const toggleVoice = async () => {
  if (listening.value) { recognition?.stop(); return }
  if (requestingMic.value) return
  // 先主动申请麦克风权限（弹浏览器权限框），允许后再启动识别
  requestingMic.value = true; msg.value = ''
  const perm = await ensureMicrophonePermission()
  requestingMic.value = false
  if (!perm.ok) { msg.value = `${perm.title}：${perm.description}`; return }
  recognition = new SpeechRecognition()
  recognition.lang = 'zh-CN'; recognition.interimResults = true; recognition.continuous = true
  recognition.onresult = (e) => { transcript.value = Array.from(e.results).map(r => r[0].transcript).join('') }
  recognition.onend = () => { listening.value = false }
  recognition.onerror = (e) => { listening.value = false; msg.value = (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') ? '未允许麦克风权限：点地址栏左侧锁/设置图标 → 网站设置 → 麦克风改为「允许」，刷新后再试' : '语音识别出错，可直接打字' }
  try { recognition.start(); listening.value = true } catch { listening.value = false; msg.value = '语音识别启动失败，可直接打字' }
}
const previewVoice = () => run(async () => {
  const r = unwrap(await voicePreview(transcript.value))
  voiceResult.value = r.data; msg.value = r.message
})
const confirmVoice = () => run(async () => {
  const r = unwrap(await voiceConfirm(voiceResult.value))
  msg.value = r.message; voiceResult.value = null; transcript.value = ''
  notifyScheduleChanged('voice-confirm')
})
const previewRescue = () => run(async () => {
  const r = unwrap(await rescuePreview())
  rescueItems.value = r.data.proposals; rescueChecked.value = true; msg.value = r.message
  lastNext.value = r.data?.nextAction || null
})
const confirmRescue = () => run(async () => {
  const r = unwrap(await rescueConfirm(rescueItems.value))
  msg.value = r.message; rescueItems.value = []
  lastNext.value = r.data?.nextAction || null
  notifyScheduleChanged('rescue-confirm')
})
</script>

<style scoped>
/* 全站 token 玻璃拟态:表面/边框/阴影/模糊来自 main.css .workbench-panel,
   颜色全部走 --workbench-* 变量,html.dark 自动切换,不再写死深色底 */
.killer-panel { padding: 1rem; color: var(--workbench-text); }
@media (min-width: 640px) { .killer-panel { padding: 1.25rem; } }
@media (min-width: 1024px) { .killer-panel { padding: 1.5rem; } }
.killer-head { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 0.5rem; }
.killer-head h2 { font-size: 1.0625rem; font-weight: 700; letter-spacing: -0.02em; }
.killer-head span { font-size: 0.75rem; color: var(--workbench-text-muted); }
.killer-tabs { display: flex; gap: 0.5rem; flex-wrap: wrap; margin: 1rem 0; }
.killer-tabs button { min-height: 2.75rem; padding: 0 1rem; border-radius: 999px; border: 1px solid var(--workbench-border); background: var(--workbench-surface-muted); color: var(--workbench-text-muted); cursor: pointer; font-size: 0.8125rem; font-weight: 600; transition: background var(--workbench-motion-duration) var(--workbench-ease), color var(--workbench-motion-duration) var(--workbench-ease), border-color var(--workbench-motion-duration) var(--workbench-ease); }
.killer-tabs button:hover { color: var(--workbench-text); border-color: rgb(var(--workbench-accent-rgb) / 0.35); }
.killer-tabs button.active { background: var(--workbench-text); border-color: var(--workbench-text); color: var(--workbench-page); font-weight: 700; }
.killer-body { display: grid; gap: 0.75rem; }
.killer-row { display: flex; gap: 0.625rem; align-items: center; flex-wrap: wrap; }
.killer-row label { display: inline-flex; align-items: center; gap: 0.375rem; font-size: 0.8125rem; color: var(--workbench-text-muted); }
.killer-input { width: 100%; min-height: 2.75rem; padding: 0.625rem 0.875rem; border-radius: 0.75rem; border: 1px solid var(--workbench-border); background: var(--workbench-surface-muted); color: var(--workbench-text); font-size: 0.875rem; outline: none; transition: border-color var(--workbench-motion-duration) var(--workbench-ease), box-shadow var(--workbench-motion-duration) var(--workbench-ease); }
.killer-input:focus, .killer-num:focus { border-color: rgb(var(--workbench-accent-rgb) / 0.55); box-shadow: 0 0 0 3px rgb(var(--workbench-accent-rgb) / 0.16); }
.killer-input.grow { flex: 1; min-width: 200px; width: auto; }
.killer-input::placeholder { color: var(--workbench-text-muted); }
.killer-num { width: 4.5rem; min-height: 2.75rem; padding: 0.5rem; border-radius: 0.75rem; border: 1px solid var(--workbench-border); background: var(--workbench-surface-muted); color: var(--workbench-text); outline: none; }
.killer-primary { justify-self: start; min-height: 2.75rem; padding: 0 1.25rem; border-radius: 999px; background: var(--workbench-text); color: var(--workbench-page); font-weight: 700; font-size: 0.875rem; border: none; cursor: pointer; box-shadow: inset 0 1px 0 color-mix(in srgb, var(--workbench-glass-highlight) 62%, transparent); transition: transform var(--workbench-motion-duration) var(--workbench-ease), opacity var(--workbench-motion-duration) var(--workbench-ease); }
.killer-row .killer-primary { margin-top: 0; }
.killer-primary:hover:not(:disabled) { transform: translateY(-1px); opacity: 0.92; }
.killer-primary:active:not(:disabled) { transform: scale(0.98); }
.killer-primary:disabled { opacity: 0.4; cursor: not-allowed; }
.killer-preview { padding: 1rem; border-radius: calc(var(--workbench-radius) - 0.35rem); border: 1px solid var(--workbench-border); background: var(--workbench-surface-muted); font-size: 0.875rem; line-height: 1.65; display: grid; gap: 0.5rem; }
.killer-preview em { color: var(--workbench-text-muted); font-style: normal; font-size: 0.75rem; }
.killer-preview summary { cursor: pointer; font-weight: 600; }
.killer-check { display: flex; gap: 0.5rem; align-items: center; min-height: 2.75rem; cursor: pointer; }
.killer-file { display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 1rem; border-radius: 999px; border: 1px dashed rgb(var(--workbench-accent-rgb) / 0.45); color: var(--workbench-text-muted); cursor: pointer; font-size: 0.8125rem; font-weight: 600; }
.killer-file:hover { color: var(--workbench-text); }
.killer-note { font-size: 0.8125rem; color: var(--workbench-text-muted); }
.killer-next { margin-top: 0.75rem; }
.killer-msg { margin-top: 0.75rem; font-size: 0.8125rem; font-weight: 600; color: var(--workbench-accent); }
/* 14px inputs trigger iOS focus zoom */
@media (max-width: 767px) { .killer-input, .killer-num { font-size: 1rem; } }
</style>
