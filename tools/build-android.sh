#!/usr/bin/env bash
# 构建 Android 安装包（首次运行会自动下载 Android SDK 与 Gradle，约需数分钟）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD="$ROOT/.build"
SDK="$BUILD/android-sdk"
GRADLE="$BUILD/gradle-8.7/bin/gradle"
SDKMANAGER="$SDK/cmdline-tools/latest/bin/sdkmanager"
VERSION="$(sed -n "s/.*versionName '\([^']*\)'.*/\1/p" "$ROOT/android/app/build.gradle" | head -1)"
if [ -z "$VERSION" ]; then
  VERSION="$(node -p "require('$ROOT/package.json').version")"
fi

mkdir -p "$BUILD" "$ROOT/dist"

if [ -z "${JAVA_HOME:-}" ]; then
  if [ -x /usr/libexec/java_home ]; then
    JAVA_HOME="$(/usr/libexec/java_home -v 17 2>/dev/null || true)"
  fi
  if [ -z "${JAVA_HOME:-}" ] && [ -d "/Library/Java/JavaVirtualMachines/liberica-jdk-17.jdk/Contents/Home" ]; then
    JAVA_HOME="/Library/Java/JavaVirtualMachines/liberica-jdk-17.jdk/Contents/Home"
  fi
fi
if [ -z "${JAVA_HOME:-}" ] || [ ! -x "$JAVA_HOME/bin/java" ]; then
  echo "需要 JDK 17（未找到 JAVA_HOME）。" >&2
  exit 1
fi
export JAVA_HOME
export ANDROID_USER_HOME="$BUILD/android-home"
mkdir -p "$ANDROID_USER_HOME"

# 1. Android 命令行工具 + SDK
if [ ! -x "$SDKMANAGER" ]; then
  echo "==> 下载 Android 命令行工具"
  curl -fL --retry 3 -o "$BUILD/cmdline-tools.zip" \
    "https://dl.google.com/android/repository/commandlinetools-mac-11076708_latest.zip"
  rm -rf "$BUILD/cmdline-tools-tmp"
  mkdir -p "$BUILD/cmdline-tools-tmp" "$SDK/cmdline-tools"
  unzip -q "$BUILD/cmdline-tools.zip" -d "$BUILD/cmdline-tools-tmp"
  rm -rf "$SDK/cmdline-tools/latest"
  mv "$BUILD/cmdline-tools-tmp/cmdline-tools" "$SDK/cmdline-tools/latest"
  rm -rf "$BUILD/cmdline-tools-tmp" "$BUILD/cmdline-tools.zip"
fi

if [ ! -d "$SDK/platforms/android-34" ] || [ ! -d "$SDK/build-tools/34.0.0" ]; then
  echo "==> 安装 Android SDK 组件（platforms;android-34 / build-tools;34.0.0）"
  yes | "$SDKMANAGER" --sdk_root="$SDK" --licenses >/dev/null 2>&1 || true
  yes | "$SDKMANAGER" --sdk_root="$SDK" "platform-tools" "platforms;android-34" "build-tools;34.0.0" || {
    rc=$?
    if [ "$rc" -ne 141 ]; then exit "$rc"; fi
  }
fi

# 2. Gradle
if [ ! -x "$GRADLE" ]; then
  echo "==> 下载 Gradle 8.7"
  curl -fL --retry 3 -o "$BUILD/gradle.zip" \
    "https://mirrors.cloud.tencent.com/gradle/gradle-8.7-bin.zip"
  rm -rf "$BUILD/gradle-8.7"
  unzip -q "$BUILD/gradle.zip" -d "$BUILD"
  rm -f "$BUILD/gradle.zip"
fi

printf 'sdk.dir=%s\n' "$SDK" > "$ROOT/android/local.properties"

# 3. 同步 Web 资源并构建
node "$ROOT/tools/sync-assets.mjs" android

export GRADLE_USER_HOME="$BUILD/gradle-home"
export ANDROID_HOME="$SDK"
export ANDROID_SDK_ROOT="$SDK"
export ANDROID_USER_HOME="$BUILD/android-home"

echo "==> 构建 APK"
"$GRADLE" -p "$ROOT/android" :app:assembleRelease --no-daemon --console=plain

APK="$ROOT/android/app/build/outputs/apk/release/app-release.apk"
if [ ! -f "$APK" ]; then
  echo "APK 构建失败：$APK 不存在" >&2
  exit 1
fi
cp "$APK" "$ROOT/dist/每日记账-$VERSION.apk"
echo "==> 完成：dist/每日记账-$VERSION.apk"
