require('dotenv').config();
const { sequelize, User, Category, Icon } = require('../models');
const Logger = require('../utils/logger');

// 默认分类数据
const defaultCategories = [
  { name: '健康', color: '#4CAF50', icon: 'health' },
  { name: '学习', color: '#2196F3', icon: 'study' },
  { name: '工作', color: '#FF9800', icon: 'work' },
  { name: '运动', color: '#F44336', icon: 'sport' },
  { name: '生活', color: '#9C27B0', icon: 'life' }
];

// 默认图标数据
const defaultIcons = [
  { name: 'health', category: 'health', url: '/icons/health.svg' },
  { name: 'study', category: 'education', url: '/icons/study.svg' },
  { name: 'work', category: 'work', url: '/icons/work.svg' },
  { name: 'sport', category: 'sport', url: '/icons/sport.svg' },
  { name: 'life', category: 'life', url: '/icons/life.svg' }
];

const seedDatabase = async () => {
  try {
    Logger.info('Starting database seeding...');

    // 确保数据库连接
    await sequelize.authenticate();
    Logger.info('Database connection established');

    // 同步数据库模型
    await sequelize.sync({ force: false });
    Logger.info('Database models synchronized');

    // 创建默认图标
    for (const iconData of defaultIcons) {
      const [icon, created] = await Icon.findOrCreate({
        where: { name: iconData.name },
        defaults: iconData
      });
      
      if (created) {
        Logger.info(`Created icon: ${icon.name}`);
      }
    }

    Logger.info('Database seeding completed successfully');
  } catch (error) {
    Logger.error('Database seeding failed', { error: error.message, stack: error.stack });
    throw error;
  }
};

// 如果直接运行此脚本
if (require.main === module) {
  seedDatabase()
    .then(() => {
      Logger.info('Seeding process completed');
      process.exit(0);
    })
    .catch((error) => {
      Logger.error('Seeding process failed', { error: error.message });
      process.exit(1);
    });
}

module.exports = { seedDatabase };
