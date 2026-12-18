/**
 * 统一响应格式化工具
 */

// 成功响应
const success = (res, data = null, message = 'success', code = 200) => {
  return res.status(code).json({
    success: true,
    data,
    message,
    code,
    timestamp: new Date().toISOString()
  });
};

// 错误响应
const error = (res, message = 'error', code = 500, details = null) => {
  return res.status(code).json({
    success: false,
    error: message,
    message,
    code,
    timestamp: new Date().toISOString(),
    ...(details && { details })
  });
};

// 分页响应
const paginated = (res, data, pagination, message = 'success') => {
  return res.json({
    success: true,
    data,
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total: pagination.total,
      totalPages: Math.ceil(pagination.total / pagination.limit),
      hasNext: pagination.page < Math.ceil(pagination.total / pagination.limit),
      hasPrev: pagination.page > 1
    },
    message,
    timestamp: new Date().toISOString()
  });
};

// 创建响应
const created = (res, data, message = 'created successfully') => {
  return success(res, data, message, 201);
};

// 无内容响应
const noContent = (res, message = 'no content') => {
  return res.status(204).json({
    success: true,
    message,
    timestamp: new Date().toISOString()
  });
};

// 未找到响应
const notFound = (res, message = 'resource not found') => {
  return error(res, message, 404);
};

// 未授权响应
const unauthorized = (res, message = 'unauthorized') => {
  return error(res, message, 401);
};

// 禁止访问响应
const forbidden = (res, message = 'forbidden') => {
  return error(res, message, 403);
};

// 参数错误响应
const badRequest = (res, message = 'bad request', details = null) => {
  return error(res, message, 400, details);
};

// 冲突响应
const conflict = (res, message = 'resource conflict') => {
  return error(res, message, 409);
};

// 服务器错误响应
const serverError = (res, message = 'internal server error') => {
  return error(res, message, 500);
};

module.exports = {
  success,
  error,
  paginated,
  created,
  noContent,
  notFound,
  unauthorized,
  forbidden,
  badRequest,
  conflict,
  serverError
};