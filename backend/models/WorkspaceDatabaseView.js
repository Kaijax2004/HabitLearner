const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const WorkspaceDatabaseView = sequelize.define('WorkspaceDatabaseView', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  page_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  block_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  view_type: {
    type: DataTypes.ENUM('table', 'list', 'board'),
    allowNull: false,
    defaultValue: 'table'
  },
  config: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  }
}, {
  tableName: 'workspace_database_views'
});

module.exports = WorkspaceDatabaseView;
