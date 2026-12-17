const { Sequelize } = require('sequelize');
const dbConfig = require('./database');
const Logger = require('../utils/logger');

const env = process.env.NODE_ENV || 'development';
const config = dbConfig[env];
const slowQueryMs = Math.max(0, Number(process.env.SLOW_QUERY_MS || 200));

const compactSql = (sql) => String(sql || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
const logQuery = (sql, timing) => {
  if (process.env.NODE_ENV === 'development') {
    if (typeof timing === 'number') {
      Logger.debug('SQL', { timing, sql: compactSql(sql) });
    }
    return;
  }

  if (typeof timing === 'number' && timing >= slowQueryMs) {
    Logger.warn('Slow SQL', { timing, sql: compactSql(sql) });
  }
};

const sequelize = new Sequelize(config.database, config.username, config.password, {
  host: config.host,
  port: config.port,
  dialect: config.dialect || 'mysql',
  storage: process.env.DB_STORAGE || undefined,
  logging: logQuery,
  benchmark: true,
  pool: config.pool,
  define: {
    timestamps: true,
    underscored: false,
    freezeTableName: true
  }
});

// 测试数据库连接
sequelize.authenticate()
  .then(() => {
    console.log('数据库连接成功');
  })
  .catch(err => {
    console.error('数据库连接失败:', err);
  });

module.exports = sequelize;

