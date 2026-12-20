// 自托管语音转写（v1.9.0）：SenseVoiceSmall int8（sherpa-onnx）跑在自有服务器 CPU，
// 录音不出服务器、不依赖任何免费政策、不做付费兜底。
// 模型首次启动后台下载（GitHub release tar.bz2 约 156MB，解出 model.int8.onnx 约 239MB）
// 到 uploads/asr-model/（部署保留 uploads，不随代码同步丢失）；下载/解压全程流式，
// 内存占用低。推理 2 线程、并发队列 1，不抢后端/MySQL 资源（实测 RSS 约 400MB，
// 5.6 秒音频解码约 0.4 秒）。sherpa-onnx-node 为可选依赖：装不上只影响转写，
// 不拖垮后端启动。
const fs = require('fs');
const path = require('path');
const https = require('https');

const MODEL_PATH = 'k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2';
const MODEL_URLS = process.env.ASR_MODEL_URL
  ? [process.env.ASR_MODEL_URL]
  : [
    `https://gh-proxy.com/https://github.com/${MODEL_PATH}`,
    `https://ghfast.top/https://github.com/${MODEL_PATH}`,
    `https://github.com/${MODEL_PATH}`
  ];
const MODEL_DIR = process.env.ASR_MODEL_DIR
  || path.join(__dirname, '..', 'uploads', 'asr-model');
const MODEL_FILE = path.join(MODEL_DIR, 'model.int8.onnx');
const TOKENS_FILE = path.join(MODEL_DIR, 'tokens.txt');
const EXPECTED_MODEL_BYTES = 239233841;

let recognizer = null;
let preparing = null; // Promise，下载/加载中
let prepareError = null;
let queue = Promise.resolve();

const modelReady = () => {
  try {
    return fs.statSync(MODEL_FILE).size === EXPECTED_MODEL_BYTES
      && fs.statSync(TOKENS_FILE).size > 1000;
  } catch { return false; }
};

const status = () => {
  // 容器模式下转写由 hl-asr 承担，内嵌引擎的 preparing/error 与实际可用性无关，不上报误导
  if (process.env.ASR_SERVICE_URL) {
    return { ready: true, service: 'container', modelDownloaded: modelReady(), preparing: false, error: null };
  }
  return {
    ready: !!recognizer,
    service: 'embedded',
    modelDownloaded: modelReady(),
    preparing: !!preparing,
    error: prepareError ? String(prepareError.message || prepareError).slice(0, 200) : null
  };
};

function downloadStream(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'HabitLearner-ASR' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirects > 5) return reject(new Error('模型下载重定向过多'));
        return resolve(downloadStream(res.headers.location, redirects + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`模型下载失败（HTTP ${res.statusCode}）`));
      }
      resolve(res);
    });
    req.setTimeout(30000, () => req.destroy(new Error('模型下载连接超时')));
    req.on('error', reject);
  });
}

async function downloadModelOnce(url) {
  const unbzip2 = require('unbzip2-stream');
  const tar = require('tar-stream');
  fs.mkdirSync(MODEL_DIR, { recursive: true });
  const wanted = new Map([
    ['model.int8.onnx', `${MODEL_FILE}.part`],
    ['tokens.txt', `${TOKENS_FILE}.part`]
  ]);
  const extract = tar.extract();
  const done = new Promise((resolve, reject) => {
    extract.on('entry', (header, stream, next) => {
      const target = wanted.get(path.basename(header.name));
      if (!target) { stream.resume(); stream.on('end', next); return; }
      const out = fs.createWriteStream(target);
      stream.pipe(out);
      out.on('finish', next);
      out.on('error', reject);
      stream.on('error', reject);
    });
    extract.on('finish', resolve);
    extract.on('error', reject);
  });
  const source = await downloadStream(url);
  await new Promise((resolve, reject) => {
    let stall = setTimeout(() => reject(new Error('模型下载停滞')), 120000);
    source.on('data', () => {
      clearTimeout(stall);
      stall = setTimeout(() => reject(new Error('模型下载停滞')), 120000);
    });
    source.on('error', reject);
    source.pipe(unbzip2()).pipe(extract);
    done.then(() => { clearTimeout(stall); resolve(); }, reject);
  });
  for (const [name, part] of wanted) {
    if (!fs.existsSync(part) || fs.statSync(part).size === 0) {
      throw new Error(`模型文件 ${name} 下载不完整`);
    }
    fs.renameSync(part, path.join(MODEL_DIR, name));
  }
  if (!modelReady()) throw new Error('模型文件校验失败（大小不符）');
}

