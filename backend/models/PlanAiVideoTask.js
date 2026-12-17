const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const PlanAiVideoTask = sequelize.define('PlanAiVideoTask', {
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
    allowNull: false
  },
  video_id: {
    type: DataTypes.STRING(191),
    allowNull: false
  },
  model: {
    type: DataTypes.STRING(100),
    allowNull: false
  },
  mode: {
    type: DataTypes.STRING(32),
    allowNull: false,
    defaultValue: 'text_to_video'
  },
  prompt: {
    type: DataTypes.TEXT,
    allowNull: false
  },
  negative_prompt: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  width: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  height: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  num_frames: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  frame_rate: {
    type: DataTypes.INTEGER,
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
  output_url: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  cover_url: {
    type: DataTypes.TEXT,
    allowNull: true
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
  tableName: 'plan_ai_video_tasks',
  indexes: [
    { fields: ['user_id', 'createdAt'] },
    { unique: true, fields: ['video_id'] },
    { unique: true, fields: ['task_id'] }
  ]
});

module.exports = PlanAiVideoTask;
