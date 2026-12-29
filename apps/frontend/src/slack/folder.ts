// 백업 폴더 읽기·쓰기. 실제로는 브라우저의 폴더 접근(File System Access API, 크롬 계열만)을 쓰고,
// 테스트는 메모리 폴더를 쓴다. 경로는 "messages/C123/2026-10.json"처럼 /로 나눈다.

export type Folder = {
  readBlob(path: string): Promise<Blob | null>;
  read(path: string): Promise<string | null>;
  write(path: string, data: string | Blob): Promise<void>;
  exists(path: string): Promise<boolean>;
  /** 폴더 바로 아래 파일 이름들. 폴더가 없으면 빈 배열. */
  list(path: string): Promise<string[]>;
  remove?(path: string): Promise<void>;
};

// 무손실 압축(gzip). 메시지(messages/…json)와 글로 된 첨부(csv·txt 등)는 .gz로 저장한다 — 글은 보통 1/5~1/10.
// 읽을 때는 .gz를 먼저 보고, 없으면 예전 평문 파일을 본다.
export const isGzipped = (path: string) => path.endsWith(".gz");
const gzipJsonPath = (path: string) => (path.startsWith("messages/") ? `${path}.gz` : null);
export const gzip = (data: string | Blob) =>
  new Response(new Blob([data]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
export const gunzip = (blob: Blob, type = "") =>
  new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).blob().then((b) => (type ? new Blob([b], { type }) : b));

export async function readJson<T>(
  folder: Folder,
  path: string,
): Promise<T | null> {
  const gz = gzipJsonPath(path);
  const packed = gz ? await folder.readBlob(gz) : null;
  const text = packed ? await (await gunzip(packed)).text() : await folder.read(path);
  return text === null ? null : (JSON.parse(text) as T);
}

export async function writeJson(folder: Folder, path: string, value: unknown) {
  const gz = gzipJsonPath(path);
  if (!gz) return folder.write(path, JSON.stringify(value));
  await folder.write(gz, await gzip(JSON.stringify(value)));
  await folder.remove?.(path); // 예전 평문은 지운다
}

// 파일 이름에 쓸 수 없는 글자(맥·윈도우)를 _로 바꾼다.
export const safeName = (name: string) =>
  name.replace(/[/\\:*?"<>|\u0000-\u001f]/g, "_").slice(0, 120) || "file";

declare global {
  interface Window {
    showDirectoryPicker?: (options?: {
      mode?: "read" | "readwrite";
      id?: string;
    }) => Promise<FileSystemDirectoryHandle>;
  }
}

export const canUseFolders = () =>
  typeof window !== "undefined" &&
  typeof window.showDirectoryPicker === "function";

export async function pickFolder() {
  return window.showDirectoryPicker!({
    mode: "readwrite",
    id: "gh-slack-backup",
  });
}

/** 새로고침 뒤에는 폴더 권한이 풀려 있을 수 있다. 버튼 클릭 안에서 불러야 한다. */
export async function ensurePermission(handle: FileSystemDirectoryHandle) {
  const h = handle as FileSystemDirectoryHandle & {
    queryPermission?: (d: { mode: string }) => Promise<PermissionState>;
    requestPermission?: (d: { mode: string }) => Promise<PermissionState>;
  };
  if ((await h.queryPermission?.({ mode: "readwrite" })) === "granted")
    return true;
  return (await h.requestPermission?.({ mode: "readwrite" })) === "granted";
}

// 마지막으로 연 백업 폴더를 이 브라우저(IndexedDB)에 기억한다 — 다음에 들어오면 로그인·폴더 고르기 없이 바로 본다.
// 폴더 핸들은 IndexedDB에만 넣을 수 있다(localStorage 불가). 실패해도 그냥 매번 고르면 된다.
const DB = "gh-slack-backup";
function idb<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return new Promise((resolve) => {
    try {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore("handles");
      open.onerror = () => resolve(undefined);
      open.onsuccess = () => {
        const req = run(open.result.transaction("handles", mode).objectStore("handles"));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(undefined);
      };
    } catch {
      resolve(undefined);
    }
  });
}
export const rememberFolder = (handle: FileSystemDirectoryHandle) => idb("readwrite", (s) => s.put(handle, "last"));
export const recallFolder = () => idb<FileSystemDirectoryHandle>("readonly", (s) => s.get("last"));
/** 다시 묻지 않고 읽을 수 있는지(버튼 클릭 없이 부를 수 있다). */
export async function canReadNow(handle: FileSystemDirectoryHandle) {
  const h = handle as FileSystemDirectoryHandle & { queryPermission?: (d: { mode: string }) => Promise<PermissionState> };
  return (await h.queryPermission?.({ mode: "read" })) === "granted";
}

export function fsFolder(root: FileSystemDirectoryHandle): Folder {
  // 폴더 핸들을 기억해 둔다 — 파일 하나 읽을 때마다 위에서부터 폴더를 다시 찾지 않게(뷰어가 사진·메시지를 많이 읽는다).
  const dirs = new Map<string, Promise<FileSystemDirectoryHandle>>();
  async function dir(parts: string[], create: boolean) {
    const key = parts.join("/");
    const cached = dirs.get(key);
    if (cached) return cached;
    const found = (async () => {
      let current = root;
      for (const part of parts) current = await current.getDirectoryHandle(part, { create });
      return current;
    })();
    dirs.set(key, found);
    found.catch(() => dirs.delete(key)); // 없는 폴더는 기억하지 않는다(나중에 생길 수 있다)
    return found;
  }
  async function file(path: string, create: boolean) {
    const parts = path.split("/");
    const name = parts.pop()!;
    return (await dir(parts, create)).getFileHandle(name, { create });
  }
  const readBlob = async (path: string) => {
    try {
      return await (await file(path, false)).getFile();
    } catch {
      return null;
    }
  };
  return {
    readBlob,
    read: async (path) => (await readBlob(path))?.text() ?? null,
    exists: async (path) => (await readBlob(path)) !== null,
    async list(path) {
      const names: string[] = [];
      try {
        // TS의 DOM 타입에 아직 없을 수 있는 비동기 목록.
        const handle = (await dir(path.split("/"), false)) as FileSystemDirectoryHandle & {
          values(): AsyncIterable<FileSystemHandle>;
        };
        for await (const entry of handle.values()) if (entry.kind === "file") names.push(entry.name);
      } catch {
        // 없는 폴더
      }
      return names;
    },
    async write(path, data) {
      const writable = await (await file(path, true)).createWritable();
      await writable.write(data);
      await writable.close();
    },
    async remove(path) {
      const parts = path.split("/");
      const name = parts.pop()!;
      try {
        await (await dir(parts, false)).removeEntry(name);
      } catch {
        // 없으면 그만
      }
    },
  };
}

export function memoryFolder(
  files = new Map<string, string | Blob>(),
): Folder & { files: Map<string, string | Blob> } {
  const readBlob = async (path: string) => {
    const value = files.get(path);
    return value === undefined
      ? null
      : typeof value === "string"
        ? new Blob([value])
        : value;
  };
  return {
    files,
    readBlob,
    read: async (path) => {
      const value = files.get(path);
      return value === undefined
        ? null
        : typeof value === "string"
          ? value
          : value.text();
    },
    exists: async (path) => files.has(path),
    list: async (path) =>
      [...files.keys()]
        .filter((key) => key.startsWith(`${path}/`))
        .map((key) => key.slice(path.length + 1))
        .filter((name) => !name.includes("/")),
    write: async (path, data) => void files.set(path, data),
    remove: async (path) => void files.delete(path),
  };
}
