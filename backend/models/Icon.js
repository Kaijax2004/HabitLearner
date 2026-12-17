const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const Icon = sequelize.define('Icon', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: true // null表示系统默认图标
  },
  content: {
    type: DataTypes.STRING(500),
    allowNull: true // 文字图标内容
  },
  url: {
    type: DataTypes.STRING(500),
    allowNull: true // 图片图标URL
  },
  type: {
    type: DataTypes.ENUM('text', 'image'),
    allowNull: false
  },
  name: {
    type: DataTypes.STRING(255),
    allowNull: true
  },
  size: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  isDefault: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  }
}, {
  tableName: 'icons'
});

module.exports = Icon;

