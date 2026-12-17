const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const VerifyCode = sequelize.define('VerifyCode', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  email: {
    type: DataTypes.STRING(255),
    allowNull: false
  },
  // 存 HMAC-SHA256 哈希，不存明文验证码（见 utils/verifyCode.js）
  code: {
    type: DataTypes.STRING(128),
    allowNull: false
  },
  attempts: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  locked_until: {
    type: DataTypes.DATE,
    allowNull: true
  },
  type: {
    type: DataTypes.ENUM('password_change', 'password_reset', 'email_verify', 'email_login', 'email_bind', 'email_unbind', 'account_delete', 'other'),
    allowNull: false
  },
  expiresAt: {
    type: DataTypes.DATE,
    allowNull: false
  },
  used: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  }
}, {
  tableName: 'verify_codes',
  indexes: [
    {
      fields: ['email', 'type', 'used']
    }
  ]
});

module.exports = VerifyCode;

