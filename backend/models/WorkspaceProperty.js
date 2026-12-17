const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const WorkspaceProperty = sequelize.define('WorkspaceProperty', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  page_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  key: {
    type: DataTypes.STRING(100),
    allowNull: false
  },
  type: {
    type: DataTypes.STRING(32),
    allowNull: false,
    defaultValue: 'text'
  },
  value: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: null
  },
  position: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  }
}, {
  tableName: 'workspace_properties'
});

module.exports = WorkspaceProperty;
