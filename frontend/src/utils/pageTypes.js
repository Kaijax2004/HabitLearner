// 记录页型（计划 / 笔记 / 备忘）的唯一口径：列表、编辑壳、转换入口共用。
// 双编辑器合并第一步：先统一命名与选项，路由分流暂不变
// （plan 且有 source_plan_id → PlanEditorView，其余 → WorkspacePageView）。
export const PAGE_TYPE_OPTIONS = [
  { label: '计划', value: 'plan' },
  { label: '笔记', value: 'note' },
  { label: '备忘', value: 'memo' }
]

export const PAGE_TYPE_LABEL = Object.fromEntries(
  PAGE_TYPE_OPTIONS.map((option) => [option.value, option.label])
)

export const PAGE_TYPE_ICON = { plan: '计', note: '记', memo: '备' }

export const isPageType = (type) => PAGE_TYPE_OPTIONS.some((option) => option.value === type)

export const pageTypeLabel = (type, fallback = '计划') => PAGE_TYPE_LABEL[type] || fallback

export const pageTypeIcon = (type, fallback = 'P') => PAGE_TYPE_ICON[type] || fallback

// 复习卡只从笔记 / 备忘生成，计划页不放入口
export const canReviewCardsFor = (type) => type === 'note' || type === 'memo'
