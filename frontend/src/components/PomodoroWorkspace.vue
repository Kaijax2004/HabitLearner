<template>
  <section class="h-full min-h-0">
    <BaseCard padding="small" class="relative h-full overflow-hidden border border-zinc-200/80 bg-white/92 dark:border-zinc-800 dark:bg-zinc-950/78" :hover="false">
      <div class="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-zinc-100/70 to-transparent dark:from-white/[0.04]" />

      <div class="relative flex h-full min-h-0 flex-col gap-3">
        <div class="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div class="min-w-0 space-y-1">
            <div class="flex flex-wrap items-center gap-2 text-body-sm font-medium uppercase tracking-label text-muted-foreground">
              <span>专注工作区</span>
            </div>

            <div>
              <h3 class="text-xl font-semibold tracking-tight text-zinc-950 dark:text-white">番茄钟概览</h3>
              <p class="mt-1 text-xs leading-5 text-muted-foreground">快速开始一轮专注，完整参数与历史记录在专注工作台内管理。</p>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:justify-end">
            <button
              type="button"
              class="rounded-apple-xl border border-zinc-200 bg-white px-3.5 py-2 text-body font-semibold text-zinc-900 shadow-sm transition hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:hover:border-zinc-600"
              @click="openWorkspace"
            >
              打开专注工作台
            </button>

            <button
              type="button"
              class="rounded-2xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-900 transition hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
              @click="openFocusMode"
            >
              全屏专注
            </button>

            <button
              v-if="activeSession"
              type="button"
              class="rounded-apple-xl px-3.5 py-2 text-body font-semibold text-white shadow-sm transition"
              :class="activeSession.status === 'paused'
                ? 'bg-emerald-600 hover:bg-emerald-500'
                : 'bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-100'"
              @click="handlePrimarySessionAction"
            >
              {{ activeSession.status === 'paused' ? '继续专注' : '暂停一下' }}
            </button>

            <button
              v-else
              type="button"
              class="rounded-apple-xl bg-emerald-600 px-3.5 py-2 text-body font-semibold text-white shadow-sm transition hover:bg-emerald-500"
              :disabled="isMutating"
              @click="startSession"
            >
              {{ isMutating ? '启动中...' : '开始番茄' }}
            </button>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-2 xl:grid-cols-4">
          <div
            v-for="card in summaryCards"
            :key="card.label"
            class="rounded-apple-xl border border-zinc-200/80 bg-zinc-50/80 p-3 dark:border-zinc-800 dark:bg-zinc-900/60"
          >
            <p class="text-meta font-medium uppercase tracking-label text-muted-foreground">{{ card.label }}</p>
            <p class="mt-1 text-lg font-semibold tracking-tight text-zinc-950 dark:text-white">{{ card.value }}</p>
            <p class="mt-1 truncate text-meta leading-[1.12rem] text-muted-foreground">{{ card.hint }}</p>
          </div>
        </div>

        <div class="grid min-h-0 flex-1 gap-3 xl:grid-cols-2">
          <div class="flex min-h-0 flex-col gap-3 overflow-hidden rounded-apple-2xl border border-zinc-200/80 bg-zinc-50/80 p-3 dark:border-zinc-800 dark:bg-zinc-900/60">
            <div class="flex items-start justify-between gap-3">
              <div>
                <p class="text-body-sm font-medium uppercase tracking-label text-muted-foreground">快速配置</p>
                <p class="mt-0.5 text-meta leading-[1.15rem] text-muted-foreground">标题和核心时长可直接调整，更多设置在专注工作台内完成。</p>
              </div>
            </div>

            <div class="flex gap-2">
              <input
                v-model="sessionTitleDraft"
                type="text"
                maxlength="255"
                class="min-w-0 flex-1 rounded-2xl border border-zinc-200 bg-white px-3 py-2 text-body text-zinc-950 outline-none transition focus:border-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-white dark:focus:border-white"
                :placeholder="activeSession ? '当前任务标题' : '给这次专注起个标题'"
              />
              <button
                v-if="activeSession"
                type="button"
                class="shrink-0 rounded-2xl border border-zinc-200 bg-white px-3 py-2 text-body font-medium text-zinc-900 transition hover:border-zinc-300 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
                :disabled="!canRenameSession || isMutating"
                @click="renameSession"
              >
                保存标题
              </button>
            </div>
            <p v-if="activeSession" class="text-meta leading-[1.15rem] text-muted-foreground">
              当前会话时长已锁定为 {{ activeSession.focusDurationMinutes }} 分钟；下方修改的是下一轮默认参数，会自动保存。标题修改后点「保存标题」立即生效。
            </p>

            <div class="grid gap-2 md:grid-cols-3">
              <label class="space-y-1 text-body-sm text-zinc-600 dark:text-zinc-300">
                <span>专注时长</span>
                <input v-model.number="preferences.focusDurationMinutes" type="number" min="1" max="180" class="input-token input-token--preview" @change="savePreferencesQuiet" />
              </label>
              <label class="space-y-1 text-body-sm text-zinc-600 dark:text-zinc-300">
                <span>休息时间</span>
                <input v-model.number="preferences.shortBreakDurationMinutes" type="number" min="1" max="60" class="input-token input-token--preview" @change="savePreferencesQuiet" />
              </label>
              <label class="space-y-1 text-body-sm text-zinc-600 dark:text-zinc-300">
                <span>循环次数</span>
                <input v-model.number="preferences.totalCycles" type="number" min="1" max="12" class="input-token input-token--preview" @change="savePreferencesQuiet" />
              </label>
            </div>

            <div class="grid gap-2 lg:grid-cols-2">
              <div class="rounded-apple-xl border border-zinc-200/80 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950/80">
                <p class="text-body-sm font-medium uppercase tracking-label text-muted-foreground">当前状态</p>

                <template v-if="liveSession">
                  <p class="mt-1 truncate text-body font-semibold text-zinc-950 dark:text-white">{{ liveSession.title }}</p>
                  <div class="mt-2 flex flex-wrap items-center gap-1 text-meta text-muted-foreground">
                    <span class="rounded-full bg-zinc-100 px-2.5 py-0.5 dark:bg-zinc-800">{{ liveSession.currentPhaseLabel || '专注中' }}</span>
                    <span class="rounded-full bg-zinc-100 px-2.5 py-0.5 dark:bg-zinc-800">{{ liveSession.completedPomodoros }} / {{ liveSession.totalCycles || preferences.totalCycles }} 轮</span>
                    <span class="rounded-full bg-zinc-100 px-2.5 py-0.5 dark:bg-zinc-800">{{ liveSession.focusDurationMinutes }} 分钟</span>
                  </div>
                  <div class="mt-3 h-2 rounded-full bg-zinc-200 dark:bg-zinc-800">
                    <div class="h-2 rounded-full bg-emerald-500 transition-all duration-300" :style="{ width: `${liveSession.progressPercent}%` }" />
                  </div>
                  <p class="mt-1 text-meta leading-[1.15rem] text-muted-foreground">{{ liveSessionDescription }}</p>
                </template>

                <template v-else>
                  <p class="mt-2 text-body font-semibold text-zinc-950 dark:text-white">准备开始新一轮专注</p>
                  <p class="mt-1 text-meta leading-[1.15rem] text-muted-foreground">点击开始后会直接进入专注工作台，专注记录会自动沉淀。</p>
                </template>
              </div>

              <div class="rounded-apple-xl border border-zinc-200/80 bg-white p-3 text-center dark:border-zinc-800 dark:bg-zinc-950/80">
                <p class="text-body-sm font-medium uppercase tracking-label text-muted-foreground">剩余时间</p>
                <p class="mt-2 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-white">
                  {{ liveSession ? formatDuration(liveSession.remainingSeconds) : formatDuration(preferences.focusDurationMinutes * 60) }}
                </p>
                <p class="mt-1 text-meta leading-[1.15rem] text-muted-foreground">
                  {{ liveSession ? '当前阶段倒计时' : `默认每轮 ${preferences.focusDurationMinutes} 分钟` }}
                </p>
              </div>
            </div>
          </div>

          <div class="flex min-h-0 flex-col gap-3 overflow-hidden rounded-apple-2xl border border-zinc-200/80 bg-zinc-50/80 p-3 dark:border-zinc-800 dark:bg-zinc-900/60">
            <div class="flex items-start justify-between gap-3">
              <div>
                <p class="text-body-sm font-medium uppercase tracking-label text-muted-foreground">7 天趋势</p>
                <p class="mt-0.5 text-meta leading-[1.15rem] text-muted-foreground">快速看看最近一周的专注曲线有没有保持住。</p>
              </div>
              <div class="rounded-full bg-white px-2.5 py-1 text-meta font-medium text-zinc-600 dark:bg-zinc-950/80 dark:text-zinc-300">
                今日 {{ formatFocusMinutes(stats.todayFocusSeconds) }}
              </div>
            </div>

            <div
              v-if="stats.dailyTrend.length"
              class="flex min-h-0 flex-1 items-end gap-1 overflow-hidden rounded-apple-2xl border border-zinc-200/70 bg-white/90 px-2 py-2 dark:border-zinc-800 dark:bg-zinc-950/70"
            >
              <div v-for="item in stats.dailyTrend" :key="item.date" class="flex min-w-0 flex-1 flex-col items-center gap-1">
                <div class="flex h-14 w-full items-end justify-center rounded-2xl bg-zinc-100/80 px-1 dark:bg-zinc-900">
                  <div class="w-full rounded-2xl bg-zinc-950 transition-all duration-300 dark:bg-white" :style="trendBarStyle(item.focusSeconds)" />
                </div>
                <div class="text-center">
                  <p class="text-body-sm font-medium text-zinc-700 dark:text-zinc-200">{{ formatFocusMinutes(item.focusSeconds) }}</p>
                  <p class="mt-0.5 text-meta text-muted-foreground">{{ item.label }}</p>
                </div>
              </div>
            </div>

            <div
              v-else
              class="flex min-h-0 flex-1 items-center justify-center rounded-apple-2xl border border-dashed border-zinc-200 bg-white px-4 py-4 text-center text-meta leading-[1.15rem] text-muted-foreground dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-400"
            >
              开始一轮番茄后，这里会出现你的专注走势。
            </div>
          </div>
        </div>
      </div>
    </BaseCard>

    <Teleport to="body">
      <Transition name="workspace-fade">
        <div v-if="showWorkspace" class="fixed inset-0 z-[90] bg-black/60 px-4 py-4 backdrop-blur-xl lg:px-6 lg:py-6">
          <div class="flex h-full w-full flex-col overflow-hidden rounded-apple-hero border border-white/10 bg-white/94 shadow-apple-xl dark:bg-zinc-950/94">
            <div class="border-b border-zinc-200/80 px-5 py-4 dark:border-zinc-800/80">
              <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div class="space-y-2">
                  <div class="flex items-center gap-2 text-xs font-medium uppercase tracking-label-lg text-muted-foreground">
                    <span>专注工作台</span>
                    <span
                      v-if="liveSession"
                      class="rounded-full border border-zinc-200 px-2.5 py-1 text-meta dark:border-zinc-700"
                    >
                      {{ liveSession.currentPhaseLabel || '专注中' }}
                    </span>
                  </div>

                  <div class="flex flex-col gap-3 lg:flex-row lg:items-center">
                    <input
                      v-model="sessionTitleDraft"
                      type="text"
                      maxlength="255"
                      class="w-full min-w-0 rounded-2xl border border-zinc-200 bg-white px-4 py-3 text-base font-semibold tracking-tight text-zinc-950 outline-none transition focus:border-zinc-900 lg:w-[440px] dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:focus:border-white"
                      placeholder="输入本次专注任务标题"
                    />
                    <button
                      type="button"
                      class="rounded-2xl border border-zinc-200 bg-white px-4 py-3 text-sm font-medium text-zinc-900 transition hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                      :disabled="!canRenameSession || isMutating"
                      @click="renameSession"
                    >
                      保存标题
                    </button>
                  </div>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    class="rounded-2xl bg-zinc-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-100"
                    @click="openFocusMode"
                  >
                    全屏专注
                  </button>
                  <button
                    type="button"
                    class="rounded-2xl border border-zinc-200 bg-white px-4 py-3 text-sm font-medium text-zinc-900 transition hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                    @click="closeWorkspace"
                  >
                    ← 返回
                  </button>
                </div>
              </div>
            </div>

            <div class="min-h-0 flex-1 overflow-y-auto px-5 py-5">
              <div class="grid gap-5 xl:grid-cols-[1fr_1fr]">
                <div class="space-y-5">
                  <BaseCard class="border border-zinc-200/80 bg-zinc-50/80 dark:border-zinc-800 dark:bg-zinc-900/60" :hover="false">
                    <div class="grid gap-6 lg:grid-cols-[1fr_1fr] lg:items-center">
                      <div class="flex items-center justify-center">
                        <div class="timer-shell">
                            <svg viewBox="0 0 220 220" class="h-[280px] w-[280px] max-w-full xl:h-[300px] xl:w-[300px]">
                            <circle cx="110" cy="110" r="92" class="fill-none stroke-zinc-200 dark:stroke-zinc-800" stroke-width="14" />
                            <circle
                              cx="110"
                              cy="110"
                              r="92"
                              class="fill-none stroke-zinc-950 transition-all duration-300 dark:stroke-white"
                              stroke-width="14"
                              stroke-linecap="round"
                              :stroke-dasharray="ringCircumference"
                              :stroke-dashoffset="ringDashOffset"
                              transform="rotate(-90 110 110)"
                            />
                          </svg>

                          <div class="timer-center">
                            <p class="text-sm font-medium uppercase tracking-display text-muted-foreground">
                              {{ liveSession ? (liveSession.currentPhaseLabel || '专注中') : '待开始' }}
                            </p>
                            <p class="mt-3 text-[32px] font-semibold tracking-tight text-zinc-950 dark:text-white">
                              {{ liveSession ? formatDuration(liveSession.remainingSeconds) : formatDuration(preferences.focusDurationMinutes * 60) }}
                            </p>
                            <p class="mt-3 text-sm leading-6 text-muted-foreground">
                              {{ liveSessionDescription }}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div class="space-y-4">
                        <div class="grid gap-3 sm:grid-cols-2">
                          <div class="rounded-apple-2xl border border-zinc-200/80 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950/70">
                            <p class="text-xs font-medium uppercase tracking-label text-muted-foreground">已专注</p>
                            <p class="mt-3 text-3xl font-semibold text-zinc-950 dark:text-white">{{ formatFocusMinutes(liveFocusSeconds) }}</p>
                            <p class="mt-1 text-sm text-muted-foreground">正向累计，刷新页面也不会丢失。</p>
                          </div>

                          <div class="rounded-apple-2xl border border-zinc-200/80 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950/70">
                            <p class="text-xs font-medium uppercase tracking-label text-muted-foreground">番茄累计</p>
                            <p class="mt-3 text-3xl font-semibold text-zinc-950 dark:text-white">
                              {{ liveSession ? `${liveSession.completedPomodoros}` : '0' }}
                            </p>
                            <p class="mt-1 text-sm text-muted-foreground">每完成 1 轮专注会累计 1 个番茄，并继续推进到下一轮。</p>
                          </div>
                        </div>

                        <div class="rounded-apple-hero border border-zinc-200/80 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950/70">
                          <div class="flex flex-wrap gap-2">
                            <button
                              v-if="!activeSession"
                              type="button"
                              class="control-button control-button--primary"
                              :disabled="isMutating"
                              @click="startSession"
                            >
                              {{ isMutating ? '启动中...' : '开始专注' }}
                            </button>

                            <button
                              v-else-if="activeSession.status === 'running'"
                              type="button"
                              class="control-button"
                              :disabled="isMutating"
                              @click="pauseSession"
                            >
                              暂停
                            </button>

                            <button
                              v-else
                              type="button"
                              class="control-button control-button--primary"
                              :disabled="isMutating"
                              @click="resumeSession"
                            >
                              继续
                            </button>

                            <button
                              type="button"
                              class="control-button control-button--success"
                              :disabled="!activeSession || isMutating"
                              @click="completeSession"
                            >
                              提前完成
                            </button>

                            <button
                              type="button"
                              class="control-button control-button--danger"
                              :disabled="!activeSession || isMutating"
                              @click="cancelSession"
                            >
                              取消任务
                            </button>

                            <button
                              v-if="showAdvanceButton"
                              type="button"
                              class="control-button"
                              :disabled="isMutating"
                              @click="advanceSession"
                            >
                              进入下一阶段
                            </button>
                          </div>

                          <p class="mt-4 text-sm text-muted-foreground">{{ controlHint }}</p>
                        </div>
                      </div>
                    </div>
                  </BaseCard>

                  <BaseCard title="默认参数" class="border border-zinc-200/80 bg-zinc-50/80 dark:border-zinc-800 dark:bg-zinc-900/60" :hover="false">
                    <template #header>
                      <button
                        type="button"
                        class="rounded-2xl border border-zinc-200 bg-white px-3 py-2 text-sm font-medium text-zinc-900 transition hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
                        :disabled="isSavingPreferences"
                        @click="savePreferences"
                      >
                        {{ isSavingPreferences ? '保存中...' : '保存为默认配置' }}
                      </button>
                    </template>

                    <template #subtitle>
                      <p class="text-sm text-muted-foreground">下次启动番茄钟时，会默认带出这组参数。</p>
                    </template>

                    <p class="mb-4 rounded-apple-xl border border-zinc-200/70 bg-white/80 px-4 py-3 text-xs leading-6 text-muted-foreground dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-400">
                      上方任务标题会一并保存为默认标题，专注时长、休息时间和循环次数也会一起记住，下方开关分别控制自动衔接与声音提醒。
                      <template v-if="activeSession">当前会话时长已锁定为 {{ activeSession.focusDurationMinutes }} 分钟，这里修改的是下一轮默认参数，会自动保存；标题修改后点「保存标题」立即生效。</template>
                    </p>

                    <div class="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
                      <label class="space-y-2 text-sm text-zinc-600 dark:text-zinc-300">
                        <span>专注时长（分钟）</span>
                        <input v-model.number="preferences.focusDurationMinutes" type="number" min="1" max="180" class="input-token" @change="savePreferencesQuiet" />
                      </label>
                      <label class="space-y-2 text-sm text-zinc-600 dark:text-zinc-300">
                        <span>休息时间（分钟）</span>
                        <input v-model.number="preferences.shortBreakDurationMinutes" type="number" min="1" max="60" class="input-token" @change="savePreferencesQuiet" />
                      </label>
                      <label class="space-y-2 text-sm text-zinc-600 dark:text-zinc-300">
                        <span>循环次数</span>
                        <input v-model.number="preferences.totalCycles" type="number" min="1" max="12" class="input-token" @change="savePreferencesQuiet" />
                      </label>
                    </div>

                    <div class="mt-4 flex flex-wrap gap-3">
                      <label class="toggle-chip">
                        <input v-model="preferences.autoStartBreaks" type="checkbox" class="sr-only" @change="savePreferencesQuiet" />
                        <span>休息自动开始</span>
                      </label>
                      <label class="toggle-chip">
                        <input v-model="preferences.autoStartFocus" type="checkbox" class="sr-only" @change="savePreferencesQuiet" />
                        <span>专注自动开始</span>
                      </label>
                      <label class="toggle-chip">
                        <input v-model="preferences.soundEnabled" type="checkbox" class="sr-only" @change="savePreferencesQuiet" />
                        <span>保留声音提醒</span>
                      </label>
                    </div>
                  </BaseCard>

                  <WhiteNoiseConsole mode="workspace" />
                </div>

                <div class="space-y-5">
                  <BaseCard title="统计分析" class="border border-zinc-200/80 bg-zinc-50/80 dark:border-zinc-800 dark:bg-zinc-900/60" :hover="false">
                    <div class="grid gap-3 sm:grid-cols-2">
                      <div
                        v-for="card in analysisCards"
                        :key="card.label"
                        class="rounded-apple-2xl border border-zinc-200/80 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950/70"
                      >
                        <p class="text-xs font-medium uppercase tracking-label text-muted-foreground">{{ card.label }}</p>
                        <p class="mt-3 text-2xl font-semibold text-zinc-950 dark:text-white">{{ card.value }}</p>
                        <p class="mt-1 text-sm leading-6 text-muted-foreground">{{ card.hint }}</p>
                      </div>
                    </div>

                    <div class="mt-4 rounded-apple-2xl border border-zinc-200/80 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950/70">
                      <p class="text-xs font-medium uppercase tracking-label text-muted-foreground">本周趋势解读</p>
                      <ul class="mt-3 space-y-2 text-sm leading-6 text-zinc-600 dark:text-zinc-300">
                        <li v-for="item in analysisInsights" :key="item">{{ item }}</li>
                      </ul>
                    </div>
                  </BaseCard>

                  <BaseCard title="阶段时间线" class="border border-zinc-200/80 bg-zinc-50/80 dark:border-zinc-800 dark:bg-zinc-900/60" :hover="false">
                    <template #subtitle>
                      <p class="text-sm text-muted-foreground">阶段切换、暂停和完成都会按时间顺序记录下来。</p>
                    </template>

                    <div v-if="timelineItems.length" class="space-y-3">
                      <div
                        v-for="event in timelineItems"
                        :key="event.id"
                        class="rounded-apple-xl border border-zinc-200/80 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950/70"
                      >
                        <div class="flex items-start justify-between gap-4">
                          <div>
                            <p class="text-sm font-medium text-zinc-950 dark:text-white">{{ event.label }}</p>
                            <p class="mt-1 text-xs text-muted-foreground">{{ formatDateTime(event.occurredAt) }}</p>
                          </div>
                          <span class="rounded-full bg-zinc-100 px-2.5 py-1 text-meta font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                            {{ event.type }}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div
                      v-else
                      class="rounded-apple-2xl border border-dashed border-zinc-200 bg-white px-4 py-8 text-center text-sm text-muted-foreground dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-400"
                    >
                      启动一次番茄钟后，这里会显示完整时间线。
                    </div>
                  </BaseCard>

                  <BaseCard title="最近记录" class="border border-zinc-200/80 bg-zinc-50/80 dark:border-zinc-800 dark:bg-zinc-900/60" :hover="false">
                    <template #subtitle>
                      <p class="text-sm text-muted-foreground">支持手动删除历史记录，刷新后也不会丢失。</p>
                    </template>

                    <div v-if="recentSessions.length" class="space-y-3">
                      <div
                        v-for="item in recentSessions"
                        :key="item.id"
                        class="rounded-apple-xl border border-zinc-200/80 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950/70"
                      >
                        <div class="flex items-start justify-between gap-4">
                          <div class="min-w-0">
                            <p class="truncate text-sm font-medium text-zinc-950 dark:text-white">{{ item.title }}</p>
                            <div class="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <span class="rounded-full bg-zinc-100 px-2.5 py-1 dark:bg-zinc-800">{{ sessionStatusLabel(item.status) }}</span>
                              <span>{{ formatFocusMinutes(item.totalFocusSeconds) }}</span>
                              <span>完成 {{ item.completedPomodoros }} / {{ item.totalCycles || 1 }} 轮</span>
                            </div>
                            <p class="mt-2 text-xs text-muted-foreground">{{ formatDateTime(item.createdAt) }}</p>
                          </div>

                          <button
                            type="button"
                            class="rounded-2xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 transition hover:border-red-200 hover:text-red-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-red-500/40 dark:hover:text-red-300"
                            @click="pendingDeleteId = item.id"
                          >
                            删除
                          </button>
                        </div>
                      </div>
                    </div>

                    <div
                      v-else
                      class="rounded-apple-2xl border border-dashed border-zinc-200 bg-white px-4 py-8 text-center text-sm text-muted-foreground dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-400"
                    >
                      还没有历史记录。开始第一轮专注后，这里会自动沉淀数据。
                    </div>
                  </BaseCard>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 专注两级结构第二级：沉浸式全屏专注（方案 B）。点阵轨道进度 + 呼吸微光 +
         单击大时间暂停/继续 + 上滑/控制柄出控制条；点空白不退出，Esc 不退出
         （见脚本守卫），只有点「返回」才退出到专注工作台。横屏自动切三栏横版。 -->
    <Teleport to="body">
      <Transition name="workspace-fade">
        <div
          v-if="showFocusMode"
          class="focus-stage"
          :class="{ 'is-break': isBreakPhase, 'is-paused': liveSession?.status === 'paused', 'is-ceremony': showCeremony }"
          role="dialog"
          aria-modal="true"
          aria-label="全屏专注"
          @touchstart.passive="onFocusTouchStart"
          @touchend.passive="onFocusTouchEnd"
        >
          <div class="focus-breath" aria-hidden="true" />

          <button type="button" class="focus-back" @click="closeFocusMode">← 返回</button>

          <p v-if="awayBanner" class="focus-away" role="status">{{ awayBanner }}</p>

          <div class="focus-layout">
            <header class="focus-head">
              <p class="focus-task">{{ focusTaskTitle }}</p>
              <p class="focus-phase">{{ focusPhaseText }}</p>
              <div class="focus-rounds" aria-hidden="true">
                <span
                  v-for="round in focusTotalCycles"
                  :key="round"
                  :class="{ done: round <= focusCompletedCycles, current: round === focusCompletedCycles + 1 && !showCeremony }"
                />
              </div>
            </header>

            <main class="focus-center">
              <div class="focus-orbit" aria-hidden="true">
                <span
                  v-for="dot in focusDots"
                  :key="dot.index"
                  class="focus-dot"
                  :class="{ lit: dot.lit, now: dot.now }"
                  :style="dot.style"
                />
                <button
                  type="button"
                  class="focus-time"
                  :aria-label="focusTimeAria"
                  @click="onFocusTimeClick"
                >
                  <span class="focus-time-value">{{ showCeremony ? '完成' : formatDuration(focusRemainingSeconds) }}</span>
                  <span class="focus-time-state">{{ focusStateText }}</span>
                </button>
              </div>

              <div v-if="showCeremony" class="focus-ceremony">
                <p class="focus-ceremony-title">「{{ completionTitle || focusTaskTitle }}」这一场走完了。</p>
                <div class="focus-ceremony-note">
                  <input
                    v-model="ceremonyNote"
                    type="text"
                    maxlength="120"
                    placeholder="写一句心得，进晚间复盘"
                    :disabled="ceremonySaved"
                    @keyup.enter="saveCeremonyNote"
                  />
                  <button
                    type="button"
                    :disabled="!ceremonyNote.trim() || ceremonySaving || ceremonySaved"
                    @click="saveCeremonyNote"
                  >
                    {{ ceremonySaved ? '已存入复盘' : ceremonySaving ? '保存中…' : '保存心得' }}
                  </button>
                </div>
                <div v-if="pendingSettlement" class="focus-ceremony-settle">
                  <span>这场算：</span>
                  <button type="button" @click="settleCeremony('completed')">完成了</button>
                  <button type="button" @click="settleCeremony('in_progress')">部分完成</button>
                  <button type="button" @click="settleCeremony('skipped')">延期</button>
                </div>
                <div class="focus-ceremony-actions">
                  <button type="button" @click="closeCeremony(false)">休息一下</button>
                  <button type="button" class="is-primary" @click="closeCeremony(true)">返回工作区</button>
                </div>
              </div>
            </main>

            <aside class="focus-side">
              <button
                type="button"
                class="focus-noise"
                :class="{ 'is-on': isNoiseOn }"
                :aria-pressed="isNoiseOn"
                aria-label="噪音开关，长按调音量与最近声场"
                @click="onNoiseClick"
                @pointerdown="onNoisePointerDown"
                @pointerup="clearNoisePress"
                @pointerleave="clearNoisePress"
                @pointercancel="clearNoisePress"
                @contextmenu.prevent
              >
                {{ noiseLabel }}
              </button>

              <div v-if="showNoisePanel" class="focus-noise-panel">
                <label class="focus-volume">
                  <span>音量 {{ masterVolume }}%</span>
                  <input type="range" min="0" max="100" :value="masterVolume" @input="onMasterVolumeInput" />
                </label>
                <div v-if="recentTracks.length" class="focus-recent">
                  <button
                    v-for="sound in recentTracks"
                    :key="sound.id"
                    type="button"
                    :class="{ 'is-active': activeTrackIds.includes(sound.id) }"
                    @click="playRecentSound(sound)"
                  >
                    {{ getAmbientSoundDisplayName(sound) }}
                  </button>
                </div>
                <p v-else class="focus-noise-empty">还没有最近声场，先在工作台开一个。</p>
              </div>

              <div v-if="focusPresence.length" class="focus-presence">
                <span class="focus-presence-avatars" aria-hidden="true">
                  <span v-for="person in focusPresence.slice(0, 5)" :key="person.userId" class="focus-presence-avatar">
                    <img v-if="presenceAvatar(person)" :src="presenceAvatar(person)" alt="" />
                    <i v-else>{{ presenceInitial(person) }}</i>
                  </span>
                </span>
                <span>{{ focusPresence.length }} 人一起专注</span>
              </div>
            </aside>
          </div>

          <div class="focus-controls-wrap">
            <button
              type="button"
              class="focus-handle"
              :aria-expanded="showFocusControls"
              aria-label="专注控制"
              @click="showFocusControls = !showFocusControls"
            >
              <span />
            </button>
            <Transition name="focus-bar">
              <div v-if="showFocusControls" class="focus-controls">
                <div class="focus-controls-row">
                  <button type="button" :disabled="!activeSession || isMutating" @click="completeSession">结束专注</button>
                  <button type="button" :disabled="!activeSession || isMutating" title="提前结束当前阶段，进入下一阶段" @click="skipSession">跳过阶段</button>
                  <button type="button" :disabled="!activeSession || isMutating" @click="cancelSession">取消</button>
                  <button type="button" :aria-expanded="showSoundPanel" @click="showSoundPanel = !showSoundPanel">声场</button>
                </div>
                <label class="focus-volume">
                  <span>音量 {{ masterVolume }}%</span>
                  <input type="range" min="0" max="100" :value="masterVolume" @input="onMasterVolumeInput" />
                </label>
                <div v-if="showSoundPanel" class="focus-sound-panel">
                  <WhiteNoiseConsole mode="focus" />
                </div>
              </div>
            </Transition>
          </div>
        </div>
      </Transition>
    </Teleport>
    <Teleport to="body">
      <Transition name="workspace-fade">
        <div v-if="pendingDeleteId" class="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 px-4 backdrop-blur-sm">
          <div class="w-full max-w-md rounded-apple-hero border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
            <h3 class="text-lg font-semibold text-zinc-950 dark:text-white">删除历史记录</h3>
            <p class="mt-2 text-sm leading-6 text-muted-foreground">
              删除后将无法恢复，这条番茄记录和对应的时间线都会一起移除。
            </p>

            <div class="mt-6 flex gap-3">
              <button
                type="button"
                class="flex-1 rounded-2xl border border-zinc-200 px-4 py-3 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-900"
                @click="pendingDeleteId = null"
              >
                取消
              </button>
              <button
                type="button"
                class="flex-1 rounded-2xl bg-red-600 px-4 py-3 text-sm font-medium text-white transition hover:bg-red-500"
                :disabled="isMutating"
                @click="removeSession"
              >
                {{ isMutating ? '删除中...' : '确认删除' }}
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
    <Teleport to="body">
      <Transition name="workspace-fade">
    <div v-if="showCompletionDialog" class="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 px-4">
      <div class="w-full max-w-sm rounded-apple-2xl bg-white p-6 shadow-xl dark:bg-zinc-900">
        <h3 class="text-lg font-semibold text-zinc-950 dark:text-white">专注完成 🎉</h3>
        <p class="mt-2 text-sm text-zinc-600 dark:text-zinc-300">「{{ completionTitle }}」已自动标记完成；如果实际没做完，可以改选下面状态。</p>
        <div class="mt-5 grid gap-2">
          <button type="button" class="rounded-apple bg-zinc-950 px-4 py-2.5 text-sm font-medium text-white dark:bg-white dark:text-zinc-950" @click="resolveLinkedBlock('completed')">完成了</button>
          <button type="button" class="rounded-apple bg-zinc-100 px-4 py-2.5 text-sm font-medium text-zinc-800 dark:bg-zinc-800 dark:text-zinc-100" @click="resolveLinkedBlock('in_progress')">部分完成，继续推进</button>
          <button type="button" class="rounded-apple bg-zinc-100 px-4 py-2.5 text-sm font-medium text-zinc-800 dark:bg-zinc-800 dark:text-zinc-100" @click="resolveLinkedBlock('skipped')">延期，跳过今天</button>
        </div>
      </div>
    </div>
      </Transition>
    </Teleport>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { updateScheduleBlock } from '@/api/scheduleBlocks.js'
