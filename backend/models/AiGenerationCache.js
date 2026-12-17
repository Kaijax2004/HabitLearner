const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');
// AI 常驻·成本控制：生成结果缓存（同类目标/同内容复用，避免重复烧 token）
const AiGenerationCache = sequelize.define('AiGenerationCache', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  user_id: { type: DataTypes.INTEGER, allowNull: false },
  purpose: { type: DataTypes.STRING(40), allowNull: false },
  cache_key: { type: DataTypes.STRING(80), allowNull: false },
  result: { type: DataTypes.JSON, allowNull: false },
  source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'byok' },
  hit_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  expires_at: { type: DataTypes.DATE, allowNull: true }
}, { tableName: 'ai_generation_cache', indexes: [{ fields: ['user_id', 'purpose', 'cache_key'], unique: true }] });
module.exports = AiGenerationCache;
