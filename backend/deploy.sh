#!/bin/bash

# HabitLearner 后端部署脚本
# 适用于宝塔面板环境

echo "🚀 开始部署 HabitLearner 后端..."

# 检查Node.js版本
echo "📋 检查Node.js版本..."
node_version=$(node -v)
echo "当前Node.js版本: $node_version"

if [[ ! "$node_version" =~ ^v1[6-9]\.|^v[2-9][0-9]\. ]]; then
    echo "❌ 需要Node.js 16或更高版本"
    exit 1
fi

# 安装依赖
echo "📦 安装依赖包..."
npm install --production

# 创建必要的目录
echo "📁 创建必要的目录..."
mkdir -p uploads/icons
mkdir -p uploads/images
mkdir -p uploads/videos
mkdir -p uploads/audios
mkdir -p logs

# 设置目录权限
echo "🔐 设置目录权限..."
chmod 755 uploads
chmod 755 uploads/icons
chmod 755 uploads/images
chmod 755 uploads/videos
chmod 755 uploads/audios
chmod 755 logs

# 复制生产环境配置
if [ ! -f .env ]; then
    echo "📝 复制生产环境配置..."
    cp .env.production .env
    echo "⚠️  请编辑 .env 文件，配置数据库和其他生产环境参数"
fi

# 数据库同步
echo "🗄️  同步数据库模型..."
npm run db:sync

# 初始化种子数据
echo "🌱 初始化种子数据..."
npm run seed

# 清理图标数据
echo "🧹 清理孤立的图标数据..."
npm run cleanup:icons

echo "✅ 部署完成！"
echo ""
echo "📋 下一步操作："
echo "1. 编辑 .env 文件，配置数据库连接信息"
echo "2. 配置 CORS 允许的前端域名"
echo "3. 设置强密码的 JWT_SECRET"
echo "4. 在宝塔面板中配置 PM2 启动应用"
echo "5. 配置 Nginx 反向代理（如果需要）"
echo ""
echo "🚀 启动命令："
echo "npm start                    # 直接启动"
echo "pm2 start ecosystem.config.js  # 使用PM2启动"