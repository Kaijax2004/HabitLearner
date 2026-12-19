const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');
const ReviewCard = sequelize.define('ReviewCard', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  user_id: { type: DataTypes.INTEGER, allowNull: false },
  capture_id: { type: DataTypes.INTEGER, allowNull: true },
  source_page_id: { type: DataTypes.INTEGER, allowNull: true },
  generation_source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'rule' },
  title: { type: DataTypes.STRING(255), allowNull: false },
  points: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  question: { type: DataTypes.TEXT, allowNull: false },
  answer: { type: DataTypes.TEXT, allowNull: false },
  interval_days: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  ease: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 2.5 },
  review_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  correct_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  next_review_date: { type: DataTypes.DATEONLY, allowNull: false }
}, { tableName: 'review_cards', indexes: [{ fields: ['user_id', 'next_review_date'] }] });
module.exports = ReviewCard;
