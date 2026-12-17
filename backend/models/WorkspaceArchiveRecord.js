const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const WorkspaceArchiveRecord = sequelize.define('WorkspaceArchiveRecord', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  archive_scope: {
    type: DataTypes.STRING(80),
    allowNull: false
  },
  source_table: {
    type: DataTypes.STRING(80),
    allowNull: false
  },
  source_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  archive_reason: {
    type: DataTypes.STRING(120),
    allowNull: true
  },
  archived_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW
  },
  retention_days: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 180
  },
  payload: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {}
  }
}, {
  tableName: 'workspace_archive_records',
  indexes: [
    { fields: ['user_id', 'archive_scope', 'archived_at'] },
    { fields: ['source_table', 'source_id'], unique: true },
    { fields: ['archived_at'] }
  ]
});

module.exports = WorkspaceArchiveRecord;