import { getEveningReview, saveEveningReview } from '@/api/workspace.js'
import { getRooms, getRoom } from '@/api/social.js'
import { resolveMediaUrl } from '@/utils/media.js'
import { getAmbientSoundDisplayName } from '@/data/ambientSoundLabels.js'
import * as pomodoroAPI from '@/api/pomodoro.js'
import { useToast } from '@/composables/useToast'
import { useAmbientMixer } from '@/composables/useAmbientMixer.js'
import { useWorkbenchSound } from '@/composables/useWorkbenchSound.js'
import BaseCard from './BaseCard.vue'
import WhiteNoiseConsole from './WhiteNoiseConsole.vue'

const { success, error } = useToast()
const {
  stopAll: stopAmbientPlayback,
  activeTrackIds,
  isPlaybackPaused,
  pauseAll: pauseAmbientPlayback,
  resumeAll: resumeAmbientPlayback,
  presets: ambientPresets,
  applyPreset: applyAmbientPreset,
  favoriteSoundIds,
  toggleSound: toggleAmbientSound,
  ambientSoundCatalog,
  activeTracks,
  masterVolume,
  setMasterVolume,
  getRecentTracks
} = useAmbientMixer()
const { playWorkbenchSound } = useWorkbenchSound()

const DEFAULT_PREFERENCES = {
  focusDurationMinutes: 20,
  shortBreakDurationMinutes: 5,
  longBreakDurationMinutes: 5,
  pomodorosPerCycle: 1,
  totalCycles: 1,
  defaultTaskTitle: '',
  autoStartBreaks: true,
  autoStartFocus: true,
  soundEnabled: true
}

