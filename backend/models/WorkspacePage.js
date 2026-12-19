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
  // 记录体系：plan 计划 / note 笔记 / memo 备忘（存量页默认 plan）
  page_type: {
    type: DataTypes.ENUM('plan', 'note', 'memo'),
    allowNull: false,
    defaultValue: 'plan'
  },
  pinned: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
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
