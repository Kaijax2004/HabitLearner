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

// ── 云端转写降级（v1.8.4）────────────────────────────────────────
// 系统识别不可用（无 Web Speech / network / service-not-allowed）时，
// 本地录音后发给后端，用用户默认 BYOK 供应商转写。录音不落盘。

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
export async function startCloudRecording({ maxMs = 60000, onAutoStop } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const mimeType = pickRecorderMime()
  const recorder = new window.MediaRecorder(stream, mimeType ? { mimeType } : undefined)
  const chunks = []
  let timer = null
  let settled = null
  const cleanup = () => {
    if (timer) clearTimeout(timer)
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

/**
 * 把录音发给后端云端转写，返回文字。失败抛 Error（message 可直接展示，
 * hint 为可操作指引）。poster 可注入便于复用/测试，默认走工作台接口。
 */
export async function transcribeCloudAudio({ blob, mimeType, filename }, poster) {
  const post = poster || (await import('@/api/workspace.js')).transcribeVoice
  const audioBase64 = await blobToBase64(blob)
  const res = await post({ audioBase64, mimeType, filename })
  if (!res?.success) {
    const err = new Error(res?.error || res?.message || '云端转写失败，请稍后重试')
    err.hint = res?.hint || res?.details?.hint || ''
    err.errorCode = res?.errorCode || res?.details?.errorCode || ''
    throw err
  }
  const text = String(res.data?.text || '').trim()
  if (!text) throw new Error('没听清这段录音，请靠近麦克风再说一次')
  return text
}
