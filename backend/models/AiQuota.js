const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');
// AI 常驻·托管额度层（预留，不接支付）：每月生成次数封顶，超额降级规则层
const AiQuota = sequelize.define('AiQuota', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  user_id: { type: DataTypes.INTEGER, allowNull: false, unique: true },
  managed_enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  monthly_cap: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 100 },
  period_key: { type: DataTypes.STRING(7), allowNull: false, defaultValue: '' }, // YYYY-MM
  used_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  daily_cap: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 20 },
  daily_key: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '' },
  daily_used: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  small_model_first: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  batch_only: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // 生成攒批：仅晨间/晚间窗口
  cache_enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'ai_quotas' });
module.exports = AiQuota;
