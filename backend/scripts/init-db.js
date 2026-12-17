require('dotenv').config();
const { sequelize } = require('../models');

const initDatabase = async () => {
  try {
    console.log('开始初始化数据库...');

    // 测试连接
    await sequelize.authenticate();
    console.log('数据库连接成功');

    // 同步所有模型
    await sequelize.sync({ force: false, alter: true });
    console.log('数据库表结构同步完成');

    console.log('数据库初始化完成！');
    process.exit(0);
  } catch (error) {
    console.error('数据库初始化失败:', error);
    process.exit(1);
  }
};

initDatabase();

