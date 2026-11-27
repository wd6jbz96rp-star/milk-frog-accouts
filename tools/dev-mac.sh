#!/usr/bin/env bash
# macOS 原生窗口实时预览：启动开发服务器 + Tauri dev，修改网页文件自动刷新。
# 不会生成安装包；数据保存在 .build/dev-data，与正式安装版隔离。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD="$ROOT/.build"
export PATH="$BUILD/cargo/bin:$PATH"
export CARGO_HOME="$BUILD/cargo"
export RUSTUP_HOME="$BUILD/rustup"
export npm_config_cache="$BUILD/npm-cache"
export DKA_DATA_DIR="$BUILD/dev-data"
mkdir -p "$DKA_DATA_DIR"

SERVER_PID=""
cleanup() {
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

if curl -sf --max-time 1 http://127.0.0.1:4173/__dev/health >/dev/null; then
  echo "==> 复用已运行的 4173 开发服务器"
else
  echo "==> 启动 4173 开发服务器（实时刷新）"
  node "$ROOT/serve.mjs" --port 4173 --strict-port > "$BUILD/dev-server.log" 2>&1 &
  SERVER_PID=$!
  ready=""
  for _ in $(seq 1 50); do
    if curl -sf --max-time 1 http://127.0.0.1:4173/__dev/health >/dev/null; then
      ready="1"
      break
    fi
    sleep 0.2
  done
  if [ -z "$ready" ]; then
    echo "开发服务器启动失败：" >&2
    cat "$BUILD/dev-server.log" >&2 || true
    exit 1
  fi
fi

if [ ! -d "$BUILD/cargo/bin" ]; then
  echo "未找到 Rust 工具链，请先运行一次 npm run build:mac 自动安装。" >&2
  exit 1
fi

cd "$ROOT/tauri"
if [ ! -d node_modules/@tauri-apps/cli ]; then
  echo "==> 安装 Tauri CLI"
  npm install --no-audit --no-fund
fi
if [ ! -f src-tauri/icons/icon.icns ]; then
  ./node_modules/.bin/tauri icon ../build/icon.png
fi

echo "==> 启动 Tauri dev（首次需要编译，之后改网页会即时刷新）"
echo "==> 预览数据目录：.build/dev-data"
./node_modules/.bin/tauri dev
