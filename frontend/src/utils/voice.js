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
