const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const ScheduleBlock = sequelize.define('ScheduleBlock', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  source_type: {
    type: DataTypes.ENUM('plan_block', 'quick_capture', 'manual'),
    allowNull: false,
    defaultValue: 'manual'
  },
  plan_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  plan_block_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  title: {
    type: DataTypes.STRING(255),
    allowNull: false
  },
  scheduled_date: {
    type: DataTypes.DATEONLY,
    allowNull: false
  },
  start_time: {
    type: DataTypes.STRING(5),
    allowNull: true
  },
  duration_minutes: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 60
  },
  source_template_id: { type: DataTypes.INTEGER, allowNull: true },
  source_author_id: { type: DataTypes.INTEGER, allowNull: true },
  status: {
    type: DataTypes.ENUM('scheduled', 'in_progress', 'completed', 'skipped'),
    allowNull: false,
    defaultValue: 'scheduled'
  }
}, {
  tableName: 'schedule_blocks',
  indexes: [
    { fields: ['user_id', 'scheduled_date'] },
    { fields: ['user_id', 'status'] },
    { fields: ['plan_id'] },
    { fields: ['plan_block_id'] }
  ]
});

module.exports = ScheduleBlock;
