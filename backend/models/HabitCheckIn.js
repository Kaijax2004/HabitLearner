const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const HabitCheckIn = sequelize.define('HabitCheckIn', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  habit_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  date: {
    type: DataTypes.DATEONLY,
    allowNull: false
  },
  count: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1
  },
  time: {
    type: DataTypes.TIME,
    allowNull: true
  },
  comment_title: {
    type: DataTypes.STRING(255),
    allowNull: true
  },
  comment_content: {
    type: DataTypes.TEXT,
    allowNull: true
  }
}, {
  tableName: 'habit_checkins',
  indexes: [
    {
      unique: true,
      fields: ['habit_id', 'date']
    }
  ]
});

module.exports = HabitCheckIn;

