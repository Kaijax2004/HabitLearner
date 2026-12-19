<template>
  <AppLayout title="复习">
    <div class="review-shell">
      <header class="review-header">
        <div>
          <p class="review-eyebrow">Review Cards</p>
          <p class="review-subtitle">
            复习卡来自笔记、备忘和收集箱里生成的卡片。到期先自己回想，再翻卡自评：
            答对间隔自动拉长，答错明天再来。
          </p>
        </div>
        <div class="review-stats">
          <span>今日到期 <strong>{{ dueCount }}</strong></span>
          <span>全部卡片 <strong>{{ totalCount }}</strong></span>
        </div>
      </header>

      <div v-if="loading" class="review-empty">正在加载复习卡…</div>

      <template v-else-if="currentCard">
        <p class="review-progress">第 {{ answeredCount + 1 }} / {{ sessionTotal }} 张</p>
        <article class="review-card">
          <p class="review-card-title">{{ currentCard.title }}</p>
          <p class="review-card-question">{{ currentCard.question }}</p>
          <button v-if="!revealed" type="button" class="review-reveal" @click="revealed = true">
            想好了，翻卡看答案
          </button>
          <template v-else>
            <div class="review-answer">
              <p>{{ currentCard.answer }}</p>
              <ul v-if="currentCard.points?.length">
                <li v-for="(point, index) in currentCard.points" :key="index">{{ point }}</li>
              </ul>
            </div>
            <div class="review-actions">
              <button type="button" class="is-forgot" :disabled="answering" @click="answer(false)">
                没记住 · 明天再来
              </button>
              <button type="button" class="is-remembered" :disabled="answering" @click="answer(true)">
                记住了 · 拉长间隔
              </button>
            </div>
          </template>
          <footer class="review-card-meta">
            <span>当前间隔 {{ currentCard.interval_days }} 天 · 已复习 {{ currentCard.review_count }} 次</span>
            <router-link v-if="currentCard.source?.page_id" :to="`/records/${currentCard.source.page_id}`">
              来源：{{ sourceLabel(currentCard) }}「{{ currentCard.source.title || '原文' }}」→
            </router-link>
            <span v-else-if="currentCard.capture_id">来源：收集箱</span>
          </footer>
        </article>

        <section v-if="queue.length > 1" class="review-queue">
          <p class="review-queue-title">接下来到期</p>
          <div v-for="card in queue.slice(1)" :key="card.id" class="review-queue-row">
            <span>{{ card.title }}</span>
            <span class="review-queue-source">{{ sourceLabel(card) }}</span>
          </div>
        </section>
      </template>

      <div v-else class="review-empty">
        <p class="review-empty-title">{{ emptyState?.title || '今天没有到期的复习卡' }}</p>
        <p>{{ emptyState?.description || '' }}</p>
        <p v-if="nextDueDate">下一张到期：{{ nextDueDate }}</p>
        <div class="review-empty-actions">
          <router-link to="/records?type=note">去笔记生成复习卡</router-link>
          <router-link to="/captures">去收集箱</router-link>
          <router-link to="/review">写今日复盘</router-link>
        </div>
      </div>
    </div>
  </AppLayout>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import AppLayout from '@/components/AppLayout.vue'
import { useToast } from '@/composables/useToast'
import { answerReviewCard, getDueReviewCards } from '@/api/workbench.js'

const { success, error } = useToast()
const loading = ref(true)
const queue = ref([])
const dueCount = ref(0)
const totalCount = ref(0)
const emptyState = ref(null)
const nextDueDate = ref('')
const revealed = ref(false)
const answering = ref(false)
const answeredCount = ref(0)
const sessionTotal = ref(0)

const currentCard = computed(() => queue.value[0] || null)

const sourceLabel = (card) => ({
  plan: '计划',
  note: '笔记',
  memo: '备忘',
  capture: '收集箱'
}[card.source?.type] || (card.capture_id ? '收集箱' : '复习卡'))

const load = async () => {
  loading.value = true
  const response = await getDueReviewCards()
  loading.value = false
  if (!response.success) {
    error('复习卡加载失败', { description: response.error || '请稍后重试' })
    return
  }
  queue.value = response.data.cards || []
  dueCount.value = response.data.dueCount || 0
  totalCount.value = response.data.totalCount || 0
  emptyState.value = response.data.emptyState || null
  nextDueDate.value = response.data.nextDueDate || ''
  if (!sessionTotal.value) sessionTotal.value = queue.value.length
  revealed.value = false
}

