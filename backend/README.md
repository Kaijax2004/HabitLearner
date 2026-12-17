# HabitLearner 后端 API

一个基于 Node.js + Express + MySQL 的习惯学习管理系统后端 API。

## 功能特性

- 🔐 用户认证与授权 (JWT)
- 📝 习惯管理与打卡
- 📅 计划管理与时间块
- 📚 学习资源管理
- 📊 数据统计与分析
- 🎨 自定义图标上传
- 🔒 安全防护与限流
- 📋 完整的日志系统

## 技术栈

- **运行环境**: Node.js 16+
- **Web框架**: Express.js
- **数据库**: MySQL 8.0
- **ORM**: Sequelize
- **认证**: JWT
- **文件上传**: Multer
- **安全**: Helmet, CORS, Rate Limiting
- **进程管理**: PM2
- **反向代理**: Nginx

## 快速开始

### 开发环境

1. **克隆项目**
   ```bash
   git clone <repository-url>
   cd habitlearner-backend
   ```

2. **安装依赖**
   ```bash
   npm install
   ```

3. **配置环境变量**
   ```bash
   cp .env.example .env
   # 编辑 .env 文件，配置数据库连接等信息
   ```

4. **初始化数据库**
   ```bash
   npm run db:sync
   npm run seed
   ```

5. **启动开发服务器**
   ```bash
   npm run dev
   ```

### 生产环境部署

详细部署指南请参考：[宝塔部署指南.md](./宝塔部署指南.md)

## API 文档

### 认证模块
- `POST /api/auth/register` - 用户注册
- `POST /api/auth/login` - 用户登录
- `GET /api/auth/profile` - 获取用户信息
- `PUT /api/auth/profile` - 更新用户资料
- `PUT /api/auth/change-password` - 修改密码

### 习惯管理
- `GET /api/habits` - 获取习惯列表
- `POST /api/habits` - 创建习惯
- `PUT /api/habits/:id` - 更新习惯
- `DELETE /api/habits/:id` - 删除习惯
- `POST /api/habits/:id/checkin` - 习惯打卡

### 计划管理
- `GET /api/plans` - 获取计划列表
- `POST /api/plans` - 创建计划
- `PUT /api/plans/:id` - 更新计划
- `DELETE /api/plans/:id` - 删除计划

### 图标管理
- `GET /api/icons` - 获取图标列表
- `POST /api/icons/upload` - 上传图标
- `POST /api/icons` - 创建文字图标
- `DELETE /api/icons/:id` - 删除图标

### 文件上传
- `POST /api/uploads/image` - 上传图片
- `POST /api/uploads/video` - 上传视频
- `POST /api/uploads/audio` - 上传音频

## 项目结构

```
├── config/                 # 配置文件
│   ├── index.js           # 统一配置管理
│   ├── database.js        # 数据库配置
│   └── db.js             # 数据库连接
├── controllers/           # 控制器
├── middleware/           # 中间件
│   ├── auth.js          # 认证中间件
│   ├── validation.js    # 输入验证
│   ├── security.js      # 安全中间件
│   └── errorHandler.js  # 错误处理
├── models/              # 数据模型
├── routes/              # 路由定义
├── scripts/             # 脚本工具
│   ├── seed.js         # 种子数据
│   └── cleanupIcons.js # 图标清理
├── utils/               # 工具函数
│   ├── logger.js       # 日志工具
│   ├── response.js     # 响应格式化
│   ├── jwt.js          # JWT工具
│   └── upload.js       # 文件上传
├── uploads/             # 上传文件目录
├── logs/               # 日志文件
├── server.js           # 应用入口
├── ecosystem.config.js # PM2配置
└── package.json        # 项目配置
```

## 环境变量

| 变量名 | 说明 | 默认值 |
|--------|------|--------|
| `PORT` | 服务端口 | 8080 |
| `NODE_ENV` | 运行环境 | development |
| `DB_HOST` | 数据库主机 | localhost |
| `DB_PORT` | 数据库端口 | 3306 |
| `DB_USERNAME` | 数据库用户名 | - |
| `DB_PASSWORD` | 数据库密码 | - |
| `DB_DATABASE` | 数据库名称 | - |
| `JWT_SECRET` | JWT密钥 | - |
| `JWT_EXPIRES_IN` | JWT过期时间 | 7d |
| `ALLOWED_ORIGINS` | CORS允许的域名 | - |

## 安全特性

- **认证授权**: JWT Token 认证
- **输入验证**: 严格的参数验证
- **限流保护**: API 请求频率限制
- **安全头**: Helmet 安全头设置
- **CORS**: 跨域请求控制
- **文件上传**: 类型和大小限制
- **错误处理**: 统一错误响应格式

## 监控与日志

- **应用日志**: 分级日志记录 (ERROR, WARN, INFO, DEBUG)
- **HTTP日志**: 请求响应日志
- **PM2监控**: 进程状态监控
- **健康检查**: `/health` 端点

## 维护命令

```bash
# 数据库
npm run db:sync          # 同步数据库模型
npm run db:reset         # 重置数据库
npm run seed             # 初始化种子数据

# 清理
npm run cleanup:icons    # 清理孤立图标
npm run logs:clear       # 清理日志文件

# PM2管理
npm run pm2:start        # 启动PM2进程
npm run pm2:stop         # 停止PM2进程
npm run pm2:restart      # 重启PM2进程
npm run pm2:logs         # 查看PM2日志

# 测试
npm run test:icons       # 测试图标API
```

## 开发工具

- `test-icon-upload.html` - 图标上传测试页面
- `test-icon-api.js` - API自动化测试脚本
- `debug-upload.js` - 上传功能调试脚本

## 版本历史

### v1.0.0
- 基础功能实现
- 用户认证系统
- 习惯管理功能
- 计划管理功能
- 图标上传功能
- 安全防护机制

## 贡献指南

1. Fork 项目
2. 创建功能分支
3. 提交更改
4. 推送到分支
5. 创建 Pull Request

## 许可证

ISC License

## 技术支持

如遇到问题，请：
1. 查看日志文件
2. 参考部署指南
3. 检查环境配置
4. 提交 Issue

---

**开发团队**: HabitLearner Team  
**最后更新**: 2025-11-23