require('dotenv').config();

const config = {
  server: {
    port: parseInt(process.env.PORT) || 8080,
    host: process.env.HOST || 'localhost',
    environment: process.env.NODE_ENV || 'development'
  },
  database: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT) || 3306,
    username: process.env.DB_USERNAME || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_DATABASE || 'habitlearner_cn',
    dialect: process.env.DB_DIALECT || 'mysql',
    pool: {
      max: parseInt(process.env.DB_POOL_MAX) || 5,
      min: parseInt(process.env.DB_POOL_MIN) || 0,
      acquire: parseInt(process.env.DB_POOL_ACQUIRE) || 30000,
      idle: parseInt(process.env.DB_POOL_IDLE) || 10000
    }
  },
  jwt: {
    secret: process.env.JWT_SECRET || '', // 无硬编码兜底，validateConfig 会拦截未配置
    expiresIn: process.env.JWT_EXPIRES_IN || '7d'
  },
  // 对象存储（Cloudflare R2，默认 local；见 utils/objectStorage.js 与 .env.example）
  // 注意：这里不放 AccessKey/Secret，objectStorage 直接读环境变量，避免密钥被打印/序列化
  storage: {
    driver: process.env.STORAGE_DRIVER || 'local',
    s3Endpoint: process.env.STORAGE_S3_ENDPOINT || '',
    s3Bucket: process.env.STORAGE_S3_BUCKET || '',
    s3PrivateBucket: process.env.STORAGE_S3_PRIVATE_BUCKET || '',
    s3Region: process.env.STORAGE_S3_REGION || 'auto',
    publicBaseUrl: process.env.STORAGE_PUBLIC_BASE_URL || '',
    presignExpiresSeconds: parseInt(process.env.STORAGE_PRESIGN_EXPIRES_SECONDS) || 3600,
    fallbackLocal: String(process.env.STORAGE_FALLBACK_LOCAL ?? 'true').toLowerCase() !== 'false'
  },
  upload: {
    dir: process.env.UPLOAD_DIR || './uploads',
    maxFileSize: parseInt(process.env.MAX_FILE_SIZE) || 104857600,
    allowedTypes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
  },
  api: {
    basePath: process.env.API_BASE_PATH || '/api',
    version: process.env.API_VERSION || 'v1'
  },
  security: {
    bcryptRounds: parseInt(process.env.BCRYPT_ROUNDS) || 12,
    rateLimitWindowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 900000,
    rateLimitMaxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100,
    corsOrigins: process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : ['http://localhost:3000']
  },
  logging: {
    level: process.env.LOG_LEVEL || 'info',
    enableFileLogging: process.env.ENABLE_FILE_LOGGING === 'true'
  },
  email: {
    host: process.env.EMAIL_HOST,
    port: parseInt(process.env.EMAIL_PORT) || 587,
    secure: process.env.EMAIL_SECURE === 'true',
    user: process.env.EMAIL_USER,
    password: process.env.EMAIL_PASSWORD,
    from: process.env.EMAIL_FROM || 'noreply@habitlearner.com'
  },
  resend: {
    apiKey: process.env.RESEND_API_KEY,
    fromEmail: process.env.RESEND_FROM_EMAIL || 'GF@habitlearner.cn',
    fromName: process.env.RESEND_FROM_NAME || 'HabitLearner',
    replyTo: process.env.RESEND_REPLY_TO || '',
    baseUrl: process.env.RESEND_API_BASE_URL || 'https://api.resend.com'
  },
  admin: {
    emails: process.env.ADMIN_EMAILS
      ? process.env.ADMIN_EMAILS.split(',').map((email) => email.trim().toLowerCase()).filter(Boolean)
      : []
  }
};

const validateConfig = () => {
  const required = ['JWT_SECRET'];
  const missing = required.filter((key) => !process.env[key]);

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  if (config.server.environment === 'production') {
    const productionRequired = ['DB_HOST', 'DB_USERNAME', 'DB_PASSWORD', 'DB_DATABASE'];
    const missingProduction = productionRequired.filter((key) => !process.env[key]);

    if (missingProduction.length > 0) {
      throw new Error(`Missing required production environment variables: ${missingProduction.join(', ')}`);
    }
  }
};

if (config.server.environment !== 'test') {
  validateConfig();
}

module.exports = config;
