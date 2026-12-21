// 新手问诊规则引擎（五问 → 7 天梯度）
// 输入：目标类型 / 当前水平 / 失控场景 / 可用时间（按最差天）/ 作息时段
// 输出与后端 goalPlanPreview 同结构（habits / dailyTemplate / weeks / reviewCards），
// 另带 gradientDays：每天 最小版 + 正常版 + 救援预案。
// AI 可用时在规则骨架上个性化文案；AI 不可用/失败时本模块直接兜底落库预览。

export const GOAL_TYPES = [
  { key: 'exam', label: '考试学习', hint: '考证、考研、语言、课程' },
  { key: 'fitness', label: '健身健康', hint: '减脂、增肌、跑步、作息' },
  { key: 'work', label: '工作技能', hint: '编程、升职、转行、副业' },
  { key: 'habit', label: '习惯养成', hint: '早起、阅读、戒掉坏习惯' },
  { key: 'creative', label: '创作输出', hint: '写作、视频、绘画、作品集' }
]

export const LEVELS = [
  { key: 'beginner', label: '零基础 / 刚起步', hint: '还没系统做过，先立节奏', factors: [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] },
  { key: 'some', label: '有点基础，断断续续', hint: '做过但没坚持下来', factors: [0.55, 0.65, 0.75, 0.8, 0.9, 0.95, 1] },
  { key: 'experienced', label: '有基础，想突破', hint: '能稳定执行，差强度和结构', factors: [0.7, 0.75, 0.85, 0.9, 0.95, 1, 1] }
]

export const SCHEDULES = [
  { key: 'morning', label: '早鸟型', hint: '早上推进，晚上收尾', slot: '早上', time: '07:30' },
  { key: 'evening', label: '夜猫型', hint: '白天忙，晚上才有整块', slot: '晚上', time: '21:00' },
  { key: 'fragment', label: '碎片型', hint: '只有零碎间隙，拆小块塞', slot: '碎片间隙', time: '12:30' },
  { key: 'shift', label: '作息不规律', hint: '轮班/加班多，锚点绑事件不绑钟点', slot: '锚点时段', time: '20:00' }
]

const TYPE_TEMPLATES = {
  exam: {
    habit: '每日刷题/背诵',
    focus: ['摸底 + 建错题本', '高频考点精练', '限时小测', '错题回炉', '真题模拟一段', '薄弱项补强', '周测 + 复盘'],
    minimum: '背 10 个高频点 / 做 5 道题',
    normal: (m) => `精练 + 订正 ${m} 分钟，错题进错题本`,
    cards: ['高频考点卡', '错题回炉卡', '公式/句型卡']
  },
  fitness: {
    habit: '每日运动打卡',
    focus: ['低强度启动 + 拉伸', '核心激活', '有氧节奏', '力量基础动作', '有氧 + 核心', '全身循环', '轻量恢复 + 量体重'],
    minimum: '拉伸 + 快走 5 分钟',
    normal: (m) => `训练 ${m} 分钟（含热身拉伸），记录组数/距离`,
    cards: ['动作要点卡', '饮食保底卡']
  },
  work: {
    habit: '每日技能练习',
    focus: ['拆目标 + 搭环境', '核心概念过一遍', '跟练一个小案例', '独立做一个小产出', '查漏补缺', '做完整小项目一段', '整理笔记 + 周复盘'],
    minimum: '看 1 节课 / 写 10 行代码 / 记 3 条笔记',
    normal: (m) => `深度练习 ${m} 分钟，必须留下一个可见产出`,
    cards: ['核心概念卡', '踩坑记录卡']
  },
  habit: {
    habit: '每日最小行动',
    focus: ['只做最小版，立锚点', '最小版 + 记录触发点', '正常版试运行', '环境改造（减少阻力）', '正常版 + 复盘', '接近目标量', '周复盘，定下周量'],
    minimum: '做 2 分钟版本（打开书/穿上鞋就算开始）',
    normal: (m) => `完整做 ${m} 分钟，做完立刻打卡`,
    cards: ['触发点记录卡', '为什么开始卡']
  },
  creative: {
    habit: '每日创作输出',
    focus: ['收集素材 + 定选题', '粗糙初稿（不许改）', '续写/续做一段', '打磨结构', '完成一个小作品', '发布/分享一次', '复盘反馈 + 定下个选题'],
    minimum: '写 100 字 / 画 5 分钟草图 / 拍 1 条素材',
    normal: (m) => `专注创作 ${m} 分钟，先完成再完美`,
    cards: ['灵感素材卡', '选题库卡']
  }
}

const SCENE_RESCUE = {
  streak: '断了不清零：今天只做最小版，把节奏接上，明天照常，不补昨天的量。',
  backlog: '积压先压缩：只留今天这一块，其余顺延，不看逾期列表，先做最小版。',
  fragment: '整块没了就拆碎：最小版拆成 2 个间隙做完，也算完成。',
  forget: '忘了就先复习：用复习卡过一遍旧内容，再做今天的最小版。',
  perfect: '状态差就降档：只做最小版，正常版自动顺延，不预支明天。',
  none: '崩了先做最小版，保住不断线；其余顺延，不自责、不补量。'
}

const round5 = (n) => Math.max(5, Math.round(n / 5) * 5)

export function buildRulePlan({ goal = '', goalType = 'habit', level = 'beginner', scene = 'none', minutes = 30, schedule = 'evening' } = {}) {
  const type = TYPE_TEMPLATES[goalType] || TYPE_TEMPLATES.habit
  const levelDef = LEVELS.find((l) => l.key === level) || LEVELS[0]
  const scheduleDef = SCHEDULES.find((s) => s.key === schedule) || SCHEDULES[1]
  const target = Math.min(600, Math.max(10, Number(minutes) || 30))
  const rescue = SCENE_RESCUE[scene] || SCENE_RESCUE.none

  const gradientDays = levelDef.factors.map((factor, i) => {
    const normalMinutes = Math.min(target, Math.max(Math.min(10, target), round5(target * factor)))
    const minimumMinutes = Math.min(normalMinutes, round5(normalMinutes * 0.35))
    return {
      day: i + 1,
      focus: type.focus[i],
      slot: scheduleDef.slot,
      time: scheduleDef.time,
      minimum: { title: type.minimum, minutes: minimumMinutes },
      normal: { title: type.normal(normalMinutes), minutes: normalMinutes },
      rescue
    }
  })

  return {
    source: 'rule',
    goal,
    goalType,
    level,
    scene,
    schedule,
    gradientDays,
    habits: [{ name: `${type.habit}（${goal || '我的目标'}）` }],
    dailyTemplate: gradientDays.map((d) => ({
      slot: `${d.slot} ${d.time}`,
      title: `第 ${d.day} 天 · ${d.focus}`,
      duration: d.normal.minutes
    })),
    weeks: [{
      focus: `第一周：${type.focus[0]} → ${type.focus[6]}`,
      tasks: gradientDays.map((d) => `第 ${d.day} 天 ${d.focus}（正常版 ${d.normal.minutes} 分钟 / 最小版 ${d.minimum.minutes} 分钟）`)
    }],
    reviewCards: type.cards.map((title) => ({ title }))
  }
}
