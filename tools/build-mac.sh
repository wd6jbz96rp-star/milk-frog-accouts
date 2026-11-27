#!/usr/bin/env bash
# 构建 macOS 安装包（Tauri，应用约几 MB）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD="$ROOT/.build"
VERSION="$(node -p "require('$ROOT/package.json').version")"
export PATH="$BUILD/cargo/bin:$PATH"
export CARGO_HOME="$BUILD/cargo"
export RUSTUP_HOME="$BUILD/rustup"
export npm_config_cache="$BUILD/npm-cache"

mkdir -p "$ROOT/dist"

if [ ! -x "$BUILD/cargo/bin/cargo" ]; then
  echo "==> 安装 Rust 工具链到 .build/"
  curl -fL --retry 3 -o "$BUILD/rustup-init" \
    "https://static.rust-lang.org/rustup/dist/aarch64-apple-darwin/rustup-init"
  chmod +x "$BUILD/rustup-init"
  RUSTUP_HOME="$BUILD/rustup" CARGO_HOME="$BUILD/cargo" \
    "$BUILD/rustup-init" -y --profile minimal --default-toolchain stable --no-modify-path
fi

node "$ROOT/tools/sync-assets.mjs"

cd "$ROOT/tauri"
if [ ! -d node_modules/@tauri-apps/cli ]; then
  echo "==> 安装 Tauri CLI"
  npm install --no-audit --no-fund
fi
if [ ! -f src-tauri/icons/icon.icns ]; then
  ./node_modules/.bin/tauri icon ../build/icon.png
fi

echo "==> 编译 Tauri 应用（首次构建需要几分钟）"
./node_modules/.bin/tauri build --bundles app

APP="src-tauri/target/release/bundle/macos/每日记账.app"
if [ ! -d "$APP" ]; then
  echo "构建失败：没有找到 $APP" >&2
  exit 1
fi

echo "==> ad-hoc 签名"
codesign --force --deep --sign - "$APP"

STAGE="$BUILD/mac-bundle"
rm -rf "$STAGE"
mkdir -p "$STAGE"
cp -R "$APP" "$STAGE/每日记账.app"
ln -s /Applications "$STAGE/Applications"

rm -f "$ROOT/dist/每日记账-$VERSION-arm64-mac.zip"
ditto -c -k --keepParent --norsrc --noextattr "$STAGE/每日记账.app" "$ROOT/dist/每日记账-$VERSION-arm64-mac.zip"
echo "==> 已生成 dist/每日记账-$VERSION-arm64-mac.zip"

if command -v hdiutil >/dev/null; then
  rm -f "$ROOT/dist/每日记账-$VERSION-arm64.dmg"
  if hdiutil create -volname "每日记账" -srcfolder "$STAGE" -ov -format UDZO "$ROOT/dist/每日记账-$VERSION-arm64.dmg"; then
    echo "==> 已生成 dist/每日记账-$VERSION-arm64.dmg"
  else
    echo "提示：dmg 创建失败（通常是当前环境的磁盘镜像权限限制），zip 包可正常使用。" >&2
  fi
fi
rm -rf "$STAGE"
