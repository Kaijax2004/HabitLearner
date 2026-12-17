const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const ReviewEntry = sequelize.define('ReviewEntry', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  review_date: {
    type: DataTypes.DATEONLY,
    allowNull: false
  },
  type: {
    type: DataTypes.ENUM('daily', 'weekly'),
    allowNull: false,
    defaultValue: 'daily'
  },
  completed: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  blocked: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  next_step: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  mood: {
    type: DataTypes.STRING(50),
    allowNull: true
  },
  summary_snapshot: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  }
}, {
  tableName: 'review_entries',
  indexes: [
    { fields: ['user_id', 'review_date'] },
    { fields: ['user_id', 'type'] }
  ]
});

module.exports = ReviewEntry;
