<script setup>
/**
 * AppIcon — single icon entry point (Lucide, ISC).
 * Spec: 24px grid, stroke 1.75, round caps/joins, currentColor.
 * Sizes follow the type scale: 14 inline, 16 control, 18 nav, 20 feature.
 * Do not add emoji or hand-drawn inline SVG for UI actions; add the
 * Lucide icon to the map below instead.
 */
import { computed } from 'vue'
import {
  Check, X, TriangleAlert, Info, ChevronDown, ChevronRight, Plus, Search,
  Settings, Calendar, Flame, Target, Timer, BookOpen, ChartColumn,
  CircleCheck, Clock, Sparkles, Trash2, Pencil, ArrowRight, Bell, User,
  Home, ListTodo, NotebookPen, Repeat, Trophy, Zap,
} from '@lucide/vue'

const icons = {
  check: Check, x: X, warning: TriangleAlert, info: Info,
  'chevron-down': ChevronDown, 'chevron-right': ChevronRight,
  plus: Plus, search: Search, settings: Settings, calendar: Calendar,
  flame: Flame, target: Target, timer: Timer, 'book-open': BookOpen,
  chart: ChartColumn, 'circle-check': CircleCheck, clock: Clock,
  sparkles: Sparkles, trash: Trash2, pencil: Pencil,
  'arrow-right': ArrowRight, bell: Bell, user: User, home: Home,
  'list-todo': ListTodo, 'notebook-pen': NotebookPen, repeat: Repeat,
  trophy: Trophy, zap: Zap,
}

const props = defineProps({
  name: { type: String, required: true },
  size: { type: [Number, String], default: 16 },
  strokeWidth: { type: [Number, String], default: 1.75 },
})
const component = computed(() => icons[props.name] || Info)
</script>

<template>
  <component
    :is="component"
    :size="size"
    :stroke-width="strokeWidth"
    aria-hidden="true"
    focusable="false"
  />
</template>
