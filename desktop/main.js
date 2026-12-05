// GH 어드민 데스크톱(맥·윈도우). admin.ghsnu.com을 앱 창으로 연다 — Notion 데스크톱처럼 앱스토어 없이 .dmg로 나눠 준다.
// 화면은 웹과 같다(배포하면 앱도 바로 바뀐다). 앱이 하는 일: 독 아이콘·별도 창, 로그인 유지, 창 크기 기억,
// 바깥 링크는 기본 브라우저로, 맥 단축키(⌘C/⌘V, ⌘[ ⌘], ⌘R).
const { app, BrowserWindow, Menu, shell, session } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const HOME = "https://admin.ghsnu.com";
// 앱 창 안에서 열어도 되는 곳: admin, 로그인(구글·Supabase). 나머지(노션·드라이브·ghsnu.com 등)는 기본 브라우저로.
const INSIDE = [/^https:\/\/admin\.ghsnu\.com(\/|$)/, /^https:\/\/accounts\.google\.com\//, /^https:\/\/[a-z0-9-]+\.supabase\.co\//];
const inside = (url) => INSIDE.some((re) => re.test(url));

// 앱 엔진(Electron)은 최신 크롬과 같은 판으로 둔다 — 오래되면 같은 화면도 다르게 그려진다(33 = 크롬 130에서 신규 기업 발굴 목록이 어긋남).
// 구글은 내장 브라우저(Electron) 로그인을 막는다 — 사용자 에이전트에서 Electron 표시를 빼서 일반 크롬처럼 보인다.
const userAgent = () => session.defaultSession.getUserAgent().replace(/\s*(Electron|gh-admin-desktop|GHAdmin|GH ?Admin)\/\S+/g, "");

const stateFile = () => path.join(app.getPath("userData"), "window.json");
const loadState = () => {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), "utf8"));
  } catch {
    return { width: 1400, height: 900 };
  }
};

function createWindow() {
  const state = loadState();
  const win = new BrowserWindow({
    ...state,
    minWidth: 380,
    minHeight: 500,
    title: "GH 어드민",
    backgroundColor: "#0f1115",
    // 윈도우: 작업 표시줄·창 아이콘(맥은 앱 번들 아이콘을 쓴다). 메뉴 줄은 Alt를 누를 때만.
    ...(process.platform === "darwin" ? {} : { icon: path.join(__dirname, "icon.png"), autoHideMenuBar: true }),
    webPreferences: { partition: "persist:gh", contextIsolation: true, sandbox: true },
  });
  win.webContents.setUserAgent(userAgent());
  win.loadURL(HOME);

  // 새 창(target=_blank)·바깥 이동은 기본 브라우저로.
  win.webContents.setWindowOpenHandler(({ url }) => {
    // 슬랙 백업 로그인: 앱 안 작은 창으로 연다. 같은 저장소(partition)여야 /slack/callback이 BroadcastChannel로 코드를 돌려준다.
    if (/^https:\/\/([a-z0-9-]+\.)?slack\.com\/oauth\//.test(url))
      return { action: "allow", overrideBrowserWindowOptions: { width: 600, height: 780, parent: win, webPreferences: { partition: "persist:gh", contextIsolation: true, sandbox: true } } };
    if (inside(url)) win.loadURL(url);
    else shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!inside(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  const save = () => {
    if (!win.isMinimized() && !win.isFullScreen()) fs.writeFileSync(stateFile(), JSON.stringify(win.getBounds()));
  };
  win.on("close", save);
  return win;
}

function menu() {
  const current = () => BrowserWindow.getFocusedWindow();
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === "darwin" ? [{ role: "appMenu" }] : [{ label: "파일", submenu: [{ role: "quit", label: "끝내기" }] }]),
      { role: "editMenu" },
      {
        label: "보기",
        submenu: [
          { label: "새로고침", accelerator: "CmdOrCtrl+R", click: () => current()?.webContents.reload() },
          { label: "뒤로", accelerator: "CmdOrCtrl+[", click: () => current()?.webContents.navigationHistory.goBack() },
          { label: "앞으로", accelerator: "CmdOrCtrl+]", click: () => current()?.webContents.navigationHistory.goForward() },
          { label: "처음 화면", accelerator: "CmdOrCtrl+Shift+H", click: () => current()?.loadURL(HOME) },
          { type: "separator" },
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
          { role: "toggleDevTools" },
        ],
      },
      { role: "windowMenu" },
    ]),
  );
}

// 앱은 하나만 뜬다. 다시 열면 있던 창을 앞으로.
if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(() => {
  menu();
  createWindow();
  app.on("activate", () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});
app.on("window-all-closed", () => process.platform !== "darwin" && app.quit());
