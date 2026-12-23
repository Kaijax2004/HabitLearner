<template>
  <div class="trust-evidence">
    <div v-for="item in items" :key="item.title" class="te-cell">
      <p class="te-title">{{ item.title }}</p>
      <p class="te-body">{{ item.body }}</p>
      <a
        v-if="item.href"
        class="te-link"
        :href="item.href"
        target="_blank"
        rel="noopener"
      >{{ item.linkLabel }} ↗</a>
    </div>
  </div>
</template>

<script setup>
const items = [
  {
    title: '开源，可自托管',
    body: '代码公开在 GitHub，不想用托管版，可以把整套服务跑在自己的服务器上。',
    href: 'https://github.com/Kaijax2004/HabitLearner',
    linkLabel: 'GitHub 仓库'
  },
  {
    title: 'BYOK，不绑模型',
    body: '默认小安走 LiteLLM 智能路由免填 Key，也可自带模型 Key；生成标注供应商名，智能规则常驻免配置，规则生成标注「习知-规则」。'
  },
  {
    title: '数据在你手里',
    body: '记录可导出，示例数据带标记随时删；成长周报图在本地浏览器生成，不点不外发。'
  },
  {
    title: '作者自己在用',
    body: '习知是作者每天在用的工作台，上线过程和取舍都写在博客里，没有编造的用户故事。',
    href: 'https://www.kaijax.cn/习知-habitlearner-上线计划崩了也能被捞回来的-ai-习惯养成工具开源了/',
    linkLabel: '读上线文'
  }
]
</script>

<style scoped>
.trust-evidence {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin-top: 36px;
  border-top: 1px solid var(--w-line, rgba(24,24,27,.12));
}
.te-cell {
  padding: 26px 26px 6px 0;
}
.te-cell + .te-cell {
  padding-left: 26px;
  border-left: 1px solid var(--w-line, rgba(24,24,27,.12));
}
.te-title {
  margin: 0 0 10px;
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
  font-size: 19px;
  letter-spacing: -.01em;
  color: var(--w-ink, var(--ink));
}
.te-body {
  margin: 0;
  color: var(--w-muted, var(--ink-soft));
  line-height: 1.85;
  font-size: 14px;
}
.te-link {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  margin-top: 6px;
  font-size: 14px;
  font-weight: 700;
  color: var(--w-ink, var(--ink));
  text-decoration: underline;
  text-underline-offset: 5px;
  text-decoration-color: color-mix(in srgb, var(--w-accent, var(--accent-strong)) 55%, transparent);
  transition: opacity var(--motion-fast) ease;
}
.te-link:hover { opacity: .72; }
.te-link:focus-visible { outline: 2px solid var(--w-focus, var(--accent-strong)); outline-offset: 2px; }

@media (max-width: 900px) {
  .trust-evidence { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .te-cell { padding: 22px 18px 4px 0; }
  .te-cell + .te-cell { padding-left: 18px; }
  .te-cell:nth-child(3) { padding-left: 0; border-left: 0; }
  .te-cell:nth-child(n+3) { border-top: 1px solid var(--w-line, rgba(24,24,27,.12)); }
}
@media (max-width: 520px) {
  .trust-evidence { grid-template-columns: 1fr; }
  .te-cell { padding: 20px 0 2px; }
  .te-cell + .te-cell { padding-left: 0; border-left: 0; border-top: 1px solid var(--w-line, rgba(24,24,27,.12)); }
}
</style>
