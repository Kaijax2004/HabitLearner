const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const WorkspacePetSetting = sequelize.define('WorkspacePetSetting', {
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
  active_pet_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  size: {
    type: DataTypes.ENUM('large', 'medium', 'small'),
    allowNull: false,
    defaultValue: 'large'
  }
}, {
  tableName: 'workspace_pet_settings',
  indexes: [
    { fields: ['user_id'], unique: true },
    { fields: ['active_pet_id'] }
  ]
});

module.exports = WorkspacePetSetting;
