#!/bin/sh
# GH 어드민 윈도우판(64비트) 만들기 — 맥에서 돌린다. 윈도우용 Electron을 받아 앱 파일을 넣고 zip으로 묶는다.
# 설치 프로그램 없이 압축을 풀고 "GH Admin.exe"를 실행한다(바로 가기는 우클릭 → 작업 표시줄에 고정).
# exe 파일 자체의 아이콘은 Electron 기본 그대로다(바꾸려면 윈도우나 wine이 필요). 창·작업 표시줄 아이콘은 앱이 GH로 바꾼다.
set -e
cd "$(dirname "$0")"
VERSION=$(node -p 'require("./package.json").version')
ELECTRON=$(node -p 'require("./node_modules/electron/package.json").version')
OUT="dist/GH Admin"
mkdir -p dist/cache && rm -rf "$OUT"
ZIP="dist/cache/electron-v$ELECTRON-win32-x64.zip"
[ -f "$ZIP" ] || curl -fsSL -o "$ZIP" "https://github.com/electron/electron/releases/download/v$ELECTRON/electron-v$ELECTRON-win32-x64.zip"
# 받은 파일이 공식 릴리스와 같은지 확인(SHASUMS256.txt).
curl -fsSL "https://github.com/electron/electron/releases/download/v$ELECTRON/SHASUMS256.txt" | grep " \*electron-v$ELECTRON-win32-x64.zip$" | awk '{print $1"  '"$ZIP"'"}' | shasum -a 256 -c - >/dev/null
mkdir -p "$OUT" && unzip -q "$ZIP" -d "$OUT"
mkdir -p "$OUT/resources/app" && cp main.js package.json build/icon.png "$OUT/resources/app/"
rm -f "$OUT/resources/default_app.asar"
mv "$OUT/electron.exe" "$OUT/GH Admin.exe"
(cd dist && rm -f "GH-Admin-$VERSION-win-x64.zip" && zip -qry "GH-Admin-$VERSION-win-x64.zip" "GH Admin")
rm -rf "$OUT"
echo "dist/GH-Admin-$VERSION-win-x64.zip"
