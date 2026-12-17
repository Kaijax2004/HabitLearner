const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const WorkspaceEvent = sequelize.define('WorkspaceEvent', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  version: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  client_mutation_id: {
    type: DataTypes.STRING(120),
    allowNull: false
  },
  event_type: {
    type: DataTypes.STRING(80),
    allowNull: false
  },
  entity_type: {
    type: DataTypes.STRING(80),
    allowNull: false
  },
  entity_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  action: {
    type: DataTypes.STRING(80),
    allowNull: false
  },
  risk_level: {
    type: DataTypes.ENUM('low', 'medium', 'high'),
    allowNull: false,
    defaultValue: 'low'
  },
  before_snapshot: {
    type: DataTypes.JSON,
    allowNull: true
  },
  after_snapshot: {
    type: DataTypes.JSON,
    allowNull: true
  },
  payload: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  },
  status: {
    type: DataTypes.ENUM('applied', 'rolled_back', 'failed'),
    allowNull: false,
    defaultValue: 'applied'
  },
  rollback_event_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  metadata: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  }
}, {
  tableName: 'workspace_events',
  indexes: [
    { fields: ['user_id', 'version'] },
    { fields: ['user_id', 'entity_type', 'entity_id'] },
    { fields: ['user_id', 'client_mutation_id'], unique: true }
  ]
});

module.exports = WorkspaceEvent;
