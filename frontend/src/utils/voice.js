// 语音速记麦克风权限（v1.5.2）
// 根因：此前只调 SpeechRecognition.start()，从不主动 getUserMedia 申请权限；
// 浏览器一旦记下拒绝（或站点权限默认拦截），点按钮只报 not-allowed，
// 用户看不到权限弹窗、也不知道去哪开。现在点击时先显式申请麦克风：
// 首次点击弹浏览器权限框，点「允许」后才启动识别；已拒绝则给出
// 去地址栏/站点设置开启的明确指引，而不是一句「请允许麦克风权限」。

export const getSpeechRecognition = () =>
  (typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)) || null

/**
 * 主动申请麦克风权限。成功后立即停掉探测流（权限已授予，
 * SpeechRecognition 会复用同一站点权限，不会二次弹窗）。
 * @returns {Promise<{ok:true}|{ok:false,title:string,description:string}>}
 */
export async function ensureMicrophonePermission() {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return { ok: false, title: '当前页面不是安全连接', description: '麦克风只能在 https 页面使用，请用 https://habitlearner.cn 打开后再试。' }
  }
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : null
  if (!md?.getUserMedia) {
    return { ok: false, title: '此浏览器不支持申请麦克风', description: '可用 Chrome/Edge 打开本站，或用手机端 App / 输入法语音键。' }
  }
  // 已知被拒时直接给指引，避免无弹窗地反复失败（permissions.query 不支持时跳过）
  try {
    const st = await navigator.permissions?.query?.({ name: 'microphone' })
    if (st?.state === 'denied') {
      return { ok: false, title: '麦克风权限已被拒绝', description: '点浏览器地址栏左侧的锁/设置图标 → 网站设置 → 麦克风改为「允许」，刷新后再点语音速记。' }
    }
  } catch { /* Safari 等不支持 microphone 查询，继续走 getUserMedia */ }
  try {
    const stream = await md.getUserMedia({ audio: true })
    stream.getTracks().forEach((t) => t.stop())
    return { ok: true }
  } catch (e) {
    const name = e?.name || ''
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
      return { ok: false, title: '未允许麦克风权限', description: '请在浏览器弹窗里点「允许」；若弹窗不再出现，点地址栏左侧锁/设置图标 → 网站设置 → 麦克风改为「允许」后刷新。' }
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') {
      return { ok: false, title: '没检测到麦克风', description: '请确认设备有可用麦克风且未被禁用，再重试语音速记。' }
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return { ok: false, title: '麦克风被占用', description: '麦克风正被其他应用占用，关掉占用它的应用后再试。' }
    }
    return { ok: false, title: '麦克风申请失败', description: '请重试；仍不行可用 Chrome/Edge，或手机端输入法语音键。' }
  }
}

// ── 录音转写（v1.9.0 自托管默认）────────────────────────────────────────
// 本地录音后发给后端转写：默认自托管 SenseVoice（录音不出服务器），
// 用户可在 AI 设置换自己的 AI。录音不落盘。

export const isCloudRecordingSupported = () =>
  typeof window !== 'undefined' &&
  typeof window.MediaRecorder !== 'undefined' &&
  !!navigator.mediaDevices?.getUserMedia

const pickRecorderMime = () => {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg']
  return candidates.find((m) => window.MediaRecorder.isTypeSupported?.(m)) || ''
}

const EXT_BY_MIME = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' }

/**
 * 开始云端录音。返回 { stop, cancel }：
 * stop() → Promise<{ blob, mimeType, filename }>；cancel() 丢弃。
 * maxMs 到时自动 stop 并回调 onAutoStop(resultPromise)。
 */
