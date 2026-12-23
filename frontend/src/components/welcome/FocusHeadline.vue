<template>
  <h1 class="focus-headline" aria-label="计划崩了，也能被捞回来。">
    <span aria-hidden="true">
      <template v-for="(word, i) in words" :key="word">
        <span
          class="fh-word"
          :class="{ focused: active && focusIndex === i, dimmed: active && focusIndex !== i }"
        ><i class="fh-corner tl"></i><i class="fh-corner tr"></i><i class="fh-corner bl"></i><i class="fh-corner br"></i>{{ word }}</span><br v-if="i === 1">
      </template>
    </span>
  </h1>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps({
  paused: { type: Boolean, default: false }
})

const words = ['计划', '崩了，', '也能被', '捞回来。']
const focusIndex = ref(0)
const reduced = typeof window !== 'undefined'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches
const active = computed(() => !props.paused && !reduced)

let timer = 0
function startCycle() {
  stopCycle()
  if (!active.value) return
  timer = window.setInterval(() => {
    focusIndex.value = (focusIndex.value + 1) % words.length
  }, 1100)
}
function stopCycle() {
  if (timer) window.clearInterval(timer)
  timer = 0
}

watch(active, startCycle)
onMounted(startCycle)
onBeforeUnmount(stopCycle)
</script>

<style scoped>
.focus-headline {
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", "Iowan Old Style", serif;
  font-size: clamp(42px, 6.8vw, 82px);
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.16;
  margin: 0;
  color: var(--w-ink);
}
.fh-word {
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", "Iowan Old Style", serif;
  position: relative;
  display: inline-block;
  padding: 0.04em 0.1em;
  transition: opacity var(--motion-slow) ease-in-out, color var(--motion-slow) ease-in-out;
}
.fh-word.dimmed { opacity: 0.36; }
.fh-corner {
  position: absolute;
  width: 0.22em;
  height: 0.22em;
  opacity: 0;
  transition: opacity var(--motion-slow) ease-in-out;
  pointer-events: none;
}
.fh-corner.tl { top: -0.04em; left: -0.02em; border-top: 2px solid var(--w-accent); border-left: 2px solid var(--w-accent); }
.fh-corner.tr { top: -0.04em; right: -0.02em; border-top: 2px solid var(--w-accent); border-right: 2px solid var(--w-accent); }
.fh-corner.bl { bottom: -0.04em; left: -0.02em; border-bottom: 2px solid var(--w-accent); border-left: 2px solid var(--w-accent); }
.fh-corner.br { bottom: -0.04em; right: -0.02em; border-bottom: 2px solid var(--w-accent); border-right: 2px solid var(--w-accent); }
.fh-word.focused .fh-corner { opacity: 1; }
@media (prefers-reduced-motion: reduce) {
  .fh-word, .fh-corner { transition: none; }
}
</style>
