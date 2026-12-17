# MySQL环境变量配置脚本
# 在PowerShell中以管理员身份运行

Write-Host "===== MySQL环境变量配置脚本 ====="

# 尝试查找MySQL安装路径的可能位置
$possiblePaths = @(
    "C:\Program Files\MySQL\MySQL Server 8.0\bin",
    "C:\Program Files (x86)\MySQL\MySQL Server 8.0\bin",
    "D:\Program Files\MySQL\MySQL Server 8.0\bin"
)

$mysqlBinPath = $null

foreach ($path in $possiblePaths) {
    if (Test-Path $path -PathType Container) {
        $mysqlBinPath = $path
        break
    }
}

# 如果找不到，提示用户手动输入
if (-not $mysqlBinPath) {
    Write-Host "❌ 自动检测MySQL安装路径失败"
    $userInput = Read-Host -Prompt "请输入MySQL的bin目录路径（例如：C:\Program Files\MySQL\MySQL Server 8.0\bin）"
    
    if (Test-Path $userInput -PathType Container) {
        $mysqlBinPath = $userInput
    } else {
        Write-Host "❌ 输入的路径不存在，请检查MySQL是否正确安装。"
        exit 1
    }
}

Write-Host "✅ 找到MySQL bin目录：$mysqlBinPath"

# 获取当前的PATH环境变量
$currentPath = [Environment]::GetEnvironmentVariable("Path", "Machine")

# 检查MySQL路径是否已在PATH中
if ($currentPath -split ';' -contains $mysqlBinPath) {
    Write-Host "✅ MySQL环境变量已配置"
} else {
    # 添加MySQL路径到PATH
    try {
        $newPath = "$currentPath;$mysqlBinPath"
        [Environment]::SetEnvironmentVariable("Path", $newPath, "Machine")
        Write-Host "✅ MySQL环境变量配置成功！"
        Write-Host "请重新打开命令行窗口以使用更新后的环境变量。"
    } catch {
        Write-Host "❌ 配置环境变量失败，请确保以管理员身份运行此脚本。"
        exit 1
    }
}

# 验证MySQL命令
Write-Host "`n正在验证MySQL命令..."
try {
    # 使用绝对路径运行mysql --version来验证
    & "$mysqlBinPath\mysql.exe" --version 2>$null | Out-Null
    Write-Host "✅ MySQL命令验证成功！"
    Write-Host "现在可以在命令行中使用 'mysql' 命令了。"
} catch {
    Write-Host "❌ MySQL命令验证失败，请确保MySQL正确安装。"
}

Write-Host "`nMySQL环境变量配置脚本执行完成！"