async function downloadModel() {
  let lastError = null;
  for (const url of MODEL_URLS) {
    try {
      await downloadModelOnce(url);
      return;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError || new Error('模型下载失败');
}

function loadRecognizer() {
  if (recognizer) return recognizer;
  let sherpa;
  try {
    sherpa = require('sherpa-onnx-node');
  } catch (e) {
    throw new Error(`自托管转写引擎未安装（sherpa-onnx-node）：${e.message}`);
  }
  recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      senseVoice: { model: MODEL_FILE, language: 'zh', useInverseTextNormalization: 1 },
      tokens: TOKENS_FILE,
      numThreads: Math.max(1, Math.min(4, parseInt(process.env.ASR_THREADS, 10) || 2)),
      provider: 'cpu',
      debug: 0
    }
  });
  return recognizer;
}

// 后台预热：下载模型 + 加载。失败只记录，不抛到启动流程；下次转写会重试。
async function pingService() {
  const base = String(process.env.ASR_SERVICE_URL || '').trim().replace(/\/+$/, '');
  if (!base) return false;
  try {
    const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(5000) });
    return r.ok;
  } catch { return false; }
}

function warmup() {
  // 容器模式：ping 转写容器预热连接/模型，避免首测冷启动失败
  if (process.env.ASR_SERVICE_URL) return pingService();
  if (recognizer) return Promise.resolve(true);
  if (preparing) return preparing;
  const task = (async () => {
    if (!modelReady()) await downloadModel();
    loadRecognizer();
    prepareError = null;
    return true;
  })();
  preparing = task;
  // 同步失败时 async 函数已先跑完 finally 类逻辑，必须在赋值后清理，
  // 否则 preparing 被已拒绝的 Promise 永久占用（health 误报 preparing:true）
  task.then(
    () => { if (preparing === task) preparing = null; },
    (e) => { prepareError = e; if (preparing === task) preparing = null; }
  );
  return task;
}

// WAV 解析：PCM16/24/32、float32，多声道下混，线性重采样到 16kHz 单声道 Float32。
function decodeWav(buffer) {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF'
    || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }
  let offset = 12;
  let fmt = null;
  let data = null;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === 'fmt ') {
      fmt = {
        audioFormat: buffer.readUInt16LE(start),
        channels: buffer.readUInt16LE(start + 2),
        sampleRate: buffer.readUInt32LE(start + 4),
        bitsPerSample: buffer.readUInt16LE(start + 14)
      };
    } else if (id === 'data') {
      data = buffer.subarray(start, Math.min(buffer.length, start + size));
    }
    offset = start + size + (size % 2);
  }
  if (!fmt || !data || !fmt.channels || !fmt.sampleRate) return null;
  const bytesPerSample = Math.ceil(fmt.bitsPerSample / 8);
  const frameBytes = bytesPerSample * fmt.channels;
  const frames = Math.floor(data.length / frameBytes);
  if (!frames) return null;
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) {
    let sum = 0;
    for (let ch = 0; ch < fmt.channels; ch += 1) {
      const pos = i * frameBytes + ch * bytesPerSample;
      if (fmt.audioFormat === 3 && fmt.bitsPerSample === 32) sum += data.readFloatLE(pos);
      else if (fmt.bitsPerSample === 16) sum += data.readInt16LE(pos) / 32768;
      else if (fmt.bitsPerSample === 24) sum += data.readIntLE(pos, 3) / 8388608;
      else if (fmt.bitsPerSample === 32) sum += data.readInt32LE(pos) / 2147483648;
      else if (fmt.bitsPerSample === 8) sum += (data[pos] - 128) / 128;
      else return null;
    }
    mono[i] = sum / fmt.channels;
  }
  if (fmt.sampleRate === 16000) return mono;
  const ratio = fmt.sampleRate / 16000;
  const outLength = Math.floor(frames / ratio);
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const src = i * ratio;
    const lo = Math.floor(src);
    const hi = Math.min(frames - 1, lo + 1);
    out[i] = mono[lo] + (mono[hi] - mono[lo]) * (src - lo);
  }
  return out;
}


