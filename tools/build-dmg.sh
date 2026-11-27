#!/usr/bin/env bash
# 生成 macOS 安装镜像（需先执行 tools/build-desktop.sh --mac）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD="$ROOT/.build"
VERSION="$(node -p "require('$ROOT/package.json').version")"
APP="$ROOT/dist/mac-arm64/每日记账.app"
DMG="$ROOT/dist/每日记账-$VERSION-arm64.dmg"
STAGE="$BUILD/dmg-stage"

if [ ! -d "$APP" ]; then
  echo "未找到 $APP，请先运行 tools/build-desktop.sh --mac" >&2
  exit 1
fi
if ! command -v hdiutil >/dev/null; then
  echo "当前系统没有 hdiutil，无法生成 dmg；可直接分发 zip。" >&2
  exit 1
fi

codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || true
rm -rf "$STAGE"
mkdir -p "$STAGE"
cp -R "$APP" "$STAGE/每日记账.app"
ln -s /Applications "$STAGE/Applications"

rm -f "$DMG"
hdiutil create -volname "每日记账" -srcfolder "$STAGE" -ov -format UDZO "$DMG"
rm -rf "$STAGE"
echo "==> 完成：$DMG"
