const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const Plan = sequelize.define('Plan', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  title: {
    type: DataTypes.STRING(255),
    allowNull: false
  },
  status: {
    type: DataTypes.ENUM('not_started', 'in_progress', 'completed', 'done', 'archived'),
    allowNull: false,
    defaultValue: 'not_started'
  },
  priority: {
    type: DataTypes.ENUM('low', 'medium', 'high'),
    allowNull: false,
    defaultValue: 'medium'
  },
  type: {
    type: DataTypes.ENUM('project', 'task', 'goal', 'custom'),
    allowNull: false,
    defaultValue: 'project'
  },
  due_date: {
    type: DataTypes.DATEONLY,
    allowNull: true
  },
  custom_type_name: {
    type: DataTypes.STRING(50),
    allowNull: true
  },
  archived_at: {
    type: DataTypes.DATE,
    allowNull: true
  },
  archive_category: {
    type: DataTypes.STRING(100),
    allowNull: true
  }
}, {
  tableName: 'plans'
});

module.exports = Plan;

