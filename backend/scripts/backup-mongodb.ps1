<#
.SYNOPSIS
  Kindexa — Kịch bản Sao lưu Tự động Cơ sở dữ liệu MongoDB trên Windows (Task Scheduler).
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\backend\scripts\backup-mongodb.ps1 -MongoUri "mongodb://127.0.0.1:27017/school_management" -BackupDir "D:\Backups\Kindexa" -RetentionDays 14
#>
param(
  [string]$MongoUri = $(if ($env:MONGODB_URI) { $env:MONGODB_URI } else { "mongodb://127.0.0.1:27017/school_management" }),
  [string]$BackupDir = "D:\Backups\Kindexa-MongoDB",
  [int]$RetentionDays = 14
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $BackupDir)) {
  New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
}

$timestamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
$archivePath = Join-Path $BackupDir "kindexa_$timestamp.archive.gz"

Write-Host "[$(Get-Date -Format o)] Bắt đầu sao lưu MongoDB -> $archivePath"
& mongodump --uri="$MongoUri" --archive="$archivePath" --gzip
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $archivePath)) {
  Write-Error "Sao lưu MongoDB thất bại (exit code: $LASTEXITCODE)."
  exit 1
}

$sizeMb = [Math]::Round((Get-Item $archivePath).Length / 1MB, 2)
Write-Host "[$(Get-Date -Format o)] Sao lưu thành công ($sizeMb MB). Đang dọn bản cũ hơn $RetentionDays ngày..."

$cutoff = (Get-Date).AddDays(-$RetentionDays)
Get-ChildItem -Path $BackupDir -Filter "kindexa_*.archive.gz" |
  Where-Object { $_.LastWriteTime -lt $cutoff } |
  Remove-Item -Force

Write-Host "[$(Get-Date -Format o)] Hoàn tất sao lưu Kindexa."

