// 슬랙 백업 실행 상태. 화면(SlackPage) 밖 모듈에 두어서, 백업 중에 다른 화면으로 옮겨 가도 멈추지 않는다.
// 다시 /slack으로 돌아오면 같은 상태를 구독해 진행 카드를 그대로 보여준다. 창을 닫으면 멈춘다(받은 데까지는 저장).
import { useSyncExternalStore } from "react";
import { runExport, type Progress } from "./exporter";
import type { FileOptions } from "./files";
import { AUTH_ERRORS, createSlackClient, SlackError } from "./slackClient";
import { downloadSlackFile, type SlackSession } from "./api";
import type { Folder } from "./folder";

// 슬랙 토큰은 이 기기(브라우저·데스크톱 앱)에만 저장한다. 서버로는 보내지 않는다. 연결 끊기로 지운다.
const SESSION_KEY = "gh-slack-session";

export type BackupState = {
  session?: SlackSession;
  running: boolean;
  progress?: Progress;
  waiting: number;
  startedAt?: number;
  doneAtStart?: number;
  /** 백업이 연 폴더. 화면을 다시 열면 이 폴더를 그대로 연다. */
  handle?: FileSystemDirectoryHandle;
  error?: string;
  /** 백업이 끝날 때마다 1씩 — 화면이 백업 내용을 다시 읽는 신호. */
  finished: number;
  notice?: "done" | "stopped";
};

function loadSession(): SlackSession | undefined {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as SlackSession) : undefined;
  } catch {
    return undefined;
  }
}

let state: BackupState = { session: loadSession(), running: false, waiting: 0, finished: 0 };
let abort: AbortController | undefined;
const listeners = new Set<() => void>();
const set = (patch: Partial<BackupState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export const backup = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  setSession(session: SlackSession | undefined) {
    try {
      if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      else localStorage.removeItem(SESSION_KEY);
    } catch {
      // 저장이 막힌 브라우저: 이번 창에서만 기억한다.
    }
    set({ session });
  },
  clearError: () => set({ error: undefined }),
  clearNotice: () => set({ notice: undefined }),
  stop: () => abort?.abort(),
  async start(opts: { handle: FileSystemDirectoryHandle; folder: Folder; full: boolean; fileOptions: FileOptions }) {
    const session = state.session;
    if (!session || state.running) return;
    const controller = new AbortController();
    abort = controller;
    set({ running: true, startedAt: Date.now(), doneAtStart: undefined, progress: undefined, error: undefined, notice: undefined, handle: opts.handle });
    try {
      await runExport({
        client: createSlackClient(session.token, { onWait: (waiting) => set({ waiting }) }),
        folder: opts.folder,
        download: (url) => downloadSlackFile(url, session.token),
        full: opts.full,
        fileOptions: opts.fileOptions,
        signal: controller.signal,
        onProgress: (p) => set({ progress: p, doneAtStart: state.doneAtStart ?? p.done }),
      });
      set({ notice: "done" });
    } catch (e) {
      if (e instanceof SlackError && AUTH_ERRORS.has(e.code)) {
        backup.setSession(undefined);
        set({ error: "슬랙 로그인이 만료되었습니다. 다시 로그인한 뒤 이어서 백업하세요. 받은 데이터는 저장되어 있습니다." });
      } else if ((e as DOMException).name === "AbortError") {
        set({ notice: "stopped" });
      } else if ((e as DOMException).name === "NotAllowedError") {
        set({ error: "폴더 권한이 풀렸습니다. 폴더를 다시 열어 주세요." });
      } else {
        set({ error: `백업 중 오류: ${e instanceof Error ? e.message : String(e)}. 다시 누르면 이어서 합니다.` });
      }
    } finally {
      abort = undefined;
      set({ running: false, progress: undefined, startedAt: undefined, waiting: 0, finished: state.finished + 1 });
    }
  },
};

// 백업 중에 창을 닫거나 새로 고치려 하면 한 번 묻는다(화면 이동은 괜찮다).
if (typeof window !== "undefined")
  window.addEventListener("beforeunload", (event) => {
    if (state.running) event.preventDefault();
  });

export const useBackup = () => useSyncExternalStore(backup.subscribe, backup.get);
