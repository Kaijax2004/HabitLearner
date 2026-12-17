const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const WorkspaceDecision = sequelize.define('WorkspaceDecision', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  title: {
    type: DataTypes.STRING(180),
    allowNull: false
  },
  decision: {
    type: DataTypes.TEXT,
    allowNull: false
  },
  reason: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  outcome: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  status: {
    type: DataTypes.ENUM('active', 'reviewing', 'resolved', 'archived'),
    allowNull: false,
    defaultValue: 'active'
  },
  decided_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW
  },
  review_at: {
    type: DataTypes.DATE,
    allowNull: true
  },
  evidence: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: []
  }
}, {
  tableName: 'workspace_decisions',
  indexes: [
    { fields: ['user_id', 'status'] },
    { fields: ['user_id', 'decided_at'] }
  ]
});

module.exports = WorkspaceDecision;
