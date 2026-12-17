const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const PlanBlock = sequelize.define('PlanBlock', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  plan_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  type: {
    type: DataTypes.ENUM(
      'text',
      'heading',
      'todo',
      'page',
      'toggle',
      'collapse',
      'divider',
      'link_page',
      'video',
      'image',
      'audio',
      'code',
      'file',
      'bookmark',
      'quote',
      'callout',
      'table',
      'list',
      'database',
      'toc',
      'button',
      'breadcrumb',
      'equation',
      'formula',
      'template_button',
      'synced_block',
      'embed',
      'columns'
    ),
    allowNull: false
  },
  content: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  },
  order: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1
  }
}, {
  tableName: 'plan_blocks'
});

module.exports = PlanBlock;

