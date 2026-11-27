#!/usr/bin/env bash
# 构建 Windows 安装包（Electron / NSIS）。macOS 安装包由 tools/build-mac.sh 生成。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD="$ROOT/.build"
TARGETS=("$@")
if [ ${#TARGETS[@]} -eq 0 ]; then
  TARGETS=(--win)
fi

mkdir -p "$BUILD" "$ROOT/dist"

# 使用国内镜像，避免 GitHub 下载失败
export ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
export ELECTRON_CACHE="$BUILD/electron-cache"
export ELECTRON_BUILDER_CACHE="$BUILD/electron-builder-cache"
export ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
export npm_config_cache="$BUILD/npm-cache"
export CSC_IDENTITY_AUTO_DISCOVERY=false

cd "$ROOT/desktop"

if [ ! -d node_modules/electron ] || [ ! -d node_modules/electron-builder ]; then
  echo "==> 安装 Electron 打包依赖"
  npm install --no-audit --no-fund
fi

node "$ROOT/tools/sync-assets.mjs"

echo "==> 打包 Windows 安装程序"
mkdir -p "$BUILD/home/Library/Caches"
HOME="$BUILD/home" ./node_modules/.bin/electron-builder "${TARGETS[@]}"

echo "==> 完成，产物位于 dist/"
