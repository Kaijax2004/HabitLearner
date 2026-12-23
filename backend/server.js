require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const compression = require('compression');
const { sequelize } = require('./models');
const errorHandler = require('./middleware/errorHandler');
const { securityHeaders, apiRateLimit, requestSizeLimit } = require('./middleware/security');
const Logger = require('./utils/logger');
const { ensureSchema } = require('./utils/ensureSchema');
const { startResidentScanner } = require('./utils/residentScanner');
const selfHostedAsr = require('./utils/selfHostedAsr');

// 导入路由
const authRoutes = require('./routes/auth');
const habitRoutes = require('./routes/habits');
const planRoutes = require('./routes/plans');
const planBlockRoutes = require('./routes/plan-blocks');
const statsRoutes = require('./routes/stats');
const categoryRoutes = require('./routes/categories');
const iconRoutes = require('./routes/icons');
const uploadRoutes = require('./routes/uploads');
const settingsRoutes = require('./routes/settings');
const adminRoutes = require('./routes/admin');
const dashboardRoutes = require('./routes/dashboard');
const pomodoroRoutes = require('./routes/pomodoro');
const workspaceRoutes = require('./routes/workspace');
const scheduleBlockRoutes = require('./routes/schedule-blocks');
const editorRoutes = require('./routes/editor');
const feedbackRoutes = require('./routes/feedback');
const workbenchRoutes = require('./routes/workbench');
const socialRoutes = require('./routes/social');
const openRoutes = require('./routes/open');
const p2Controller = require('./controllers/p2Controller');
const mcpController = require('./controllers/mcpController');
const { uploadDir } = require('./utils/upload');

const app = express();
const PORT = process.env.PORT || 8080;
const API_BASE_PATH = process.env.API_BASE_PATH || '/api';

// 信任代理（如果使用反向代理）
app.set('trust proxy', 1);

// 安全中间件
app.use(securityHeaders);

// CORS配置
const allowedOrigins = [
  'https://habitlearner.cn',
  'https://www.habitlearner.cn',
  'http://habitlearner.cn',
  'http://www.habitlearner.cn',
  // Capacitor 手机端 WebView 来源
  'https://localhost',
  'http://localhost',
  'capacitor://localhost'
];

// 添加环境变量中的额外域名
if (process.env.ALLOWED_ORIGINS) {
  process.env.ALLOWED_ORIGINS.split(',').forEach(origin => {
    if (!allowedOrigins.includes(origin.trim())) {
      allowedOrigins.push(origin.trim());
    }
  });
}

