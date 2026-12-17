const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const PlanAiImageTask = sequelize.define('PlanAiImageTask', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  plan_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  provider: {
    type: DataTypes.STRING(32),
    allowNull: false,
    defaultValue: 'provider'
  },
  task_id: {
    type: DataTypes.STRING(191),
    allowNull: false,
    unique: true
  },
  model: {
    type: DataTypes.STRING(100),
    allowNull: false
  },
  mode: {
    type: DataTypes.STRING(32),
    allowNull: false,
    defaultValue: 'text_to_image'
  },
  prompt: {
    type: DataTypes.TEXT,
    allowNull: false
  },
  negative_prompt: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  size: {
    type: DataTypes.STRING(32),
    allowNull: true
  },
  ratio: {
    type: DataTypes.STRING(20),
    allowNull: true
  },
  source_images: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: []
  },
  status: {
    type: DataTypes.STRING(32),
    allowNull: false,
    defaultValue: 'queued'
  },
  progress: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  items: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: []
  },
  error_message: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  timeline: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: []
  },
  metadata: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  },
  last_checked_at: {
    type: DataTypes.DATE,
    allowNull: true
  },
  completed_at: {
    type: DataTypes.DATE,
    allowNull: true
  },
  failed_at: {
    type: DataTypes.DATE,
    allowNull: true
  }
}, {
  tableName: 'plan_ai_image_tasks',
  indexes: [
    { fields: ['user_id', 'createdAt'] },
    { fields: ['plan_id', 'updatedAt'] }
  ]
});

module.exports = PlanAiImageTask;
