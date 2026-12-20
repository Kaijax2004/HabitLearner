<template>
  <div class="notion-block" :class="`notion-block-${blockType}`" :style="indentStyle">
    <!-- 选中文本浮动工具栏:仅有选区时出现 -->
    <div
      v-if="toolbar.show"
      class="notion-toolbar"
      :style="{ top: `${toolbar.top}px`, left: `${toolbar.left}px` }"
      @mousedown.prevent
    >
      <button type="button" title="加粗 Ctrl+B" @click="format('bold')"><b>B</b></button>
      <button type="button" title="斜体 Ctrl+I" @click="format('italic')"><i>I</i></button>
      <button type="button" title="行内代码" @click="format('code')">&lt;/&gt;</button>
      <button type="button" title="删除线" @click="format('strike')"><s>S</s></button>
      <template v-if="linkEditing">
        <input
          ref="linkInputRef"
          v-model="linkUrl"
          class="notion-link-input"
          type="url"
          placeholder="https://…"
          @mousedown.stop
          @keydown.enter.prevent="confirmLink"
          @keydown.escape.prevent="cancelLink"
        />
        <button type="button" title="确认链接" @click="confirmLink">✓</button>
        <button type="button" title="取消" @click="cancelLink">✕</button>
        <span v-if="linkError" class="notion-link-error">{{ linkError }}</span>
      </template>
      <template v-else>
        <button type="button" title="链接 Ctrl+K" @click="format('link')">Link</button>
        <button type="button" title="小安" @click="emit('open-ai')">AI</button>
      </template>
    </div>

    <!-- 列表:每项一行 -->
    <template v-if="blockType === 'list'">
      <div v-for="(item, i) in items" :key="i" class="notion-list-row">
        <span class="notion-list-marker">{{ listType === 'ordered' ? `${i + 1}.` : '•' }}</span>
        <div
          :ref="(el) => setItemRef(el, i)"
          class="notion-editable notion-list-item"
          contenteditable="true"
          spellcheck="false"
          :data-placeholder="i === 0 ? '列表项' : ''"
          :data-empty="!item"
          @focus="onFocus"
          @blur="onBlur"
          @input="onItemInput($event, i)"
          @keydown="onItemKeydown($event, i)"
          @paste="onPaste"
          @mouseup="updateToolbar"
          @keyup="updateToolbar"
        ></div>
      </div>
    </template>

    <!-- 待办 -->
    <div v-else-if="blockType === 'todo'" class="notion-todo-row">
      <button
        type="button"
        class="notion-checkbox"
        :class="{ done: model.done }"
        :aria-checked="!!model.done"
        role="checkbox"
        @mousedown.prevent
        @click="toggleDone"
      >
        <svg v-if="model.done" viewBox="0 0 12 12"><path d="M2.5 6.5 5 9 9.5 3" /></svg>
      </button>
      <div
        ref="editorRef"
        class="notion-editable"
        :class="{ 'notion-todo-done': model.done }"
        contenteditable="true"
        spellcheck="false"
        data-placeholder="待办事项"
        :data-empty="!plainText"
        @focus="onFocus"
        @blur="onBlur"
        @input="onInput"
        @keydown="onKeydown"
        @paste="onPaste"
        @mouseup="updateToolbar"
        @keyup="updateToolbar"
      ></div>
    </div>

    <!-- 文本/标题/引用/callout -->
    <div v-else :class="blockType === 'quote' ? 'notion-quote' : blockType === 'callout' ? 'notion-callout' : ''">
      <span v-if="blockType === 'callout'" class="notion-callout-icon">💡</span>
      <div
        ref="editorRef"
        class="notion-editable"
        :class="headingClass"
        contenteditable="true"
        spellcheck="false"
        :data-placeholder="placeholder"
        :data-empty="!plainText"
        @focus="onFocus"
        @blur="onBlur"
        @input="onInput"
        @keydown="onKeydown"
        @paste="onPaste"
        @mouseup="updateToolbar"
        @keyup="updateToolbar"
      ></div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps({
  modelValue: { type: Object, default: () => ({ text: '' }) },
  blockType: { type: String, default: 'text' },
  slashActive: { type: Boolean, default: false }
})

