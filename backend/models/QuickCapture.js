const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const QuickCapture = sequelize.define('QuickCapture', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  type: {
    type: DataTypes.ENUM('idea', 'task', 'learning', 'plan', 'habit'),
    allowNull: false,
    defaultValue: 'idea'
  },
  content: {
    type: DataTypes.TEXT,
    allowNull: false
  },
  status: {
    type: DataTypes.ENUM('pending', 'linked', 'archived'),
    allowNull: false,
    defaultValue: 'pending'
  },
  linked_type: {
    type: DataTypes.STRING(50),
    allowNull: true
  },
  linked_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  metadata: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  }
}, {
  tableName: 'quick_captures',
  indexes: [
    { fields: ['user_id', 'status'] },
    { fields: ['user_id', 'type'] },
    { fields: ['user_id', 'createdAt'] }
  ]
});

module.exports = QuickCapture;
