const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const WorkspaceAiProvider = sequelize.define('WorkspaceAiProvider', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  name: {
    type: DataTypes.STRING(100),
    allowNull: false
  },
  provider: {
    type: DataTypes.ENUM('agnes', 'openai_compatible', 'custom'),
    allowNull: false,
    defaultValue: 'custom'
  },
  protocol: {
    type: DataTypes.ENUM('openai_responses', 'openai_chat', 'agnes_chat'),
    allowNull: false,
    defaultValue: 'openai_chat'
  },
  base_url: {
    type: DataTypes.STRING(255),
    allowNull: false
  },
  model: {
    type: DataTypes.STRING(120),
    allowNull: false
  },
  encrypted_api_key: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  config: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  },
  is_default: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  status: {
    type: DataTypes.ENUM('active', 'disabled'),
    allowNull: false,
    defaultValue: 'active'
  },
  last_tested_at: {
    type: DataTypes.DATE,
    allowNull: true
  },
  last_error: {
    type: DataTypes.TEXT,
    allowNull: true
  }
}, {
  tableName: 'workspace_ai_providers',
  indexes: [
    { fields: ['user_id', 'status'] },
    { fields: ['user_id', 'is_default'] },
    { fields: ['user_id', 'provider'] }
  ]
});

module.exports = WorkspaceAiProvider;
