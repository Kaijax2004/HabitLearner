import CryptoJS from 'crypto-js';

// 传输“加密”仅是混淆（前端密钥必然公开），真正的安全边界是 HTTPS。
// VITE_ENCRYPTION_KEY 未配置时不做混淆、按明文发送；配置时必须与后端 ENCRYPTION_KEY 同值。
// 不再内置开发默认密钥，避免开源后所有部署共用同一把公开密钥。
const SECRET_KEY = String(import.meta.env.VITE_ENCRYPTION_KEY || '').trim();

/**
 * 加密字符串
 * @param {string} text - 要加密的文本
 * @returns {string} 加密后的文本
 */
export const encrypt = (text) => {
  if (!text || !SECRET_KEY) return text;
  try {
    return CryptoJS.AES.encrypt(text, SECRET_KEY).toString();
  } catch (error) {
    console.error('Encryption error:', error);
    return text;
  }
};

/**
 * 解密字符串
 * @param {string} cipherText - 加密后的文本
 * @returns {string} 解密后的文本
 */
export const decrypt = (cipherText) => {
  if (!cipherText || !SECRET_KEY) return cipherText;
  try {
    const bytes = CryptoJS.AES.decrypt(cipherText, SECRET_KEY);
    return bytes.toString(CryptoJS.enc.Utf8);
  } catch (error) {
    console.error('Decryption error:', error);
    return cipherText;
  }
};
