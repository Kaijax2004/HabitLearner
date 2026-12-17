const { forbidden } = require('../utils/response');
const { isAdminUser } = require('../utils/admin');

const adminMiddleware = (req, res, next) => {
  if (!req.user || !isAdminUser(req.user)) {
    return forbidden(res, '仅管理员可执行此操作');
  }

  req.isAdmin = true;
  return next();
};

module.exports = adminMiddleware;
