// 邮箱验证码：crypto.randomInt 生成、HMAC 哈希落库、错误计数锁定、单邮箱冷却+小时上限。
const crypto = require('crypto');
const { Op } = require('sequelize');
const { VerifyCode } = require('../models');
const { getEmailDeliveryStatus, sendVerificationEmail } = require('./emailService');
const { getJwtSecret } = require('./secrets');

const CODE_TTL_MINUTES = 10;
const MAX_ATTEMPTS = Math.max(1, Number(process.env.VERIFY_CODE_MAX_ATTEMPTS || 5));
const LOCK_MINUTES = Math.max(1, Number(process.env.VERIFY_CODE_LOCK_MINUTES || 15));
const COOLDOWN_SECONDS = Math.max(0, Number(process.env.VERIFY_CODE_COOLDOWN_SECONDS ?? 60));
const HOURLY_LIMIT_PER_EMAIL = Math.max(1, Number(process.env.VERIFY_CODE_HOURLY_LIMIT || 10));

const generateCode = () => String(crypto.randomInt(100000, 1000000));

const hashCode = (email, type, code) => crypto
  .createHmac('sha256', process.env.VERIFY_CODE_SECRET || getJwtSecret())
  .update(`${String(email).toLowerCase()}:${type}:${code}`)
  .digest('hex');

const codeMatches = (record, email, code) => {
  const stored = String(record.code || '');
  // 旧明文记录过渡兼容（10 分钟内过期，之后全为哈希）
  if (stored.length <= 10) return stored === String(code);
  const expected = Buffer.from(hashCode(email, record.type, code), 'hex');
  const actual = Buffer.from(stored, 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
};

const getVerifyCodeDeliveryStatus = () => {
  const emailStatus = getEmailDeliveryStatus();
  if (emailStatus.enabled) {
    return { enabled: true, deliveryMode: 'email', message: '验证码已发送，请查收邮箱' };
  }
  return { enabled: false, deliveryMode: 'development_log', message: '验证码已生成，请查看开发环境日志' };
};

const cooldownError = (retryAfterSeconds, message) => {
  const error = new Error(message);
  error.statusCode = 429;
  error.code = 'VERIFY_CODE_COOLDOWN';
  error.retryAfterSeconds = retryAfterSeconds;
  return error;
};

const sendVerifyCode = async (email, type = 'other') => {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const now = Date.now();

  // 单邮箱冷却：同邮箱+同用途 60 秒内只发一次
  if (COOLDOWN_SECONDS > 0) {
    const latest = await VerifyCode.findOne({
      where: { email: normalizedEmail, type },
      order: [['createdAt', 'DESC']]
    });
    if (latest) {
      const elapsed = Math.floor((now - new Date(latest.createdAt).getTime()) / 1000);
      if (elapsed < COOLDOWN_SECONDS) {
        throw cooldownError(COOLDOWN_SECONDS - elapsed, `验证码发送过于频繁，请 ${COOLDOWN_SECONDS - elapsed} 秒后再试`);
      }
    }
  }
  // 单邮箱小时上限（所有用途合计），防轰炸他人邮箱
  const hourAgo = new Date(now - 60 * 60 * 1000);
  const sentLastHour = await VerifyCode.count({
    where: { email: normalizedEmail, createdAt: { [Op.gte]: hourAgo } }
  });
  if (sentLastHour >= HOURLY_LIMIT_PER_EMAIL) {
    throw cooldownError(3600, '该邮箱验证码发送次数已达上限，请 1 小时后再试');
  }

  const code = generateCode();
  const expiresAt = new Date(now + CODE_TTL_MINUTES * 60 * 1000);

  await VerifyCode.destroy({ where: { email: normalizedEmail, type, used: false } });
  await VerifyCode.create({
    email: normalizedEmail,
    code: hashCode(normalizedEmail, type, code),
    type,
    expiresAt,
    attempts: 0,
    locked_until: null
  });

  const delivery = getVerifyCodeDeliveryStatus();
  if (delivery.enabled) {
    await sendVerificationEmail({ email: normalizedEmail, code, type });
  } else {
    console.log(`[VerifyCode:${type}] ${normalizedEmail}: ${code}`);
  }

  return { delivery, cooldownSeconds: COOLDOWN_SECONDS, expiresInMinutes: CODE_TTL_MINUTES };
};

const verifyCode = async (email, code, type = null) => {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const where = { email: normalizedEmail, used: false };
  if (type) where.type = type;

  const record = await VerifyCode.findOne({ where, order: [['createdAt', 'DESC']] });
  if (!record) {
    return { valid: false, message: '验证码不存在或已失效' };
  }
  if (record.locked_until && new Date(record.locked_until).getTime() > Date.now()) {
    const retryAfterSeconds = Math.ceil((new Date(record.locked_until).getTime() - Date.now()) / 1000);
    return { valid: false, locked: true, retryAfterSeconds, message: `验证码错误次数过多，已锁定，请 ${Math.ceil(retryAfterSeconds / 60)} 分钟后重新获取` };
  }
  if (new Date(record.expiresAt).getTime() < Date.now()) {
    await record.update({ used: true });
    return { valid: false, message: '验证码已过期' };
  }

  if (!codeMatches(record, normalizedEmail, String(code || '').trim())) {
    const attempts = Number(record.attempts || 0) + 1;
    if (attempts >= MAX_ATTEMPTS) {
      await record.update({
        attempts,
        used: true,
        locked_until: new Date(Date.now() + LOCK_MINUTES * 60 * 1000)
      });
      return { valid: false, locked: true, retryAfterSeconds: LOCK_MINUTES * 60, message: `验证码错误次数过多，已锁定 ${LOCK_MINUTES} 分钟，请重新获取` };
    }
    await record.update({ attempts });
    return { valid: false, remainingAttempts: MAX_ATTEMPTS - attempts, message: `验证码不正确，还可尝试 ${MAX_ATTEMPTS - attempts} 次` };
  }

  await record.update({ used: true });
  return { valid: true, message: '验证码验证成功' };
};

module.exports = {
  generateCode,
  sendVerifyCode,
  verifyCode,
  getVerifyCodeDeliveryStatus,
  MAX_ATTEMPTS,
  COOLDOWN_SECONDS
};
