#!/usr/bin/env bash
# 编译 ChatBoard Sidecar（bun --compile 单文件二进制）。
# 用法：./scripts/build_sidecar.sh [target]
#   target 缺省时按本机平台自动检测（darwin-arm64 / darwin-x64 / linux-x64）。
# 注意：bun --compile 不支持交叉编译，请在目标平台本机运行（CI 已覆盖）。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

detect_target() {
  local os arch
  case "$(uname -s)" in
    Darwin) os="darwin" ;;
    Linux)  os="linux" ;;
    *) echo "不支持的 OS：$(uname -s)" >&2; exit 1 ;;
  esac
  case "$(uname -m)" in
    arm64 | aarch64) arch="arm64" ;;
    x86_64 | amd64)  arch="x64" ;;
    *) echo "不支持的架构：$(uname -m)" >&2; exit 1 ;;
  esac
  echo "${os}-${arch}"
}

TARGET="${1:-$(detect_target)}"
BINARY="dbx-chart-board-backend"
OUT="$ROOT/backend/bin/$TARGET/$BINARY"

if ! command -v bun >/dev/null 2>&1; then
  echo "未找到 bun：安装见 https://bun.sh（curl -fsSL https://bun.sh/install | bash）" >&2
  exit 1
fi

mkdir -p "$(dirname "$OUT")"
echo "编译 sidecar -> $OUT (target=$TARGET)"
bun build "$ROOT/backend/index.js" --compile --outfile "$OUT"
chmod +x "$OUT"
echo "完成：$OUT"
