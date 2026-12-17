const fs = require('fs');
const path = require('path');

// 确保日志目录存在
const logDir = path.join(process.cwd(), 'logs');
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

// 日志级别
const LOG_LEVELS = {
  ERROR: 0,
  WARN: 1,
  INFO: 2,
  DEBUG: 3
};

const currentLogLevel = LOG_LEVELS[process.env.LOG_LEVEL] || LOG_LEVELS.INFO;

// 格式化日志消息
const formatMessage = (level, message, meta = {}) => {
  const timestamp = new Date().toISOString();
  const logEntry = {
    timestamp,
    level,
    message,
    ...meta
  };
  return JSON.stringify(logEntry);
};

// 写入日志文件
const writeToFile = (filename, message) => {
  if (process.env.NODE_ENV === 'test') return; // 测试环境不写文件
  
  const filePath = path.join(logDir, filename);
  const logMessage = message + '\n';
  
  fs.appendFile(filePath, logMessage, (err) => {
    if (err) {
      console.error('Failed to write log:', err);
    }
  });
};

// 获取日志文件名
const getLogFileName = (level) => {
  const date = new Date().toISOString().split('T')[0];
  return `${level.toLowerCase()}-${date}.log`;
};

// 日志记录器
class Logger {
  static error(message, meta = {}) {
    if (currentLogLevel >= LOG_LEVELS.ERROR) {
      const formattedMessage = formatMessage('ERROR', message, meta);
      console.error(formattedMessage);
      writeToFile(getLogFileName('ERROR'), formattedMessage);
    }
  }

  static warn(message, meta = {}) {
    if (currentLogLevel >= LOG_LEVELS.WARN) {
      const formattedMessage = formatMessage('WARN', message, meta);
      console.warn(formattedMessage);
      writeToFile(getLogFileName('WARN'), formattedMessage);
    }
  }

  static info(message, meta = {}) {
    if (currentLogLevel >= LOG_LEVELS.INFO) {
      const formattedMessage = formatMessage('INFO', message, meta);
      console.log(formattedMessage);
      writeToFile(getLogFileName('INFO'), formattedMessage);
    }
  }

  static debug(message, meta = {}) {
    if (currentLogLevel >= LOG_LEVELS.DEBUG) {
      const formattedMessage = formatMessage('DEBUG', message, meta);
      console.log(formattedMessage);
      writeToFile(getLogFileName('DEBUG'), formattedMessage);
    }
  }

  // 记录HTTP请求
  static request(req, res, responseTime) {
    const logData = {
      method: req.method,
      url: req.url,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      statusCode: res.statusCode,
      responseTime: `${responseTime}ms`,
      userId: req.userId || null
    };

    this.info('HTTP Request', logData);
  }

  // 记录数据库操作
  static database(operation, table, meta = {}) {
    this.debug(`Database ${operation}`, { table, ...meta });
  }
}

module.exports = Logger;