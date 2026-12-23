// 小安聊天 Markdown 渲染：标题/列表/表格横滑/代码块/引用，行内格式复用 autoFormat 的安全转义。
import { inlineMdHtml } from './autoFormat.js'

const escapeHtml = (v = '') => String(v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

// JSON 信封绝不外露（前端最后一道防线，与后端 sanitizeReply 同口径）
export const displayChatContent = (value) => {
  let text = String(value || '').trim()
  for (let depth = 0; depth < 3; depth += 1) {
    if (!text.startsWith('{') && !text.startsWith('```')) break
    try {
      const parsed = JSON.parse(text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim())
      const inner = String(parsed?.reply || parsed?.answer || parsed?.message || '').trim()
      if (!inner || inner === text) break
      text = inner
    } catch { break }
  }
  if (/^\{/.test(text) && /"(actions|reply|payload|blocks)"/.test(text)) {
    const match = text.match(/"reply"\s*:\s*"((?:\\.|[^"\\])*)"/)
    if (match) {
      try { return JSON.parse(`"${match[1]}"`) } catch { /* fallthrough */ }
    }
    return '已生成，见下方卡片。'
  }
  return text
}

export const chatMarkdownHtml = (value) => {
  const lines = displayChatContent(value).split('\n')
  const out = []
  let list = null // 'ul' | 'ol'
  let code = null
  let table = null
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null } }
  const closeTable = () => {
    if (!table) return
    const [head, ...rows] = table
    out.push('<div class="chat-table-wrap"><table><thead><tr>'
      + head.map((c) => `<th>${inlineMdHtml(c)}</th>`).join('')
      + '</tr></thead><tbody>'
      + rows.map((r) => `<tr>${r.map((c) => `<td>${inlineMdHtml(c)}</td>`).join('')}</tr>`).join('')
      + '</tbody></table></div>')
    table = null
  }
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '')
    if (code !== null) {
      if (/^```/.test(line)) { out.push(`<pre class="chat-code"><code>${escapeHtml(code.join('\n'))}</code></pre>`); code = null }
      else code.push(raw)
      continue
    }
    if (/^```/.test(line)) { closeList(); closeTable(); code = []; continue }
    const tableRow = /^\|.*\|$/.test(line.trim())
      ? line.trim().slice(1, -1).split('|').map((c) => c.trim()) : null
    if (tableRow && tableRow.every((c) => /^:?-{2,}:?$/.test(c))) continue // 分隔行
    if (tableRow) { closeList(); (table = table || []).push(tableRow); continue }
    closeTable()
    const heading = line.match(/^(#{1,4})\s+(.+)$/)
    if (heading) {
      closeList()
      const level = Math.min(heading[1].length + 2, 6)
      out.push(`<h${level} class="chat-h">${inlineMdHtml(heading[2])}</h${level}>`)
      continue
    }
    const bullet = line.match(/^\s*[-*•]\s+(.+)$/)
    const numbered = line.match(/^\s*\d+[.、)]\s+(.+)$/)
    if (bullet || numbered) {
      const kind = bullet ? 'ul' : 'ol'
      if (list !== kind) { closeList(); out.push(`<${kind} class="chat-list">`); list = kind }
      out.push(`<li>${inlineMdHtml((bullet || numbered)[1])}</li>`)
      continue
    }
    closeList()
    if (/^\s*>\s?/.test(line)) { out.push(`<blockquote class="chat-quote">${inlineMdHtml(line.replace(/^\s*>\s?/, ''))}</blockquote>`); continue }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { out.push('<hr class="chat-hr">'); continue }
    if (!line.trim()) continue
    out.push(`<p class="chat-p">${inlineMdHtml(line)}</p>`)
  }
  if (code !== null) out.push(`<pre class="chat-code"><code>${escapeHtml(code.join('\n'))}</code></pre>`)
  closeList(); closeTable()
  return out.join('')
}
