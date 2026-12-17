const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const WorkspacePage = sequelize.define('WorkspacePage', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  parent_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  title: {
    type: DataTypes.STRING(255),
    allowNull: false,
    defaultValue: '无标题'
  },
  icon: {
    type: DataTypes.STRING(32),
    allowNull: true
  },
  slug: {
    type: DataTypes.STRING(191),
    allowNull: true
  },
  position: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  status: {
    type: DataTypes.ENUM('active', 'archived'),
    allowNull: false,
    defaultValue: 'active'
  },
  source_plan_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  properties: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  }
}, {
  tableName: 'workspace_pages'
});

module.exports = WorkspacePage;
