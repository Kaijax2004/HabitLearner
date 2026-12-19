// 私聊语音消息存储（v1.8.5）
// 私密内容：优先 R2 私有桶（visibility='private'，只存相对 key，
// 播放/转写都经服务端鉴权代理读，不下发公开直链/签名 URL 给客户端）；
// 未配对象存储（或 R2 上传失败且允许回退）时落本地私有目录
// backend/data/private-voice（可用 PRIVATE_VOICE_DIR 覆盖）——
// 注意不能放 uploads/，那里被 express.static 公开托管。
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const objectStorage = require('./objectStorage');
const Logger = require('./logger');

const MAX_VOICE_BYTES = 6 * 1024 * 1024; // 60 秒录音上限（opus/m4a 远小于此）
const MAX_VOICE_SECONDS = 60;

const EXT_BY_MIME = {
  'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/opus': 'opus',
  'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3',
  'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/aac': 'aac', 'audio/amr': 'amr'
};
const VOICE_MIMES = Object.keys(EXT_BY_MIME);

const privateVoiceDir = () => (process.env.PRIVATE_VOICE_DIR
  ? path.resolve(process.env.PRIVATE_VOICE_DIR)
  : path.resolve(__dirname, '..', 'data', 'private-voice'));

const makeKey = (mimeType) => {
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `voice-messages/${yyyy}/${mm}/${crypto.randomUUID()}.${EXT_BY_MIME[mimeType] || 'webm'}`;
};

const localPathFor = (key) => {
  const base = privateVoiceDir();
  const resolved = path.resolve(base, String(key || ''));
  if (!resolved.startsWith(base + path.sep)) throw new Error('语音文件路径不合法');
  return resolved;
};

const saveLocal = async (key, buffer) => {
  const filePath = localPathFor(key);
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  await fs.promises.writeFile(filePath, buffer, { mode: 0o600 });
  return { storage: 'local', key, size: buffer.length };
};

/**
 * 存一条语音。返回 { storage:'s3'|'local', key, size }，key 为相对 key
 * （不含 STORAGE_KEY_PREFIX / private/ 前缀，读时由 objectStorage 统一补）。
 */
const saveVoiceAudio = async ({ buffer, mimeType }) => {
  const key = makeKey(mimeType);
  if (objectStorage.isObjectStorageEnabled()) {
    try {
      await objectStorage.putObject({
        key, body: buffer, contentType: mimeType, visibility: 'private',
        cacheControl: 'private, no-store'
      });
      return { storage: 's3', key, size: buffer.length };
    } catch (error) {
      if (!objectStorage.getStorageConfig().fallbackLocal) throw error;
      Logger.warn('voice message R2 upload failed, fallback local', { error: error.message });
    }
  }
  return saveLocal(key, buffer);
};

/** 读回语音字节（鉴权由调用方做）。不存在返回 null。 */
const readVoiceAudio = async ({ audio_storage: storage, audio_key: key, audio_mime: mime }) => {
  if (!key) return null;
  if (storage === 's3') {
    const obj = await objectStorage.getObject(key, { visibility: 'private' });
    if (!obj) return null;
    return { buffer: obj.body, mimeType: obj.contentType || mime || 'audio/webm' };
  }
  try {
    const buffer = await fs.promises.readFile(localPathFor(key));
    return { buffer, mimeType: mime || 'audio/webm' };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
};

/** 尽力删除（发送落库失败回滚用），不抛错。 */
const deleteVoiceAudio = async ({ storage, key }) => {
  try {
    if (!key) return;
    if (storage === 's3') await objectStorage.deleteObject(key, { visibility: 'private' });
    else await fs.promises.unlink(localPathFor(key)).catch(() => null);
  } catch (error) {
    Logger.warn('voice message delete failed (ignored)', { error: error.message });
  }
};

module.exports = {
  MAX_VOICE_BYTES,
  MAX_VOICE_SECONDS,
  VOICE_MIMES,
  saveVoiceAudio,
  readVoiceAudio,
  deleteVoiceAudio,
  _internals: { privateVoiceDir, localPathFor, makeKey }
};
