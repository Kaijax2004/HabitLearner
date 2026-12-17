const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const WorkspaceBlock = sequelize.define('WorkspaceBlock', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  page_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  legacy_block_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  parent_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  type: {
    type: DataTypes.STRING(50),
    allowNull: false,
    defaultValue: 'text'
  },
  content: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  },
  position: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  version: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1
  }
}, {
  tableName: 'workspace_blocks'
});

module.exports = WorkspaceBlock;