const answer = async (correct) => {
  if (!currentCard.value || answering.value) return
  answering.value = true
  const response = await answerReviewCard(currentCard.value.id, correct)
  answering.value = false
  if (!response.success) {
    error('答题回写失败', { description: response.error || '请稍后重试' })
    return
  }
  success(response.message || (correct ? '记住了' : '明天再来一次'))
  answeredCount.value += 1
  queue.value = queue.value.slice(1)
  dueCount.value = response.data.remainingDue ?? Math.max(0, dueCount.value - 1)
  revealed.value = false
  if (!queue.value.length) {
    sessionTotal.value = 0
    answeredCount.value = 0
    await load()
  }
}

onMounted(load)
</script>

<style scoped>
.review-shell {
  width: min(100%, 56rem);
  margin: 0 auto;
  padding: 1.5rem clamp(1rem, 4vw, 3rem) 6rem;
}
.review-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-end;
  gap: 1rem;
}
.review-eyebrow {
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--workbench-text-muted);
}
.review-subtitle {
  margin-top: 0.35rem;
  color: var(--workbench-text-muted);
  font-size: 0.9rem;
  line-height: 1.6;
  max-width: 36rem;
}
.review-stats {
  display: flex;
  gap: 1.25rem;
  color: var(--workbench-text-muted);
  font-size: 0.85rem;
}
.review-stats strong { color: var(--workbench-text); font-size: 1.1rem; }
.review-progress {
  margin-top: 1.75rem;
  color: var(--workbench-text-muted);
  font-size: 0.82rem;
}
.review-card {
  margin-top: 0.75rem;
  border: 1px solid var(--workbench-border);
  border-radius: 20px;
  background: var(--workbench-surface-muted);
  padding: clamp(1.25rem, 4vw, 2.5rem);
  display: grid;
  gap: 1rem;
}
.review-card-title {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--workbench-text-muted);
}
.review-card-question {
  font-size: clamp(1.25rem, 3vw, 1.75rem);
  font-weight: 700;
  line-height: 1.45;
  color: var(--workbench-text);
}
.review-reveal {
  justify-self: start;
  border: 1px solid var(--workbench-border);
  border-radius: 999px;
  background: var(--workbench-surface-muted);
  color: var(--workbench-text);
  padding: 0.6rem 1.4rem;
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
}
.review-answer {
  border-top: 1px solid var(--workbench-border);
  padding-top: 1rem;
  color: var(--workbench-text);
  line-height: 1.7;
  white-space: pre-wrap;
}
.review-answer ul { margin-top: 0.5rem; padding-left: 1.2rem; color: var(--workbench-text-muted); }
.review-actions { display: flex; gap: 0.75rem; flex-wrap: wrap; }
.review-actions button {
  border-radius: 999px;
  padding: 0.65rem 1.4rem;
  font-size: 0.9rem;
  font-weight: 650;
  cursor: pointer;
  border: 1px solid var(--workbench-border);
  background: transparent;
  color: var(--workbench-text);
}
.review-actions .is-remembered {
  background: var(--workbench-text);
  color: var(--workbench-surface-muted);
}
.review-actions button:disabled { opacity: 0.5; cursor: default; }
.review-card-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  color: var(--workbench-text-muted);
  font-size: 0.78rem;
}
.review-card-meta a { color: var(--workbench-text-muted); }
.review-queue { margin-top: 2rem; }
.review-queue-title { font-size: 0.82rem; font-weight: 700; color: var(--workbench-text-muted); }
.review-queue-row {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.7rem 0.25rem;
  border-bottom: 1px solid var(--workbench-border);
  color: var(--workbench-text);
  font-size: 0.9rem;
}
.review-queue-source { color: var(--workbench-text-muted); font-size: 0.78rem; }
.review-empty {
  padding: 3.5rem 1rem;
  text-align: center;
  color: var(--workbench-text-muted);
  display: grid;
  gap: 0.75rem;
  justify-items: center;
}
.review-empty-title { font-size: 1.15rem; font-weight: 700; color: var(--workbench-text); }
.review-empty-actions { display: flex; gap: 1.25rem; flex-wrap: wrap; justify-content: center; }
.review-empty-actions a { color: var(--workbench-text); font-size: 0.88rem; font-weight: 600; }
</style>
