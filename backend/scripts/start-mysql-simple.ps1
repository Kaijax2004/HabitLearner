# 简单的MySQL服务启动脚本

Write-Host "===== 简单MySQL服务启动脚本 ====="

# 尝试启动不同可能的MySQL服务名称
$mysqlServiceNames = @(
    "MySQL80",
    "MySQL",
    "MySQL57",
    "MySQL56",
    "MySQL55",
    "MySQL8"
)

$serviceStarted = $false

foreach ($serviceName in $mysqlServiceNames) {
    try {
        Write-Host "正在尝试启动服务: $serviceName"
        $service = Get-Service -Name $serviceName -ErrorAction Stop
        
        if ($service.Status -eq 'Running') {
            Write-Host "✅ 服务 $serviceName 已经在运行中"
            $serviceStarted = $true
            break
        } else {
            Write-Host "启动服务: $serviceName"
            Start-Service -Name $serviceName
            Write-Host "✅ 服务 $serviceName 启动成功"
            $serviceStarted = $true
            break
        }
    } catch {
        Write-Host "⚠️ 服务 $serviceName 不存在或无法访问"
    }
}

if (-not $serviceStarted) {
    Write-Host "❌ 没有找到或无法启动MySQL服务"
    Write-Host "请尝试以下操作："
    Write-Host "1. 检查MySQL是否已安装"
    Write-Host "2. 以管理员身份运行PowerShell"
    Write-Host "3. 手动安装MySQL并注册为Windows服务"
}

Write-Host "`n脚本执行完成！"