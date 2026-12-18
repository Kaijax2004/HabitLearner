const errorHandler = (err, req, res, next) => {
  // 记录错误日志
  console.error('Error occurred:', {
    message: err.message,
    stack: err.stack,
    url: req.url,
    method: req.method,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    timestamp: new Date().toISOString()
  });

  // 验证错误
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      error: err.message || '请求参数错误',
      message: err.message || '请求参数错误',
      code: 400,
      timestamp: new Date().toISOString()
    });
  }

  // Sequelize 唯一约束错误
  if (err.name === 'SequelizeUniqueConstraintError') {
    const field = err.errors[0]?.path || 'unknown';
    return res.status(409).json({
      success: false,
      error: `${field} 已存在`,
      message: '这个信息已被使用，换一个再试',
      code: 409,
      timestamp: new Date().toISOString()
    });
  }

  // Sequelize 验证错误
  if (err.name === 'SequelizeValidationError') {
    return res.status(400).json({
      success: false,
      error: err.errors[0]?.message || '数据验证失败',
      message: err.errors[0]?.message || '有内容没填对，检查一下再提交',
      code: 400,
      timestamp: new Date().toISOString()
    });
  }

  // Sequelize 数据库连接错误
  if (err.name === 'SequelizeConnectionError') {
    return res.status(503).json({
      success: false,
      error: '数据库连接失败',
      message: '服务暂时连不上数据，请稍后再试',
      code: 503,
      timestamp: new Date().toISOString()
    });
  }

  // JWT 错误
  if (err.name === 'JsonWebTokenError') {
    return res.status(401).json({
      success: false,
      error: 'Token无效',
      message: '登录状态失效，请重新登录',
      code: 401,
      timestamp: new Date().toISOString()
    });
  }

  if (err.name === 'TokenExpiredError') {
    return res.status(401).json({
      success: false,
      error: 'Token已过期',
      message: '登录已过期，请重新登录',
      code: 401,
      timestamp: new Date().toISOString()
    });
  }

  // 文件上传错误
  if (err.name === 'MulterError') {
    let message = '文件上传错误';
    if (err.code === 'LIMIT_FILE_SIZE') {
      message = '文件大小超过限制';
    } else if (err.code === 'LIMIT_FILE_COUNT') {
      message = '文件数量超过限制';
    } else if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      message = '不支持的文件类型';
    }
    
    return res.status(400).json({
      success: false,
      error: message,
      message,
      code: 400,
      timestamp: new Date().toISOString()
    });
  }

  // 语法错误
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      error: 'JSON格式错误',
      message: '提交的数据格式不对，请刷新后重试',
      code: 400,
      timestamp: new Date().toISOString()
    });
  }

  // 默认错误处理
  const status = err.status || err.statusCode || 500;
  const message = process.env.NODE_ENV === 'production' 
    ? (status === 500 ? '服务器内部错误' : err.message)
    : err.message;
  const detailMessage = message;
  const aiDebug = err.upstreamMessage || err.provider || err.requestDebug
    ? {
        upstreamMessage: err.upstreamMessage || null,
        statusCode: status,
        provider: err.provider || null,
        request: err.requestDebug || null
      }
    : null;

  res.status(status).json({
    success: false,
    error: detailMessage,
    message: status >= 500 ? '服务器开小差了，请稍后再试；如果一直这样，把这句话截图反馈给我们' : detailMessage,
    code: err.code || status,
    timestamp: new Date().toISOString(),
    ...(aiDebug ? { data: aiDebug } : {}),
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
};

module.exports = errorHandler;

