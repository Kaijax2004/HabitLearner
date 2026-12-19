const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');
const bcrypt = require('bcryptjs');

const User = sequelize.define('User', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  username: {
    type: DataTypes.STRING(100),
    allowNull: true,
    unique: true
  },
  nickname: {
    type: DataTypes.STRING(120),
    allowNull: true
  },
  // 一句话签名（成长主页头部展示；昵称可重名，用户名唯一不可改）
  signature: {
    type: DataTypes.STRING(120),
    allowNull: true
  },
  email: {
    type: DataTypes.STRING(255),
    allowNull: true,
    unique: true,
    validate: {
      isEmail: true
    }
  },
  password: {
    type: DataTypes.STRING(255),
    allowNull: true
  },
  avatar: {
    type: DataTypes.STRING(500),
    allowNull: true
  },
  emailVerifiedAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'email_verified_at'
  },
  emailBoundAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'email_bound_at'
  },
  usernameLockedAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'username_locked_at'
  },
  status: {
    type: DataTypes.ENUM('active', 'pending_profile', 'deletion_pending', 'deleted'),
    allowNull: false,
    defaultValue: 'active'
  },
  deletionRequestedAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'deletion_requested_at'
  },
  deletionScheduledAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'deletion_scheduled_at'
  },
  deletedAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'deleted_at'
  },
  lastLoginAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'last_login_at'
  },
  lastLoginIp: {
    type: DataTypes.STRING(80),
    allowNull: true,
    field: 'last_login_ip'
  },
  lastLoginLocation: {
    type: DataTypes.STRING(120),
    allowNull: true,
    field: 'last_login_location'
  },
  lastLoginProvider: {
    type: DataTypes.STRING(40),
    allowNull: true,
    field: 'last_login_provider'
  },
  profileCompletedAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'profile_completed_at'
  },
  role: {
    type: DataTypes.ENUM('user', 'admin'),
    allowNull: false,
    defaultValue: 'user'
  },
  tokenVersion: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
    field: 'token_version'
  },
  phone: {
    type: DataTypes.STRING(32),
    allowNull: true,
    unique: true
  },
  phoneVerifiedAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'phone_verified_at'
  },
  privacyPolicyAcceptedAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'privacy_policy_accepted_at'
  }
}, {
  tableName: 'users',
  indexes: [
    { fields: ['status', 'deletion_scheduled_at'] },
    { fields: ['last_login_at'] }
  ],
  hooks: {
    beforeCreate: async (user) => {
      if (user.password) {
        user.password = await bcrypt.hash(user.password, 10);
      }
    },
    beforeUpdate: async (user) => {
      if (user.changed('password')) {
        user.password = await bcrypt.hash(user.password, 10);
      }
    }
  }
});

User.prototype.comparePassword = async function(password) {
  if (!this.password) {
    return false;
  }
  return await bcrypt.compare(password, this.password);
};

module.exports = User;
