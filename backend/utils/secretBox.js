const crypto = require('crypto');

const { getJwtSecret } = require('./secrets');

// 无硬编码兜底：优先专用密钥，其次传输密钥，最后 JWT_SECRET（必填，缺失即抛错）。
// 注意：更换这条链上实际生效的值后，旧的已加密 AI Key 将无法解密，需在设置里重填。
const getSecret = () => (
  process.env.AI_PROVIDER_ENCRYPTION_KEY ||
  process.env.ENCRYPTION_KEY ||
  getJwtSecret()
);

const getKey = () => crypto.createHash('sha256').update(getSecret()).digest();

const encryptSecret = (value) => {
  const text = String(value || '').trim();
  if (!text) return null;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    'v1',
    iv.toString('base64'),
    tag.toString('base64'),
    encrypted.toString('base64')
  ].join(':');
};

const decryptSecret = (payload) => {
  const text = String(payload || '');
  if (!text) return '';

  const [version, ivText, tagText, encryptedText] = text.split(':');
  if (version !== 'v1' || !ivText || !tagText || !encryptedText) return '';

  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(ivText, 'base64'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, 'base64')),
    decipher.final()
  ]).toString('utf8');
};

module.exports = {
  encryptSecret,
  decryptSecret
};
