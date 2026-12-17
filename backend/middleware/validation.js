const { body, validationResult } = require('express-validator');

const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);

  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      error: '参数校验失败',
      details: errors.array(),
      code: 400
    });
  }

  return next();
};

const validateRegister = [
  body('name')
    .trim()
    .isLength({ min: 6, max: 20 })
    .withMessage('用户名长度必须在 6-20 个字符之间')
    .matches(/^[a-zA-Z0-9]+$/)
    .withMessage('用户名只能包含字母和数字'),

  body('email')
    .isEmail()
    .withMessage('请输入有效的邮箱地址')
    .normalizeEmail(),

  body('password')
    .isLength({ min: 6, max: 128 })
    .withMessage('密码长度必须在 6-128 个字符之间'),

  body('verificationCode')
    .trim()
    .isLength({ min: 6, max: 6 })
    .withMessage('请输入 6 位邮箱验证码'),

  handleValidationErrors
];

const validateLogin = [
  body('loginId')
    .custom((value, { req }) => {
      const loginId = String(value || req.body.email || '').trim();
      if (!loginId) {
        throw new Error('请输入邮箱或用户名');
      }

      if (loginId.includes('@')) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginId);
      }

      return /^[a-zA-Z0-9]{6,20}$/.test(loginId);
    })
    .withMessage('请输入有效的邮箱或 6-20 位字母数字用户名'),

  body('password')
    .notEmpty()
    .withMessage('密码不能为空'),

  handleValidationErrors
];

const validateLoginWithCode = [
  body('email')
    .isEmail()
    .withMessage('请输入有效的邮箱地址')
    .normalizeEmail(),

  body('code')
    .trim()
    .isLength({ min: 6, max: 6 })
    .withMessage('请输入 6 位邮箱验证码'),

  handleValidationErrors
];

const validateResetPassword = [
  body('email')
    .isEmail()
    .withMessage('请输入有效的邮箱地址')
    .normalizeEmail(),

  body('code')
    .trim()
    .isLength({ min: 6, max: 6 })
    .withMessage('请输入 6 位邮箱验证码'),

  body('newPassword')
    .isLength({ min: 6, max: 128 })
    .withMessage('新密码长度必须在 6-128 个字符之间'),

  body('confirmPassword')
    .notEmpty()
    .withMessage('请再次输入新密码'),

  handleValidationErrors
];

const validateCreateHabit = [
  body('name')
    .trim()
    .isLength({ min: 1, max: 100 })
    .withMessage('习惯名称长度必须在 1-100 个字符之间'),

  body('frequency')
    .isIn(['daily', 'weekly', 'monthly'])
    .withMessage('频率必须是 daily、weekly 或 monthly'),

  body('target')
    .isInt({ min: 1, max: 1000 })
    .withMessage('目标必须是 1-1000 之间的整数'),

  body('description')
    .optional()
    .isLength({ max: 500 })
    .withMessage('描述长度不能超过 500 个字符'),

  body('category')
    .optional()
    .isLength({ max: 50 })
    .withMessage('分类长度不能超过 50 个字符'),

  handleValidationErrors
];

const validateCreatePlan = [
  body('title')
    .trim()
    .isLength({ min: 1, max: 200 })
    .withMessage('计划标题长度必须在 1-200 个字符之间'),

  body('status')
    .optional()
    .isIn(['not_started', 'in_progress', 'completed', 'done', 'archived'])
    .withMessage('状态必须是 not_started、in_progress、completed、done 或 archived'),

  body('priority')
    .optional()
    .isIn(['low', 'medium', 'high'])
    .withMessage('优先级必须是 low、medium 或 high'),

  body('type')
    .optional()
    .isIn(['project', 'task', 'goal', 'custom'])
    .withMessage('类型必须是 project、task、goal 或 custom'),

  body('custom_type_name')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 50 })
    .withMessage('自定义类型名称不能超过 50 个字符'),

  body('due_date')
    .optional({ nullable: true, checkFalsy: true })
    .isISO8601()
    .withMessage('截止日期格式不正确'),

  handleValidationErrors
];

const validateUpdatePlan = [
  body('title')
    .optional()
    .trim()
    .isLength({ min: 1, max: 200 })
    .withMessage('计划标题长度必须在 1-200 个字符之间'),

  body('status')
    .optional()
    .isIn(['not_started', 'in_progress', 'completed', 'done', 'archived'])
    .withMessage('状态必须是 not_started、in_progress、completed、done 或 archived'),

  body('priority')
    .optional()
    .isIn(['low', 'medium', 'high'])
    .withMessage('优先级必须是 low、medium 或 high'),

  body('type')
    .optional()
    .isIn(['project', 'task', 'goal', 'custom'])
    .withMessage('类型必须是 project、task、goal 或 custom'),

  body('custom_type_name')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 50 })
    .withMessage('自定义类型名称不能超过 50 个字符'),

  body('due_date')
    .optional({ nullable: true, checkFalsy: true })
    .isISO8601()
    .withMessage('截止日期格式不正确'),

  handleValidationErrors
];

const validateChangePassword = [
  body('newPassword')
    .isLength({ min: 6, max: 128 })
    .withMessage('新密码长度必须在 6-128 个字符之间'),

  body('confirmPassword')
    .notEmpty()
    .withMessage('请再次输入新密码'),

  handleValidationErrors
];

const validateAdminBroadcastEmail = [
  body('category')
    .optional()
    .isIn(['product_update', 'activity', 'custom'])
    .withMessage('邮件分类不合法'),

  body('subject')
    .trim()
    .isLength({ min: 2, max: 120 })
    .withMessage('邮件标题长度必须在 2-120 个字符之间'),

  body('summary')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 200 })
    .withMessage('摘要长度不能超过 200 个字符'),

  body('content')
    .trim()
    .isLength({ min: 5, max: 10000 })
    .withMessage('邮件正文长度必须在 5-10000 个字符之间'),

  body('replyTo')
    .optional({ nullable: true, checkFalsy: true })
    .isEmail()
    .withMessage('Reply-To 邮箱格式不正确'),

  body('attachments')
    .optional()
    .isArray({ max: 10 })
    .withMessage('附件数量不能超过 10 个'),

  body('attachments.*.path')
    .optional()
    .isString()
    .withMessage('附件路径格式不正确'),

  body('attachments.*.filename')
    .optional()
    .isString()
    .withMessage('附件文件名格式不正确'),

  body('inlineImages')
    .optional()
    .isArray({ max: 12 })
    .withMessage('正文图片数量不能超过 12 张'),

  body('inlineImages.*.path')
    .optional()
    .isString()
    .withMessage('正文图片路径格式不正确'),

  body('inlineImages.*.filename')
    .optional()
    .isString()
    .withMessage('正文图片文件名格式不正确'),

  body('inlineImages.*.contentId')
    .optional()
    .isString()
    .withMessage('正文图片标识格式不正确'),

  handleValidationErrors
];

module.exports = {
  validateRegister,
  validateLogin,
  validateLoginWithCode,
  validateResetPassword,
  validateCreateHabit,
  validateCreatePlan,
  validateUpdatePlan,
  validateChangePassword,
  validateAdminBroadcastEmail,
  handleValidationErrors
};