// ── 音频预处理（v1.9.12 准确率）：SenseVoice 对音量/静音/硬切分敏感，
// 录音先高通去隆隆声、裁首尾静音、按人声响度归一化，长语音在静音点
// 分段（每段 ≤14 秒，避免容器 15 秒硬切把词切两半）。后端做完再发容器，
// 自动部署即生效，不用重启转写容器。
function preprocessSamples(input) {
  if (!input?.length) return input;
  // 一阶高通 70Hz：去桌面震动/风噪低频，不伤人声
  const a = 0.973;
  const hp = new Float32Array(input.length);
  let prevX = 0; let prevY = 0;
  for (let i = 0; i < input.length; i += 1) {
    const y = a * (prevY + input[i] - prevX);
    hp[i] = y; prevX = input[i]; prevY = y;
  }
  // 20ms 帧能量找人声段
  const frame = 320;
  const frames = Math.floor(hp.length / frame);
  if (!frames) return hp;
  const rms = new Float32Array(frames);
  let peakFrame = 0;
  for (let f = 0; f < frames; f += 1) {
    let sum = 0;
    for (let i = 0; i < frame; i += 1) { const v = hp[f * frame + i]; sum += v * v; }
    rms[f] = Math.sqrt(sum / frame);
    if (rms[f] > peakFrame) peakFrame = rms[f];
  }
  const threshold = Math.max(0.0008, peakFrame * 0.07);
  let first = -1; let last = -1;
  for (let f = 0; f < frames; f += 1) {
    if (rms[f] > threshold) { if (first < 0) first = f; last = f; }
  }
  if (first < 0) return hp; // 全静音：原样交给模型判空
  const pad = Math.floor(0.15 * 16000);
  const start = Math.max(0, first * frame - pad);
  const end = Math.min(hp.length, (last + 1) * frame + pad);
  const trimmed = hp.subarray(start, end);
  // 响度归一化：人声帧 RMS 拉到 0.14（小声录音识别率差的主因），峰值封顶防削波
  let voicedSum = 0; let voicedCount = 0; let peak = 0;
  for (let f = first; f <= last; f += 1) {
    if (rms[f] > threshold) { voicedSum += rms[f] * rms[f]; voicedCount += 1; }
  }
  for (let i = 0; i < trimmed.length; i += 1) { const v = Math.abs(trimmed[i]); if (v > peak) peak = v; }
  const voicedRms = voicedCount ? Math.sqrt(voicedSum / voicedCount) : 0;
  if (!voicedRms || !peak) return trimmed;
  let gain = Math.min(48, Math.max(0.5, 0.14 / voicedRms));
  if (peak * gain > 0.97) gain = 0.97 / peak;
  if (Math.abs(gain - 1) < 0.05) return trimmed;
  const out = new Float32Array(trimmed.length);
  for (let i = 0; i < trimmed.length; i += 1) out[i] = trimmed[i] * gain;
  return out;
}

// 长语音分段：在 8–14 秒窗口内找最安静的 0.25 秒处下刀，不切词
function segmentSamples(samples) {
  const MAX = 16000 * 14;
  if (samples.length <= MAX) return [samples];
  const segments = [];
  let start = 0;
  while (samples.length - start > MAX) {
    const winStart = start + 16000 * 8;
    const winEnd = start + MAX;
    const probe = 4000; // 0.25s
    let bestPos = winEnd; let bestEnergy = Infinity;
    for (let pos = winStart; pos + probe <= winEnd; pos += 800) {
      let sum = 0;
      for (let i = 0; i < probe; i += 4) { const v = samples[pos + i]; sum += v * v; }
      if (sum < bestEnergy) { bestEnergy = sum; bestPos = pos + probe / 2; }
    }
    segments.push(samples.subarray(start, bestPos));
    start = bestPos;
  }
  if (samples.length - start > 16000 * 0.3) segments.push(samples.subarray(start));
  return segments;
}

function encodeWav16k(samples) {
  const buffer = Buffer.alloc(44 + samples.length * 2);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + samples.length * 2, 4); buffer.write('WAVE', 8);
  buffer.write('fmt ', 12); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22); buffer.writeUInt32LE(16000, 24); buffer.writeUInt32LE(32000, 28);
  buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(v < 0 ? v * 32768 : v * 32767), 44 + i * 2);
  }
  return buffer;
}

const segmentRms = (samples) => {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 2) sum += samples[i] * samples[i];
  return Math.sqrt(sum / Math.ceil(samples.length / 2));
};

const asrError = (message, statusCode, code, hint) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  if (hint) error.hint = hint;
  return error;
};

