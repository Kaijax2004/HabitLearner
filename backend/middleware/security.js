const rateLimit = require('express-rate-limit');
const helmet = require('helmet');

const isDevelopment = process.env.NODE_ENV !== 'production';
const passThroughRateLimit = (_req, _res, next) => next();

const createRateLimit = (windowMs, max, message) => {
  return rateLimit({
    windowMs,
    max,
    message: {
      success: false,
      error: message,
      code: 429
    },
    standardHeaders: true,
    legacyHeaders: false,
  });
};

// 开发环境取消登录频繁限制，生产环境保留更宽松的安全阈值。
const loginRateLimit = isDevelopment
  ? passThroughRateLimit
  : createRateLimit(
      10 * 60 * 1000,
      60,
      '登录操作过于频繁，请稍后再试'
    );

const registerRateLimit = createRateLimit(
  isDevelopment ? 15 * 60 * 1000 : 60 * 60 * 1000,
  isDevelopment ? 100 : 15,
  '注册尝试过于频繁，请稍后再试'
);

const sendCodeRateLimit = createRateLimit(
  10 * 60 * 1000,
  isDevelopment ? 20 : 25,
  '验证码发送过于频繁，请稍后再试'
);

// 验证码校验限流：防在线爆破（配合 utils/verifyCode 的错误计数锁定）
const verifyCodeRateLimit = createRateLimit(
  10 * 60 * 1000,
  isDevelopment ? 100 : 30,
  '验证码校验过于频繁，请稍后再试'
);

const apiRateLimit = createRateLimit(
  15 * 60 * 1000,
  isDevelopment ? 5000 : 15000,
  '请求过于频繁，请稍后再试'
);

const uploadRateLimit = createRateLimit(
  60 * 60 * 1000,
  isDevelopment ? 100 : 500,
  '上传次数过多，请 1 小时后再试'
);

const securityHeaders = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https:', 'blob:'],
      mediaSrc: ["'self'", 'data:', 'https:', 'blob:'],
      connectSrc: ["'self'", 'https:', 'ws:', 'wss:'],
    },
  },
  crossOriginEmbedderPolicy: false,
});

const requestSizeLimit = (req, res, next) => {
  const contentLength = parseInt(req.get('content-length'));
  const maxSize = process.env.MAX_REQUEST_SIZE || 500 * 1024 * 1024;

  if (contentLength > maxSize) {
    return res.status(413).json({
      success: false,
      error: '请求体过大',
      code: 413
    });
  }

  next();
};

module.exports = {
  loginRateLimit,
  registerRateLimit,
  sendCodeRateLimit,
  verifyCodeRateLimit,
  apiRateLimit,
  uploadRateLimit,
  securityHeaders,
  requestSizeLimit
};
