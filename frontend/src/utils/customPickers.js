/* 自定义选择器层：拦截原生 select / time / date / color 弹窗，
   统一换成习知审美的底部抽屉（移动）/ 居中卡片（桌面）。
   底层元素保留原值，选定后写回 value 并派发 input + change，
   Vue v-model 与既有 @change 处理器行为等价。键盘 Tab 聚焦后
   Enter / 空格 / 方向键同样打开；直接键入不被拦截。 */

let overlay = null
let cleanup = null

function labelOf(el) {
  const aria = el.getAttribute('aria-label')
  if (aria) return aria
  const lab = el.closest('label')
  if (lab) {
    const t = [...lab.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('')
    if (t) return t
    const span = lab.querySelector('span')
    if (span?.textContent.trim()) return span.textContent.trim()
  }
  const prev = el.previousElementSibling
  if (prev && /^(SPAN|DIV|P|LABEL)$/.test(prev.tagName) && prev.textContent.trim().length <= 24) return prev.textContent.trim()
  return { SELECT: '请选择', time: '选择时间', date: '选择日期', color: '选择颜色' }[el.type || el.tagName] || '请选择'
}

function fire(el) {
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

function close() {
  if (!overlay) return
  const el = overlay
  overlay = null
  if (cleanup) { cleanup(); cleanup = null }
  el.classList.add('hl-picker-out')
  setTimeout(() => el.remove(), 220)
}

function open(title, bodyHtml, onMount) {
  close()
  const wrap = document.createElement('div')
  wrap.className = 'hl-picker-overlay'
  wrap.innerHTML = `<div class="hl-picker-scrim"></div>
    <div class="hl-picker-panel" role="dialog" aria-modal="true" aria-label="${title}">
      <div class="hl-picker-grab"></div>
      <div class="hl-picker-head"><span class="hl-picker-title">${title}</span>
      <button type="button" class="hl-picker-x" aria-label="关闭">✕</button></div>
      <div class="hl-picker-body">${bodyHtml}</div>
    </div>`
  document.body.appendChild(wrap)
  overlay = wrap
  wrap.querySelector('.hl-picker-scrim').addEventListener('click', close)
  wrap.querySelector('.hl-picker-x').addEventListener('click', close)
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }
  document.addEventListener('keydown', onKey, true)
  cleanup = () => document.removeEventListener('keydown', onKey, true)
  if (onMount) onMount(wrap.querySelector('.hl-picker-body'), wrap)
  return wrap
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

function openSelect(el) {
  const opts = [...el.options]
  if (!opts.length) return
  const groups = []
  let cur = null
  opts.forEach((o, i) => {
    const g = o.parentElement?.tagName === 'OPTGROUP' ? o.parentElement.label : ''
    if (!cur || cur.label !== g) { cur = { label: g, items: [] }; groups.push(cur) }
    cur.items.push({ o, i })
  })
  const html = groups.map(g => `
    ${g.label ? `<div class="hl-picker-group">${esc(g.label)}</div>` : ''}
    ${g.items.map(({ o, i }) => `<button type="button" class="hl-picker-opt ${i === el.selectedIndex ? 'on' : ''}" data-i="${i}" ${o.disabled ? 'disabled' : ''}>
      <span>${esc(o.textContent.trim() || o.value)}</span>${i === el.selectedIndex ? '<span class="hl-picker-check">✓</span>' : ''}
    </button>`).join('')}`).join('')
  open(labelOf(el), `<div class="hl-picker-list">${html}</div>`, (body) => {
    body.querySelector('.hl-picker-opt.on')?.scrollIntoView({ block: 'center' })
    body.addEventListener('click', (e) => {
      const btn = e.target.closest('.hl-picker-opt')
      if (!btn || btn.disabled) return
      el.selectedIndex = Number(btn.dataset.i)
      fire(el)
      close()
      el.focus({ preventScroll: true })
    })
  })
}

function wheelColumn(values, current, cls) {
  return `<div class="hl-wheel ${cls}" tabindex="0">${values.map(v =>
    `<button type="button" class="hl-wheel-item ${v === current ? 'on' : ''}" data-v="${v}">${String(v).padStart(2, '0')}</button>`).join('')}</div>`
}

function openTime(el) {
  const [h0, m0] = (el.value || '09:00').split(':').map(Number)
  let h = Number.isFinite(h0) ? h0 : 9
  let m = Number.isFinite(m0) ? m0 : 0
  const step = el.step && Number(el.step) >= 60 ? Math.round(Number(el.step) / 60) : 1
  const minutes = []
  for (let i = 0; i < 60; i += Math.min(step, 30)) minutes.push(i)
  if (!minutes.includes(m)) minutes.push(m)
  minutes.sort((a, b) => a - b)
  open(labelOf(el), `
    <div class="hl-wheel-wrap">
      ${wheelColumn([...Array(24).keys()], h, 'hl-wheel-h')}
      <span class="hl-wheel-colon">:</span>
      ${wheelColumn(minutes, m, 'hl-wheel-m')}
    </div>
    <div class="hl-picker-actions">
      <button type="button" class="hl-picker-btn ghost" data-act="now">现在</button>
      <button type="button" class="hl-picker-btn" data-act="ok">确定</button>
    </div>`, (body) => {
    const bind = (cls, set) => {
      const col = body.querySelector(cls)
      col.querySelector('.on')?.scrollIntoView({ block: 'center' })
      col.addEventListener('click', (e) => {
        const b = e.target.closest('.hl-wheel-item')
        if (!b) return
        col.querySelectorAll('.hl-wheel-item').forEach(x => x.classList.toggle('on', x === b))
        set(Number(b.dataset.v))
        b.scrollIntoView({ block: 'center', behavior: 'smooth' })
      })
    }
    bind('.hl-wheel-h', v => { h = v })
    bind('.hl-wheel-m', v => { m = v })
    body.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act
      if (!act) return
      if (act === 'now') { const d = new Date(); h = d.getHours(); m = d.getMinutes() }
      el.value = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
      fire(el)
      close()
    })
  })
}

