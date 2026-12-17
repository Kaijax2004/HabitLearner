require('dotenv').config();
const { sequelize, Icon, User } = require('../models');
const fs = require('fs');
const path = require('path');
const Logger = require('../utils/logger');

const cleanupIcons = async () => {
  try {
    Logger.info('Starting icon cleanup...');

    // 连接数据库
    await sequelize.authenticate();
    Logger.info('Database connected');

    // 1. 查找所有没有关联用户的图标（除了系统默认图标）
    const orphanedIcons = await Icon.findAll({
      where: {
        user_id: { [sequelize.Sequelize.Op.not]: null },
        isDefault: false
      },
      include: [{
        model: User,
        as: 'user',
        required: false
      }]
    });

    const iconsToDelete = orphanedIcons.filter(icon => !icon.user);
    
    Logger.info(`Found ${iconsToDelete.length} orphaned icons to delete`);

    // 2. 删除孤立的图标记录和对应的文件
    for (const icon of iconsToDelete) {
      // 删除文件
      if (icon.type === 'image' && icon.url) {
        const filePath = path.join(process.cwd(), icon.url);
        if (fs.existsSync(filePath)) {
          try {
            fs.unlinkSync(filePath);
            Logger.info(`Deleted file: ${filePath}`);
          } catch (error) {
            Logger.warn(`Failed to delete file: ${filePath}`, { error: error.message });
          }
        }
      }

      // 删除数据库记录
      await icon.destroy();
      Logger.info(`Deleted icon record: ${icon.id}`);
    }

    // 3. 查找文件系统中存在但数据库中不存在的图标文件
    let orphanedFiles = [];
    const iconDir = path.join(process.cwd(), 'uploads', 'icons');
    if (fs.existsSync(iconDir)) {
      const files = fs.readdirSync(iconDir);
      const dbIconFiles = await Icon.findAll({
        where: {
          type: 'image',
          url: { [sequelize.Sequelize.Op.not]: null }
        }
      });

      const dbFileNames = dbIconFiles.map(icon => {
        const urlParts = icon.url.split('/');
        return urlParts[urlParts.length - 1];
      });

      orphanedFiles = files.filter(file => !dbFileNames.includes(file));
      
      Logger.info(`Found ${orphanedFiles.length} orphaned files to delete`);

      for (const file of orphanedFiles) {
        const filePath = path.join(iconDir, file);
        try {
          fs.unlinkSync(filePath);
          Logger.info(`Deleted orphaned file: ${filePath}`);
        } catch (error) {
          Logger.warn(`Failed to delete orphaned file: ${filePath}`, { error: error.message });
        }
      }
    }

    // 4. 统计清理结果
    const remainingIcons = await Icon.count();
    const remainingUserIcons = await Icon.count({ where: { isDefault: false } });
    
    Logger.info('Icon cleanup completed', {
      deletedRecords: iconsToDelete.length,
      deletedFiles: orphanedFiles.length,
      remainingIcons,
      remainingUserIcons
    });

    return {
      deletedRecords: iconsToDelete.length,
      deletedFiles: orphanedFiles.length,
      remainingIcons,
      remainingUserIcons
    };

  } catch (error) {
    Logger.error('Icon cleanup failed', { error: error.message, stack: error.stack });
    throw error;
  }
};

// 如果直接运行此脚本
if (require.main === module) {
  cleanupIcons()
    .then((result) => {
      console.log('Cleanup completed:', result);
      process.exit(0);
    })
    .catch((error) => {
      console.error('Cleanup failed:', error.message);
      process.exit(1);
    });
}

module.exports = { cleanupIcons };