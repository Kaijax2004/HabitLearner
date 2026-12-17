const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const PrivacySettings = sequelize.define('PrivacySettings', {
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
  dataCollection: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  analytics: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  crashReports: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  publicProfile: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  }
}, {
  tableName: 'privacy_settings'
});

module.exports = PrivacySettings;