export async function startCloudRecording({ maxMs = 60000, onAutoStop, onLevel } = {}) {
  // 录音质量（v1.9.12）：关降噪保语音细节（降噪伪影伤识别）、开自动增益拉齐音量、
// opus 码率拉到 128kbps（默认语音码率偏低，辅音细节丢得多）
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true }
  })
  const mimeType = pickRecorderMime()
  const recorder = new window.MediaRecorder(stream, {
    ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 128000
  })
  const chunks = []
  let timer = null
  let settled = null
  // 实时声纹：AnalyserNode 测 RMS 音量，说话波形起伏、静音平直
  let levelCtx = null
  let levelRaf = 0
  if (onLevel) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext
      levelCtx = new AudioCtx()
      const analyser = levelCtx.createAnalyser()
      analyser.fftSize = 512
      levelCtx.createMediaStreamSource(stream).connect(analyser)
      const buf = new Uint8Array(analyser.fftSize)
      let smooth = 0
      const tick = () => {
        analyser.getByteTimeDomainData(buf)
        let sum = 0
        for (let i = 0; i < buf.length; i += 1) { const v = (buf[i] - 128) / 128; sum += v * v }
        const rms = Math.sqrt(sum / buf.length)
        smooth = Math.max(rms, smooth * 0.82) // 快起慢落，像主流语音输入
        // 非线性增益：正常说话 RMS 约 0.03–0.1，线性放大波形几乎不动；
        // 开方曲线让小声也明显起伏、大声不爆顶
        onLevel(Math.min(1, Math.sqrt(smooth) * 2.7))
        levelRaf = requestAnimationFrame(tick)
      }
      tick()
    } catch { /* 声纹失败不影响录音 */ }
  }
  const cleanup = () => {
    if (timer) clearTimeout(timer)
    if (levelRaf) cancelAnimationFrame(levelRaf)
    if (levelCtx) levelCtx.close().catch(() => {})
    stream.getTracks().forEach((t) => t.stop())
  }
  const stop = () => {
    if (settled) return settled
    settled = new Promise((resolve, reject) => {
      recorder.onstop = () => {
        cleanup()
        const type = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0]
        const blob = new Blob(chunks, { type })
        if (!blob.size) { reject(new Error('没录到声音，请重试')); return }
        resolve({ blob, mimeType: type, filename: `voice.${EXT_BY_MIME[type] || 'webm'}` })
      }
      recorder.onerror = () => { cleanup(); reject(new Error('录音失败，请重试')) }
      try { recorder.stop() } catch { cleanup(); reject(new Error('录音失败，请重试')) }
    })
    return settled
  }
  recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data) }
  recorder.start(250)
  if (maxMs > 0) timer = setTimeout(() => { const p = stop(); onAutoStop?.(p) }, maxMs)
  return {
    stop,
    cancel: () => { if (timer) clearTimeout(timer); try { recorder.stop() } catch { /* ignore */ } cleanup() }
  }
}

export const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '')
  reader.onerror = () => reject(new Error('录音读取失败，请重试'))
  reader.readAsDataURL(blob)
})

// 录音转 16kHz 单声道 WAV：自托管 SenseVoice 直接吃 WAV，
// 浏览器 webm/opus 先在本地解码重编码，录音不出设备这一步。
export async function blobToWav16k(blob) {
  const arrayBuffer = await blob.arrayBuffer()
  const AudioCtx = window.AudioContext || window.webkitAudioContext
  const ctx = new AudioCtx()
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer)
    const length = Math.max(1, Math.floor(decoded.duration * 16000))
    const offline = new OfflineAudioContext(1, length, 16000)
    const source = offline.createBufferSource()
    source.buffer = decoded
    source.connect(offline.destination)
    source.start()
    const rendered = await offline.startRendering()
    const samples = rendered.getChannelData(0)
    const buffer = new ArrayBuffer(44 + samples.length * 2)
    const view = new DataView(buffer)
    const writeStr = (offset, str) => { for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i)) }
    writeStr(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); writeStr(8, 'WAVE')
    writeStr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true)
    view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true)
    view.setUint16(32, 2, true); view.setUint16(34, 16, true)
    writeStr(36, 'data'); view.setUint32(40, samples.length * 2, true)
    for (let i = 0; i < samples.length; i += 1) {
      const v = Math.max(-1, Math.min(1, samples[i]))
      view.setInt16(44 + i * 2, v < 0 ? v * 32768 : v * 32767, true)
    }
    return new Blob([buffer], { type: 'audio/wav' })
  } finally {
    ctx.close().catch(() => {})
  }
}

