# MySQL安装自动化脚本
# 在PowerShell中以管理员身份运行

Write-Host "===== MySQL安装自动化脚本 ====="
Write-Host "正在准备下载MySQL Installer..."

# 创建下载目录
$downloadDir = "$env:TEMP\mysql-install"
if (-not (Test-Path $downloadDir)) {
    New-Item -ItemType Directory -Path $downloadDir | Out-Null
}

# MySQL Installer下载链接（8.0.36版本）
$mysqlInstallerUrl = "https://dev.mysql.com/get/Downloads/MySQLInstaller/mysql-installer-community-8.0.36.0.msi"
$installerPath = "$downloadDir\mysql-installer-community-8.0.36.0.msi"

# 下载MySQL Installer
Write-Host "正在下载MySQL Installer，请稍候..."
try {
    Invoke-WebRequest -Uri $mysqlInstallerUrl -OutFile $installerPath -UseBasicParsing
    Write-Host "✅ 下载完成！"
} catch {
    Write-Host "❌ 下载失败，请检查网络连接或手动下载安装程序。"
    Write-Host "下载地址：$mysqlInstallerUrl"
    exit 1
}

# 提示手动安装步骤
Write-Host "`n===== 手动安装指南 ====="
Write-Host "1. 安装程序已下载到：$installerPath"
Write-Host "2. 请双击运行安装程序"
Write-Host "3. 选择 'Custom' 安装模式"
Write-Host "4. 展开 'MySQL Server' 并选择最新版本（8.0.36）"
Write-Host "5. 点击向右箭头将其添加到安装列表"
Write-Host "6. 点击 'Next' 继续"
Write-Host "7. 点击 'Execute' 开始安装"
Write-Host "8. 安装完成后，点击 'Next'"
Write-Host "9. 在配置页面，设置root密码为 'root_password'（请记住这个密码）"
Write-Host "10. 保持默认端口3306不变"
Write-Host "11. 完成所有配置步骤"
Write-Host "`n安装完成后，请回到PowerShell窗口继续执行后续脚本。"
Write-Host "按Enter键继续..."
Read-Host

Write-Host "MySQL安装脚本准备完成！"