const emit = defineEmits([
  'update:modelValue', 'focus', 'blur', 'open-ai',
  'create-new-block', 'delete-block', 'change-type',
  'split-block', 'merge-prev', 'focus-prev', 'focus-next',
  'slash-open', 'slash-query', 'slash-key', 'slash-close',
  'paste-blocks', 'toggle-complete'
])

const editorRef = ref(null)
const itemRefs = ref([])
const isFocused = ref(false)
const toolbar = ref({ show: false, top: 0, left: 0 })
const linkEditing = ref(false)
const linkUrl = ref('https://')
const linkError = ref('')
const linkInputRef = ref(null)
let savedLinkRange = null
let slashStart = -1

const model = computed(() => props.modelValue || { text: '' })
const items = computed(() => (Array.isArray(model.value.items) && model.value.items.length ? model.value.items : ['']))
const listType = computed(() => model.value.listType || 'unordered')
const plainText = computed(() => (props.blockType === 'list' ? items.value.join('\n') : String(model.value.text || '')))
const headingClass = computed(() => (props.blockType === 'heading' ? `notion-h${Math.min(3, model.value.level || 1)}` : ''))
const placeholder = computed(() => ({
  text: "按空格唤起 AI，输入 '/' 打开命令菜单",
  heading: { 1: '一级标题', 2: '二级标题', 3: '三级标题' }[Math.min(3, model.value.level || 1)],
  quote: '引用',
  callout: '重点提示'
}[props.blockType] || ''))
const indentStyle = computed(() => {
  const indent = Math.min(4, Math.max(0, Number(model.value.indent) || 0))
  return indent ? { paddingLeft: `${indent * 1.5}rem` } : {}
})

/* ---------- HTML 白名单净化(防存储型 XSS) ----------
   model.html 可能来自导入/AI/分享等外部来源,写入 DOM 前和落库前都过一遍:
   只保留行内格式标签,剥掉全部属性(on*、style 等),
   <a> 仅保留安全协议 href,script/iframe/svg 等危险容器连内容一起删 */