function openDate(el) {
  const parse = v => { const [y, mo, d] = (v || '').split('-').map(Number); return y ? new Date(y, mo - 1, d) : new Date() }
  let view = parse(el.value)
  view = new Date(view.getFullYear(), view.getMonth(), 1)
  const selected = el.value || ''
  const fmt = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const render = (body) => {
    const y = view.getFullYear(), mo = view.getMonth()
    const first = new Date(y, mo, 1)
    const startOffset = (first.getDay() + 6) % 7 // 周一起算，与三端统一口径一致
    const days = new Date(y, mo + 1, 0).getDate()
    const today = fmt(new Date())
    let cells = ''
    for (let i = 0; i < startOffset; i++) cells += '<span></span>'
    for (let d = 1; d <= days; d++) {
      const v = fmt(new Date(y, mo, d))
      const dis = (el.min && v < el.min) || (el.max && v > el.max)
      cells += `<button type="button" class="hl-cal-day ${v === selected ? 'on' : ''} ${v === today ? 'today' : ''}" data-v="${v}" ${dis ? 'disabled' : ''}>${d}</button>`
    }
    body.innerHTML = `
      <div class="hl-cal-head">
        <button type="button" class="hl-cal-nav" data-nav="-1" aria-label="上个月">‹</button>
        <span class="hl-cal-title">${y} 年 ${mo + 1} 月</span>
        <button type="button" class="hl-cal-nav" data-nav="1" aria-label="下个月">›</button>
      </div>
      <div class="hl-cal-week">${['一', '二', '三', '四', '五', '六', '日'].map(w => `<span>${w}</span>`).join('')}</div>
      <div class="hl-cal-grid">${cells}</div>
      <div class="hl-picker-actions">
        <button type="button" class="hl-picker-btn ghost" data-act="clear">清除</button>
        <button type="button" class="hl-picker-btn ghost" data-act="today">今天</button>
      </div>`
  }
  open(labelOf(el), '', (body) => {
    render(body)
    body.addEventListener('click', (e) => {
      const nav = e.target.closest('[data-nav]')
      if (nav) { view = new Date(view.getFullYear(), view.getMonth() + Number(nav.dataset.nav), 1); render(body); return }
      const day = e.target.closest('.hl-cal-day')
      if (day && !day.disabled) { el.value = day.dataset.v; fire(el); close(); return }
      const act = e.target.closest('[data-act]')?.dataset.act
      if (act === 'clear') { el.value = ''; fire(el); close() }
      if (act === 'today') { el.value = fmt(new Date()); fire(el); close() }
    })
  })
}