const EMPTY_STATS = {
  todayFocusSeconds: 0,
  todayCompletedPomodoros: 0,
  todaySessionCount: 0,
  weekFocusSeconds: 0,
  allFocusSeconds: 0,
  allCompletedPomodoros: 0,
  averageSessionFocusSeconds: 0,
  completionRate: 0,
  longestSessionFocusSeconds: 0,
  streakDays: 0,
  bestDay: null,
  dailyTrend: []
}

const preferences = reactive({ ...DEFAULT_PREFERENCES })
const stats = reactive({ ...EMPTY_STATS })

const isLoading = ref(false)
const isMutating = ref(false)
const isSavingPreferences = ref(false)
const showWorkspace = ref(false)
const showFocusMode = ref(false)
const pendingDeleteId = ref(null)
const sessionTitleDraft = ref('')
const activeSession = ref(null)
const recentSessions = ref([])
const nowTick = ref(Date.now())
const handledEndedPhaseKey = ref('')
const lastMutationSignature = ref('')
const lastMutationAt = ref(0)
const route = useRoute()
const linkedScheduleBlockId = ref(route.query.scheduleBlockId || sessionStorage.getItem('focusScheduleBlockId') || '')
const showCompletionDialog = ref(false)
const completionTitle = ref('')

let clockTimer = null

