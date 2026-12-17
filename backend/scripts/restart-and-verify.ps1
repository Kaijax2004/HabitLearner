# 重启后端服务并验证功能脚本
# 在PowerShell中运行

Write-Host "===== 重启后端服务并验证功能脚本 ====="

# 检查是否有正在运行的nodemon进程并停止
Write-Host "正在检查并停止已运行的后端服务..."
try {
    $nodemonProcesses = Get-Process -Name "node" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like "*nodemon*" -or $_.CommandLine -like "*server.js*" }
    
    if ($nodemonProcesses) {
        Write-Host "找到 $($nodemonProcesses.Count) 个正在运行的node进程，正在停止..."
        foreach ($process in $nodemonProcesses) {
            Stop-Process -Id $process.Id -Force
            Write-Host "  ✅ 停止进程: $($process.Id)"
        }
    } else {
        Write-Host "✅ 没有找到正在运行的后端服务进程"
    }
} catch {
    Write-Host "⚠️  停止进程时出错: $_"
}

# 切换到项目根目录
$projectRoot = "h:\运行后端"
Set-Location -Path $projectRoot
Write-Host "✅ 已切换到项目根目录: $projectRoot"

# 启动后端服务
Write-Host "`n正在启动后端服务..."
Write-Host "服务将在新窗口启动，等待服务完全启动..."

# 在新窗口启动服务
Start-Process -FilePath "powershell" -ArgumentList "-NoExit -Command npm run dev"

# 等待服务启动
Write-Host "等待5秒让服务启动..."
Start-Sleep -Seconds 5

# 测试健康检查接口
Write-Host "`n正在测试健康检查接口..."
try {
    $healthResponse = Invoke-RestMethod -Uri "http://localhost:6666/health" -Method Get -TimeoutSec 10
    Write-Host "✅ 健康检查接口正常响应！"
    Write-Host "响应内容: $($healthResponse | ConvertTo-Json -Compress)"
} catch {
    Write-Host "❌ 健康检查接口访问失败: $_"
    Write-Host "请检查服务是否正确启动，或手动访问: http://localhost:6666/health"
}

# 测试数据库连接
Write-Host "`n正在测试数据库连接..."
try {
    $testResult = Start-Process -FilePath "node" -ArgumentList "scripts/test-db-connection.js" -Wait -NoNewWindow -PassThru
    
    if ($testResult.ExitCode -eq 0) {
        Write-Host "✅ 数据库连接测试成功！"
    } else {
        Write-Host "⚠️  数据库连接测试可能失败，退出代码: $($testResult.ExitCode)"
    }
} catch {
    Write-Host "❌ 执行数据库连接测试时出错: $_"
}

# 创建一个综合启动脚本的链接
Write-Host "`n===== 自动化脚本使用指南 ====="
Write-Host "为了简化后续操作，您可以按照以下顺序运行自动化脚本："
Write-Host "1. 安装MySQL: .\scripts\install-mysql.ps1"
Write-Host "2. 配置环境变量: .\scripts\configure-mysql-env.ps1"
Write-Host "3. 启动MySQL服务: .\scripts\start-mysql-service.ps1"
Write-Host "4. 创建数据库和用户: .\scripts\create-db-and-user.ps1"
Write-Host "5. 初始化数据表: .\scripts\init-database-wrapper.ps1"
Write-Host "6. 重启并验证服务: .\scripts\restart-and-verify.ps1"

Write-Host "`n所有脚本都需要在PowerShell中运行，部分脚本需要管理员权限。"
Write-Host "请按照提示完成MySQL的安装和配置。"
Write-Host "`n后端服务验证脚本执行完成！"