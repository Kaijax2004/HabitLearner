const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const WorkspacePet = sequelize.define('WorkspacePet', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  name: {
    type: DataTypes.STRING(120),
    allowNull: false
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  folder_name: {
    type: DataTypes.STRING(160),
    allowNull: true
  },
  asset_dir: {
    type: DataTypes.STRING(500),
    allowNull: false
  },
  spritesheet_path: {
    type: DataTypes.STRING(500),
    allowNull: false
  },
  preview_path: {
    type: DataTypes.STRING(500),
    allowNull: true
  },
  source_sheet_path: {
    type: DataTypes.STRING(500),
    allowNull: true
  },
  pet_json_path: {
    type: DataTypes.STRING(500),
    allowNull: true
  },
  validation_path: {
    type: DataTypes.STRING(500),
    allowNull: true
  },
  state_map: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  },
  config: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  }
}, {
  tableName: 'workspace_pets',
  indexes: [
    { fields: ['user_id', 'createdAt'] },
    { fields: ['user_id', 'name'] }
  ]
});

module.exports = WorkspacePet;