const clampValue = (value, min, max, fallback) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(Math.max(Math.round(parsed), min), max)
}

const clampPreferenceState = () => {
  preferences.focusDurationMinutes = clampValue(preferences.focusDurationMinutes, 1, 180, DEFAULT_PREFERENCES.focusDurationMinutes)
  preferences.shortBreakDurationMinutes = clampValue(preferences.shortBreakDurationMinutes, 1, 60, DEFAULT_PREFERENCES.shortBreakDurationMinutes)
  preferences.longBreakDurationMinutes = preferences.shortBreakDurationMinutes
  preferences.pomodorosPerCycle = 1
  preferences.totalCycles = clampValue(preferences.totalCycles, 1, 12, DEFAULT_PREFERENCES.totalCycles)
}

const markSyncedSession = (session) => {
  if (!session) return null
  return {
    ...session,
    _syncedAt: Date.now()
  }
}

const applyDashboardPayload = (payload = {}) => {
  Object.assign(preferences, {
    ...DEFAULT_PREFERENCES,
    ...(payload.preferences || {})
  })
  clampPreferenceState()

  activeSession.value = markSyncedSession(payload.activeSession || null)
  recentSessions.value = Array.isArray(payload.recentSessions) ? payload.recentSessions : []

  Object.assign(stats, { ...EMPTY_STATS, ...(payload.stats || {}) })
  stats.dailyTrend = Array.isArray(payload.stats?.dailyTrend) ? payload.stats.dailyTrend : []

  if (activeSession.value) {
    sessionTitleDraft.value = activeSession.value.title || preferences.defaultTaskTitle || ''
  } else if (!sessionTitleDraft.value.trim()) {
    sessionTitleDraft.value = preferences.defaultTaskTitle || ''
  }

  // 全屏专注只由「返回」退出：会话结束/取消不自动关层，时间回到默认时长
}

const loadDashboard = async (silent = false) => {
  if (!silent) {
    isLoading.value = true
  }

  try {
    const response = await pomodoroAPI.getPomodoroDashboard()

    if (!response.success) {
      throw new Error(response.error || '获取番茄钟数据失败')
    }

    applyDashboardPayload(response.data)
  } catch (err) {
    error('番茄钟加载失败', {
      description: err.message || '请检查后端服务是否已经启动'
    })
  } finally {
    isLoading.value = false
  }
}

const shouldBlockRepeatedMutation = (signature) => {
  const now = Date.now()

  if (
    signature &&
    lastMutationSignature.value === signature &&
    now - lastMutationAt.value < 1500
  ) {
    return true
  }

  lastMutationSignature.value = signature
  lastMutationAt.value = now
  return false
}

const liveSession = computed(() => {
  const session = activeSession.value
  if (!session) return null

  const snapshotAt = Number(session._syncedAt || nowTick.value)
  const extraSeconds = Math.max(0, Math.floor((nowTick.value - snapshotAt) / 1000))
  const remainingSeconds = session.status === 'running' && session.phaseEndsAt
    ? Math.max(0, Math.ceil((new Date(session.phaseEndsAt).getTime() - nowTick.value) / 1000))
    : Math.max(0, Number(session.remainingSeconds || 0))
  const totalFocusSeconds = Number(session.totalFocusSeconds || 0) + (session.status === 'running' && session.currentPhase === 'focus' ? extraSeconds : 0)
  const focusTargetSeconds = Number(session.focusTargetSeconds || 0)
  const progressPercent = focusTargetSeconds > 0
    ? Math.min(100, Math.round((totalFocusSeconds / focusTargetSeconds) * 100))
    : Number(session.progressPercent || 0)

  return {
    ...session,
    remainingSeconds,
    totalFocusSeconds,
    progressPercent
  }
})

const liveFocusSeconds = computed(() => Number(liveSession.value?.totalFocusSeconds || 0))

const liveSessionDescription = computed(() => {
  if (!liveSession.value) {
    return `每轮专注 ${preferences.focusDurationMinutes} 分钟，休息 ${preferences.shortBreakDurationMinutes} 分钟，共循环 ${preferences.totalCycles} 轮。`
  }

  if (liveSession.value.status === 'paused') {
    return `当前停在 ${liveSession.value.currentPhaseLabel || '当前'} 阶段，随时可以继续。`
  }

  if (liveSession.value.currentPhase === 'focus') {
    return `本轮专注结束后会进入休息，当前已完成 ${liveSession.value.completedPomodoros} / ${liveSession.value.totalCycles || preferences.totalCycles} 轮。`
  }

  return `休息结束后会自动回到下一轮专注，当前已完成 ${liveSession.value.completedPomodoros} / ${liveSession.value.totalCycles || preferences.totalCycles} 轮。`
})

const trendMaxSeconds = computed(() => {
  const values = stats.dailyTrend.map((item) => Number(item.focusSeconds || 0))
  return Math.max(...values, 1)
})

const summaryCards = computed(() => [
  {
    label: '今日专注',
    value: formatFocusMinutes(stats.todayFocusSeconds),
    hint: `${stats.todayCompletedPomodoros} 个番茄`
  },
  {
    label: '今日场次',
    value: stats.todaySessionCount,
    hint: '已记录的专注会话'
  },
  {
    label: '本周累计',
    value: formatFocusMinutes(stats.weekFocusSeconds),
    hint: stats.weekFocusSeconds > 0 ? `连续 ${stats.streakDays} 天保持节奏` : '本周还没有专注记录'
  },
  {
    label: '节奏稳定度',
    value: `${stats.completionRate}%`,
    hint: stats.averageSessionFocusSeconds > 0 ? `历史平均每次 ${formatFocusMinutes(stats.averageSessionFocusSeconds)}` : '暂无专注记录'
  }
])

const analysisCards = computed(() => [
  {
    label: '今日专注',
    value: formatFocusMinutes(stats.todayFocusSeconds),
    hint: `今天完成了 ${stats.todayCompletedPomodoros} 个番茄`
  },
  {
    label: '连续天数',
    value: `${stats.streakDays} 天`,
    hint: '最近连续有专注记录的天数'
  },
  {
    label: '单次最长',
    value: formatFocusMinutes(stats.longestSessionFocusSeconds),
    hint: stats.longestSessionFocusSeconds > 0 ? '历史上最长的一次深度专注' : '暂无专注记录'
  },
  {
    label: '最佳一天',
    value: stats.bestDay?.focusSeconds ? formatFocusMinutes(stats.bestDay.focusSeconds) : '暂无',
    hint: stats.bestDay?.focusSeconds ? `${stats.bestDay.date} 表现最好` : '暂无专注记录，启动第一轮后这里会更新'
  },
  {
    label: '历史总计',
    value: formatFocusMinutes(stats.allFocusSeconds),
    hint: stats.allFocusSeconds > 0 ? `${stats.allCompletedPomodoros} 个番茄已经沉淀` : '暂无专注记录'
  },
  {
    label: '节奏稳定度',
    value: `${stats.completionRate}%`,
    hint: '最近一周有专注记录的天数占比'
  }
])

const analysisInsights = computed(() => {
  const insights = []

  const session = liveSession.value
  if (session?.status === 'running') {
    insights.push(session.currentPhase === 'focus'
      ? `正在专注中，本轮已投入 ${formatFocusMinutes(session.totalFocusSeconds)}，还剩 ${formatFocusMinutes(session.remainingSeconds)}，先把这一轮走完。`
      : `正在休息中，已完成 ${session.completedPomodoros || 0} 轮，休息结束后自动回到下一轮专注。`)
  } else if (session?.status === 'paused') {
    insights.push(`专注已暂停，本轮已投入 ${formatFocusMinutes(session.totalFocusSeconds)}，点「继续专注」接着走完这一轮。`)
  } else if (stats.todayFocusSeconds > 0) {
    insights.push(`今天已经投入 ${formatFocusMinutes(stats.todayFocusSeconds)}，继续保持会让这一周更稳。`)
  } else {
    insights.push(`今天还没有开始专注，建议先启动一轮 ${preferences.focusDurationMinutes} 分钟，把节奏拉起来。`)
  }

  if (stats.allFocusSeconds <= 0 && !session) {
    insights.push('还没有专注记录，节奏判断会在完成第一轮专注后生成。')
  } else if (stats.completionRate >= 80) {
    insights.push('最近节奏非常稳定，保持当前专注与休息的衔接就很好。')
  } else if (stats.completionRate >= 50) {
    insights.push('最近节奏还不错，如果分心变多，可以先把休息时间调顺一点。')
  } else {
    insights.push('最近节奏还不够稳定，先用更清晰的任务标题把每轮专注切小一些会更容易进入状态。')
  }

  if (stats.bestDay?.focusSeconds) {
    insights.push(`最近表现最好的是 ${stats.bestDay.date}，当天累计了 ${formatFocusMinutes(stats.bestDay.focusSeconds)}。`)
  }

  return insights.slice(0, 3)
})

