const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const HabitComment = sequelize.define('HabitComment', {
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
  title: {
    type: DataTypes.STRING(255),
    allowNull: true
  },
  content: {
    type: DataTypes.TEXT,
    allowNull: true
  }
}, {
  tableName: 'habit_comments',
  indexes: [
    {
      unique: true,
      fields: ['habit_id', 'date']
    }
  ]
});

module.exports = HabitComment;

