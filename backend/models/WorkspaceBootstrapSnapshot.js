const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const WorkspaceBootstrapSnapshot = sequelize.define('WorkspaceBootstrapSnapshot', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  scope: {
    type: DataTypes.STRING(64),
    allowNull: false
  },
  scope_key: {
    type: DataTypes.STRING(191),
    allowNull: false
  },
  version: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1
  },
  payload: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  },
  expires_at: {
    type: DataTypes.DATE,
    allowNull: true
  }
}, {
  tableName: 'workspace_bootstrap_snapshots',
  indexes: [
    { fields: ['user_id', 'scope', 'scope_key'], unique: true },
    { fields: ['user_id', 'scope', 'updatedAt'] },
    { fields: ['expires_at'] }
  ]
});

module.exports = WorkspaceBootstrapSnapshot;
