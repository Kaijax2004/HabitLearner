# 创建项目数据库和用户脚本
# 在PowerShell中运行

Write-Host "===== 创建项目数据库和用户脚本 ====="

# 从.env文件读取配置
$envFile = "h:\运行后端\.env"

if (-not (Test-Path $envFile)) {
    Write-Host "❌ 找不到.env文件，请确保项目配置正确。"
    exit 1
}

# 读取数据库配置
Write-Host "正在读取数据库配置..."
$dbConfig = @{}
Get-Content $envFile | ForEach-Object {
    if ($_ -match '^DB_(\w+)=(.*)$') {
        $key = $matches[1]
        $value = $matches[2]
        $dbConfig[$key] = $value
    }
}

# 定义数据库配置
$dbName = $dbConfig['DATABASE']
$dbUser = $dbConfig['USERNAME']
$dbPass = $dbConfig['PASSWORD']
$dbHost = $dbConfig['HOST']
$dbPort = $dbConfig['PORT']

# 如果配置不完整，使用默认值
if (-not $dbName) { $dbName = "habitlearner_cn" }
if (-not $dbUser) { $dbUser = "habitlearner_cn" }
if (-not $dbPass) { $dbPass = "habitlearner_cn." }
if (-not $dbHost) { $dbHost = "localhost" }
if (-not $dbPort) { $dbPort = "3306" }

Write-Host "✅ 数据库配置信息："
Write-Host "   数据库名: $dbName"
Write-Host "   用户名: $dbUser"
Write-Host "   主机: $dbHost"
Write-Host "   端口: $dbPort"

# 使用提供的root密码
$rootPassPlain = "xie112624"
Write-Host "✅ 已使用提供的root密码"

# 创建SQL脚本
$createDbSql = "$env:TEMP\create-habit-db.sql"
$createDbSqlContent = @"
-- 创建数据库
CREATE DATABASE IF NOT EXISTS $dbName CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 创建用户并授权
CREATE USER IF NOT EXISTS '$dbUser'@'localhost' IDENTIFIED BY '$dbPass';
CREATE USER IF NOT EXISTS '$dbUser'@'%' IDENTIFIED BY '$dbPass';

-- 授权
GRANT ALL PRIVILEGES ON $dbName.* TO '$dbUser'@'localhost';
GRANT ALL PRIVILEGES ON $dbName.* TO '$dbUser'@'%';

-- 刷新权限
FLUSH PRIVILEGES;

-- 显示创建的数据库
SHOW DATABASES LIKE '$dbName';

-- 显示用户权限
SHOW GRANTS FOR '$dbUser'@'localhost';
"@

# 写入SQL文件
$createDbSqlContent | Out-File -FilePath $createDbSql -Encoding utf8

Write-Host "`n正在执行SQL脚本创建数据库和用户..."

# 执行SQL脚本
try {
    # 使用mysql命令执行SQL脚本
    $result = Start-Process -FilePath "mysql" -ArgumentList "-u root -p$rootPassPlain -e \"SOURCE $createDbSql\"" -Wait -NoNewWindow -PassThru
    
    if ($result.ExitCode -eq 0) {
        Write-Host "✅ 数据库和用户创建成功！"
        Write-Host "数据库名: $dbName"
        Write-Host "用户名: $dbUser"
        Write-Host "密码: $dbPass"
    } else {
        Write-Host "❌ 执行SQL脚本失败，退出代码: $($result.ExitCode)"
        Write-Host "请手动执行以下SQL命令："
        Write-Host "`n$createDbSqlContent"
        exit 1
    }
} catch {
    Write-Host "❌ 执行命令时出错: $_"
    Write-Host "请手动连接MySQL并执行SQL脚本"
    Write-Host "mysql -u root -p"
    Write-Host "然后粘贴以下SQL命令："
    Write-Host "`n$createDbSqlContent"
    exit 1
} finally {
    # 清理临时文件
    Remove-Item -Path $createDbSql -Force -ErrorAction SilentlyContinue
}

Write-Host "`n数据库和用户创建脚本执行完成！"