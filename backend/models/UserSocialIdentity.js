const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const UserSocialIdentity = sequelize.define('UserSocialIdentity', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  provider: {
    type: DataTypes.ENUM('qq', 'wx', 'google', 'github'),
    allowNull: false
  },
  social_uid: {
    type: DataTypes.STRING(191),
    allowNull: false
  },
  access_token: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  nickname: {
    type: DataTypes.STRING(120),
    allowNull: true
  },
  avatar: {
    type: DataTypes.STRING(500),
    allowNull: true
  },
  gender: {
    type: DataTypes.STRING(20),
    allowNull: true
  },
  location: {
    type: DataTypes.STRING(120),
    allowNull: true
  },
  ip: {
    type: DataTypes.STRING(80),
    allowNull: true
  },
  raw_profile: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  },
  last_login_at: {
    type: DataTypes.DATE,
    allowNull: true
  }
}, {
  tableName: 'user_social_identities',
  indexes: [
    { unique: true, fields: ['provider', 'social_uid'] },
    { unique: true, fields: ['user_id', 'provider'] }
  ]
});

module.exports = UserSocialIdentity;
