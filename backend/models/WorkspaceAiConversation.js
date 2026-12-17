const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const WorkspaceAiConversation = sequelize.define('WorkspaceAiConversation', {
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
    type: DataTypes.STRING(40),
    allowNull: false,
    defaultValue: 'plan'
  },
  plan_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  title: {
    type: DataTypes.STRING(160),
    allowNull: false,
    defaultValue: '新对话'
  },
  messages: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: []
  },
  context_snapshot: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  },
  provider_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  model: {
    type: DataTypes.STRING(120),
    allowNull: true
  },
  status: {
    type: DataTypes.ENUM('active', 'archived'),
    allowNull: false,
    defaultValue: 'active'
  },
  last_message_at: {
    type: DataTypes.DATE,
    allowNull: true
  },
  metadata: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  }
}, {
  tableName: 'workspace_ai_conversations',
  indexes: [
    { fields: ['user_id', 'scope', 'status'] },
    { fields: ['user_id', 'plan_id', 'updatedAt'] }
  ]
});

module.exports = WorkspaceAiConversation;
