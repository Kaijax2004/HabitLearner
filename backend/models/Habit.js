const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const Habit = sequelize.define('Habit', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  name: {
    type: DataTypes.STRING(255),
    allowNull: false
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  icon: {
    type: DataTypes.STRING(500),
    allowNull: true
  },
  color: {
    type: DataTypes.STRING(50),
    allowNull: true
  },
  enableComments: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  reminderEnabled: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  reminderTime: {
    type: DataTypes.STRING(5),
    allowNull: true
  },
  reminderTimes: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  category: {
    type: DataTypes.STRING(100),
    allowNull: true
  },
  frequency: {
    type: DataTypes.ENUM('daily', 'weekly'),
    allowNull: false,
    defaultValue: 'daily'
  },
  target: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1
  },
  streak: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  // G-P1 模板导入来源标记（回流计算/成果卡署名链）
  source_template_id: { type: DataTypes.INTEGER, allowNull: true },
  source_author_id: { type: DataTypes.INTEGER, allowNull: true },
  lastCompleted: {
    type: DataTypes.DATE,
    allowNull: true
  }
}, {
  tableName: 'habits'
});

module.exports = Habit;

