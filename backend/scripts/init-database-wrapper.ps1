# 数据表初始化包装脚本
# 在PowerShell中运行

Write-Host "===== 数据表初始化包装脚本 ====="

# 检查Node.js是否安装
Write-Host "正在检查Node.js环境..."
try {
    $nodeVersion = & node -v
    Write-Host "✅ Node.js已安装: $nodeVersion"
} catch {
    Write-Host "❌ Node.js未安装，请先安装Node.js后再继续。"
    exit 1
}

# 检查是否在项目根目录
$projectRoot = "h:\运行后端"
Set-Location -Path $projectRoot
Write-Host "✅ 已切换到项目根目录: $projectRoot"

# 检查依赖是否安装
if (-not (Test-Path "$projectRoot\node_modules")) {
    Write-Host "⚠️  检测到项目依赖未安装，正在安装..."
    try {
        & npm install
        Write-Host "✅ 依赖安装成功!"
    } catch {
        Write-Host "❌ 依赖安装失败: $_"
        exit 1
    }
}

# 执行数据库初始化脚本
Write-Host "`n正在执行数据库初始化脚本..."
try {
    Write-Host "请确保MySQL服务已启动，并且数据库和用户已创建！"
    Write-Host "按Enter键继续..."
    Read-Host
    
    # 运行初始化脚本
    $result = Start-Process -FilePath "node" -ArgumentList "scripts/init-db.js" -Wait -NoNewWindow -PassThru
    
    if ($result.ExitCode -eq 0) {
        Write-Host "`n✅ 数据库表结构初始化成功！"
        Write-Host "所有数据表已创建完成。"
    } else {
        Write-Host "`n❌ 数据库初始化失败，退出代码: $($result.ExitCode)"
        Write-Host "可能的原因："
        Write-Host "1. MySQL服务未启动"
        Write-Host "2. 数据库或用户未创建"
        Write-Host "3. .env文件配置错误"
        exit 1
    }
} catch {
    Write-Host "`n❌ 执行初始化脚本时出错: $_"
    exit 1
}

# 测试数据库连接
Write-Host "`n正在测试数据库连接..."
try {
    $testResult = Start-Process -FilePath "node" -ArgumentList "scripts/test-db-connection.js" -Wait -NoNewWindow -PassThru 2>$null
    
    if ($testResult.ExitCode -eq 0) {
        Write-Host "✅ 数据库连接测试成功！"
    } else {
        Write-Host "⚠️  数据库连接测试可能失败，请手动验证"
    }
} catch {
    Write-Host "⚠️  无法执行连接测试脚本"
}

Write-Host "`n数据表初始化脚本执行完成！"