const ALLOWED_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'S', 'STRIKE', 'DEL', 'U', 'CODE', 'A', 'BR', 'DIV', 'P', 'SPAN'])
const DROP_WITH_CONTENT = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'OPTION', 'TITLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'MATH', 'LINK', 'META', 'BASE', 'IMG', 'VIDEO', 'AUDIO', 'SOURCE', 'CANVAS'])
const safeHref = (value) => {
  const href = String(value || '').trim()
  if (!href) return ''
  if (/^(https?:|mailto:|tel:)/i.test(href)) return href
  if (/^[/#?]/.test(href)) return href
  return '' // javascript: / data: / vbscript: 等一律丢弃
}
const sanitizeHtml = (html) => {
  if (!html) return ''
  const doc = new DOMParser().parseFromString(String(html), 'text/html')
  const clean = (node) => {
    ;[...node.childNodes].forEach((child) => {
      if (child.nodeType === Node.COMMENT_NODE) { child.remove(); return }
      if (child.nodeType !== Node.ELEMENT_NODE) return
      // SVG/MathML 元素的 tagName 是小写,统一大写再比对
      const tag = child.tagName.toUpperCase()
      if (DROP_WITH_CONTENT.has(tag)) { child.remove(); return }
      clean(child)
      if (!ALLOWED_TAGS.has(tag)) { child.replaceWith(...child.childNodes); return }
      const href = tag === 'A' ? safeHref(child.getAttribute('href')) : ''
      ;[...child.attributes].forEach((attr) => child.removeAttribute(attr.name))
      if (href) {
        child.setAttribute('href', href)
        child.setAttribute('rel', 'noopener noreferrer')
      }
    })
  }
  clean(doc.body)
  return doc.body.innerHTML
}

/* ---------- DOM <-> 纯文本 ---------- */
const escapeHtml = (v = '') => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const textToHtml = (v = '') => escapeHtml(v).replace(/\n/g, '<br>')

const domText = (el) => {
  if (!el) return ''
  let out = ''
  const walk = (node) => {
    if (node.nodeType === Node.TEXT_NODE) { out += node.nodeValue || ''; return }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    if (node.tagName === 'BR') { out += '\n'; return }
    node.childNodes.forEach(walk)
    if ((node.tagName === 'DIV' || node.tagName === 'P') && out && !out.endsWith('\n')) out += '\n'
  }
  el.childNodes.forEach(walk)
  return out.replace(/\n$/, '')
}

const caretOffset = (el) => {
  const sel = window.getSelection()
  if (!el || !sel?.rangeCount) return 0
  const range = sel.getRangeAt(0)
  if (!el.contains(range.startContainer)) return domText(el).length
  const pre = range.cloneRange()
  pre.selectNodeContents(el)
  pre.setEnd(range.startContainer, range.startOffset)
  const frag = pre.cloneContents()
  const holder = document.createElement('div')
  holder.appendChild(frag)
  return domText(holder).length
}

const setCaret = (el, offset) => {
  if (!el) return
  el.focus()
  const sel = window.getSelection()
  const range = document.createRange()
  let remaining = Math.max(0, offset)
  let placed = false
  const walk = (node) => {
    if (placed) return
    if (node.nodeType === Node.TEXT_NODE) {
      const len = (node.nodeValue || '').length
      if (remaining <= len) { range.setStart(node, remaining); placed = true; return }
      remaining -= len
      return
    }
    if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR') {
      if (remaining === 0) { range.setStartBefore(node); placed = true; return }
      remaining -= 1
      return
    }
    node.childNodes.forEach(walk)
  }
  walk(el)
  if (!placed) { range.selectNodeContents(el); range.collapse(false) } else range.collapse(true)
  sel.removeAllRanges()
  sel.addRange(range)
}

const caretRect = () => {
  try {
    const sel = window.getSelection()
    if (!sel?.rangeCount) return null
    const rects = sel.getRangeAt(0).getClientRects()
    return rects.length ? rects[0] : sel.getRangeAt(0).getBoundingClientRect()
  } catch { return null }
}
const onFirstLine = (el) => {
  const c = caretRect(); if (!c || !el) return true
  return c.top - el.getBoundingClientRect().top < 6
}
const onLastLine = (el) => {
  const c = caretRect(); if (!c || !el) return true
  return el.getBoundingClientRect().bottom - c.bottom < 6
}

/* ---------- 同步:model -> DOM(聚焦时绝不回写,防光标跳) ---------- */
const syncDom = (force = false) => {
  if (props.blockType === 'list') {
    items.value.forEach((item, i) => {
      const el = itemRefs.value[i]
      if (el && (force || document.activeElement !== el) && domText(el) !== item) el.innerHTML = textToHtml(item)
    })
    return
  }
  const el = editorRef.value
  if (!el) return
  if (!force && isFocused.value) return
  const text = String(model.value.text || '')
  if (domText(el) !== text) {
    el.innerHTML = props.blockType === 'text' && model.value.html ? sanitizeHtml(model.value.html) : textToHtml(text)
  }
}
watch(() => [props.modelValue, props.blockType], () => nextTick(() => syncDom()), { deep: true })
const onSelectionChange = () => {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed) toolbar.value.show = false
}
onMounted(() => {
  document.addEventListener('selectionchange', onSelectionChange)
  syncDom(true)
  const el = editorRef.value
  if (el) el.__setCaret = (offset) => setCaret(el, offset)
})
onBeforeUnmount(() => { document.removeEventListener('selectionchange', onSelectionChange); if (editorRef.value) delete editorRef.value.__setCaret })

