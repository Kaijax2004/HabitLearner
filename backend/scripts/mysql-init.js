require('dotenv').config();
const mysql = require('mysql2/promise');

async function initDatabase() {
  try {
    console.log('尝试连接到MySQL服务器...');
    
    // 先不指定数据库名连接
    const connection = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: process.env.DB_PORT || 3306,
      user: process.env.DB_USERNAME || 'root',
      password: process.env.DB_PASSWORD || ''
    });
    
    console.log('✅ 成功连接到MySQL服务器');
    
    // 创建数据库
    const dbName = process.env.DB_DATABASE || 'habitlearner_cn';
    console.log(`正在创建数据库: ${dbName}`);
    
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS ${dbName} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    
    console.log(`✅ 数据库 ${dbName} 创建成功`);
    
    // 关闭连接
    await connection.end();
    
    console.log('\n✅ 数据库初始化完成! 现在可以运行应用程序了。');
    process.exit(0);
  } catch (error) {
    console.error('❌ 数据库初始化失败:', error.message);
    console.error('\n请确保:');
    console.error('1. MySQL服务已启动');
    console.error('2. root用户密码正确');
    console.error('3. MySQL允许远程连接(如果需要)');
    process.exit(1);
  }
}

initDatabase();