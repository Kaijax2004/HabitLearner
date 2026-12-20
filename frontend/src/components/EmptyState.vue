<!--
  通用空状态：告诉小白「这里为什么空、空着正不正常、下一步点哪」。
  用法：<EmptyState title="还没有计划" description="…" primary-label="生成我的 7 天计划" primary-to="/onboarding" />
  primary-to / secondary-to 给路由则渲染链接；不给则 emit('primary'/'secondary') 由父组件处理。
  steps: 可选的「接下来会发生什么」小清单（字符串数组）。
-->
<template>
  <div class="empty-state" :class="{ 'is-compact': compact }" role="status">
    <span class="empty-state-mark" aria-hidden="true">{{ mark }}</span>
    <h3>{{ title }}</h3>
    <p v-if="description">{{ description }}</p>
    <ol v-if="steps.length" class="empty-state-steps">
      <li v-for="(s, i) in steps" :key="i"><span>{{ i + 1 }}</span>{{ s }}</li>
    </ol>
    <div v-if="primaryLabel || secondaryLabel" class="empty-state-actions">
      <RouterLink v-if="primaryLabel && primaryTo" class="empty-state-btn is-primary" :to="primaryTo">{{ primaryLabel }}</RouterLink>
      <button v-else-if="primaryLabel" type="button" class="empty-state-btn is-primary" @click="$emit('primary')">{{ primaryLabel }}</button>
      <RouterLink v-if="secondaryLabel && secondaryTo" class="empty-state-btn" :to="secondaryTo">{{ secondaryLabel }}</RouterLink>
      <button v-else-if="secondaryLabel" type="button" class="empty-state-btn" @click="$emit('secondary')">{{ secondaryLabel }}</button>
    </div>
    <slot />
  </div>
</template>

<script setup>
defineProps({
  mark: { type: String, default: '○' },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  steps: { type: Array, default: () => [] },
  primaryLabel: { type: String, default: '' },
  primaryTo: { type: [String, Object], default: '' },
  secondaryLabel: { type: String, default: '' },
  secondaryTo: { type: [String, Object], default: '' },
  compact: { type: Boolean, default: false }
})
defineEmits(['primary', 'secondary'])
</script>

<style scoped>
.empty-state { display: grid; justify-items: center; gap: 10px; text-align: center;
  border: 1px dashed var(--workbench-border, rgba(127,127,127,.4)); border-radius: var(--radius-lg);
  padding: 28px 22px; color: var(--workbench-text, inherit); }
.empty-state-mark { display: grid; place-items: center; width: 48px; height: 48px; border-radius: 999px;
  border: 1px solid var(--workbench-border, rgba(127,127,127,.4)); font-size: 20px; opacity: .75; }
.empty-state h3 { margin: 0; font-size: 17px; }
.empty-state p { margin: 0; max-width: 34em; line-height: 1.8; font-size: 14px; color: var(--workbench-text-muted, #5c5952); }
.empty-state-steps { list-style: none; margin: 4px 0 0; padding: 0; display: grid; gap: 6px;
  text-align: left; font-size: 14px; line-height: 1.6; color: var(--workbench-text-muted, #5c5952); }
.empty-state-steps li { display: flex; gap: 9px; align-items: baseline; }
.empty-state-steps span { flex: none; display: inline-grid; place-items: center; width: 20px; height: 20px;
  border-radius: 999px; border: 1px solid currentColor; font-size: 11px; transform: translateY(3px); }
.empty-state-actions { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; margin-top: 6px; }
.empty-state-btn { display: inline-flex; align-items: center; min-height: 44px; padding: 10px 20px;
  border-radius: 999px; border: 1px solid var(--workbench-border, rgba(127,127,127,.4));
  background: transparent; color: inherit; font-weight: 700; font-size: 14px;
  text-decoration: none; cursor: pointer; }
.empty-state.is-compact { padding: 18px 16px; gap: 7px; border-radius: var(--radius-lg); }
.empty-state.is-compact .empty-state-mark { width: 36px; height: 36px; font-size: 16px; }
.empty-state.is-compact h3 { font-size: 15px; }
.empty-state-btn.is-primary { background: var(--workbench-text, var(--ink)); color: var(--workbench-page, var(--paper)); border-color: transparent; }
</style>
