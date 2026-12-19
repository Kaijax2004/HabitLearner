// 密钥读取集中入口：禁止硬编码兜底密钥。
// JWT_SECRET 未配置（或仍是占位值）时直接抛错，避免带着公开的默认密钥上线/开源后被伪造令牌。
// 生成强随机值示例：node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"

const PLACEHOLDER_PATTERNS = [
  /your-secret-key/i,
  /change-in-production/i,
  /habitlearner-(development-secret|secret-key|verify-code)/i,
  /sandbox[-_ ]?fake/i,
  /fake[-_ ]?(secret|key|token|password)/i,
  /mock[-_ ]?(secret|key|token)/i,
  /^(secret|password|123456|test|example|placeholder)$/i
];

const isPlaceholder = (value) => PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(value));

const requireSecret = (name) => {
  const value = String(process.env[name] || '').trim();
  if (!value || isPlaceholder(value)) {
    throw new Error(
      `${name} 未配置或仍是占位值：请在 backend/.env 填入强随机值后重启` +
      `（生成：node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"）`
    );
  }
  return value;
};

const getJwtSecret = () => requireSecret('JWT_SECRET');

module.exports = { requireSecret, getJwtSecret, isPlaceholder };
