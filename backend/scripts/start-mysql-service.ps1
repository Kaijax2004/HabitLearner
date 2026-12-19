# MySQL服务启动脚本
# 在PowerShell中以管理员身份运行

Write-Host "===== MySQL服务启动脚本 ====="

# 查找MySQL服务
Write-Host "正在查找MySQL服务..."
try {
    $mysqlServices = Get-Service -Name "MySQL*" -ErrorAction Stop
    
    if ($mysqlServices.Count -eq 0) {
        Write-Host "❌ 未找到MySQL相关服务，请确认MySQL已正确安装。"
        Write-Host "可能的解决方法："
        Write-Host "1. 重新安装MySQL，确保选择了'设置为Windows服务'选项"
        Write-Host "2. 手动将MySQL注册为Windows服务"
        exit 1
    }
    
    Write-Host "✅ 找到以下MySQL服务："
    foreach ($service in $mysqlServices) {
        Write-Host "   - $($service.Name) (状态: $($service.Status))"
    }
    
    # 选择第一个服务（通常是主服务）
    $targetService = $mysqlServices[0]
    Write-Host "`n正在操作服务: $($targetService.Name)"
    
    # 检查服务状态
    if ($targetService.Status -eq 'Running') {
        Write-Host "✅ MySQL服务已经在运行中"
    } else {
        # 启动服务
        Write-Host "正在启动MySQL服务..."
        try {
            Start-Service -Name $targetService.Name -ErrorAction Stop
            Write-Host "✅ MySQL服务启动成功！"
        } catch {
            Write-Host "❌ 启动MySQL服务失败，请确认是否有足够权限。"
            Write-Host "错误信息: $_"
            Write-Host "`n请尝试以下操作："
            Write-Host "1. 以管理员身份运行PowerShell"
            Write-Host "2. 检查服务的登录凭据是否正确"
            exit 1
        }
    }
    
    # 再次检查状态
    $updatedService = Get-Service -Name $targetService.Name
    if ($updatedService.Status -eq 'Running') {
        Write-Host "✅ MySQL服务状态: Running"
        
        # 测试连接
        Write-Host "`n正在测试MySQL连接..."
        try {
            # root 密码只从环境变量 DB_ROOT_PASSWORD 读取，不设默认兜底
            $rootPassword = $env:DB_ROOT_PASSWORD
            
            # 创建临时SQL文件测试连接
            $testSql = "$env:TEMP\mysql-test.sql"
            "SELECT 1;" | Out-File -FilePath $testSql -Encoding utf8
            
            # 尝试连接（使用-ErrorAction SilentlyContinue避免错误信息显示）
            if (-not $rootPassword) { Write-Host "⚠️ 未设置 DB_ROOT_PASSWORD，跳过连接测试；可手动 mysql -u root -p 验证"; throw "skip" }
            $result = Start-Process -FilePath "mysql" -ArgumentList "-u root -p$rootPassword -e \"SELECT 1;\"" -Wait -NoNewWindow -PassThru -ErrorAction SilentlyContinue
            
            if ($result.ExitCode -eq 0) {
                Write-Host "✅ MySQL连接测试成功！"
            } else {
                Write-Host "⚠️ MySQL连接测试失败，可能是密码错误"
                Write-Host "请尝试手动连接："
                Write-Host "   mysql -u root -p"
                Write-Host "然后输入您设置的root密码"
            }
            
            # 清理临时文件
            Remove-Item -Path $testSql -Force -ErrorAction SilentlyContinue
            
        } catch {
            Write-Host "⚠️ 连接测试失败，请手动验证连接"
        }
    }
    
} catch {
    Write-Host "❌ 检查MySQL服务时出错: $_"
    exit 1
}

Write-Host "`nMySQL服务启动脚本执行完成！"