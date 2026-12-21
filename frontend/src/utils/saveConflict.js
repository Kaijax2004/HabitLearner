// 冲突不丢字（一期）网页端共用：保存状态文案、409 解析、按块合并。
// 双端顶栏同文案（手机端照此对齐）：
//   已保存 HH:mm / 保存中… / 离线，联网自动同步
// 另有：未保存…（刚改未落库）/ 有冲突，待选择 / 保存失败

export const formatSavedTime = (value) => {
  const date = value instanceof Date ? value : new Date(value || Date.now())
  if (Number.isNaN(date.getTime())) return ''
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

// state: saved | saving | unsaved | offline | conflict | error
export const saveStatusText = (state, savedAt) => {
  switch (state) {
    case 'saving': return '保存中…'
    case 'offline': return '离线，联网自动同步'
    case 'conflict': return '有冲突，待选择'
    case 'error': return '保存失败'
    case 'unsaved': return '未保存…'
    case 'saved':
    default: {
      const time = savedAt ? formatSavedTime(savedAt) : ''
      return time ? `已保存 ${time}` : '已保存'
    }
  }
}

// api/index.js 对非 2xx 返回 { success:false, code, details: 原始body }；
// 409 的对方版数据在 details.data.server。
export const conflictServerOf = (response) => {
  if (!response || response.success) return null
  const body = response.details || response
  const isConflict = response.code === 409
    || String(response.code || '').endsWith('_CONFLICT')
    || body?.data?.conflict === true
  if (!isConflict) return null
  return body?.data?.server || null
}

export const isOfflineFailure = (response) => Boolean(
  response && !response.success && (response.code === 0 || response.code === '0')
)

export const blockTextOf = (block) => {
  const content = block?.content
  if (!content) return ''
  if (typeof content === 'string') return content.trim()
  const direct = content.text || content.title || content.value || content.code || ''
  if (String(direct).trim()) return String(direct).trim()
  if (Array.isArray(content.items)) {
    return content.items.map((item) => (typeof item === 'string' ? item : item?.text || '')).join('\n').trim()
  }
  if (content.html) return String(content.html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  return ''
}

export const blocksTextOf = (blocks = []) => (blocks || [])
  .map(blockTextOf)
  .filter(Boolean)
  .join('\n')

const linesOf = (text) => String(text || '')
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean)

// 单块合并：对方版行序为底，我的行里对方没有的按原序补上——两边字都不丢。
// 返回新 content（text 为合并文本，html/document 清空由编辑器按 text 重建）。
export const mergeBlockContent = (mineContent, serverContent) => {
  const serverText = blockTextOf({ content: serverContent })
  const mineText = blockTextOf({ content: mineContent })
  const merged = linesOf(serverText)
  const seen = new Set(merged)
  linesOf(mineText).forEach((line) => {
    if (!seen.has(line)) {
      seen.add(line)
      merged.push(line)
    }
  })
  return {
    ...(serverContent && typeof serverContent === 'object' ? serverContent : {}),
    text: merged.join('\n'),
    html: '',
    document: null
  }
}

// 整页按块取新合并：同 id 块取 updatedAt/version 较新的一版；
// 只在一边存在的块保留（对方新增的排原位，我新增的补在后面），
// 文本完全重复的块去重。用于记录全量保存冲突的「合并」。
export const mergeBlocksByNewer = (mineBlocks = [], serverBlocks = []) => {
  const mineById = new Map((mineBlocks || []).filter((b) => b?.id != null).map((b) => [String(b.id), b]))
  const merged = []
  const seenTexts = new Set()
  const push = (block) => {
    const text = blockTextOf(block)
    const key = `${block?.type || 'text'}:${text}`
    if (text && seenTexts.has(key)) return
    if (text) seenTexts.add(key)
    merged.push(block)
  }
  ;(serverBlocks || []).forEach((serverBlock) => {
    const mine = mineById.get(String(serverBlock.id))
    if (!mine) { push(serverBlock); return }
    const mineTime = Date.parse(mine.updatedAt || mine.updated_at || '') || 0
    const serverTime = Date.parse(serverBlock.updatedAt || serverBlock.updated_at || '') || 0
    const mineNewer = mineTime > serverTime
      || (mineTime === serverTime && Number(mine.version || 0) > Number(serverBlock.version || 0))
    // 我这版是未落库的编辑（无新 updatedAt）时不能只看时间：
    // 文本不同则合并两边行，避免任一版丢字。
    if (!mineNewer && blockTextOf(mine) && blockTextOf(mine) !== blockTextOf(serverBlock)) {
      push({ ...serverBlock, content: mergeBlockContent(mine.content, serverBlock.content) })
      return
    }
    push(mineNewer ? mine : serverBlock)
  })
  const serverIds = new Set((serverBlocks || []).map((b) => String(b.id)))
  ;(mineBlocks || []).forEach((mine) => {
    if (mine?.id == null || !serverIds.has(String(mine.id))) push(mine)
  })
  return merged
}