const timelineItems = computed(() => {
  const list = liveSession.value?.timeline || []
  return [...list].reverse().slice(0, 8)
})

const ringCircumference = 2 * Math.PI * 92
const ringDashOffset = computed(() => ringCircumference * (1 - Number((liveSession.value?.progressPercent || 0) / 100)))
const showAdvanceButton = computed(() => Boolean(activeSession.value) && Number(liveSession.value?.remainingSeconds || 0) <= 0)
const canRenameSession = computed(() => Boolean(activeSession.value) && sessionTitleDraft.value.trim() && sessionTitleDraft.value.trim() !== activeSession.value?.title)
const livePhaseKey = computed(() => {
  const session = liveSession.value
  if (!session?.id) return ''

  return [
    session.id,
    session.currentPhase || 'idle',
    session.currentPomodoro || 0,
    session.phaseEndsAt || session.remainingSeconds || 0
  ].join(':')
})

const controlHint = computed(() => {
  if (!activeSession.value) {
    return '启动后会自动进入第一阶段专注，并把整个过程写入历史记录。'
  }

  if (activeSession.value.status === 'paused') {
    return '当前已暂停，点击继续后会从剩余时间接着往下走。'
  }

  if (showAdvanceButton.value) {
    return '当前阶段已经结束，音乐已暂停，点击“进入下一阶段”即可继续。'
  }

  return '如果你已经完成当前任务，也可以直接点击“提前完成”收口这次专注。'
})