// 独立转写容器（后端镜像为 musl 时 sherpa 原生库不可用，走内网服务）
async function transcribeViaServiceOnce(buffer, onProgress) {
  const base = String(process.env.ASR_SERVICE_URL || '').trim().replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180000);
  try {
    const response = await fetch(`${base}/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      body: buffer,
      signal: controller.signal
    });
    if (!response.ok || !response.body) throw new Error(`转写服务上游 ${response.status}`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let text = null;
    let error = null;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.stage === 'transcribing' && onProgress) onProgress(event.done, event.total);
        else if (event.stage === 'result') text = event.text;
        else if (event.stage === 'error') error = event.error;
      }
    }
    if (error) throw new Error(error);
    if (!String(text || '').trim()) throw asrError('没听清这段录音，请靠近麦克风再说一次。', 422, 'VOICE_EMPTY_RESULT');
    return { text: String(text).trim(), model: 'SenseVoiceSmall-int8（自托管）', provider: 'self-hosted' };
  } finally {
    clearTimeout(timer);
  }
}

async function transcribeViaService(buffer, onProgress) {
  try {
    return await transcribeViaServiceOnce(buffer, onProgress);
  } catch (e) {
    // 首测冷启动/连接未就绪：预热后自动重试一次，用户无感
    if (e?.code === 'VOICE_EMPTY_RESULT') throw e;
    await pingService();
    await new Promise((r) => setTimeout(r, 800));
    return transcribeViaServiceOnce(buffer, onProgress);
  }
}

async function transcribeSelfHosted({ buffer, mimeType = '' } = {}, onProgress) {
  if (process.env.ASR_SERVICE_URL) {
    const decoded = decodeWav(buffer);
    if (!decoded) {
      throw asrError('自托管转写只支持 WAV 录音，这段语音格式不支持。', 415, 'VOICE_FORMAT_UNSUPPORTED',
        '新录的语音会自动用 WAV；旧语音可到「AI 设置」把转写来源换成自己的 AI（BYOK）再转，或重新录一段。');
    }
    const segments = segmentSamples(preprocessSamples(decoded))
      .filter((seg) => segmentRms(seg) > 0.002);
    if (!segments.length) {
      throw asrError('没听清这段录音，请靠近麦克风再说一次。', 422, 'VOICE_EMPTY_RESULT');
    }
    const parts = [];
    for (let i = 0; i < segments.length; i += 1) {
      try {
        const part = await transcribeViaService(encodeWav16k(segments[i]), null);
        if (part.text) parts.push(part.text);
      } catch (e) {
        if (e?.code !== 'VOICE_EMPTY_RESULT') throw e; // 单段静音不拖垮整段
      }
      if (onProgress) onProgress(i + 1, segments.length);
    }
    const text = parts.join('').trim();
    if (!text) throw asrError('没听清这段录音，请靠近麦克风再说一次。', 422, 'VOICE_EMPTY_RESULT');
    return { text, model: 'SenseVoiceSmall-int8（自托管）', provider: 'self-hosted' };
  }
  const samples = decodeWav(buffer);
  if (!samples) {
    throw asrError('自托管转写只支持 WAV 录音，这段语音格式不支持。', 415, 'VOICE_FORMAT_UNSUPPORTED',
      '新录的语音会自动用 WAV；旧语音可到「AI 设置」把转写来源换成自己的 AI（BYOK）再转，或重新录一段。');
  }
  if (samples.length < 16000 * 0.3) {
    throw asrError('录音太短，请多说一会儿再试。', 422, 'VOICE_TOO_SHORT');
  }
  if (!recognizer) {
    // 首次使用模型还在下载/加载：等它就绪（最长约 5 分钟），超时给明确提示
    const ready = await Promise.race([
      warmup().then(() => true).catch(() => false),
      new Promise((r) => setTimeout(() => r(false), 5 * 60 * 1000))
    ]);
    if (!ready || !recognizer) {
      throw asrError('自托管转写模型正在准备中，请稍后再试。', 503, 'VOICE_ASR_PREPARING',
        '首次启用需下载模型（约几分钟），语音已保留，稍后点转文字即可；也可到「AI 设置」换成自己的 AI 转写。');
    }
  }
  const run = async () => {
    // 预处理 + 静音点分段（≤14 秒/段）带进度；短语音一段完成
    const segments = segmentSamples(preprocessSamples(samples))
      .filter((seg) => segmentRms(seg) > 0.002);
    const total = Math.max(1, segments.length);
    const parts = [];
    for (let i = 0; i < segments.length; i += 1) {
      const stream = recognizer.createStream();
      stream.acceptWaveform({ sampleRate: 16000, samples: segments[i] });
      recognizer.decode(stream);
      const result = recognizer.getResult(stream);
      const part = String(result?.text || '').replace(/<\|[^|]*\|>/g, '').trim();
      if (part) parts.push(part);
      if (onProgress) onProgress(i + 1, total);
      // 让出事件循环，分段进度能及时推给前端，后端其他请求不被堵死
      await new Promise((r) => setImmediate(r));
    }
    return parts.join('');
  };
  // 并发队列 1：排队推理，不抢资源；解码同步执行，单段最长 60 秒音频约数秒
  const task = queue.then(run, run);
  queue = task.catch(() => {});
  const text = await task;
  if (!text) throw asrError('没听清这段录音，请靠近麦克风再说一次。', 422, 'VOICE_EMPTY_RESULT');
  return { text, model: 'SenseVoiceSmall-int8（自托管）', provider: 'self-hosted' };
}

module.exports = {
  transcribeSelfHosted,
  warmup,
  pingService,
  status,
  _internals: { decodeWav, modelReady, preprocessSamples, segmentSamples, encodeWav16k }
};
