require('dotenv').config();
const mysql = require('mysql2/promise');
const dbConfig = require('../config/database');

const testConnection = async () => {
  const config = dbConfig.development;
  
  // 强制使用3306端口进行测试
  const port = 3306;
  
  console.log('正在测试数据库连接...');
  console.log('配置信息:');
  console.log(`  主机: ${config.host}`);
  console.log(`  端口: ${port} (${config.port} 从配置读取)`);
  console.log(`  用户名: ${config.username}`);
  console.log(`  数据库: ${config.database}`);
  console.log('');

  try {
    const connection = await mysql.createConnection({
      host: config.host,
      port: port,
      user: config.username,
      password: config.password,
      database: config.database,
      connectTimeout: 10000 // 10秒超时
    });

    console.log('✅ 数据库连接成功！');
    
    // 测试查询
    const [rows] = await connection.execute('SELECT 1 as test');
    console.log('✅ 数据库查询测试成功');
    
    await connection.end();
    console.log('✅ 连接已关闭');
    
    return true;
  } catch (error) {
    console.error('❌ 数据库连接失败:');
    console.error(`   错误类型: ${error.constructor.name}`);
    console.error(`   错误信息: ${error.message}`);
    
    if (error.code === 'ETIMEDOUT') {
      console.error('\n💡 可能的原因:');
      console.error('   1. 数据库服务器不可达');
      console.error('   2. 网络连接问题');
      console.error('   3. 防火墙阻止连接');
      console.error('   4. 数据库服务器地址或端口不正确');
    } else if (error.code === 'ECONNREFUSED') {
      console.error('\n💡 可能的原因:');
      console.error('   1. 数据库服务未启动');
      console.error('   2. 端口不正确');
    } else if (error.code === 'ER_ACCESS_DENIED_ERROR') {
      console.error('\n💡 可能的原因:');
      console.error('   1. 用户名或密码错误');
      console.error('   2. 用户没有访问权限');
    } else if (error.code === 'ER_BAD_DB_ERROR') {
      console.error('\n💡 可能的原因:');
      console.error('   1. 数据库不存在');
      console.error('   2. 需要先创建数据库');
    }
    
    return false;
  }
};

testConnection().then(success => {
  process.exit(success ? 0 : 1);
});

