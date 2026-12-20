<template>
  <div class="tpl-stack">
    <!-- 发布 -->
    <article class="social-panel">
      <div class="social-panel-head"><h2>发布方案模板</h2></div>
      <p class="social-muted">把习惯/计划组合发布成活模板（自动脱敏），好友一键适配导入，执行数据匿名回流。</p>
      <div class="tpl-form">
        <label>标题<input v-model.trim="form.title" maxlength="100" placeholder="比如：晨间稳住方案" /></label>
        <label>说明（可选）<input v-model.trim="form.description" maxlength="500" placeholder="这个方案适合谁、怎么坚持" /></label>
        <label>受众
          <select v-model="form.audience">
            <option value="mutual">互关好友</option>
            <option value="follower">关注者</option>
            <option value="users">指定好友</option>
            <option value="room">共修房间</option>
          </select>
        </label>
        <div v-if="form.audience === 'users'" class="tpl-pick">
          <span class="social-muted">指定好友（互关）：</span>
          <label v-for="f in friends" :key="f.userId" class="tpl-check">
            <input type="checkbox" :value="f.userId" v-model="form.audienceIds" /> {{ f.nickname || f.username }} @{{ f.username }}
          </label>
          <span v-if="!friends.length" class="social-muted">还没有互关好友</span>
        </div>
        <label v-if="form.audience === 'room'">房间
          <select v-model="form.roomId">
            <option value="">请选择房间</option>
            <option v-for="room in rooms" :key="room.id" :value="room.id">{{ room.name }}</option>
          </select>
        </label>
      </div>
      <div class="tpl-grid">
        <div>
          <h3>选习惯</h3>
          <label v-for="habit in myHabits" :key="habit.id" class="tpl-check">
            <input type="checkbox" :value="habit.id" v-model="form.habitIds" />
            {{ habit.name }}<span class="social-muted">{{ habit.reminderTime ? ` · ${habit.reminderTime}` : '' }}</span>
          </label>
          <p v-if="!myHabits.length" class="social-muted">暂无习惯</p>
        </div>
        <div>
          <h3>选计划块（近 30 天）</h3>
          <label v-for="block in myBlocks" :key="block.id" class="tpl-check">
            <input type="checkbox" :value="block.id" v-model="form.scheduleBlockIds" />
            {{ block.title }}<span class="social-muted"> · {{ block.scheduled_date }}{{ block.start_time ? ` ${block.start_time}` : '' }}</span>
          </label>
          <p v-if="!myBlocks.length" class="social-muted">近 30 天暂无计划块</p>
        </div>
      </div>
      <div v-if="preview" class="tpl-preview">
        <h3>脱敏预览（好友看到的就是这个）</h3>
        <ul>
          <li v-for="(h, i) in preview.structure.habits" :key="'h' + i">习惯 · {{ h.name }} · {{ h.relativeText }} · 目标 {{ h.target }}</li>
          <li v-for="(b, i) in preview.structure.blocks" :key="'b' + i">计划块 · {{ b.title }} · 第 {{ b.dayOffset + 1 }} 天 {{ b.relativeText }} · {{ b.durationMinutes }} 分钟</li>
        </ul>
        <p v-for="(note, i) in preview.stripped" :key="'s' + i" class="social-muted">已脱敏：{{ note }}</p>
      </div>
      <div class="social-inline">
        <button type="button" class="workbench-secondary" :disabled="busy" @click="doPreview">预览脱敏结果</button>
        <button type="button" class="workbench-primary" :disabled="busy || !preview" @click="doPublish">确认发布</button>
      </div>
    </article>

    <!-- 我发布的 + 回流 -->
    <article class="social-panel">
      <div class="social-panel-head"><h2>我发布的方案</h2></div>
      <p v-if="!mine.length" class="social-muted">还没发布过方案。发布后好友在你的主页模板墙或私聊卡片里能看到。</p>
      <ul class="tpl-list">
        <li v-for="tpl in mine" :key="tpl.id">
          <div class="tpl-main">
            <strong>{{ tpl.title }}</strong>
            <span class="social-muted">{{ audienceLabel(tpl.audience) }} · {{ tpl.habitCount }} 个习惯 / {{ tpl.blockCount }} 个计划块{{ tpl.status === 'delisted' ? ' · 已下架' : '' }}</span>
            <span class="tpl-stats">{{ tpl.stats.label }}<template v-if="tpl.stats.weekActive != null"> · 本周活跃 {{ tpl.stats.weekActive }} 人</template><template v-if="tpl.stats.retention7 != null"> · 7 日留存 {{ tpl.stats.retention7 }}%</template></span>
            <span v-if="tpl.stats.thanked?.length" class="social-muted">感谢过你：{{ tpl.stats.thanked.map((u) => `${u.nickname || u.username} @${u.username}`).join('、') }}</span>
          </div>
          <button v-if="tpl.status === 'active'" type="button" class="workbench-secondary social-btn-sm" @click="delist(tpl)">下架</button>
        </li>
      </ul>
    </article>

    <!-- 我在用的 + 收藏 -->
    <article class="social-panel">
      <div class="social-panel-head"><h2>我在用的方案</h2></div>
      <p v-if="!uses.length" class="social-muted">还没导入过朋友的方案。去好友主页模板墙点「用这个方案」，或在私聊里点方案卡片。</p>
      <ul class="tpl-list">
        <li v-for="use in uses" :key="use.templateId">
          <div class="tpl-main">
            <strong>{{ use.title }}</strong>
            <span class="social-muted">方案来自 {{ use.author?.nickname || use.author?.username }} @{{ use.author?.username }}{{ use.status === 'delisted' ? ' · 作者已下架（你的副本保留）' : '' }}</span>
          </div>
          <button type="button" class="workbench-secondary social-btn-sm" :disabled="use.thanked" @click="thank(use)">
            {{ use.thanked ? '已感谢' : '感谢作者' }}
          </button>
        </li>
      </ul>
      <template v-if="favorites.length">
        <h3>收藏的方案</h3>
        <ul class="tpl-list">
          <li v-for="tpl in favorites" :key="tpl.id">
            <div class="tpl-main">
              <strong>{{ tpl.title }}</strong>
              <span class="social-muted">{{ tpl.author?.nickname || tpl.author?.username }} @{{ tpl.author?.username }} · {{ tpl.stats.label }}</span>
            </div>
            <div class="social-inline">
              <button type="button" class="workbench-primary social-btn-sm" @click="adaptId = tpl.id">用这个方案</button>
              <button type="button" class="workbench-secondary social-btn-sm" @click="unfavorite(tpl)">取消收藏</button>
            </div>
          </li>
        </ul>
      </template>
    </article>

    <TemplateAdaptModal v-if="adaptId" :template-id="adaptId" @close="adaptId = null" @imported="loadAll" />
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import {
  previewTemplate, createTemplate, getMyTemplates, getMyTemplateUses, getFavoriteTemplates,
  delistTemplate, unfavoriteTemplate, thankTemplate
} from '@/api/social.js'
import { getHabits } from '@/api/habits.js'
import { listScheduleBlocks } from '@/api/scheduleBlocks.js'
import { useToast } from '@/composables/useToast'
import { confirmDialog } from '@/composables/useGlobalDialog'
import TemplateAdaptModal from './TemplateAdaptModal.vue'

