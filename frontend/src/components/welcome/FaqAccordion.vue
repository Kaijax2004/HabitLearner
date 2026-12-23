<template>
  <div class="faq-accordion">
    <div v-for="(item, i) in faqs" :key="item.q" class="faq-item">
      <h3 class="faq-heading">
        <button
          type="button"
          class="faq-button"
          :aria-expanded="openIndex === i"
          :aria-controls="`faq-panel-${i}`"
          :id="`faq-button-${i}`"
          @click="toggle(i)"
        >
          <span class="faq-question">{{ item.q }}</span>
          <span class="faq-chevron" :class="{ open: openIndex === i }" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
          </span>
        </button>
      </h3>
      <div
        :id="`faq-panel-${i}`"
        class="faq-collapse"
        :class="{ open: openIndex === i }"
        role="region"
        :aria-labelledby="`faq-button-${i}`"
      >
        <div class="faq-collapse-inner">
          <p class="faq-answer">{{ item.a }}</p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'

defineProps({
  faqs: { type: Array, required: true }
})

const openIndex = ref(-1)
const toggle = (i) => {
  openIndex.value = openIndex.value === i ? -1 : i
}
</script>

<style scoped>
.faq-accordion {
  margin-top: 28px;
  border-top: 1px solid var(--w-line, rgba(24,24,27,.12));
}
.faq-item { border-bottom: 1px solid var(--w-line, rgba(24,24,27,.12)); }
.faq-heading { margin: 0; }
.faq-button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  width: 100%;
  min-height: 56px;
  padding: 16px 4px;
  border: 0;
  background: transparent;
  cursor: pointer;
  font: inherit;
  text-align: left;
  color: var(--w-ink, var(--ink));
}
.faq-question {
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
  font-size: 17px;
  line-height: 1.5;
  letter-spacing: -.01em;
}
.faq-chevron {
  flex: none;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 999px;
  border: 1px solid var(--w-line, rgba(24,24,27,.12));
  color: var(--w-muted, var(--ink-soft));
  transition: transform var(--motion-base) var(--ease-out), color var(--motion-fast) ease, border-color var(--motion-fast) ease;
}
.faq-chevron.open { transform: rotate(180deg); color: var(--w-accent, var(--accent-strong)); }
.faq-button:hover .faq-chevron { border-color: var(--w-accent, var(--accent-strong)); }
.faq-button:focus-visible { outline: 2px solid var(--w-focus, var(--accent-strong)); outline-offset: 2px; }
.faq-collapse {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows var(--motion-base) var(--ease-out);
}
.faq-collapse.open { grid-template-rows: 1fr; }
.faq-collapse-inner { overflow: hidden; min-height: 0; }
.faq-answer {
  margin: 0;
  padding: 0 44px 22px 4px;
  max-width: 52em;
  color: var(--w-muted, var(--ink-soft));
  line-height: 1.85;
  font-size: 15px;
}
@media (prefers-reduced-motion: reduce) {
  .faq-collapse, .faq-chevron { transition: none; }
}
</style>
