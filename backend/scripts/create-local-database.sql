-- 创建本地MySQL数据库和用户
-- 使用方法: mysql -u root -p < scripts/create-local-database.sql

-- 创建数据库
CREATE DATABASE IF NOT EXISTS habitlearner_cn 
  CHARACTER SET utf8mb4 
  COLLATE utf8mb4_unicode_ci;

-- 使用数据库
USE habitlearner_cn;

-- 创建用户（如果不存在）
-- 注意：MySQL 8.0+ 需要先检查用户是否存在
-- 如果用户已存在，可以跳过此步骤或修改密码

-- 创建用户并授权（适用于MySQL 5.7+）
-- 运行前把 <CHANGE_ME_DB_PASSWORD> 换成你自己的强密码（与 backend/.env 的 DB_PASSWORD 一致），不要把真实密码提交回仓库。
CREATE USER IF NOT EXISTS 'habitlearner_cn'@'localhost' IDENTIFIED BY '<CHANGE_ME_DB_PASSWORD>';

-- 授予权限
GRANT ALL PRIVILEGES ON habitlearner_cn.* TO 'habitlearner_cn'@'localhost';

-- 刷新权限
FLUSH PRIVILEGES;

-- 显示数据库信息
SELECT 'Database created successfully!' AS message;
SHOW DATABASES LIKE 'habitlearner_cn';