defineProps({
  friends: { type: Array, default: () => [] },
  rooms: { type: Array, default: () => [] }
})
const toast = useToast()
const busy = ref(false)
const myHabits = ref([])
const myBlocks = ref([])
const mine = ref([])
const uses = ref([])
const favorites = ref([])
const preview = ref(null)
const adaptId = ref(null)
const form = reactive({
  title: '', description: '', audience: 'mutual', audienceIds: [], roomId: '',
  habitIds: [], scheduleBlockIds: []
})
const audienceLabel = (a) => ({ mutual: '互关好友可见', follower: '关注者可见', users: '指定好友可见', room: '房间可见' }[a] || a)
const asArray = (data) => {
  if (Array.isArray(data)) return data
  if (data && typeof data === 'object') {
    for (const v of Object.values(data)) if (Array.isArray(v)) return v
  }
  return []
}
const payload = () => ({
  title: form.title, description: form.description || undefined, audience: form.audience,
  audienceIds: form.audience === 'users' ? form.audienceIds : undefined,
  roomId: form.audience === 'room' ? Number(form.roomId) || undefined : undefined,
  habitIds: form.habitIds, scheduleBlockIds: form.scheduleBlockIds
})
const loadAll = async () => {
  const [habits, blocks, mineR, usesR, favR] = await Promise.allSettled([
    getHabits(), listScheduleBlocks({ limit: 100 }), getMyTemplates(), getMyTemplateUses(), getFavoriteTemplates()
  ])
  if (habits.status === 'fulfilled') myHabits.value = asArray(habits.value?.data ?? habits.value)
  if (blocks.status === 'fulfilled') {
    const today = new Date(); const horizon = new Date(Date.now() + 30 * 86400000)
    myBlocks.value = asArray(blocks.value?.data ?? blocks.value)
      .filter((b) => { const d = new Date(b.scheduled_date); return d >= new Date(today.toDateString()) && d <= horizon })
      .slice(0, 30)
  }
  if (mineR.status === 'fulfilled' && mineR.value?.success) mine.value = mineR.value.data
  if (usesR.status === 'fulfilled' && usesR.value?.success) uses.value = usesR.value.data
  if (favR.status === 'fulfilled' && favR.value?.success) favorites.value = favR.value.data
}
const doPreview = async () => {
  busy.value = true
  try {
    const r = await previewTemplate(payload())
    if (!r?.success) { toast.error(r?.error || '预览失败'); return }
    preview.value = r.data
  } finally { busy.value = false }
}
const doPublish = async () => {
  if (!form.title) { toast.error('先填标题'); return }
  busy.value = true
  try {
    const r = await createTemplate(payload())
    if (!r?.success) { toast.error(r?.error || '发布失败'); return }
    toast.success('方案已发布，好友可在你的主页模板墙看到')
    preview.value = null
    form.title = ''; form.description = ''; form.habitIds = []; form.scheduleBlockIds = []
    await loadAll()
  } finally { busy.value = false }
}
const delist = async (tpl) => {
  const ok = await confirmDialog({ title: '下架方案', message: '下架后好友看不到、不能再导入；已导入的副本保留，但断开更新与回流。确定下架？' }).catch(() => false)
  if (!ok) return
  const r = await delistTemplate(tpl.id)
  if (!r?.success) { toast.error(r?.error || '下架失败'); return }
  toast.success('已下架')
  await loadAll()
}
const thank = async (use) => {
  const r = await thankTemplate(use.templateId)
  if (!r?.success) { toast.error(r?.error || '感谢失败'); return }
  toast.success('已实名感谢作者')
  await loadAll()
}
const unfavorite = async (tpl) => {
  await unfavoriteTemplate(tpl.id)
  await loadAll()
}
onMounted(loadAll)
</script>

