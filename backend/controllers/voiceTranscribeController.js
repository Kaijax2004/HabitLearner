// 语音速记·云端转写接口 POST /workspace/voice/transcribe
// 入参 JSON { audioBase64, mimeType, filename? }；音频只在内存转发给
// 用户默认 BYOK 供应商转写，不落盘、不写日志。
const { transcribeAudio, MAX_AUDIO_BYTES } = require('../utils/voiceTranscribe');
const selfHostedAsr = require('../utils/selfHostedAsr');
const { warmupPolish } = require('../utils/voicePolish');

// 录音前预热：客户端打开收集/聊天页或按下录音时调用，
// 提前唤醒转写+润色容器，避免第一次测试冷启动失败
const warmup = async (req, res) => {
  const [asr, polish] = await Promise.all([
    selfHostedAsr.warmup().catch(() => false),
    Promise.resolve(warmupPolish()).catch(() => false)
  ]);
  return res.json({ success: true, data: { asr: !!asr, polish: !!polish, ...selfHostedAsr.status() } });
};

const fail = (res, status, code, message, hint) => res.status(status).json({
  success: false,
  error: message,
  message,
  code: status,
  errorCode: code,
  ...(hint ? { hint } : {}),
  timestamp: new Date().toISOString()
});

const transcribe = async (req, res) => {
  try {
    const { audioBase64, mimeType, filename } = req.body || {};
    const scene = ['memo', 'note', 'chat'].includes(req.body?.scene) ? req.body.scene : 'memo';
    const raw = String(audioBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!raw) return fail(res, 400, 'VOICE_AUDIO_MISSING', '没有收到录音，请重新录一段（60 秒内）。');
    // 解码前先按 base64 长度估大小，避免超大请求占内存
    if (Math.floor(raw.length * 3 / 4) > MAX_AUDIO_BYTES) {
      return fail(res, 413, 'VOICE_AUDIO_TOO_LARGE', '录音过大，请控制在 60 秒内再试。');
    }
    const mime = String(mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
    if (!mime.startsWith('audio/') && mime !== 'application/octet-stream') {
      return fail(res, 400, 'VOICE_AUDIO_INVALID', '录音格式不正确，请重新录一段。');
    }
    const buffer = Buffer.from(raw, 'base64');
    if (!buffer.length) return fail(res, 400, 'VOICE_AUDIO_MISSING', '没有收到录音，请重新录一段（60 秒内）。');
    if (buffer.length > MAX_AUDIO_BYTES) {
      return fail(res, 413, 'VOICE_AUDIO_TOO_LARGE', '录音过大，请控制在 60 秒内再试。');
    }
    if (req.body?.stream) {
      // NDJSON 阶段流：recorded → transcribing(分段进度) → polishing → done/error
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('X-Accel-Buffering', 'no');
      const send = (obj) => res.write(`${JSON.stringify(obj)}\n`);
      if (typeof res.flushHeaders === 'function') res.flushHeaders();
      send({ stage: 'recorded' });
      try {
        const result = await transcribeAudio(req.userId, { buffer, mimeType: mime, filename },
          (stage, extra) => send({ stage, ...extra }), scene);
        send({ stage: 'result', success: true, data: result });
      } catch (error) {
        const status = Number(error.statusCode) || 500;
        send({ stage: 'error', success: false, status, errorCode: error.code || 'VOICE_TRANSCRIBE_FAILED',
          error: status >= 500 && !error.code ? '转写失败，请稍后重试。' : error.message, hint: error.hint || '' });
      }
      return res.end();
    }
    const result = await transcribeAudio(req.userId, { buffer, mimeType: mime, filename }, null, scene);
    return res.json({ success: true, data: result, message: '转写成功', code: 200 });
  } catch (error) {
    const status = Number(error.statusCode) || 500;
    return fail(res, status, error.code || 'VOICE_TRANSCRIBE_FAILED',
      status >= 500 && !error.code ? '云端转写失败，请稍后重试。' : error.message, error.hint);
  }
};

module.exports = { transcribe, warmup };
