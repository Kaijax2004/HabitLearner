<template>
  <!-- 专注两级结构第一级：整块点击进入专注工作台（不怕误点）；块内其它功能按钮 stop 冒泡，各走各的 -->
  <section
    class="battle-board"
    aria-label="今日作战台，点击进入专注工作台"
    title="点击进入专注工作台"
    tabindex="0"
    @click="$emit('open-focus')"
    @keydown.enter.self.prevent="$emit('open-focus')"
    @keydown.space.self.prevent="$emit('open-focus')"
  >
    <header>
      <div><p>今日作战台</p><h2>{{ headline }}</h2></div>
      <button type="button" class="bb-focus" @click.stop="$emit('open-focus')">进入专注工作台</button>
    </header>
    <div class="bb-grid">
      <button type="button" @click.stop="$emit('open-review-cards')"><strong>{{ board.reviewDueCount || 0 }}</strong><span>复习到期</span></button>
      <button type="button" @click.stop="$emit('open-captures')"><strong>{{ board.pendingCaptureCount || 0 }}</strong><span>收集待整理</span></button>
      <div><strong>{{ board.habitCompleted || 0 }}/{{ board.habitTotal || 0 }}</strong><span>习惯打卡</span></div>
      <div><strong>{{ board.scheduleCompleted || 0 }}/{{ board.scheduleTotal || 0 }}</strong><span>今日计划块</span></div>
      <div class="bb-focus-tile"><strong>{{ board.focusMinutes || 0 }} 分</strong><span>今日专注{{ focusPomodoros ? ` · ${focusPomodoros} 个番茄` : '' }} · 点击进入工作台 →</span></div>
    </div>
    <ul v-if="pendingBlocks.length" class="bb-blocks">
      <li v-for="block in pendingBlocks" :key="block.id">
        <span>{{ block.start_time || '' }} {{ block.title }}</span>
        <span class="bb-actions">
          <button type="button" :disabled="updatingId === block.id" @click.stop="$emit('complete-block', block)">完成</button>
          <button type="button" :disabled="updatingId === block.id" @click.stop="$emit('postpone-block', block)">拖到明天</button>
          <button type="button" @click.stop="$emit('focus-block', block)">专注</button>
        </span>
      </li>
    </ul>
    <p v-else class="bb-empty">今日计划块已清完，去复习或整理收集箱。</p>
  </section>
</template>

<script setup>
import { computed } from 'vue'
const props = defineProps({ board: { type: Object, default: () => ({}) }, updatingId: { type: [Number, String], default: null }, focusPomodoros: { type: Number, default: 0 } })
defineEmits(['open-focus', 'open-review-cards', 'open-captures', 'complete-block', 'postpone-block', 'focus-block'])
const pendingBlocks = computed(() => (props.board.scheduleBlocks || []).filter(b => !['completed', 'skipped'].includes(b.status)).slice(0, 5))
const pendingCount = computed(() => (props.board.scheduleBlocks || []).filter(b => !['completed', 'skipped'].includes(b.status)).length)
const headline = computed(() => pendingCount.value ? `还有 ${pendingCount.value} 个计划块待推进` : '今日计划块已清完')
</script>

<style scoped>
.battle-board{border:1px solid var(--border,#e4e4e7);border-radius:var(--radius-lg);padding:20px;margin:16px 0;background:var(--card,#ffffff);cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.battle-board:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.bb-focus-tile{border-color:var(--ink) !important}
header{display:flex;justify-content:space-between;align-items:center;gap:12px}
header p{margin:0;font-size:12px;letter-spacing:.18em;opacity:.65}
h2{margin:4px 0 0;font-size:22px}
.bb-focus{min-height:44px;padding:0 20px;border-radius:999px;border:0;background:var(--ink);color:var(--white);font-weight:700;cursor:pointer}
.bb-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(8.5rem,1fr));gap:10px;margin:16px 0}
.bb-grid>*{display:grid;gap:2px;text-align:left;padding:14px;border-radius:var(--radius-md);border:1px solid var(--border,#e4e4e7);background:transparent;color:inherit;font:inherit}
.bb-grid button{cursor:pointer}.bb-grid strong{font-size:20px}.bb-grid span{font-size:12px;opacity:.65}
.bb-blocks{margin:0;padding:0;list-style:none;display:grid;gap:8px}
.bb-blocks li{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.bb-actions{display:flex;gap:6px}
.bb-actions button{min-height:36px;padding:0 12px;border-radius:999px;border:1px solid var(--border,#ddd);background:transparent;color:inherit;cursor:pointer}
.bb-empty{opacity:.65;margin:0}
@media(max-width:640px){.bb-grid{grid-template-columns:repeat(2,1fr)}}
</style>
