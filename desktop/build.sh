#!/bin/sh
# GH 어드민 데스크톱 .dmg 만들기(맥). electron-builder로 묶은 앱은 이 맥(macOS 26)에서 시작하자마자 죽어서(SIGTRAP),
# 설치된 Electron.app을 그대로 복사해 앱 파일만 넣고 이름·아이콘을 바꾼다. 빌드한 맥과 같은 칩(지금은 애플 실리콘)용이 나온다.
set -e
cd "$(dirname "$0")"
VERSION=$(node -p 'require("./package.json").version')
APP="dist/GH Admin.app"
rm -rf "$APP" && mkdir -p dist
cp -R node_modules/electron/dist/Electron.app "$APP"

# 앱 파일
mkdir -p "$APP/Contents/Resources/app"
cp main.js package.json build/icon.png "$APP/Contents/Resources/app/"
rm -f "$APP/Contents/Resources/default_app.asar"

# 이름·아이콘(파일 이름은 영어, 보이는 이름은 한글)
mv "$APP/Contents/MacOS/Electron" "$APP/Contents/MacOS/GH Admin"
ICONSET=dist/icon.iconset && mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s build/icon.png --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) build/icon.png --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/gh.icns" && rm -rf "$ICONSET"
P="$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy \
  -c "Set :CFBundleExecutable 'GH Admin'" \
  -c "Set :CFBundleIdentifier com.ghsnu.admin" \
  -c "Set :CFBundleName 'GH 어드민'" \
  -c "Set :CFBundleDisplayName 'GH 어드민'" \
  -c "Set :CFBundleIconFile gh.icns" \
  -c "Set :CFBundleShortVersionString $VERSION" \
  -c "Set :CFBundleVersion $VERSION" "$P"

# 애플 개발자 인증서 없이 나눠 주므로 ad-hoc 서명. 처음 열 때 막히면 우클릭 → 열기로 한 번 허용.
codesign --force --deep --sign - "$APP"

# .dmg(앱 + 응용 프로그램 바로가기)
STAGE=dist/dmg && mkdir -p "$STAGE" && cp -R "$APP" "$STAGE/" && ln -s /Applications "$STAGE/Applications"
hdiutil create -volname "GH Admin" -srcfolder "$STAGE" -ov -format UDZO "dist/GH-Admin-$VERSION.dmg" >/dev/null
rm -rf "$STAGE"
echo "dist/GH-Admin-$VERSION.dmg"
