<template>
  <!-- 会话级双开关：深度思考 / 联网搜索，随开随关、随会话保存（workspaceAi store）。
       小安面板与计划页 AI 会话共用同一组状态。 -->
  <div class="ai-session-chips" role="group" aria-label="会话开关">
    <button
      type="button"
      class="ai-session-chip"
      :class="{ active: store.deepThinking }"
      :aria-pressed="store.deepThinking"
      title="开启后本会话走深度思考（更慢、更细）"
      @click="store.toggleDeepThinking()"
    >深度思考</button>
    <button
      type="button"
      class="ai-session-chip"
      :class="{ active: store.webSearch }"
      :aria-pressed="store.webSearch"
      title="开启后本会话允许联网搜索（上游不支持时会明示降级）"
      @click="store.toggleWebSearch()"
    >联网搜索</button>
  </div>
</template>

<script setup>
import { useWorkspaceAiStore } from '@/stores/workspaceAi.js'

const store = useWorkspaceAiStore()
</script>

<style scoped>
.ai-session-chips {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
}
.ai-session-chip {
  min-height: 30px;
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid rgba(24, 24, 27, 0.18);
  background: transparent;
  color: rgba(24, 24, 27, 0.66);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background var(--motion-fast) var(--ease-out), color var(--motion-fast) var(--ease-out), border-color var(--motion-fast) var(--ease-out), transform var(--motion-fast) var(--ease-spring);
}
.ai-session-chip:hover { transform: translateY(-1px); }
.ai-session-chip:active { transform: scale(0.97); transition-duration: var(--motion-press); }
.ai-session-chip.active {
  background: var(--ink, #18181b);
  border-color: transparent;
  color: var(--paper, #ffffff);
}
.ai-session-chip:focus-visible {
  outline: 2px solid var(--accent-strong, #18181b);
  outline-offset: 2px;
}
:global(.dark) .ai-session-chip {
  border-color: rgba(255, 255, 255, 0.22);
  color: rgba(250, 250, 250, 0.7);
}
:global(.dark) .ai-session-chip.active {
  background: var(--paper, #ffffff);
  color: var(--ink, #18181b);
}
@media (prefers-reduced-motion: reduce) {
  .ai-session-chip { transition: none; }
  .ai-session-chip:hover { transform: none; }
}
</style>