<style scoped>
.tpl-stack { display: grid; gap: 1rem; }
.tpl-form { display: grid; gap: 0.8rem; margin: 0.8rem 0; }
.tpl-form label { display: grid; gap: 0.35rem; font-size: 0.9rem; }
.tpl-form input, .tpl-form select { padding: 0.6rem 0.8rem; border-radius: var(--radius-md); border: 1px solid var(--workbench-border, var(--sand)); background: transparent; color: inherit; }
.tpl-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 1rem; margin-bottom: 1rem; }
.tpl-grid h3, .tpl-preview h3 { font-size: 0.95rem; margin: 0 0 0.5rem; }
.tpl-check { display: flex; gap: 0.45rem; align-items: center; padding: 0.3rem 0; cursor: pointer; }
.tpl-pick { display: grid; gap: 0.2rem; }
.tpl-preview { border: 1px dashed var(--workbench-border, var(--sand)); border-radius: var(--radius-md); padding: 0.9rem 1rem; margin-bottom: 1rem; }
.tpl-preview ul { margin: 0; padding-left: 1.1rem; display: grid; gap: 0.3rem; }
.tpl-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.7rem; }
.tpl-list li { display: flex; justify-content: space-between; gap: 1rem; align-items: center; border: 1px solid var(--workbench-border, var(--paper-line)); border-radius: var(--radius-md); padding: 0.8rem 0.9rem; }
.tpl-main { display: grid; gap: 0.2rem; }
.tpl-stats { font-size: 0.88rem; }
</style>
