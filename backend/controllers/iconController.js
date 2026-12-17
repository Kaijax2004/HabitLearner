const { Icon } = require('../models');
const { storedFileUrl, removeStoredFile } = require('../utils/upload');

// 获取图标列表
exports.getIcons = async (req, res, next) => {
  try {
    // 只获取用户自定义图标，不再提供默认图标
    const userIcons = await Icon.findAll({
      where: { user_id: req.userId },
      order: [['createdAt', 'DESC']]
    });

    res.json({
      success: true,
      data: userIcons,
      message: 'ok'
    });
  } catch (error) {
    next(error);
  }
};

// 上传自定义图标
exports.uploadIcon = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: '请选择要上传的文件',
        code: 400
      });
    }

    // 验证文件类型
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp']; // SVG 禁传（内嵌脚本 XSS）
    if (!allowedTypes.includes(req.file.mimetype)) {
      return res.status(400).json({
        success: false,
        error: '不支持的文件类型，仅支持 JPG、PNG、GIF、WebP 格式（SVG 已禁用）',
        code: 400
      });
    }

    // 验证文件大小 (5MB)
    if (req.file.size > 5 * 1024 * 1024) {
      return res.status(400).json({
        success: false,
        error: '文件大小不能超过5MB',
        code: 400
      });
    }

    const icon = await Icon.create({
      user_id: req.userId,
      url: storedFileUrl(req.file, 'icons'),
      type: 'image',
      name: req.file.originalname,
      size: req.file.size,
      isDefault: false
    });

    res.status(201).json({
      success: true,
      data: {
        id: icon.id,
        url: icon.url,
        type: icon.type,
        name: icon.name,
        size: icon.size,
        isDefault: icon.isDefault,
        createdAt: icon.createdAt
      },
      message: '图标上传成功'
    });
  } catch (error) {
    // 如果创建数据库记录失败，删除已上传的文件
    if (req.file) {
      await removeStoredFile(req.file, { category: 'icons' });
    }
    next(error);
  }
};

// 创建文字图标
exports.createTextIcon = async (req, res, next) => {
  try {
    const { content } = req.body;

    if (!content) {
      return res.status(400).json({
        success: false,
        error: '参数错误：content不能为空',
        code: 400
      });
    }

    const icon = await Icon.create({
      user_id: req.userId,
      content,
      type: 'text',
      isDefault: false
    });

    res.status(201).json({
      success: true,
      data: icon,
      message: '创建成功'
    });
  } catch (error) {
    next(error);
  }
};

// 删除图标
exports.deleteIcon = async (req, res, next) => {
  try {
    const { id } = req.params;

    const icon = await Icon.findOne({
      where: { id, user_id: req.userId }
    });

    if (!icon) {
      return res.status(404).json({
        success: false,
        error: '图标不存在',
        code: 404
      });
    }

    // 如果是图片图标，删除文件
    if (icon.type === 'image' && icon.url) {
      await removeStoredFile(icon.url, { category: 'icons' });
    }

    await icon.destroy();

    res.json({
      success: true,
      message: '删除成功'
    });
  } catch (error) {
    next(error);
  }
};

// 清空所有自定义图标
exports.clearIcons = async (req, res, next) => {
  try {
    const icons = await Icon.findAll({
      where: { user_id: req.userId, isDefault: false }
    });

    // 删除所有图片文件
    for (const icon of icons) {
      if (icon.type === 'image' && icon.url) {
        await removeStoredFile(icon.url, { category: 'icons' });
      }
    }

    const deletedCount = await Icon.destroy({
      where: { user_id: req.userId, isDefault: false }
    });

    res.json({
      success: true,
      data: { deletedCount },
      message: '清空成功'
    });
  } catch (error) {
    next(error);
  }
};

