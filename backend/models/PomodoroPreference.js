const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const PomodoroPreference = sequelize.define('PomodoroPreference', {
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
  default_task_title: {
    type: DataTypes.STRING(255),
    allowNull: false,
    defaultValue: ''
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
  }
}, {
  tableName: 'pomodoro_preferences'
});

module.exports = PomodoroPreference;
