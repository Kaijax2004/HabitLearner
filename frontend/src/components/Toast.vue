<template>
  <div
    data-toast
    class="w-full pointer-events-auto"
    @click="handleClick"
  >
    <div
      :class="[
        'relative overflow-hidden rounded-apple shadow-2xl backdrop-blur-sm border',
        'transform transition-all duration-300 ease-out',
        'ring-1 ring-white/5 dark:ring-white/10',
        typeClasses
      ]"
    >
      <div
        :class="[
          'absolute inset-0 opacity-5',
          typeBackgroundGradient
        ]"
      ></div>

      <div class="relative flex items-start p-4">
        <div
          :class="[
            'flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center mr-3 mt-0.5',
            typeIconBg
          ]"
        >
          <AppIcon v-if="type === 'success'" name="check" :size="16" class="text-white" />
          <AppIcon v-else-if="type === 'error'" name="x" :size="16" class="text-white" />
          <AppIcon v-else-if="type === 'warning'" name="warning" :size="16" class="text-white" />
          <AppIcon v-else name="info" :size="16" class="text-[var(--workbench-accent-foreground,#ffffff)]" />
        </div>

        <div class="flex-1 min-w-0">
          <p :class="['text-sm font-medium leading-5', typeTextColor]">
            {{ message }}
          </p>
          <p v-if="description" :class="['mt-1 text-xs leading-4', typeDescriptionColor]">
            {{ description }}
          </p>
        </div>

        <button
          v-if="actionLabel"
          type="button"
          class="flex-shrink-0 ml-3 px-2.5 py-1 rounded-full text-xs font-semibold bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 transition-opacity hover:opacity-80"
          @click.stop="emit('action')"
        >
          {{ actionLabel }}
        </button>
        <button
          @click.stop="close"
          :class="[
            'flex-shrink-0 ml-3 p-1 rounded-full transition-colors duration-200',
            'hover:bg-white/10 dark:hover:bg-white/10',
            typeCloseButton
          ]"
        >
          <AppIcon name="x" :size="16" />
        </button>
      </div>

      <div
        v-if="duration > 0"
        :class="[
          'absolute bottom-0 left-0 h-1 bg-current opacity-15',
          typeProgressBar
        ]"
        :style="{ width: `${progress}%` }"
      ></div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import AppIcon from './ui/AppIcon.vue'

const props = defineProps({
  type: {
    type: String,
    default: 'info',
    validator: (value) => ['success', 'error', 'warning', 'info'].includes(value)
  },
  message: {
    type: String,
    required: true
  },
  description: {
    type: String,
    default: ''
  },
  duration: {
    type: Number,
    default: 4000
  },
  closable: {
    type: Boolean,
    default: true
  },
  actionLabel: {
    type: String,
    default: ''
  }
})

const emit = defineEmits(['close', 'action'])

const progress = ref(100)
let progressTimer = null

const typeClasses = computed(() => {
  const baseClasses = 'bg-white/95 dark:bg-black/95 border-zinc-200/80 dark:border-zinc-800/80'

  switch (props.type) {
    case 'success':
      return `${baseClasses} ring-success-500/40`
    case 'error':
      return `${baseClasses} ring-error-500/40`
    case 'warning':
      return `${baseClasses} ring-warning-500/40`
    default:
      return `${baseClasses} ring-zinc-300`
  }
})

const typeBackgroundGradient = computed(() => 'bg-zinc-500')

const typeIconBg = computed(() => {
  switch (props.type) {
    case 'success':
      return 'bg-success-600'
    case 'error':
      return 'bg-error-600'
    case 'warning':
      return 'bg-warning-600'
    default:
      return 'bg-[var(--workbench-accent)]'
  }
})

const typeTextColor = computed(() => 'text-zinc-950 dark:text-white')
const typeDescriptionColor = computed(() => 'text-zinc-600 dark:text-zinc-400')
const typeCloseButton = computed(() => 'text-muted-foreground hover:text-zinc-800 dark:hover:text-zinc-200')

const typeProgressBar = computed(() => {
  switch (props.type) {
    case 'success':
      return 'text-success-600'
    case 'error':
      return 'text-error-600'
    case 'warning':
      return 'text-warning-600'
    default:
      return 'text-muted-foreground'
  }
})

const startProgress = () => {
  if (props.duration <= 0) return

  const startTime = Date.now()
  const updateProgress = () => {
    const elapsed = Date.now() - startTime
    const remaining = Math.max(0, props.duration - elapsed)
    progress.value = (remaining / props.duration) * 100

    if (remaining > 0) {
      progressTimer = requestAnimationFrame(updateProgress)
    } else {
      close()
    }
  }

  progressTimer = requestAnimationFrame(updateProgress)
}

const close = () => {
  if (progressTimer) {
    cancelAnimationFrame(progressTimer)
    progressTimer = null
  }

  setTimeout(() => {
    emit('close')
  }, 200)
}

const handleClick = () => {
  if (props.closable) {
    close()
  }
}

onMounted(() => {
  if (props.duration > 0) {
    startProgress()
  }
})

onUnmounted(() => {
  if (progressTimer) {
    cancelAnimationFrame(progressTimer)
  }
})
</script>
