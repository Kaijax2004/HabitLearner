<template>
  <Teleport to="body">
    <Transition name="route-progress">
      <div v-if="isRouteLoading" class="route-loading-line" aria-hidden="true">
        <span></span>
      </div>
    </Transition>
    <Transition name="route-veil">
      <div v-if="isRouteLoading" class="route-loading-veil" role="status" aria-live="polite">
        <div class="route-loading-stage">
          <div class="route-loading-orbit">
            <span class="route-loading-ring"></span>
            <span class="route-loading-satellite"></span>
            <img class="route-loading-mark" src="/favicon.png" alt="" />
          </div>
          <div class="route-loading-brand">
            <span class="route-loading-name">习知</span>
            <span class="route-loading-sub">HabitLearner</span>
          </div>
          <p class="route-loading-text">{{ routeLoadingText }}</p>
          <div class="route-loading-bar" aria-hidden="true"><span></span></div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { useRouteLoading } from '@/composables/useRouteLoading'

const { isRouteLoading, routeLoadingText } = useRouteLoading()
</script>

<style scoped>
.route-loading-line {
  pointer-events: none;
  position: fixed;
  left: 0;
  right: 0;
  top: 0;
  z-index: 9999;
  height: 2px;
  overflow: hidden;
  background: color-mix(in srgb, var(--workbench-border, #e4e4e7) 60%, transparent);
}

.route-loading-line span {
  display: block;
  height: 100%;
  width: 42%;
  border-radius: 999px;
  background: var(--workbench-accent, var(--copper-soft));
  animation: route-line 1.1s var(--ease-out) infinite;
}

.route-loading-veil {
  pointer-events: none;
  position: fixed;
  inset: 0;
  z-index: 9998;
  display: grid;
  place-items: center;
  background: rgba(250, 250, 249, 0.78);
  backdrop-filter: blur(18px) saturate(150%);
  -webkit-backdrop-filter: blur(18px) saturate(150%);
}

.dark .route-loading-veil {
  background: rgba(14, 14, 13, 0.78);
}

.route-loading-stage {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.85rem;
  transform: translateY(-4vh);
  transition: transform var(--motion-base) var(--ease-out);
}

.route-loading-orbit {
  position: relative;
  width: 64px;
  height: 64px;
  display: grid;
  place-items: center;
}

.route-loading-ring {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--workbench-accent, var(--copper-soft)) 28%, transparent);
}

.route-loading-satellite {
  position: absolute;
  inset: 0;
  animation: route-orbit 1.5s linear infinite;
}

.route-loading-satellite::before {
  content: '';
  position: absolute;
  top: -2.5px;
  left: 50%;
  width: 5px;
  height: 5px;
  margin-left: -2.5px;
  border-radius: 999px;
  background: var(--workbench-accent, var(--copper-soft));
  box-shadow: 0 0 8px color-mix(in srgb, var(--workbench-accent, var(--copper-soft)) 55%, transparent);
}

.route-loading-mark {
  width: 34px;
  height: 34px;
  border-radius: var(--radius-md);
  animation: route-mark 1.8s ease-in-out infinite;
}

.route-loading-brand {
  display: flex;
  align-items: baseline;
  gap: 0.45rem;
}

.route-loading-name {
  font-size: 1rem;
  font-weight: 700;
  color: var(--workbench-text, var(--ink));
}

.route-loading-sub {
  font-size: 0.72rem;
  font-weight: 500;
  color: color-mix(in srgb, var(--workbench-text, var(--ink)) 52%, transparent);
}

.route-loading-text {
  margin: 0;
  font-size: 0.78rem;
  font-weight: 500;
  color: color-mix(in srgb, var(--workbench-text, var(--ink)) 68%, transparent);
}

.route-loading-bar {
  width: 132px;
  height: 2px;
  overflow: hidden;
  border-radius: 999px;
  background: color-mix(in srgb, var(--workbench-border, #e4e4e7) 70%, transparent);
}

.route-loading-bar span {
  display: block;
  height: 100%;
  width: 36%;
  border-radius: 999px;
  background: var(--workbench-accent, var(--copper-soft));
  animation: route-bar 1.2s var(--ease-out) infinite;
}

.route-progress-enter-active,
.route-progress-leave-active {
  transition: opacity var(--motion-fast) ease;
}

.route-progress-enter-from,
.route-progress-leave-to {
  opacity: 0;
}

.route-veil-enter-active {
  transition: opacity var(--motion-base) ease;
}

.route-veil-leave-active {
  transition: opacity var(--motion-base) ease;
}

.route-veil-enter-from,
.route-veil-leave-to {
  opacity: 0;
}

.route-veil-enter-from .route-loading-stage {
  transform: translateY(-4vh) scale(0.97);
}

@keyframes route-line {
  0% { transform: translateX(-120%); }
  58% { transform: translateX(78%); }
  100% { transform: translateX(245%); }
}

@keyframes route-orbit {
  to { transform: rotate(360deg); }
}

@keyframes route-mark {
  0%, 100% { transform: scale(0.96); opacity: 0.88; }
  50% { transform: scale(1); opacity: 1; }
}

@keyframes route-bar {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(380%); }
}

@media (prefers-reduced-motion: reduce) {
  .route-loading-line span,
  .route-loading-satellite,
  .route-loading-mark,
  .route-loading-bar span {
    animation: none;
  }

  .route-veil-enter-from .route-loading-stage {
    transform: translateY(-4vh);
  }
}
</style>
