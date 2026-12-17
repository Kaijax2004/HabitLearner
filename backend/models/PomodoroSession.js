const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const PomodoroSession = sequelize.define('PomodoroSession', {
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
    type: DataTypes.STRING(255),
    allowNull: false,
    defaultValue: ''
  },
  // 关联的计划/日程块：专注完成（自然结束或手动完成）时后端结算同步其 status=completed
  schedule_block_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  status: {
    type: DataTypes.ENUM('running', 'paused', 'completed', 'cancelled'),
    allowNull: false,
    defaultValue: 'running'
  },
  current_phase: {
    type: DataTypes.ENUM('focus', 'short_break', 'long_break'),
    allowNull: false,
    defaultValue: 'focus'
  },
  focus_duration_minutes: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 20
  },
  short_break_duration_minutes: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 5
  },
  long_break_duration_minutes: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 5
  },
  pomodoros_per_cycle: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 4
  },
  total_cycles: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1
  },
  current_pomodoro: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1
  },
  current_cycle: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1
  },
  completed_pomodoros: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  completed_cycles: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  remaining_seconds: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1200
  },
  total_focus_seconds: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  total_break_seconds: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  auto_start_breaks: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  auto_start_focus: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  sound_enabled: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  started_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW
  },
  phase_started_at: {
    type: DataTypes.DATE,
    allowNull: true
  },
  phase_ends_at: {
    type: DataTypes.DATE,
    allowNull: true
  },
  paused_at: {
    type: DataTypes.DATE,
    allowNull: true
  },
  ended_at: {
    type: DataTypes.DATE,
    allowNull: true
  },
  last_action: {
    type: DataTypes.STRING(50),
    allowNull: false,
    defaultValue: 'created'
  },
  timeline: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: []
  }
}, {
  tableName: 'pomodoro_sessions',
  indexes: [
    { fields: ['user_id', 'createdAt'] },
    { fields: ['user_id', 'status'] }
  ]
});

module.exports = PomodoroSession;