/**
 * 把录音发给后端转写（默认自托管，可在 AI 设置换自己的 AI），返回完整结果
 * { text, rawText, polishedText, polishMode, source }。失败抛 Error。
 */
export async function transcribeCloudAudioFull({ blob, mimeType, filename }, poster, onStage) {
  const stage = (name, extra) => { try { onStage && onStage(name, extra) } catch { /* ignore */ } }
  let sendBlob = blob
  let sendMime = mimeType
  let sendName = filename
  if (mimeType !== 'audio/wav') {
    try {
      sendBlob = await blobToWav16k(blob)
      sendMime = 'audio/wav'
      sendName = 'voice.wav'
    } catch { /* 解码失败按原格式发，BYOK 供应商可处理 */ }
  }
  const audioBase64 = await blobToBase64(sendBlob)
  stage('recorded')
  // 阶段流：recorded → transcribing(分段进度) → polishing → done
  if (!poster && typeof fetch !== 'undefined') {
    try {
      const { API_BASE_URL } = await import('./apiBase.js')
      const token = window.localStorage.getItem('token')
      const response = await fetch(`${API_BASE_URL}/workspace/voice/transcribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        credentials: 'include',
        body: JSON.stringify({ audioBase64, mimeType: sendMime, filename: sendName, stream: true })
      })
      if (response.ok && response.body?.getReader) {
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        let finalResult = null
        let streamError = null
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop() || ''
          for (const line of lines) {
            if (!line.trim()) continue
            const event = JSON.parse(line)
            if (event.stage === 'result') finalResult = event.data
            else if (event.stage === 'error') streamError = event
            else stage(event.stage, event)
          }
        }
        if (streamError) {
          const err = new Error(streamError.error || '转写失败，请稍后重试')
          err.hint = streamError.hint || ''
          err.errorCode = streamError.errorCode || ''
          throw err
        }
        if (finalResult) {
          const text = String(finalResult.text || '').trim()
          if (!text) throw new Error('没听清这段录音，请靠近麦克风再说一次')
          stage('done')
          return { ...finalResult, text }
        }
      }
    } catch (e) {
      if (e.errorCode || /没听清/.test(e.message || '')) throw e
      // 流式不可用（旧后端/网络）落回普通请求
    }
  }
  const post = poster || (await import('@/api/workspace.js')).transcribeVoice
  stage('transcribing', { done: 0, total: 1 })
  const res = await post({ audioBase64, mimeType: sendMime, filename: sendName })
  if (!res?.success) {
    const err = new Error(res?.error || res?.message || '转写失败，请稍后重试')
    err.hint = res?.hint || res?.details?.hint || ''
    err.errorCode = res?.errorCode || res?.details?.errorCode || ''
    throw err
  }
  const text = String(res.data?.text || '').trim()
  if (!text) throw new Error('没听清这段录音，请靠近麦克风再说一次')
  stage('done')
  return { ...res.data, text }
}

export async function transcribeCloudAudio(recorded, poster) {
  const result = await transcribeCloudAudioFull(recorded, poster)
  return result.text
}

// 录音前预热后端转写/润色容器，避免首测冷启动失败（fire-and-forget）
let lastPrewarmAt = 0
export function prewarmVoice() {
  if (Date.now() - lastPrewarmAt < 30000) return
  lastPrewarmAt = Date.now()
  import('./apiBase.js').then(({ API_BASE_URL }) => {
    const token = window.localStorage.getItem('token')
    fetch(`${API_BASE_URL}/workspace/voice/warmup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      credentials: 'include', body: '{}'
    }).catch(() => {})
  }).catch(() => {})
}