const setItemRef = (el, i) => {
  itemRefs.value[i] = el
  if (el) {
    el.__setCaret = (offset) => setCaret(el, offset)
    if (document.activeElement !== el && domText(el) !== (items.value[i] || '')) el.innerHTML = textToHtml(items.value[i] || '')
  }
}

const patch = (p) => emit('update:modelValue', { ...model.value, ...p })

const emitText = (el) => {
  const text = domText(el)
  if (props.blockType === 'text') patch({ text, html: el.innerHTML === '<br>' ? '' : sanitizeHtml(el.innerHTML), document: null })
  else patch({ text })
  return text
}

/* ---------- 快捷语法 ---------- */
const SHORTCUTS = [
  { re: /^(#{1,3}) $/, type: 'heading', content: (m, rest) => ({ text: rest, level: m[1].length }) },
  // 任务语法必须排在普通列表之前，否则 '- [ ] ' 会先被 '- ' 吃成列表
  { re: /^[-*] \[([ xX])\] ?$/, type: 'todo', content: (m, rest) => ({ text: rest, done: m[1].toLowerCase() === 'x' }) },
  { re: /^[-*] $/, type: 'list', content: (m, rest) => ({ listType: 'unordered', items: [rest] }) },
  { re: /^\d+[.)] $/, type: 'list', content: (m, rest) => ({ listType: 'ordered', items: [rest] }) },
  { re: /^\[\] $/, type: 'todo', content: (m, rest) => ({ text: rest, done: false }) },
  { re: /^\[ \] $/, type: 'todo', content: (m, rest) => ({ text: rest, done: false }) },
  { re: /^> $/, type: 'quote', content: (m, rest) => ({ text: rest }) },
  { re: /^---$/, type: 'divider', content: () => ({ style: 'solid' }) },
  { re: /^```$/, type: 'code', content: () => ({ lang: 'javascript', code: '' }) }
]
const tryShortcut = (text, caret) => {
  if (props.blockType !== 'text') return false
  const before = text.slice(0, caret)
  for (const s of SHORTCUTS) {
    const m = before.match(s.re)
    if (m) {
      emit('change-type', { type: s.type, content: s.content(m, text.slice(caret)) })
      return true
    }
  }
  return false
}

/* ---------- 输入 ---------- */
const onInput = (event) => {
  const el = event.target
  const text = emitText(el)
  const caret = caretOffset(el)

  if (props.slashActive && slashStart >= 0) {
    const query = text.slice(slashStart + 1, caret)
    if (caret <= slashStart || /\s/.test(query)) { slashStart = -1; emit('slash-close') }
    else emit('slash-query', query)
    return
  }
  if (tryShortcut(text, caret)) return
  // '/' 触发:块首或空格后
  if (text[caret - 1] === '/' && (caret === 1 || /[\s\n]/.test(text[caret - 2] || ''))) {
    slashStart = caret - 1
    const rect = el.getBoundingClientRect()
    const caretPos = caretRect()
    emit('slash-open', {
      start: slashStart,
      top: (caretPos?.bottom ?? rect.bottom) + 6,
      left: caretPos?.left ?? rect.left
    })
  }
}

const onItemInput = (event, i) => {
  const text = domText(event.target)
  // 逐字输入 '- [ ]' 时 '- ' 已先转成列表，列表项里补上 [ ]/[x] 应再转成待办
  const task = text.match(/^\[([ xX])\]\s?(.*)$/s)
  const othersEmpty = items.value.every((item, idx) => idx === i || !String(item || '').trim())
  if (task && othersEmpty) {
    emit('change-type', { type: 'todo', content: { text: task[2], done: task[1].toLowerCase() === 'x' } })
    return
  }
  const next = [...items.value]
  next[i] = text
  patch({ items: next })
}

/* ---------- 键盘 ---------- */
const nextTypeForEnter = () => (props.blockType === 'todo' ? 'todo' : 'text')

const onKeydown = (event) => {
  if (event.isComposing) return
  const el = event.target
  const text = domText(el)
  const caret = caretOffset(el)
  const sel = window.getSelection()
  const hasSelection = sel && !sel.isCollapsed

  if (props.slashActive && ['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Tab'].includes(event.key)) {
    event.preventDefault()
    emit('slash-key', event.key)
    if (event.key === 'Escape') slashStart = -1
    return
  }

  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    const k = event.key.toLowerCase()
    if (k === 'b') { event.preventDefault(); format('bold'); return }
    if (k === 'i') { event.preventDefault(); format('italic'); return }
    if (k === 'k') { event.preventDefault(); format('link'); return }
    if (k === 'enter') { // Ctrl+Enter:待办勾选
      if (props.blockType === 'todo') { event.preventDefault(); toggleDone() }
      return
    }
    return // Ctrl+Z 等交给父级历史
  }

  // Notion: 空块按空格唤起 AI
  if (event.key === ' ' && !text.trim() && !hasSelection) { event.preventDefault(); emit('open-ai'); return }

  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    if (!text && props.blockType !== 'text') { emit('change-type', { type: 'text', content: { text: '' } }); return }
    emit('split-block', {
      beforeText: text.slice(0, caret),
      afterText: text.slice(caret),
      nextType: nextTypeForEnter()
    })
    return
  }
  if (event.key === 'Enter' && event.shiftKey) {
    event.preventDefault()
    document.execCommand('insertLineBreak')
    emitText(el)
    return
  }
  if (event.key === 'Backspace' && caret === 0 && !hasSelection) {
    event.preventDefault()
    if (props.blockType !== 'text' && text) {
      emit('change-type', { type: 'text', content: { text } })
      nextTick(() => setCaret(editorRef.value, 0))
    } else {
      emit('merge-prev', { text })
    }
    return
  }
  if (event.key === 'ArrowUp' && onFirstLine(el)) { event.preventDefault(); emit('focus-prev', { offset: caret }); return }
  if (event.key === 'ArrowDown' && onLastLine(el)) { event.preventDefault(); emit('focus-next', { offset: caret }); return }
  if (event.key === 'ArrowLeft' && caret === 0 && !hasSelection) { event.preventDefault(); emit('focus-prev', { offset: -1 }); return }
  if (event.key === 'ArrowRight' && caret === text.length && !hasSelection) { event.preventDefault(); emit('focus-next', { offset: 0 }); return }
  if (event.key === 'Tab') {
    event.preventDefault()
    const indent = Math.min(4, Math.max(0, (Number(model.value.indent) || 0) + (event.shiftKey ? -1 : 1)))
    patch({ indent })
  }
}

const onItemKeydown = (event, i) => {
  if (event.isComposing) return
  const el = event.target
  const text = domText(el)
  const caret = caretOffset(el)
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    if (!text) { // 空项回车:退出列表
      const next = items.value.filter((_, idx) => idx !== i)
      if (next.length) patch({ items: next })
      emit('split-block', { beforeText: null, afterText: '', nextType: 'text', fromListExit: true })
      return
    }
    const next = [...items.value]
    next[i] = text.slice(0, caret)
    next.splice(i + 1, 0, text.slice(caret))
    patch({ items: next })
    nextTick(() => setCaret(itemRefs.value[i + 1], 0))
    return
  }
  if (event.key === 'Backspace' && caret === 0) {
    event.preventDefault()
    if (i === 0) { emit('merge-prev', { text: items.value.join('\n') }); return }
    const prevLen = (items.value[i - 1] || '').length
    const next = [...items.value]
    next[i - 1] = (next[i - 1] || '') + text
    next.splice(i, 1)
    patch({ items: next })
    nextTick(() => setCaret(itemRefs.value[i - 1], prevLen))
    return
  }
  if (event.key === 'ArrowUp' && onFirstLine(el)) {
    event.preventDefault()
    if (i > 0) setCaret(itemRefs.value[i - 1], Math.min(caret, (items.value[i - 1] || '').length))
    else emit('focus-prev', { offset: caret })
    return
  }
  if (event.key === 'ArrowDown' && onLastLine(el)) {
    event.preventDefault()
    if (i < items.value.length - 1) setCaret(itemRefs.value[i + 1], Math.min(caret, (items.value[i + 1] || '').length))
    else emit('focus-next', { offset: caret })
  }
}

/* ---------- 粘贴:多行拆块 ---------- */
const onPaste = (event) => {
  const text = event.clipboardData?.getData('text/plain') || ''
  if (!text) return
  event.preventDefault()
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  if (lines.length <= 1) { document.execCommand('insertText', false, text); return }
  emit('paste-blocks', lines)
}

/* ---------- 工具栏/格式 ---------- */
const updateToolbar = () => {
  if (linkEditing.value) return
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) { toolbar.value.show = false; return }
  const rect = sel.getRangeAt(0).getBoundingClientRect()
  const host = (editorRef.value || itemRefs.value[0])?.closest('.notion-block')
  if (!host || !host.contains(sel.anchorNode)) { toolbar.value.show = false; return }
  const hostRect = host.getBoundingClientRect()
  toolbar.value = { show: true, top: rect.top - hostRect.top - 42, left: Math.max(0, rect.left - hostRect.left + rect.width / 2 - 110) }
}
const normalizeLinkUrl = (value) => {
  const raw = String(value || '').trim()
  const safe = safeHref(raw)
  if (safe) return safe
  // 裸域名 example.com/path 自动补 https://,其余不合法协议拒绝
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(raw)) return `https://${raw}`
  return ''
}
const confirmLink = () => {
  const href = normalizeLinkUrl(linkUrl.value)
  if (!href) { linkError.value = '链接不合法'; return }
  linkEditing.value = false
  linkError.value = ''
  toolbar.value.show = false
  if (!savedLinkRange) return
  const host = savedLinkRange.commonAncestorContainer
  const el = (host.nodeType === Node.ELEMENT_NODE ? host : host.parentElement)?.closest?.('.notion-editable')
  el?.focus()
  const sel = window.getSelection()
  sel.removeAllRanges()
  sel.addRange(savedLinkRange)
  document.execCommand('createLink', false, href)
  savedLinkRange = null
  if (el) emitText(el)
}
const cancelLink = () => {
  linkEditing.value = false
  linkError.value = ''
  savedLinkRange = null
  toolbar.value.show = false
}
const format = (mark) => {
  if (mark === 'link') {
    const sel = window.getSelection()
    if (!sel?.rangeCount || sel.isCollapsed) return
    savedLinkRange = sel.getRangeAt(0).cloneRange()
    linkUrl.value = 'https://'
    linkError.value = ''
    linkEditing.value = true
    nextTick(() => { linkInputRef.value?.focus(); linkInputRef.value?.select() })
    return
  } else if (mark === 'code') {
    const sel = window.getSelection()
    if (sel?.rangeCount && !sel.isCollapsed) {
      const range = sel.getRangeAt(0)
      const code = document.createElement('code')
      code.appendChild(range.extractContents())
      range.insertNode(code)
      sel.removeAllRanges()
    }
  } else {
    document.execCommand({ bold: 'bold', italic: 'italic', strike: 'strikeThrough' }[mark])
  }
  const el = document.activeElement
  if (el?.classList?.contains('notion-editable')) emitText(el)
  toolbar.value.show = false
}

const toggleDone = () => { patch({ done: !model.value.done }); emit('toggle-complete') }
const onFocus = () => { isFocused.value = true; emit('focus') }
const onBlur = () => { isFocused.value = false; if (!linkEditing.value) toolbar.value.show = false; emit('blur') }
</script>

<style scoped>
.notion-block { position: relative; }
.notion-editable {
  outline: none;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 16px;
  line-height: 1.5;
  padding: 3px 2px;
  min-height: 1.5em;
  caret-color: currentColor;
}
.notion-editable[data-empty="true"]::before {
  content: attr(data-placeholder);
  color: var(--workbench-text-muted);
  pointer-events: none;
}
.notion-h1 { font-size: 30px; font-weight: 700; line-height: 1.3; margin-top: 0.55em; padding: 3px 2px 4px; }
.notion-h2 { font-size: 24px; font-weight: 600; line-height: 1.3; margin-top: 0.5em; }
.notion-h3 { font-size: 20px; font-weight: 600; line-height: 1.3; margin-top: 0.4em; }
.notion-todo-row { display: flex; align-items: flex-start; gap: 8px; }
.notion-todo-row .notion-editable { flex: 1; min-width: 0; }
.notion-checkbox {
  flex-shrink: 0; width: 18px; height: 18px; margin-top: 5px;
  border: 1.5px solid rgb(161 161 170); border-radius: var(--radius-sm); background: transparent;
  display: grid; place-items: center; cursor: pointer; padding: 0;
}
.notion-checkbox.done { background: rgb(37 99 235); border-color: rgb(37 99 235); }
.notion-checkbox svg { width: 12px; height: 12px; fill: none; stroke: white; stroke-width: 2; stroke-linecap: round; }
.notion-todo-done { color: var(--workbench-text-muted); text-decoration: line-through; }
.notion-quote { border-left: 3px solid currentColor; padding-left: 14px; margin: 4px 0; }
.notion-callout {
  display: flex; gap: 10px; align-items: flex-start;
  background: rgba(244, 244, 245, 0.9); border-radius: var(--radius-sm); padding: 12px 14px; margin: 4px 0;
}
.dark .notion-callout { background: rgba(39, 39, 42, 0.7); }
.notion-callout .notion-editable { flex: 1; min-width: 0; padding: 0; }
.notion-list-row { display: flex; align-items: flex-start; gap: 6px; }
.notion-list-marker { flex-shrink: 0; width: 24px; text-align: center; font-size: 16px; line-height: 1.5; padding-top: 3px; }
.notion-list-item { flex: 1; min-width: 0; }
.notion-editable :deep(code) {
  background: rgba(228, 228, 231, 0.7); border-radius: var(--radius-sm); padding: 0.1em 0.35em;
  font-size: 0.9em; color: rgb(220 38 38);
}
.dark .notion-editable :deep(code) { background: rgba(63, 63, 70, 0.8); color: rgb(252 165 165); }
.notion-editable :deep(a) { color: inherit; text-decoration: underline; text-underline-offset: 3px; }
.notion-toolbar {
  position: absolute; z-index: 40; display: flex; gap: 2px;
  background: rgb(24 24 27); border-radius: var(--radius-sm); padding: 4px;
  box-shadow: var(--shadow-3);
}
.notion-toolbar button {
  border: 0; background: transparent; color: white; font-size: 13px;
  padding: 4px 8px; border-radius: var(--radius-sm); cursor: pointer;
}
.notion-toolbar button:hover { background: rgba(255,255,255,0.15); }
.notion-link-input {
  width: 200px; border: 0; outline: none; border-radius: var(--radius-sm);
  background: rgba(255,255,255,0.12); color: white; font-size: 13px; padding: 4px 8px;
}
.notion-link-input::placeholder { color: rgba(255,255,255,0.45); }
.notion-link-error { color: rgb(252 165 165); font-size: 12px; padding: 4px 6px; white-space: nowrap; }
</style>
