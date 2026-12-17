const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const WorkspaceState = sequelize.define('WorkspaceState', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    unique: true
  },
  version: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1
  },
  last_event_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  summary: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  }
}, {
  tableName: 'workspace_states',
  indexes: [
    { fields: ['user_id'], unique: true }
  ]
});

module.exports = WorkspaceState;
