const CryptoJS = require('crypto-js');

// 传输“加密”仅是混淆（前端密钥必然公开），真正的安全边界是 HTTPS。
// ENCRYPTION_KEY 未配置时不做混淆、按明文处理；配置时必须与前端 VITE_ENCRYPTION_KEY 同值。
// 不再内置开发默认密钥，避免开源后所有部署共用同一把公开密钥。
const getSecretKey = () => String(process.env.ENCRYPTION_KEY || '').trim();

// CryptoJS AES 密文是 base64 的 "Salted__..."，以此区分明文，避免把明文误当密文解坏。
const looksEncrypted = (value) =>
  typeof value === 'string' && value.startsWith('U2FsdGVkX1');

const decryptMiddleware = (req, res, next) => {
  const secretKey = getSecretKey();
  if (!secretKey || !req.body) return next();
  try {
    const encryptedFields = ['password', 'currentPassword', 'oldPassword', 'newPassword', 'confirmPassword'];
    encryptedFields.forEach((field) => {
      const value = req.body[field];
      if (!looksEncrypted(value)) return;
      try {
        const originalText = CryptoJS.AES.decrypt(value, secretKey).toString(CryptoJS.enc.Utf8);
        if (originalText) req.body[field] = originalText;
      } catch (e) {
        console.warn(`Failed to decrypt field ${field}:`, e.message);
      }
    });
  } catch (error) {
    console.error('Decryption middleware error:', error);
  }
  return next();
};

module.exports = { decryptMiddleware };
