const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const NotificationSettings = sequelize.define('NotificationSettings', {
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
  emailNotifications: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  pushNotifications: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  reminderTime: {
    type: DataTypes.STRING(10),
    allowNull: true,
    defaultValue: '09:00'
  },
  reminderDays: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: [1, 2, 3, 4, 5, 6, 7]
  },
  habitsReminder: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  plansReminder: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  learningReminders: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  weeklyReports: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  quietHours: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  quietStartTime: {
    type: DataTypes.STRING(5),
    allowNull: true,
    defaultValue: '22:00'
  },
  quietEndTime: {
    type: DataTypes.STRING(5),
    allowNull: true,
    defaultValue: '08:00'
  },
  soundEnabled: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  soundVolume: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 36
  },
  soundTheme: {
    type: DataTypes.STRING(40),
    allowNull: false,
    defaultValue: 'atelier'
  },
  soundEvents: {
    type: DataTypes.JSON,
    allowNull: true
  },
  eveningReviewEnabled: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  eveningReviewTime: {
    type: DataTypes.STRING(5),
    allowNull: false,
    defaultValue: '21:30'
  }
}, {
  tableName: 'notification_settings'
});

module.exports = NotificationSettings;

