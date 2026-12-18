<template>
  <canvas ref="canvasRef" class="ambient-orbit" aria-hidden="true"></canvas>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'

const canvasRef = ref(null)
let ctx = null
let raf = 0
let running = false
let visible = true
let width = 0
let height = 0
let resizeObserver = null
let intersectionObserver = null
const reduced = typeof window !== 'undefined'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function isDark() {
  return document.documentElement.classList.contains('dark')
}

function resize() {
  const canvas = canvasRef.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  const dpr = Math.min(1.5, window.devicePixelRatio || 1)
  width = rect.width
  height = rect.height
  canvas.width = Math.round(rect.width * dpr)
  canvas.height = Math.round(rect.height * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}

function draw(now) {
  if (!ctx || !width || !height) return
  const t = reduced ? 0 : now / 1000
  const dark = isDark()
  const dotBase = dark ? '201,168,119' : '122,95,61'
  const inkBase = dark ? '250,247,241' : '24,24,27'
  ctx.clearRect(0, 0, width, height)

  // 时间点阵：极淡网格，一道慢波逐个点亮，像打卡被点亮
  const gap = width < 640 ? 30 : 36
  for (let x = gap / 2; x < width; x += gap) {
    for (let y = gap / 2; y < height; y += gap) {
      const wave = Math.sin(x * 0.006 + y * 0.0045 - t * 0.32)
      const lit = Math.max(0, wave - 0.72) / 0.28
      const alpha = 0.06 + lit * 0.22
      const r = 1.1 + lit * 1.1
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fillStyle = `rgba(${lit > 0.05 ? dotBase : inkBase},${alpha.toFixed(3)})`
      ctx.fill()
    }
  }

  // 回环轨道：双弧缓慢绕行（呼应 Logo），中心一点，卫星点沿轨运行
  const cx = width * 0.5
  const cy = height * 0.30
  const rx = Math.min(width * 0.40, 500)
  const ry = rx * 0.36
  const rot = -0.12 + Math.sin(t * 0.05) * 0.03
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(rot)
  for (const [start, sweep, alpha] of [[0.15, 2.5, 0.28], [Math.PI + 0.15, 2.5, 0.18]]) {
    ctx.beginPath()
    ctx.ellipse(0, 0, rx, ry, 0, start + t * 0.045, start + sweep + t * 0.045)
    ctx.strokeStyle = `rgba(${dotBase},${alpha})`
    ctx.lineWidth = 1.2
    ctx.stroke()
  }
  const satAngle = t * 0.14 + 0.6
  ctx.beginPath()
  ctx.arc(Math.cos(satAngle) * rx, Math.sin(satAngle) * ry, 3, 0, Math.PI * 2)
  ctx.fillStyle = `rgba(${dotBase},0.75)`
  ctx.fill()
  ctx.restore()

  ctx.beginPath()
  ctx.arc(cx, cy, 2.4, 0, Math.PI * 2)
  ctx.fillStyle = `rgba(${dotBase},0.5)`
  ctx.fill()
}

function loop(now) {
  if (!running) return
  draw(now)
  raf = requestAnimationFrame(loop)
}

function start() {
  if (running || reduced || !visible || document.hidden) return
  running = true
  raf = requestAnimationFrame(loop)
}

function stop() {
  running = false
  cancelAnimationFrame(raf)
}

function onVisibility() {
  if (document.hidden) stop()
  else start()
}

onMounted(() => {
  const canvas = canvasRef.value
  ctx = canvas.getContext('2d')
  resize()
  draw(performance.now())
  resizeObserver = new ResizeObserver(() => {
    resize()
    if (reduced) draw(performance.now())
  })
  resizeObserver.observe(canvas)
  intersectionObserver = new IntersectionObserver((entries) => {
    visible = entries[0]?.isIntersecting ?? true
    if (visible) start()
    else stop()
  }, { threshold: 0.02 })
  intersectionObserver.observe(canvas)
  document.addEventListener('visibilitychange', onVisibility)
  start()
})

onBeforeUnmount(() => {
  stop()
  resizeObserver?.disconnect()
  intersectionObserver?.disconnect()
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>

<style scoped>
.ambient-orbit {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  mask-image: linear-gradient(to bottom, black 55%, transparent 96%);
  -webkit-mask-image: linear-gradient(to bottom, black 55%, transparent 96%);
}
</style>
