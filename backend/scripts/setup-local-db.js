require('dotenv').config();
const mysql = require('mysql2/promise');

// 本地数据库配置
const rootConfig = {
  host: 'localhost',
  port: 3306,
  user: 'root',
  password: process.env.DB_ROOT_PASSWORD || '', // 可以从环境变量读取root密码
};

const dbConfig = {
  database: 'habitlearner_cn',
  user: 'habitlearner_cn',
  password: process.env.DB_ROOT_PASSWORD || process.env.DB_PASSWORD || '',
  charset: 'utf8mb4'
};

async function setupDatabase() {
  let connection;
  
  try {
    console.log('正在连接MySQL服务器...');
    connection = await mysql.createConnection(rootConfig);
    console.log('✅ MySQL连接成功');

    // 创建数据库
    console.log(`正在创建数据库: ${dbConfig.database}...`);
    await connection.query(`CREATE DATABASE IF NOT EXISTS \`${dbConfig.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    console.log('✅ 数据库创建成功');

    // 创建用户
    console.log(`正在创建用户: ${dbConfig.user}...`);
    try {
      await connection.query(`CREATE USER IF NOT EXISTS '${dbConfig.user}'@'localhost' IDENTIFIED BY '${dbConfig.password}'`);
      console.log('✅ 用户创建成功');
    } catch (error) {
      if (error.code === 'ER_CANNOT_USER') {
        console.log('⚠️  用户已存在，跳过创建');
      } else {
        throw error;
      }
    }

    // 授予权限
    console.log('正在授予权限...');
    await connection.query(`GRANT ALL PRIVILEGES ON \`${dbConfig.database}\`.* TO '${dbConfig.user}'@'localhost'`);
    await connection.query('FLUSH PRIVILEGES');
    console.log('✅ 权限授予成功');

    console.log('\n✅ 数据库设置完成！');
    console.log('\n配置信息:');
    console.log(`  数据库: ${dbConfig.database}`);
    console.log(`  用户: ${dbConfig.user}`);
    console.log(`  密码: ${dbConfig.password}`);
    console.log(`  主机: localhost`);
    console.log(`  端口: 3306`);
    console.log('\n下一步: 运行 node scripts/init-db.js 初始化数据表');

  } catch (error) {
    console.error('\n❌ 数据库设置失败:');
    console.error(`   错误: ${error.message}`);
    
    if (error.code === 'ECONNREFUSED') {
      console.error('\n💡 可能的原因:');
      console.error('   1. MySQL服务未启动');
      console.error('   2. 端口3306未开放');
      console.error('   3. root密码不正确');
      console.error('\n解决方案:');
      console.error('   1. 启动MySQL服务');
      console.error('   2. 检查root密码，可以通过环境变量设置:');
      console.error('      DB_ROOT_PASSWORD=your_root_password node scripts/setup-local-db.js');
    } else if (error.code === 'ER_ACCESS_DENIED_ERROR') {
      console.error('\n💡 root密码错误，请设置正确的密码:');
      console.error('   DB_ROOT_PASSWORD=your_password node scripts/setup-local-db.js');
    }
    
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
    }
  }
}

setupDatabase();