const corsOptions = {
  origin: function (origin, callback) {
    // 允许没有 origin 的请求（如移动端、Postman）
    if (!origin) return callback(null, true);
    
    if (allowedOrigins.includes(origin) || process.env.NODE_ENV !== 'production') {
      callback(null, true);
    } else {
      callback(null, false); // 不抛错，避免非白名单来源变成 500
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  optionsSuccessStatus: 200
};
app.use(cors(corsOptions));

// 压缩响应
app.use(compression());

// 请求大小限制
app.use(requestSizeLimit);

// 解析请求体（语音转写的 base64 音频单独放宽，其余接口不变）
app.use(`${API_BASE_PATH}/workspace/voice/transcribe`, express.json({ limit: '12mb' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// 请求日志中间件
app.use((req, res, next) => {
  const start = Date.now();
  
  res.on('finish', () => {
    const responseTime = Date.now() - start;
    Logger.request(req, res, responseTime);
  });
  
  next();
});

// 静态文件服务
app.use('/uploads', express.static(uploadDir, {
  maxAge: '1d',
  etag: true,
  setHeaders: (res, filePath) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Timing-Allow-Origin', '*');
    // 上传文件安全头：禁止 MIME 嗅探；即使被直接打开也不执行脚本（sandbox CSP）
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('X-Frame-Options', 'DENY');
    // 历史遗留的 SVG/HTML 等可执行内容强制下载，不在本站域内渲染
    if (/\.(svg|html?|xml|js|mjs)$/i.test(filePath || '')) {
      res.setHeader('Content-Disposition', 'attachment');
      res.setHeader('Content-Type', 'application/octet-stream');
    }
  }
}));

// 健康检查：DB authenticate 结果短缓存（默认 5s）+ 并发合并，避免探活打爆连接池；
// 失败不缓存，下一次请求立即重试，能及时感知恢复。
const HEALTH_CACHE_MS = Math.max(0, Number(process.env.HEALTH_CACHE_MS || 5000));
let healthCacheUntil = 0;
let healthInflight = null;
const checkDatabase = () => {
  if (Date.now() < healthCacheUntil) return Promise.resolve();
  if (!healthInflight) {
    healthInflight = sequelize.authenticate()
      .then(() => { healthCacheUntil = Date.now() + HEALTH_CACHE_MS; })
      .finally(() => { healthInflight = null; });
  }
  return healthInflight;
};

const healthCheck = async (req, res) => {
  try {
    await checkDatabase();
    
    res.json({ 
      status: 'ok', 
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version || require('./package.json').version,
      environment: process.env.NODE_ENV || 'development',
      database: 'connected',
      voiceAsr: selfHostedAsr.status()
    });
  } catch (error) {
    Logger.error('Health check failed', { error: error.message });
    res.status(503).json({ 
      status: 'error', 
      timestamp: new Date().toISOString(),
      database: 'disconnected',
      error: 'Database connection failed'
    });
  }
};

app.get('/health', healthCheck);
app.get(`${API_BASE_PATH}/health`, healthCheck);

// API路由 - 应用限流
app.use(`${API_BASE_PATH}`, (req, res, next) => {
  if (req.path.startsWith('/auth')) {
    return next();
  }

  return apiRateLimit(req, res, next);
});

app.use(`${API_BASE_PATH}/auth`, authRoutes);
app.use(`${API_BASE_PATH}/habits`, habitRoutes);
app.use(`${API_BASE_PATH}/plans`, planRoutes);
app.use(`${API_BASE_PATH}/plan-blocks`, planBlockRoutes);
app.use(`${API_BASE_PATH}/stats`, statsRoutes);
app.use(`${API_BASE_PATH}/categories`, categoryRoutes);
app.use(`${API_BASE_PATH}/icons`, iconRoutes);
app.use(`${API_BASE_PATH}/uploads`, uploadRoutes);
app.use(`${API_BASE_PATH}/settings`, settingsRoutes);
app.use(`${API_BASE_PATH}/admin`, adminRoutes);
app.use(`${API_BASE_PATH}/dashboard`, dashboardRoutes);
app.use(`${API_BASE_PATH}/pomodoro`, pomodoroRoutes);
app.use(`${API_BASE_PATH}/workspace`, workspaceRoutes);
app.use(`${API_BASE_PATH}/schedule-blocks`, scheduleBlockRoutes);
app.use(`${API_BASE_PATH}/editor`, editorRoutes);
app.use(`${API_BASE_PATH}/feedback`, feedbackRoutes);
app.use(`${API_BASE_PATH}/workbench`, workbenchRoutes);
app.use(`${API_BASE_PATH}/social`, socialRoutes);
app.use(`${API_BASE_PATH}`, openRoutes); // /api/open/v1/* + /api/mcp（令牌鉴权）
// 顶层 /mcp：超级小爱等 MCP 客户端入口（token 可放 URL query，Auth 留空）
app.post('/mcp', p2Controller.authApiToken, mcpController.mcp);
app.get('/mcp', (req, res) => res.status(405).json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'MCP 请用 POST' } }));

// 错误处理中间件
app.use(errorHandler);

// 404处理
app.use((req, res) => {
  Logger.warn('404 Not Found', { 
    url: req.url, 
    method: req.method, 
    ip: req.ip 
  });
  
  res.status(404).json({
    success: false,
    error: '接口不存在',
    code: 404,
    timestamp: new Date().toISOString()
  });
});

// 启动服务器
const startServer = async () => {
  try {
    Logger.info('Starting server...');
    
    // 测试数据库连接
    try {
      await sequelize.authenticate();
      Logger.info('Database connection established successfully');
      await ensureSchema(sequelize);

      // 同步数据库模型（开发环境）
      if (process.env.NODE_ENV === 'development') {
        await sequelize.sync({ force: false });
        Logger.info('Database models synchronized');
      } else if (process.env.NODE_ENV === 'production') {
        // 生产环境只验证模型，不自动同步
        await sequelize.sync({ validate: true });
        Logger.info('Database models validated');
      }
    } catch (dbError) {
      Logger.error('Database connection failed', { 
        error: dbError.message,
        stack: dbError.stack 
      });
      
      if (process.env.NODE_ENV === 'production') {
        Logger.error('Exiting due to database connection failure in production');
        process.exit(1);
      } else {
        Logger.warn('Continuing startup without database in development mode');
      }
    }

    startResidentScanner(); // AI 常驻·规则层定时扫描（零模型成本）
    // 自托管语音转写预热：后台下载/加载 SenseVoice 模型，不阻塞启动
    selfHostedAsr.warmup()
      .then(() => Logger.info('Self-hosted ASR ready'))
      .catch((e) => Logger.warn('Self-hosted ASR warmup failed', { error: e.message }));
    const server = app.listen(PORT, process.env.HOST || '0.0.0.0', () => {
      Logger.info('Server started successfully', {
        port: PORT,
        environment: process.env.NODE_ENV || 'development',
        apiBasePath: API_BASE_PATH,
        healthCheck: `http://localhost:${PORT}/health`
      });
    });

    // 设置服务器超时
    server.timeout = 30000; // 30秒

    return server;
  } catch (error) {
    Logger.error('Server startup failed', { 
      error: error.message,
      stack: error.stack 
    });
    process.exit(1);
  }
};

// 启动服务器
let server;
startServer().then(s => server = s);

// 优雅关闭
const gracefulShutdown = async (signal) => {
  Logger.info(`Received ${signal}, starting graceful shutdown...`);
  
  if (server) {
    server.close(async () => {
      Logger.info('HTTP server closed');
      
      try {
        await sequelize.close();
        Logger.info('Database connection closed');
      } catch (error) {
        Logger.error('Error closing database connection', { error: error.message });
      }
      
      Logger.info('Graceful shutdown completed');
      process.exit(0);
    });

    // 强制关闭超时
    setTimeout(() => {
      Logger.error('Forced shutdown due to timeout');
      process.exit(1);
    }, 10000);
  } else {
    process.exit(0);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// 未捕获的异常处理
process.on('uncaughtException', (error) => {
  Logger.error('Uncaught Exception', { 
    error: error.message,
    stack: error.stack 
  });
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  Logger.error('Unhandled Rejection', { 
    reason: reason,
    promise: promise 
  });
  process.exit(1);
});



