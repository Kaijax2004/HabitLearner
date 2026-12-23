<template>
  <section class="final-cta" aria-labelledby="final-cta-title">
    <div class="fc-orbit" aria-hidden="true">
      <span class="fc-ring fc-ring--outer"></span>
      <span class="fc-ring fc-ring--inner"></span>
      <span class="fc-core"></span>
    </div>
    <div class="fc-inner">
      <p class="fc-eyebrow">超级 AI 个人工作台</p>
      <h2 id="final-cta-title">先生成未来 7 天，<br>剩下的交给每天的救援。</h2>
      <form class="fc-form" @submit.prevent="$emit('submit')">
        <label class="fc-sr-only" for="final-goal">你的目标</label>
        <input
          id="final-goal"
          :value="goal"
          type="text"
          maxlength="80"
          autocomplete="off"
          placeholder="例如：3 个月过英语六级"
          @input="$emit('update:goal', $event.target.value)"
        >
        <button type="submit" class="fc-btn">
          {{ isAuthenticated ? '用这个目标生成计划' : '免费生成我的 7 天计划' }}
        </button>
      </form>
      <p class="fc-note">注册后 1 分钟问诊 · 可跳过 · 也可一键填入示例数据先逛逛</p>
      <div class="fc-secondary">
        <a href="#journey">先看新手路线</a>
        <RouterLink v-if="!isAuthenticated" to="/auth">已有账号，直接登录</RouterLink>
        <RouterLink v-else to="/dashboard">进入工作台</RouterLink>
      </div>
    </div>
  </section>
</template>

<script setup>
defineProps({
  goal: { type: String, default: '' },
  isAuthenticated: { type: Boolean, default: false }
})
defineEmits(['update:goal', 'submit'])
</script>

<style scoped>
.final-cta {
  position: relative;
  overflow: hidden;
  max-width: 1240px;
  margin: 24px auto 72px;
  width: calc(100% - clamp(40px, 10vw, 112px));
  padding: clamp(56px, 8vw, 96px) clamp(24px, 5vw, 64px) clamp(64px, 8vw, 104px);
  border-radius: var(--radius-xl);
  background:
    radial-gradient(rgba(250,250,250,.13) 1.1px, transparent 1.2px) 0 0 / 30px 30px,
    var(--ink);
  color: var(--paper);
  text-align: center;
}
.fc-orbit {
  position: absolute;
  left: 50%;
  bottom: -46%;
  width: min(880px, 130vw);
  aspect-ratio: 2.6;
  transform: translateX(-50%);
  pointer-events: none;
}
.fc-ring {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 1px solid rgba(250,250,250,.34);
}
.fc-ring--inner {
  inset: 16% 12%;
  border-color: rgba(250,250,250,.2);
}
.fc-core {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: rgba(250,250,250,.8);
  transform: translate(-50%, -50%);
}
@media (prefers-reduced-motion: no-preference) {
  .fc-orbit { animation: fc-drift 26s ease-in-out infinite alternate; }
  @keyframes fc-drift {
    from { transform: translateX(-52%) rotate(-1.2deg); }
    to { transform: translateX(-48%) rotate(1.2deg); }
  }
}
.fc-inner { position: relative; }
.fc-eyebrow {
  margin: 0 0 22px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: .22em;
  color: rgba(250,250,250,.62);
}
.final-cta h2 {
  margin: 0;
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
  font-size: clamp(32px, 4.8vw, 54px);
  font-weight: 600;
  letter-spacing: -.03em;
  line-height: 1.14;
}
.fc-form {
  display: flex;
  gap: 6px;
  align-items: center;
  max-width: 640px;
  margin: 38px auto 0;
  padding: 6px;
  border: 1px solid rgba(250,250,250,.28);
  border-radius: 999px;
  background: rgba(250,250,250,.96);
  box-shadow: var(--shadow-3);
}
.fc-form:focus-within { outline: 2px solid var(--accent-on-dark); outline-offset: 3px; }
.fc-form input {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 52px;
  padding: 13px 20px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ink);
  font-size: 16px;
}
.fc-form input::placeholder { color: #71717a; }
.fc-form input:focus { outline: none; }
.fc-btn {
  flex: none;
  min-height: 52px;
  padding: 13px 28px;
  border: 0;
  border-radius: 999px;
  background: var(--ink);
  color: var(--paper);
  font: inherit;
  font-size: 16px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
  transition: opacity var(--motion-fast) ease, transform var(--motion-fast) ease;
}
.fc-btn:hover { opacity: .88; }
.fc-btn:active { transform: scale(.98); }
.fc-btn:focus-visible { outline: 2px solid var(--accent-on-dark); outline-offset: 2px; }
.fc-note {
  margin: 20px 0 0;
  font-size: 13px;
  letter-spacing: .04em;
  color: rgba(250,250,250,.68);
}
.fc-secondary {
  display: flex;
  gap: 26px;
  justify-content: center;
  flex-wrap: wrap;
  margin-top: 10px;
}
.fc-secondary a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-size: 14px;
  color: rgba(250,250,250,.85);
  text-decoration: underline;
  text-underline-offset: 5px;
  text-decoration-color: rgba(250,250,250,.55);
  transition: opacity var(--motion-fast) ease;
}
.fc-secondary a:hover { opacity: .75; }
.fc-secondary a:focus-visible { outline: 2px solid var(--accent-on-dark); outline-offset: 2px; }
.fc-sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
@media (max-width: 640px) {
  .fc-form { flex-direction: column; align-items: stretch; border-radius: var(--radius-xl); padding: 8px; }
  .fc-form input { text-align: center; }
  .fc-btn { width: 100%; }
}
</style>