const formatDuration = (seconds = 0) => {
  const safe = Math.max(0, Number(seconds || 0))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const remainSeconds = safe % 60

  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainSeconds).padStart(2, '0')}`
  }

  return `${String(minutes).padStart(2, '0')}:${String(remainSeconds).padStart(2, '0')}`
}

const formatFocusMinutes = (seconds = 0) => {
  const safe = Math.max(0, Number(seconds || 0))
  const totalMinutes = Math.round(safe / 60)

  if (totalMinutes >= 60) {
    const hours = (safe / 3600).toFixed(1).replace(/\.0$/, '')
    return `${hours} 小时`
  }

  return `${totalMinutes} 分钟`
}

const formatDateTime = (value) => {
  if (!value) return '暂无时间'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '时间无效'

  return date.toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

const trendBarStyle = (seconds = 0) => {
  const height = Math.max(12, Math.round((Number(seconds || 0) / trendMaxSeconds.value) * 100))
  return {
    height: `${height}%`
  }
}

const sessionStatusLabel = (status) => {
  switch (status) {
    case 'running':
      return '进行中'
    case 'paused':
      return '已暂停'
    case 'completed':
      return '已完成'
    case 'cancelled':
      return '已取消'
    default:
      return status || '未知状态'
  }
}

const openWorkspace = () => {
  showWorkspace.value = true
}

const closeWorkspace = () => {
  // 不清 URL 上的 workspace=1：改 query 会因 App.vue 的 route key 触发整页重挂载；
  // 保留深链语义，刷新重开工作台，点侧栏「专注」进 /focus 则回概览
  showWorkspace.value = false
}

// 全屏专注入口常驻（工作台内 + 概览卡）：未开始会话时显示默认时长，开始后显示剩余时间
const openFocusMode = () => {
  showFocusMode.value = true
}

// 全屏极简层唯一的快捷开关：噪音开/关。
// 开：优先恢复已暂停的组合，其次应用第一个预设/收藏，最后默认白噪音；关：暂停保留组合。
const isNoiseOn = computed(() => activeTrackIds.value.length > 0 && !isPlaybackPaused.value)

const toggleNoise = async () => {
  if (isNoiseOn.value) {
    pauseAmbientPlayback()
    return
  }
  if (activeTrackIds.value.length) {
    await resumeAmbientPlayback()
    return
  }
  const firstPreset = ambientPresets.value?.[0]
  if (firstPreset) {
    await applyAmbientPreset(firstPreset.id)
    return
  }
  const fallbackSoundId = favoriteSoundIds.value?.[0]
    || ambientSoundCatalog.find((category) => category.id === 'noise')?.sounds?.find((sound) => sound.id === 'noise/white-noise')?.id
    || ambientSoundCatalog[0]?.sounds?.[0]?.id
  if (fallbackSoundId) await toggleAmbientSound(fallbackSoundId)
}

/* ---------- 沉浸式全屏专注（方案 B） ---------- */
const showFocusControls = ref(false)
const showSoundPanel = ref(false)
const showNoisePanel = ref(false)
const showCeremony = ref(false)
const pendingSettlement = ref(false)
const ceremonyNote = ref('')
const ceremonySaving = ref(false)
const ceremonySaved = ref(false)
const awayBanner = ref('')
const focusPresence = ref([])
const lastFocusSnapshot = ref(null)

let awayBannerTimer = null
let noisePressTimer = null
let noiseLongPressed = false
let presenceTimer = null
let touchStartY = null
let touchStartX = null
const hiddenAt = ref(0)
const autoPausedNoise = ref(false)
const autoPausePending = ref(false)

// 会话整场结束时 activeSession 已清空，仪式/横幅靠这份快照显示标题与轮次
watch(liveSession, (session) => {
  if (!session) return
  const snap = {
    title: session.title || '',
    totalCycles: session.totalCycles || preferences.totalCycles,
    completedPomodoros: session.completedPomodoros || 0
  }
  const prev = lastFocusSnapshot.value
  if (!prev || prev.title !== snap.title || prev.totalCycles !== snap.totalCycles || prev.completedPomodoros !== snap.completedPomodoros) {
    lastFocusSnapshot.value = snap
  }
})

const isBreakPhase = computed(() => Boolean(liveSession.value) && liveSession.value.currentPhase !== 'focus')
const focusTaskTitle = computed(() =>
  liveSession.value?.title || lastFocusSnapshot.value?.title || sessionTitleDraft.value.trim() || preferences.defaultTaskTitle || '今日专注')
const focusTotalCycles = computed(() =>
  Math.max(1, Number(liveSession.value?.totalCycles || lastFocusSnapshot.value?.totalCycles || preferences.totalCycles || 1)))
const focusCompletedCycles = computed(() =>
  showCeremony.value
    ? focusTotalCycles.value
    : Math.min(focusTotalCycles.value, Number(liveSession.value?.completedPomodoros || 0)))
const focusPhaseText = computed(() => {
  if (showCeremony.value) return '整场完成'
  if (!liveSession.value) return '待开始'
  const round = Math.min(focusTotalCycles.value, focusCompletedCycles.value + 1)
  return `${liveSession.value.currentPhaseLabel || (isBreakPhase.value ? '休息' : '专注')} · 第 ${round}/${focusTotalCycles.value} 轮`
})
const focusStateText = computed(() => {
  if (showCeremony.value) return '点阵全亮 · 这一场走完了'
  if (!liveSession.value) return '尚未开始 · 点按开始'
  if (liveSession.value.status === 'paused') return '已暂停 · 点按继续'
  return isBreakPhase.value ? '休息中 · 点按暂停' : '专注中 · 点按暂停'
})
const focusTimeAria = computed(() => {
  if (!liveSession.value) return '开始专注'
  return liveSession.value.status === 'paused' ? '继续专注' : '暂停专注'
})
const focusRemainingSeconds = computed(() =>
  liveSession.value ? liveSession.value.remainingSeconds : preferences.focusDurationMinutes * 60)
const focusPhaseTotalSeconds = computed(() => {
  const session = liveSession.value
  if (session?.currentPhaseDurationSeconds > 0) return session.currentPhaseDurationSeconds
  if (session) {
    return (session.currentPhase === 'focus' ? session.focusDurationMinutes : session.shortBreakDurationMinutes) * 60
  }
  return preferences.focusDurationMinutes * 60
})

// 点阵轨道：点数 = 阶段分钟数（上限 60，超长阶段等比压缩），已走熄灭、未走亮着，
// 从顶部顺时针熄；仪式时全亮并逐点扩散。
const focusDots = computed(() => {
  const phaseMinutes = Math.max(1, Math.ceil(focusPhaseTotalSeconds.value / 60))
  const total = Math.min(60, phaseMinutes)
  const elapsedSeconds = Math.max(0, focusPhaseTotalSeconds.value - focusRemainingSeconds.value)
  const elapsedDots = showCeremony.value
    ? 0
    : Math.min(total, Math.floor((elapsedSeconds / 60) * (total / phaseMinutes)))
  return Array.from({ length: total }, (_, index) => {
    const angle = (index / total) * Math.PI * 2
    return {
      index,
      lit: index >= elapsedDots,
      now: !showCeremony.value && index === elapsedDots && Boolean(liveSession.value),
      style: {
        left: `${50 + 50 * Math.sin(angle)}%`,
        top: `${50 - 50 * Math.cos(angle)}%`,
        transitionDelay: showCeremony.value ? `${index * 18}ms` : '0ms'
      }
    }
  })
})

const noiseLabel = computed(() => {
  const names = activeTracks.value.map((sound) => getAmbientSoundDisplayName(sound)).filter(Boolean)
  if (!names.length) return '噪音 · 关'
  const shown = names.slice(0, 2).join(' + ') + (names.length > 2 ? ` 等 ${names.length} 轨` : '')
  return `${shown} · ${isPlaybackPaused.value ? '已暂停' : '开'}`
})
const recentTracks = computed(() => getRecentTracks().slice(0, 6))
const onMasterVolumeInput = (event) => setMasterVolume(Number(event.target.value))

const onFocusTimeClick = async () => {
  if (showCeremony.value) return
  if (!activeSession.value) {
    await startSession()
    return
  }
  if (activeSession.value.status === 'paused') {
    const ok = await resumeSession()
    if (ok) {
      awayBanner.value = ''
      if (autoPausedNoise.value && activeTrackIds.value.length && isPlaybackPaused.value) {
        await resumeAmbientPlayback()
      }
      autoPausedNoise.value = false
    }
    return
  }
  await pauseSession()
}

// 上滑出控制条、下滑收起；从按钮/输入框起手不算滑动，避免误触开关
const onFocusTouchStart = (event) => {
  if (event.touches.length !== 1 || event.target.closest('button, input, textarea, select, a')) {
    touchStartY = null
    return
  }
  touchStartY = event.touches[0].clientY
  touchStartX = event.touches[0].clientX
}
const onFocusTouchEnd = (event) => {
  if (touchStartY == null || !event.changedTouches.length) return
  const dy = event.changedTouches[0].clientY - touchStartY
  const dx = event.changedTouches[0].clientX - touchStartX
  touchStartY = null
  if (Math.abs(dy) < 48 || Math.abs(dy) < Math.abs(dx)) return
  showFocusControls.value = dy < 0
}

// 噪音按钮：点按开关（toggleNoise 保留原记忆语义），长按出音量 + 最近声场
const clearNoisePress = () => {
  if (noisePressTimer) clearTimeout(noisePressTimer)
  noisePressTimer = null
}
const onNoisePointerDown = () => {
  noiseLongPressed = false
  clearNoisePress()
  noisePressTimer = setTimeout(() => {
    noiseLongPressed = true
    showNoisePanel.value = !showNoisePanel.value
  }, 550)
}
const onNoiseClick = () => {
  if (noiseLongPressed) {
    noiseLongPressed = false
    return
  }
  void toggleNoise()
}
const playRecentSound = async (sound) => {
  if (activeTrackIds.value.includes(sound.id)) {
    if (isPlaybackPaused.value) await resumeAmbientPlayback()
    return
  }
  await toggleAmbientSound(sound.id)
}

/* 晚间复盘合并追加：先读后写、只追加不覆盖；读失败绝不盲写（防覆盖已有复盘）。
   noteOnly=true：只记心得/离开记录，不标记今晚已复盘、不动明日安排。 */
const todayKeyShanghai = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const appendEveningReviewNote = async (field, line) => {
  try {
    const date = todayKeyShanghai()
    const res = await getEveningReview({ date })
    if (!res?.success) return false
    const review = res.data?.review || {}
    const existing = String(review[field] || '').trim()
    if (existing.includes(line)) return true
    const payload = { date, source: 'focus_fullscreen', noteOnly: true, [field]: existing ? `${existing}\n${line}` : line }
    const other = field === 'completed' ? 'blocked' : 'completed'
    if (review[other] !== undefined) payload[other] = review[other] || ''
    const saveRes = await saveEveningReview(payload)
    return saveRes?.success !== false
  } catch {
    return false
  }
}

/* 完成仪式：整场完成且在全屏时，结算弹窗让位给仪式（心得 + 结算按钮合并在仪式内）；
   多轮次中途专注结束（会话还在休息阶段）仍走原弹窗，不打扰。 */
watch(showCompletionDialog, (open) => {
  if (open && showFocusMode.value && !activeSession.value) {
    showCompletionDialog.value = false
    pendingSettlement.value = true
    ceremonyNote.value = ''
    ceremonySaved.value = false
    showCeremony.value = true
    showFocusControls.value = false
  }
})
const settleCeremony = async (status) => {
  pendingSettlement.value = false
  await resolveLinkedBlock(status)
}
const closeCeremony = (exit) => {
  showCeremony.value = false
  // 没在仪式里结算就离开：原结算弹窗补上，不丢完成/部分/延期选择
  if (pendingSettlement.value) {
    pendingSettlement.value = false
    showCompletionDialog.value = true
  }
  if (exit) showFocusMode.value = false
}
const saveCeremonyNote = async () => {
  const note = ceremonyNote.value.trim()
  if (!note || ceremonySaving.value || ceremonySaved.value) return
  ceremonySaving.value = true
  const title = completionTitle.value || focusTaskTitle.value
  const ok = await appendEveningReviewNote('completed', `专注心得（${title}）：${note}`)
  ceremonySaving.value = false
  if (ok) {
    ceremonySaved.value = true
    success('心得已存入晚间复盘')
  } else {
    error('心得没保存上', { description: '内容还在输入框里，检查网络后重试即可。' })
  }
}

const closeFocusMode = () => {
  if (showCeremony.value) {
    closeCeremony(true)
    return
  }
  showFocusMode.value = false
}

/* 防分心（严格版）：全屏专注运行中切到后台立即自动暂停（后端落库 + 停噪音），
   离开时长不计入计时；回来只飘横幅、必须手动点按继续，绝不自动恢复。
   离开 >= 20 秒记入晚间复盘 blocked，只记录不惩罚。休息阶段离开不暂停。 */
const handleVisibilityChange = async () => {
  if (document.visibilityState === 'hidden') {
    if (!showFocusMode.value) return
    const session = liveSession.value
    if (!session || session.status !== 'running' || session.currentPhase !== 'focus') return
    hiddenAt.value = Date.now()
    autoPausePending.value = true
    autoPausedNoise.value = isNoiseOn.value
    if (isNoiseOn.value) pauseAmbientPlayback()
    // pauseSession 自带防重复 mutation；后台静默成功 toast，失败留待回来补暂停
    if (await pauseSession({ silent: true })) autoPausePending.value = false
    return
  }
  if (!hiddenAt.value) return
  const awaySeconds = Math.round((Date.now() - hiddenAt.value) / 1000)
  hiddenAt.value = 0
  if (autoPausePending.value) {
    const session = liveSession.value
    if (session?.status === 'running' && session.currentPhase === 'focus' && session.remainingSeconds > 0) {
      if (await pauseSession({ silent: true })) autoPausePending.value = false
    } else {
      autoPausePending.value = false
    }
  }
  const awayText = awaySeconds >= 60 ? `${Math.max(1, Math.round(awaySeconds / 60))} 分钟` : `${awaySeconds} 秒`
  awayBanner.value = `已自动暂停，离开 ${awayText}不计入计时 · 点按时间手动继续`
  if (awayBannerTimer) clearTimeout(awayBannerTimer)
  awayBannerTimer = setTimeout(() => { awayBanner.value = '' }, 12000)
  if (awaySeconds >= 20) {
    const title = liveSession.value?.title || lastFocusSnapshot.value?.title || sessionTitleDraft.value.trim() || '专注'
    void appendEveningReviewNote('blocked', `专注「${title}」离开 ${awayText}，已自动暂停，不计入计时`)
  }
}

/* 共修在场：进全屏拉各房间 presence（逐房间授权字段由后端过滤），
   拉不到/没房间静默不显示；只露头像点 + 人数，不露内容。 */
const asArray = (value, keys = []) => {
  if (Array.isArray(value)) return value
  for (const key of keys) if (Array.isArray(value?.[key])) return value[key]
  return []
}
const loadFocusPresence = async () => {
  try {
    const roomsRes = await getRooms()
    if (!roomsRes?.success) return
    const rooms = asArray(roomsRes.data, ['rooms', 'list', 'items']).slice(0, 5)
    const people = new Map()
    await Promise.all(rooms.map(async (room) => {
      try {
        const res = await getRoom(room.id)
        asArray(res?.data?.presence).forEach((person) => {
          if (person?.userId != null) people.set(String(person.userId), person)
        })
      } catch { /* 单房间失败不影响其他 */ }
    }))
    focusPresence.value = [...people.values()]
  } catch { /* 静默：不显示在场 */ }
}
const presenceAvatar = (person) => resolveMediaUrl(person?.avatar || person?.avatarUrl || '')
const presenceInitial = (person) => String(person?.nickname || '习').trim().slice(0, 1) || '习'

// 全屏专注：Esc 不退出（点空白本来就无 handler）。不用原生 requestFullscreen，
// 否则浏览器强制 Esc 退出全屏，与「只有点返回才能退出」冲突。
const handleFocusModeKeydown = (event) => {
  if (event.key === 'Escape') event.preventDefault()
}

watch(showFocusMode, (open) => {
  if (open) {
    window.addEventListener('keydown', handleFocusModeKeydown, true)
    void loadFocusPresence()
    if (presenceTimer) clearInterval(presenceTimer)
    presenceTimer = setInterval(() => { void loadFocusPresence() }, 30000)
  } else {
    window.removeEventListener('keydown', handleFocusModeKeydown, true)
    if (presenceTimer) clearInterval(presenceTimer)
    presenceTimer = null
    showFocusControls.value = false
    showSoundPanel.value = false
    showNoisePanel.value = false
    if (showCeremony.value) closeCeremony(false)
  }
})

const savePreferences = async ({ quiet = false } = {}) => {
  if (isSavingPreferences.value) return
  clampPreferenceState()

  const payload = {
    ...preferences,
    defaultTaskTitle: sessionTitleDraft.value.trim() || preferences.defaultTaskTitle || ''
  }

  // 手动保存默认配置时，若当前会话标题也改了，一并同步，避免标题被静默忽略。
  if (!quiet && canRenameSession.value) {
    await renameSession()
  }

  isSavingPreferences.value = true
  try {
    const response = await pomodoroAPI.updatePomodoroPreferences(payload)

    if (!response.success) {
      throw new Error(response.error || '保存默认配置失败')
    }

    Object.assign(preferences, response.data)
    if (!quiet) success('默认参数已保存')
  } catch (err) {
    error('保存失败', {
      description: err.message || '请稍后重试'
    })
  } finally {
    isSavingPreferences.value = false
  }
}

const savePreferencesQuiet = () => {
  void savePreferences({ quiet: true })
}

const syncConflictSession = (response) => {
  const conflictSession = response?.details?.data?.activeSession
  if (conflictSession) {
    activeSession.value = markSyncedSession(conflictSession)
    sessionTitleDraft.value = conflictSession.title || sessionTitleDraft.value
  }
}

const startSession = async () => {
  if (isMutating.value || shouldBlockRepeatedMutation('session:start')) return
  clampPreferenceState()
  isMutating.value = true

  try {
    const response = await pomodoroAPI.createPomodoroSession({
      title: sessionTitleDraft.value.trim() || preferences.defaultTaskTitle || '今日专注任务',
      ...preferences,
      // 关联计划块落库：自然结束时后端结算同步完成，不依赖本页弹窗
      scheduleBlockId: linkedScheduleBlockId.value ? Number(linkedScheduleBlockId.value) : undefined
    })

    if (!response.success) {
      syncConflictSession(response)
      throw new Error(response.error || '启动番茄钟失败')
    }

    void playWorkbenchSound('focus_start', { focusSoundEnabled: preferences.soundEnabled })
    success('番茄钟已启动')
    showWorkspace.value = true
    await loadDashboard(true)
  } catch (err) {
    void playWorkbenchSound('error')
    error('启动失败', {
      description: err.message || '请稍后重试'
    })
  } finally {
    isMutating.value = false
  }
}

const runAction = async (action, payload = {}, options = {}) => {
  if (!activeSession.value) return false
  if (isMutating.value) return false

  const sessionId = activeSession.value.id
  if (shouldBlockRepeatedMutation(`session:${sessionId}:${action}`)) {
    return false
  }

  isMutating.value = true

  try {
    const response = await pomodoroAPI.runPomodoroAction(activeSession.value.id, {
      action,
      ...payload
    })

    if (!response.success) {
      throw new Error(response.error || '番茄钟操作失败')
    }

    if (!options.silentSuccess) {
      success(options.successMessage || '操作成功')
    }

    if (options.soundEvent) {
      void playWorkbenchSound(options.soundEvent, { focusSoundEnabled: activeSession.value?.soundEnabled ?? preferences.soundEnabled })
    }

    await loadDashboard(true)
    return true
  } catch (err) {
    void playWorkbenchSound('error')
    error(options.errorTitle || '操作失败', {
      description: err.message || '请稍后重试'
    })
    return false
  } finally {
    isMutating.value = false
  }
}

// silent 供后台自动暂停用（toast 在后台看不见、回来又是 stale）；模板 @click 传的是事件对象，无 silent 字段
const pauseSession = (options = {}) => runAction('pause', {}, {
  successMessage: '已暂停番茄钟',
  errorTitle: '暂停失败',
  silentSuccess: options?.silent === true
})

const resumeSession = () => runAction('resume', {}, {
  successMessage: '已继续专注',
  errorTitle: '继续失败',
  soundEvent: 'focus_start'
})

const completeSession = async () => {
  const ok = await runAction('complete', {}, {
    successMessage: '本次专注已完成',
    errorTitle: '完成失败',
    soundEvent: 'focus_end'
  })
  if (ok) {
    completionTitle.value = sessionTitleDraft.value
    showCompletionDialog.value = true
  }
}

const cancelSession = () => runAction('cancel', {}, {
  successMessage: '已取消当前番茄钟',
  errorTitle: '取消失败',
  soundEvent: 'dismiss'
})

const advanceSession = (silentSuccess = false) => runAction('advance', {}, {
  successMessage: '已进入下一阶段',
  errorTitle: '阶段切换失败',
  silentSuccess
})

// 控制条「跳过阶段」：未到点也可提前跳（后端 action=skip，按实际已跑时长结算）。
// 跳过最后一轮专注 = 整场完成，走与提前完成相同的结算弹窗/完成仪式。
const skipSession = async () => {
  const wasFocus = activeSession.value?.currentPhase === 'focus'
  const title = activeSession.value?.title || sessionTitleDraft.value
  const ok = await runAction('skip', {}, {
    successMessage: '已跳过当前阶段',
    errorTitle: '跳过阶段失败'
  })
  if (ok && wasFocus && !activeSession.value) {
    completionTitle.value = title
    showCompletionDialog.value = true
  }
}

const renameSession = async () => {
  if (!canRenameSession.value) return false

  return runAction('rename', { title: sessionTitleDraft.value.trim() }, {
    successMessage: '任务标题已更新',
    errorTitle: '更新标题失败'
  })
}

const removeSession = async () => {
  if (!pendingDeleteId.value) return
  if (isMutating.value || shouldBlockRepeatedMutation(`session:delete:${pendingDeleteId.value}`)) return

  isMutating.value = true

  try {
    const response = await pomodoroAPI.deletePomodoroSession(pendingDeleteId.value)

    if (!response.success) {
      throw new Error(response.error || '删除历史记录失败')
    }

    pendingDeleteId.value = null
    success('历史记录已删除')
    await loadDashboard(true)
  } catch (err) {
    error('删除失败', {
      description: err.message || '请稍后重试'
    })
  } finally {
    isMutating.value = false
  }
}

const handlePrimarySessionAction = () => {
  if (!activeSession.value) {
    startSession()
    return
  }

  if (activeSession.value.status === 'paused') {
    resumeSession()
    return
  }

  pauseSession()
}

const syncClock = async () => {
  nowTick.value = Date.now()

  if (!liveSession.value || liveSession.value.status !== 'running') return
  if (liveSession.value.remainingSeconds > 0) {
    if (handledEndedPhaseKey.value === livePhaseKey.value) {
      handledEndedPhaseKey.value = ''
    }
    return
  }

  if (!livePhaseKey.value || handledEndedPhaseKey.value === livePhaseKey.value) return

  handledEndedPhaseKey.value = livePhaseKey.value

  try {
    stopAmbientPlayback()
  } catch (stopError) {
    console.warn('Failed to stop ambient playback after phase end:', stopError)
  }

  // 阶段自然结束自动结算/推进（自动休息、完成落库），不再等用户点按钮
  const wasFocus = liveSession.value.currentPhase === 'focus'
  const endedTitle = liveSession.value.title || sessionTitleDraft.value
  const ok = await advanceSession(true)
  if (!ok) {
    // 推进失败（如正有其它请求）时清掉已处理标记，下一秒重试，避免自然结束被吞
    handledEndedPhaseKey.value = ''
    return
  }
  // 专注阶段自然结束即弹完成/部分/延期结算：关联块时同步状态；
  // 无关联块时仅在整场会话结束时弹，避免多轮次每轮打扰
  if (wasFocus && (linkedScheduleBlockId.value || !activeSession.value)) {
    completionTitle.value = endedTitle
    showCompletionDialog.value = true
  }
}

const resolveLinkedBlock = async (status) => {
  showCompletionDialog.value = false
  if (!linkedScheduleBlockId.value) {
    success(status === 'completed' ? '专注已完成' : status === 'skipped' ? '已延期，先休息一下' : '已记录部分完成，继续推进')
    return
  }
  try {
    await updateScheduleBlock(linkedScheduleBlockId.value, { status })
    success(status === 'completed' ? '计划块已完成' : status === 'skipped' ? '计划块已延期（跳过）' : '计划块保持进行中')
  } catch (err) {
    error('计划块同步失败', { description: err.message || '请稍后重试' })
  } finally {
    linkedScheduleBlockId.value = ''
    sessionStorage.removeItem('focusScheduleBlockId')
  }
}

const startClock = () => {
  if (clockTimer) return
  clockTimer = window.setInterval(syncClock, 1000)
}

const stopClock = () => {
  if (!clockTimer) return
  window.clearInterval(clockTimer)
  clockTimer = null
}

onMounted(async () => {
  startClock()
  document.addEventListener('visibilitychange', handleVisibilityChange)
  await loadDashboard()
  // 今日页整块点击 / 各专注入口带 workspace=1：直接落到专注工作台这一级
  if (route.query.workspace) {
    showWorkspace.value = true
  }
  // 从计划块进入：继承标题与时长，并记住关联块以便结束时同步状态
  if (route.query.scheduleBlockId) {
    linkedScheduleBlockId.value = route.query.scheduleBlockId
    sessionStorage.setItem('focusScheduleBlockId', String(route.query.scheduleBlockId))
    showWorkspace.value = true
    if (!activeSession.value) {
      if (route.query.title) sessionTitleDraft.value = String(route.query.title)
      const duration = Number(route.query.duration)
      if (duration > 0) preferences.focusDurationMinutes = Math.min(180, Math.max(1, Math.round(duration)))
    }
  }
})

onBeforeUnmount(() => {
  stopClock()
  window.removeEventListener('keydown', handleFocusModeKeydown, true)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  if (presenceTimer) clearInterval(presenceTimer)
  if (awayBannerTimer) clearTimeout(awayBannerTimer)
  clearNoisePress()
})
</script>

<style scoped>
.input-token {
  width: 100%;
  border-radius: 1rem;
  border: 1px solid rgba(228, 228, 231, 0.95);
  background: rgba(255, 255, 255, 0.96);
  padding: 0.68rem 0.92rem;
  color: rgb(24, 24, 27);
  outline: none;
  transition: all var(--motion-base) ease;
}

.dark .input-token {
  border-color: rgba(63, 63, 70, 0.95);
  background: rgba(9, 9, 11, 0.82);
  color: white;
}

.input-token:focus {
  border-color: rgb(24, 24, 27);
}

.dark .input-token:focus {
  border-color: white;
}

.input-token--preview {
  padding: 0.5rem 0.75rem;
  border-radius: var(--radius-lg);
  font-size: 0.8125rem;
}

.toggle-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  border-radius: 999px;
  border: 1px solid rgba(228, 228, 231, 0.95);
  background: rgba(255, 255, 255, 0.96);
  padding: 0.58rem 0.9rem;
  font-size: 0.875rem;
  color: rgb(39, 39, 42);
  transition: all var(--motion-base) ease;
}

.dark .toggle-chip {
  border-color: rgba(63, 63, 70, 0.95);
  background: rgba(9, 9, 11, 0.82);
  color: rgba(244, 244, 245, 0.92);
}

.toggle-chip--preview {
  gap: 0.35rem;
  padding: 0.42rem 0.72rem;
  font-size: 0.75rem;
}

.toggle-chip:has(input:checked) {
  border-color: rgba(16, 185, 129, 0.35);
  background: rgba(16, 185, 129, 0.08);
  color: rgb(6, 95, 70);
}

.dark .toggle-chip:has(input:checked) {
  border-color: rgba(16, 185, 129, 0.4);
  background: rgba(16, 185, 129, 0.15);
  color: rgb(167, 243, 208);
}

.timer-shell {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.timer-shell--focus {
  filter: drop-shadow(0 0 48px rgba(255, 255, 255, 0.08));
}

.timer-center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 0 2rem;
  text-align: center;
}

.control-button {
  border-radius: 1rem;
  border: 1px solid rgba(228, 228, 231, 0.95);
  background: rgba(255, 255, 255, 0.96);
  padding: 0.85rem 1rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: rgb(39, 39, 42);
  transition: all var(--motion-base) ease;
}

.control-button:hover {
  border-color: rgba(161, 161, 170, 0.95);
  background: rgba(250, 250, 250, 1);
}

.dark .control-button {
  border-color: rgba(63, 63, 70, 0.95);
  background: rgba(9, 9, 11, 0.82);
  color: rgba(244, 244, 245, 0.94);
}

.dark .control-button:hover {
  border-color: rgba(113, 113, 122, 0.95);
}

.control-button:disabled,
.focus-action:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.control-button--primary {
  border-color: rgb(5, 150, 105);
  background: rgb(5, 150, 105);
  color: white;
}

.control-button--primary:hover {
  border-color: rgb(4, 120, 87);
  background: rgb(4, 120, 87);
}

.control-button--success {
  border-color: rgba(16, 185, 129, 0.32);
  background: rgba(16, 185, 129, 0.09);
  color: rgb(6, 95, 70);
}

.dark .control-button--success {
  border-color: rgba(16, 185, 129, 0.36);
  background: rgba(16, 185, 129, 0.16);
  color: rgb(167, 243, 208);
}

.control-button--danger {
  border-color: rgba(220, 38, 38, 0.2);
  background: rgba(220, 38, 38, 0.08);
  color: rgb(153, 27, 27);
}

.dark .control-button--danger {
  border-color: rgba(248, 113, 113, 0.25);
  background: rgba(248, 113, 113, 0.12);
  color: rgb(254, 202, 202);
}

.focus-action {
  border-radius: 1rem;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.06);
  padding: 0.9rem 1.1rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: white;
  transition: all var(--motion-base) ease;
}

.focus-action:hover {
  background: rgba(255, 255, 255, 0.12);
}

.focus-action--primary {
  border-color: rgba(16, 185, 129, 0.42);
  background: rgba(16, 185, 129, 0.18);
  color: rgb(209, 250, 229);
}

.focus-action--primary:hover {
  background: rgba(16, 185, 129, 0.24);
}

.focus-action--success {
  border-color: rgba(59, 130, 246, 0.36);
  background: rgba(59, 130, 246, 0.16);
  color: rgb(191, 219, 254);
}

.focus-action--success:hover {
  background: rgba(59, 130, 246, 0.22);
}

.workspace-fade-enter-active,
.workspace-fade-leave-active {
  transition: opacity var(--motion-base) ease;
}

.workspace-fade-enter-from,
.workspace-fade-leave-to {
  opacity: 0;
}


/* ---------- 沉浸式全屏专注（方案 B）：黑白灰阶，动效 150/220/320 三档 ---------- */
.focus-stage {
  position: fixed;
  inset: 0;
  z-index: 100;
  overflow: hidden;
  background: #09090b;
  color: #fff;
}
/* 呼吸微光：4s 吸 / 6s 呼节奏的 10s 周期，峰值透明度 <= 6% 灰阶；休息更慢更暗 */
.focus-breath {
  position: absolute;
  inset: -20%;
  pointer-events: none;
  background: radial-gradient(circle at 50% 45%, rgba(255, 255, 255, 0.06), rgba(255, 255, 255, 0) 55%);
  animation: focus-breath 10s ease-in-out infinite;
}
.focus-stage.is-break .focus-breath {
  animation-duration: 16s;
  opacity: 0.55;
}
@keyframes focus-breath {
  0%, 100% { opacity: 0.35; transform: scale(0.96); }
  40% { opacity: 1; transform: scale(1.04); }
}
.focus-back {
  position: absolute;
  left: 1rem;
  top: 1rem;
  z-index: 20;
  min-height: 2.75rem;
  min-width: 2.75rem;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.15);
  background: rgba(255, 255, 255, 0.05);
  padding: 0.5rem 1rem;
  font-size: 0.875rem;
  font-weight: 500;
  color: #fff;
  transition: background 150ms ease;
}
.focus-back:hover { background: rgba(255, 255, 255, 0.1); }
.focus-away {
  position: absolute;
  left: 50%;
  top: 1.25rem;
  z-index: 20;
  max-width: calc(100vw - 8rem);
  transform: translateX(-50%);
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(24, 24, 27, 0.88);
  padding: 0.55rem 1.1rem;
  font-size: 0.8125rem;
  color: rgba(255, 255, 255, 0.88);
  text-align: center;
}
/* 竖版：任务头 / 点阵时间 / 噪音在场 纵向居中 */
.focus-layout {
  position: relative;
  z-index: 10;
  display: grid;
  height: 100%;
  grid-template-rows: auto 1fr auto;
  grid-template-areas: "head" "center" "side";
  align-items: center;
  justify-items: center;
  padding: 4.5rem 1.5rem 5.5rem;
}
.focus-head { grid-area: head; text-align: center; }
.focus-task {
  max-width: 80vw;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 1.0625rem;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: rgba(255, 255, 255, 0.92);
}
.focus-phase { margin-top: 0.35rem; font-size: 0.8125rem; color: rgba(255, 255, 255, 0.5); }
.focus-rounds { margin-top: 0.7rem; display: flex; justify-content: center; gap: 0.45rem; }
.focus-rounds span {
  width: 0.5rem; height: 0.5rem; border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  transition: background 320ms ease, border-color 320ms ease;
}
.focus-rounds span.done { background: #fff; border-color: #fff; }
.focus-rounds span.current { border-color: rgba(255, 255, 255, 0.85); background: rgba(255, 255, 255, 0.35); }

.focus-center { grid-area: center; display: flex; flex-direction: column; align-items: center; }
.focus-orbit {
  position: relative;
  width: min(78vw, 52vh, 30rem);
  aspect-ratio: 1;
}
.focus-dot {
  position: absolute;
  width: 0.45rem; height: 0.45rem;
  border-radius: 999px;
  transform: translate(-50%, -50%);
  background: rgba(255, 255, 255, 0.14);
  transition: background 320ms ease, box-shadow 320ms ease;
}
.focus-dot.lit { background: rgba(255, 255, 255, 0.92); }
.focus-dot.now { animation: focus-dot-now 2.4s ease-in-out infinite; }
@keyframes focus-dot-now {
  0%, 100% { box-shadow: 0 0 0 0 rgba(255, 255, 255, 0.35); }
  50% { box-shadow: 0 0 0 0.4rem rgba(255, 255, 255, 0); }
}
.focus-stage.is-ceremony .focus-dot.lit { box-shadow: 0 0 0.65rem rgba(255, 255, 255, 0.55); }
.focus-stage.is-paused .focus-orbit { opacity: 0.72; }
.focus-time {
  position: absolute;
  inset: 12%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.9rem;
  border-radius: 999px;
  color: #fff;
  transition: opacity 220ms ease;
}
.focus-time-value {
  font-size: clamp(3.4rem, 13vw, 6.5rem);
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}
.focus-stage.is-break .focus-time-value { opacity: 0.78; }
.focus-time-state { font-size: 0.8125rem; color: rgba(255, 255, 255, 0.52); }
.focus-stage.is-paused .focus-time-state { color: rgba(255, 255, 255, 0.85); }

.focus-ceremony { margin-top: 1.6rem; width: min(26rem, 88vw); text-align: center; }
.focus-ceremony-title { font-size: 0.9375rem; color: rgba(255, 255, 255, 0.88); }
.focus-ceremony-note { margin-top: 1rem; display: flex; gap: 0.5rem; }
.focus-ceremony-note input {
  min-width: 0; flex: 1;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.06);
  padding: 0.65rem 1.1rem;
  font-size: 0.875rem; color: #fff; outline: none;
}
.focus-ceremony-note input:focus { border-color: rgba(255, 255, 255, 0.55); }
.focus-ceremony-note input::placeholder { color: rgba(255, 255, 255, 0.38); }
.focus-ceremony button {
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: transparent;
  padding: 0.6rem 1.15rem;
  font-size: 0.875rem; font-weight: 500; color: rgba(255, 255, 255, 0.88);
  transition: background 150ms ease, opacity 150ms ease;
  white-space: nowrap;
}
.focus-ceremony button:hover:not(:disabled) { background: rgba(255, 255, 255, 0.1); }
.focus-ceremony button:disabled { opacity: 0.45; cursor: not-allowed; }
.focus-ceremony button.is-primary { background: #fff; border-color: #fff; color: #09090b; }
.focus-ceremony-settle {
  margin-top: 1rem; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 0.5rem;
  font-size: 0.8125rem; color: rgba(255, 255, 255, 0.55);
}
.focus-ceremony-actions { margin-top: 1.15rem; display: flex; justify-content: center; gap: 0.6rem; }

.focus-side {
  grid-area: side;
  display: flex; flex-direction: column; align-items: center; gap: 0.9rem;
  width: min(26rem, 88vw);
}
.focus-noise {
  min-height: 2.75rem;
  max-width: 100%;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: transparent;
  padding: 0.6rem 1.5rem;
  font-size: 0.875rem; font-weight: 500; color: rgba(255, 255, 255, 0.82);
  transition: background 150ms ease, color 150ms ease;
  touch-action: manipulation;
  -webkit-user-select: none; user-select: none;
}
.focus-noise.is-on { background: #fff; border-color: #fff; color: #09090b; }
.focus-noise-panel {
  width: 100%;
  border-radius: 1.25rem;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.05);
  padding: 1rem 1.1rem;
}
.focus-volume { display: block; font-size: 0.8125rem; color: rgba(255, 255, 255, 0.65); }
.focus-volume input { margin-top: 0.55rem; width: 100%; accent-color: #fff; }
.focus-recent { margin-top: 0.85rem; display: flex; flex-wrap: wrap; gap: 0.45rem; }
.focus-recent button {
  border-radius: 999px; border: 1px solid rgba(255, 255, 255, 0.18);
  padding: 0.4rem 0.85rem; font-size: 0.8125rem; color: rgba(255, 255, 255, 0.82);
  transition: background 150ms ease;
}
.focus-recent button.is-active { background: #fff; color: #09090b; border-color: #fff; }
.focus-noise-empty { margin-top: 0.7rem; font-size: 0.8125rem; color: rgba(255, 255, 255, 0.45); }
.focus-presence { display: flex; align-items: center; gap: 0.6rem; font-size: 0.8125rem; color: rgba(255, 255, 255, 0.6); }
.focus-presence-avatars { display: inline-flex; }
.focus-presence-avatar {
  width: 1.7rem; height: 1.7rem; border-radius: 999px; overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.3); background: rgba(255, 255, 255, 0.12);
  display: inline-flex; align-items: center; justify-content: center;
  font-size: 0.75rem; color: #fff;
}
.focus-presence-avatar + .focus-presence-avatar { margin-left: -0.45rem; }
.focus-presence-avatar img { width: 100%; height: 100%; object-fit: cover; }
.focus-presence-avatar i { font-style: normal; }

/* 控制条：底部控制柄 / 上滑唤出 */
.focus-controls-wrap {
  position: absolute; left: 50%; bottom: 0; z-index: 20;
  transform: translateX(-50%);
  width: min(34rem, 94vw);
  display: flex; flex-direction: column; align-items: center;
}
.focus-handle {
  min-height: 2.75rem; min-width: 5.5rem;
  display: flex; align-items: center; justify-content: center;
}
.focus-handle span {
  width: 3rem; height: 0.3rem; border-radius: 999px;
  background: rgba(255, 255, 255, 0.32);
  transition: background 150ms ease;
}
.focus-handle:hover span { background: rgba(255, 255, 255, 0.6); }
.focus-controls {
  width: 100%;
  margin-bottom: 1.1rem;
  border-radius: 1.5rem;
  border: 1px solid rgba(255, 255, 255, 0.13);
  background: rgba(20, 20, 23, 0.92);
  backdrop-filter: blur(18px);
  padding: 1rem 1.1rem;
}
.focus-controls-row { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.focus-controls-row button {
  flex: 1 1 auto;
  min-height: 2.75rem;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  padding: 0.6rem 1rem;
  font-size: 0.875rem; font-weight: 500; color: rgba(255, 255, 255, 0.9);
  transition: background 150ms ease, opacity 150ms ease;
}
.focus-controls-row button:hover:not(:disabled) { background: rgba(255, 255, 255, 0.1); }
.focus-controls-row button:disabled { opacity: 0.4; cursor: not-allowed; }
.focus-controls .focus-volume { margin-top: 0.95rem; }
.focus-sound-panel {
  margin-top: 0.95rem;
  max-height: 46vh; overflow-y: auto;
  border-radius: 1.25rem;
}
.focus-bar-enter-active, .focus-bar-leave-active { transition: opacity 220ms ease, transform 220ms ease; }
.focus-bar-enter-from, .focus-bar-leave-to { opacity: 0; transform: translateY(0.9rem); }

/* 横版：左任务状态 / 中点阵时间 / 右噪音·在场·控制，屏幕横过来自动切换 */
@media (orientation: landscape) and (min-width: 640px) {
  .focus-layout {
    grid-template-rows: 1fr;
    grid-template-columns: minmax(8.5rem, 1fr) auto minmax(8.5rem, 1fr);
    grid-template-areas: "head center side";
    padding: 1.25rem 2rem 3.6rem;
    column-gap: 1.5rem;
  }
  .focus-head { text-align: left; justify-self: start; }
  .focus-task { max-width: 24vw; white-space: normal; }
  .focus-rounds { justify-content: flex-start; }
  .focus-orbit { width: min(46vw, 72vh, 26rem); }
  .focus-time-value { font-size: clamp(2.6rem, 11vh, 5rem); }
  .focus-side { justify-self: end; align-items: flex-end; width: min(17rem, 30vw); }
  .focus-presence { flex-direction: row-reverse; }
  .focus-ceremony { margin-top: 0.8rem; }
  .focus-back { left: 1rem; top: 0.75rem; }
  .focus-away { top: 0.85rem; }
  .focus-sound-panel { max-height: 58vh; }
}
@media (orientation: landscape) and (min-width: 640px) and (min-height: 601px) {
  .focus-orbit { width: min(62vh, 30rem); }
  .focus-time-value { font-size: clamp(3.4rem, 10vh, 6.5rem); }
}
@media (prefers-reduced-motion: reduce) {
  .focus-breath { animation: none; opacity: 0.5; }
  .focus-dot, .focus-rounds span { transition: none; }
  .focus-dot.now { animation: none; }
  .focus-bar-enter-active, .focus-bar-leave-active { transition: none; }
}
</style>



