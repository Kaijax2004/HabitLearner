// 自托管转写服务（独立 glibc 容器）：POST /transcribe  body=WAV 二进制
// 返回 NDJSON：{stage:'transcribing',done,total} ... {stage:'result',text}
// 模型目录 /models（model.int8.onnx + tokens.txt），4 线程、并发队列 1。
const http = require('http');
const fs = require('fs');
const sherpa = require('sherpa-onnx-node');

const MODEL_DIR = process.env.ASR_MODEL_DIR || '/models';
const recognizer = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: 16000, featureDim: 80 },
  modelConfig: {
    senseVoice: { model: `${MODEL_DIR}/model.int8.onnx`, language: 'zh', useInverseTextNormalization: 1 },
    tokens: `${MODEL_DIR}/tokens.txt`,
    numThreads: Number(process.env.ASR_THREADS || 4),
    provider: 'cpu',
    debug: 0
  }
});
console.log('asr ready, rss MB', Math.round(process.memoryUsage().rss / 1048576));

function decodeWav(buffer) {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF') return null;
  let offset = 12; let fmt = null; let data = null;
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
  const out = new Float32Array(Math.floor(frames / ratio));
  for (let i = 0; i < out.length; i += 1) {
    const src = i * ratio;
    const lo = Math.floor(src);
    const hi = Math.min(frames - 1, lo + 1);
    out[i] = mono[lo] + (mono[hi] - mono[lo]) * (src - lo);
  }
  return out;
}

let queue = Promise.resolve();
const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ status: 'ok', rssMB: Math.round(process.memoryUsage().rss / 1048576) }));
  }
  if (req.method !== 'POST' || req.url !== '/transcribe') {
    res.statusCode = 404;
    return res.end('not found');
  }
  const chunks = [];
  let size = 0;
  req.on('data', (c) => { size += c.length; if (size <= 16 * 1024 * 1024) chunks.push(c); });
  req.on('end', () => {
    const run = async () => {
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      const send = (obj) => res.write(`${JSON.stringify(obj)}\n`);
      try {
        const samples = decodeWav(Buffer.concat(chunks));
        if (!samples) { send({ stage: 'error', error: '只支持 WAV 录音' }); return res.end(); }
        // 静音点分段 ≤14 秒/段，不硬切词（后端已分段时这里通常只有一段）
        const MAX = 16000 * 14;
        const segments = [];
        let segStart = 0;
        while (samples.length - segStart > MAX) {
          const winStart = segStart + 16000 * 8;
          const winEnd = segStart + MAX;
          const probe = 4000;
          let bestPos = winEnd; let bestEnergy = Infinity;
          for (let pos = winStart; pos + probe <= winEnd; pos += 800) {
            let sum = 0;
            for (let i = 0; i < probe; i += 4) { const v = samples[pos + i]; sum += v * v; }
            if (sum < bestEnergy) { bestEnergy = sum; bestPos = pos + probe / 2; }
          }
          segments.push(samples.subarray(segStart, bestPos));
          segStart = bestPos;
        }
        if (samples.length - segStart > 16000 * 0.3) segments.push(samples.subarray(segStart));
        const total = Math.max(1, segments.length);
        const parts = [];
        for (let i = 0; i < segments.length; i += 1) {
          const stream = recognizer.createStream();
          stream.acceptWaveform({ sampleRate: 16000, samples: segments[i] });
          recognizer.decode(stream);
          const part = String(recognizer.getResult(stream)?.text || '').replace(/<\|[^|]*\|>/g, '').trim();
          if (part) parts.push(part);
          send({ stage: 'transcribing', done: i + 1, total });
          await new Promise((r) => setImmediate(r));
        }
        send({ stage: 'result', text: parts.join('') });
      } catch (e) {
        send({ stage: 'error', error: String(e.message || e) });
      }
      res.end();
    };
    const task = queue.then(run, run);
    queue = task.catch(() => {});
  });
});
server.listen(8080, '0.0.0.0', () => console.log('asr listening 8080'));
