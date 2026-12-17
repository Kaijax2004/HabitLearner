const jwt = require('jsonwebtoken');
const { User } = require('../models');
const { isAdminUser } = require('../utils/admin');

const { getJwtSecret } = require('../utils/secrets');

const attachUserFromToken = async (req, { required }) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    if (required) {
      return {
        ok: false,
        status: 401,
        payload: {
          success: false,
          error: '未授权，请先登录',
          code: 401
        }
      };
    }

    return { ok: true };
  }

  const token = authHeader.substring(7);

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    const user = await User.findByPk(decoded.userId);

    if (!user) {
      if (required) {
        return {
          ok: false,
          status: 401,
          payload: {
            success: false,
            error: '用户不存在',
            code: 401
          }
        };
      }

      return { ok: true };
    }

    if (user.status === 'deleted' || user.deletedAt) {
      if (required) {
        return {
          ok: false,
          status: 401,
          payload: {
            success: false,
            error: '该账户已注销',
            code: 401
          }
        };
      }

      return { ok: true };
    }

    if ((Number(decoded.tv) || 0) !== (Number(user.tokenVersion) || 0)) {
      if (required) {
        return { ok: false, status: 401, payload: { success: false, error: '登录状态已失效，请重新登录', code: 401 } };
      }
      return { ok: true };
    }

    req.user = user;
    req.userId = user.id;
    req.isAdmin = isAdminUser(user);
    return { ok: true };
  } catch (error) {
    if (!required) {
      return { ok: true };
    }

    if (error.name === 'TokenExpiredError') {
      return {
        ok: false,
        status: 401,
        payload: {
          success: false,
          error: '登录状态已过期，请重新登录',
          code: 401
        }
      };
    }

    return {
      ok: false,
      status: 401,
      payload: {
        success: false,
        error: '登录凭证无效',
        code: 401
      }
    };
  }
};

const authMiddleware = async (req, res, next) => {
  try {
    const result = await attachUserFromToken(req, { required: true });
    if (!result.ok) {
      return res.status(result.status).json(result.payload);
    }

    return next();
  } catch (_error) {
    return res.status(500).json({
      success: false,
      error: '服务器内部错误',
      code: 500
    });
  }
};

authMiddleware.optional = async (req, _res, next) => {
  try {
    await attachUserFromToken(req, { required: false });
    return next();
  } catch (_error) {
    return next();
  }
};

module.exports = authMiddleware;
