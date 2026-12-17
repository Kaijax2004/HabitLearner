const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const WorkspaceMemory = sequelize.define('WorkspaceMemory', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  type: {
    type: DataTypes.ENUM('preference', 'pattern', 'risk', 'assistant_style', 'custom'),
    allowNull: false,
    defaultValue: 'custom'
  },
  title: {
    type: DataTypes.STRING(160),
    allowNull: false
  },
  content: {
    type: DataTypes.TEXT,
    allowNull: false
  },
  confidence: {
    type: DataTypes.FLOAT,
    allowNull: false,
    defaultValue: 0.6
  },
  source_type: {
    type: DataTypes.STRING(80),
    allowNull: true
  },
  evidence: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: []
  },
  status: {
    type: DataTypes.ENUM('active', 'corrected', 'archived'),
    allowNull: false,
    defaultValue: 'active'
  }
}, {
  tableName: 'workspace_memories',
  indexes: [
    { fields: ['user_id', 'status'] },
    { fields: ['user_id', 'type'] }
  ]
});

module.exports = WorkspaceMemory;
