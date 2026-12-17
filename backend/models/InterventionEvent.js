const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');
// AI 常驻·规则层干预事件队列：定时扫描生成，前端展示/确认/忽略，零模型成本
const InterventionEvent = sequelize.define('InterventionEvent', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  user_id: { type: DataTypes.INTEGER, allowNull: false },
  type: { type: DataTypes.STRING(40), allowNull: false }, // block_due|block_overdue|habit_break|habit_never|evening_review|review_cards_due|morning_plan|evening_summary
  title: { type: DataTypes.STRING(255), allowNull: false },
  suggestion: { type: DataTypes.TEXT, allowNull: true },
  action: { type: DataTypes.STRING(40), allowNull: true }, // start_focus|check_habit|open_review|review_cards|rescue|none
  payload: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
  source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'rule' }, // rule|byok|managed
  status: { type: DataTypes.ENUM('pending', 'acked', 'dismissed', 'done'), allowNull: false, defaultValue: 'pending' },
  dedupe_key: { type: DataTypes.STRING(160), allowNull: false },
  event_date: { type: DataTypes.DATEONLY, allowNull: false },
  expires_at: { type: DataTypes.DATE, allowNull: true }
}, { tableName: 'intervention_events', indexes: [{ fields: ['user_id', 'status', 'event_date'] }, { fields: ['user_id', 'dedupe_key'], unique: true }] });
module.exports = InterventionEvent;
