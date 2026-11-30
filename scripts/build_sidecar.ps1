# 编译 ChatBoard Sidecar（bun --compile 单文件 EXE）。
# 用法：scripts\build_sidecar.ps1 [-Target windows-x64]
# 注意：bun --compile 不保证跨平台交叉编译，请在 Windows x64 上构建（CI 已覆盖）。
param(
  [ValidateSet("windows-x64", "windows-arm64")]
  [string]$Target = "windows-x64"
)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

# Win32_Processor.Architecture 为 CIM 枚举值（0=x86 5=ARM64 9=x64），需映射为字符串
$cimArch = (Get-CimInstance Win32_Processor).Architecture
$machine = switch ($cimArch) { 9 { "x64" } 5 { "arm64" } 0 { "x86" } default { "$cimArch" } }
if ($Target -eq "windows-arm64") { $arch = "arm64" } else { $arch = "x64" }
if ($machine -ne $arch) {
  Write-Error "本机架构（$machine）与目标（$Target）不一致：bun --compile 不支持交叉编译"
}

Get-Command bun -ErrorAction SilentlyContinue | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Error "未找到 bun：npm i -g bun 或见 https://bun.sh"
}

$out = Join-Path $Root "backend/bin/$Target/dbx-chart-board-backend.exe"
New-Item -ItemType Directory -Force -Path (Split-Path $out) | Out-Null
Write-Host "编译 sidecar -> $out (target=$Target)"
bun build (Join-Path $Root "backend/index.js") --compile --outfile $out
Write-Host "完成：$out"
