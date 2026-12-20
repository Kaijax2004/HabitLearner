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
      <div class="bb-focus-tile"><strong>{{ board.focusMinutes || 0 }} 分</strong><span>今日专注 · 点击进入工作台 →</span></div>
    </div>
    <ol v-if="board.priorities?.length" class="bb-priorities">
      <li v-for="(item, i) in board.priorities.slice(0, 3)" :key="item.id || i"><b>{{ i + 1 }}</b>{{ item.title }}</li>
    </ol>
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
const props = defineProps({ board: { type: Object, default: () => ({}) }, updatingId: { type: [Number, String], default: null } })
defineEmits(['open-focus', 'open-review-cards', 'open-captures', 'complete-block', 'postpone-block', 'focus-block'])
const pendingBlocks = computed(() => (props.board.scheduleBlocks || []).filter(b => !['completed', 'skipped'].includes(b.status)).slice(0, 5))
const headline = computed(() => props.board.priorities?.length ? `先打这 ${Math.min(3, props.board.priorities.length)} 件` : '先定今日 3 件要事')
</script>

<style scoped>
.battle-board{border:1px solid var(--border,#e5ded2);border-radius:var(--radius-lg);padding:20px;margin:16px 0;background:var(--card,#fffdf8);cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.battle-board:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.bb-focus-tile{border-color:var(--ink) !important}
header{display:flex;justify-content:space-between;align-items:center;gap:12px}
header p{margin:0;font-size:12px;letter-spacing:.18em;opacity:.65}
h2{margin:4px 0 0;font-size:22px}
.bb-focus{min-height:44px;padding:0 20px;border-radius:999px;border:0;background:var(--ink);color:var(--white);font-weight:700;cursor:pointer}
.bb-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:16px 0}
.bb-grid>*{display:grid;gap:2px;text-align:left;padding:14px;border-radius:var(--radius-md);border:1px solid var(--border,#e5ded2);background:transparent;color:inherit;font:inherit}
.bb-grid button{cursor:pointer}.bb-grid strong{font-size:20px}.bb-grid span{font-size:12px;opacity:.65}
.bb-priorities{margin:0 0 12px;padding:0;list-style:none;display:grid;gap:8px}
.bb-priorities li{display:flex;gap:10px;align-items:center;font-weight:600}
.bb-priorities b{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:var(--ink);color:var(--white);font-size:12px}
.bb-blocks{margin:0;padding:0;list-style:none;display:grid;gap:8px}
.bb-blocks li{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.bb-actions{display:flex;gap:6px}
.bb-actions button{min-height:36px;padding:0 12px;border-radius:999px;border:1px solid var(--border,#ddd);background:transparent;color:inherit;cursor:pointer}
.bb-empty{opacity:.65;margin:0}
@media(max-width:640px){.bb-grid{grid-template-columns:repeat(2,1fr)}}
</style>
