const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

// 登录日志：只记成功/失败事件与来源，不存凭证。保留期由清理任务控制（建议 180 天）。
const LoginLog = sequelize.define('LoginLog', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  user_id: { type: DataTypes.INTEGER, allowNull: true },
  provider: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'password' },
  success: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  ip: { type: DataTypes.STRING(80), allowNull: true },
  user_agent: { type: DataTypes.STRING(500), allowNull: true },
  location: { type: DataTypes.STRING(120), allowNull: true },
  reason: { type: DataTypes.STRING(120), allowNull: true }
}, {
  tableName: 'login_logs',
  updatedAt: false,
  indexes: [
    { fields: ['user_id', 'createdAt'] },
    { fields: ['createdAt'] }
  ]
});

module.exports = LoginLog;