const PALETTE = ['#111111', '#52525b', '#a1a1aa', '#e4e4e7', '#b45309', '#d97706', '#f59e0b', '#dc2626', '#e11d48', '#db2777', '#9333ea', '#6d28d9', '#2563eb', '#0284c7', '#0891b2', '#0d9488', '#059669', '#16a34a', '#65a30d', '#7a5f3d']

function openColor(el) {
  let value = el.value || '#111111'
  open(labelOf(el), `
    <div class="hl-color-grid">${PALETTE.map(c =>
      `<button type="button" class="hl-color-dot ${c.toLowerCase() === value.toLowerCase() ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div>
    <div class="hl-color-row">
      <span class="hl-color-preview" style="background:${value}"></span>
      <input class="hl-color-hex" value="${value}" maxlength="7" spellcheck="false" aria-label="十六进制颜色" />
      <button type="button" class="hl-picker-btn" data-act="ok">确定</button>
    </div>`, (body) => {
    const hex = body.querySelector('.hl-color-hex')
    const preview = body.querySelector('.hl-color-preview')
    body.addEventListener('click', (e) => {
      const dot = e.target.closest('.hl-color-dot')
      if (dot) {
        value = dot.dataset.c
        hex.value = value
        preview.style.background = value
        body.querySelectorAll('.hl-color-dot').forEach(x => x.classList.toggle('on', x === dot))
        return
      }
      if (e.target.closest('[data-act="ok"]')) {
        if (/^#[0-9a-fA-F]{6}$/.test(hex.value.trim())) value = hex.value.trim()
        el.value = value
        fire(el)
        close()
      }
    })
    hex.addEventListener('input', () => {
      if (/^#[0-9a-fA-F]{6}$/.test(hex.value.trim())) preview.style.background = hex.value.trim()
    })
  })
}

/* 自定义 prompt，替换 window.prompt */
export function promptDialog(message, defaultValue = '', title = '输入信息') {
  return new Promise((resolve) => {
    let done = false
    const finish = (v) => { if (!done) { done = true; close(); resolve(v) } }
    open(title, `
      <div class="hl-picker-msg">${esc(message)}</div>
      <input class="hl-picker-input" value="${esc(defaultValue)}" />
      <div class="hl-picker-actions">
        <button type="button" class="hl-picker-btn ghost" data-act="cancel">取消</button>
        <button type="button" class="hl-picker-btn" data-act="ok">确定</button>
      </div>`, (body, wrap) => {
      const input = body.querySelector('.hl-picker-input')
      setTimeout(() => { input.focus(); input.select() }, 60)
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(input.value) })
      body.addEventListener('click', (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act
        if (act === 'ok') finish(input.value)
        if (act === 'cancel') finish(null)
      })
      wrap.querySelector('.hl-picker-scrim').addEventListener('click', () => finish(null))
      wrap.querySelector('.hl-picker-x').addEventListener('click', () => finish(null))
    })
  })
}

const MATCH = 'select:not([data-native]), input[type="time"]:not([data-native]), input[type="date"]:not([data-native]), input[type="color"]:not([data-native])'

function openFor(el) {
  if (el.disabled || el.readOnly) return
  if (el.tagName === 'SELECT') openSelect(el)
  else if (el.type === 'time') openTime(el)
  else if (el.type === 'date') openDate(el)
  else if (el.type === 'color') openColor(el)
}

export function installCustomPickers() {
  if (window.__hlPickersInstalled) return
  window.__hlPickersInstalled = true
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.(MATCH)
    if (!el) return
    e.preventDefault()
    openFor(el)
  }, true)
  document.addEventListener('keydown', (e) => {
    const el = e.target.closest?.(MATCH)
    if (!el || overlay) return
    if (['Enter', ' ', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      openFor(el)
    }
  }, true)
}
