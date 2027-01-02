// 뷰어가 백업 폴더에서 읽는 것들과 표시용 도우미.
import { useEffect, useState } from "react";
import { gunzip, isGzipped, readJson, type Folder } from "../folder";
import type {
  BotInfo,
  Manifest,
  SlackConversation,
  SlackMessage,
  SlackUser,
  SlackUserGroup,
} from "../types";

export type ExportData = {
  folder: Folder;
  manifest: Manifest;
  users: Map<string, SlackUser>;
  usersByName: Map<string, SlackUser>;
  conversations: SlackConversation[];
  emoji: Record<string, string>;
  /** 사용자 그룹 id → 핸들(cm). 예전 백업엔 없을 수 있다. */
  userGroups: Map<string, string>;
  /** 사용자 그룹 id → 이름·사람들(include_users로 받은 백업만 사람이 있다). */
  userGroupInfo: Map<string, SlackUserGroup>;
  /** bot_id → 이름·아이콘(bots.json). 예전 백업엔 없을 수 있다. */
  bots: Map<string, BotInfo>;
};

export async function loadExport(folder: Folder): Promise<ExportData | null> {
  const manifest = await readJson<Manifest>(folder, "manifest.json");
  if (!manifest) return null;
  const users = (await readJson<SlackUser[]>(folder, "users.json")) ?? [];
  const groups = (await readJson<SlackUserGroup[]>(folder, "usergroups.json")) ?? [];
  return {
    folder,
    manifest,
    users: new Map(users.map((u) => [u.id, u])),
    usersByName: new Map(users.map((u) => [u.name, u])),
    conversations:
      (await readJson<SlackConversation[]>(folder, "conversations.json")) ?? [],
    emoji: (await readJson<Record<string, string>>(folder, "emoji.json")) ?? {},
    bots: new Map(
      Object.entries(
        (await readJson<Record<string, BotInfo>>(folder, "bots.json")) ?? {},
      ),
    ),
    userGroups: new Map(groups.map((g) => [g.id, g.handle])),
    userGroupInfo: new Map(groups.map((g) => [g.id, g])),
  };
}

export const loadMonth = async (
  folder: Folder,
  conversationId: string,
  month: string,
) =>
  (await readJson<SlackMessage[]>(
    folder,
    `messages/${conversationId}/${month}.json`,
  )) ?? [];

export const userName = (data: ExportData, id: string | undefined) => {
  const user = id ? data.users.get(id) : undefined;
  return (
    user?.profile?.display_name ||
    user?.profile?.real_name ||
    user?.real_name ||
    user?.name ||
    id ||
    "알 수 없음"
  );
};

// 웹훅처럼 메시지마다 이름을 정하는 봇(bot_message + username)은 그 이름이 우선이다.
export function messageAuthor(data: ExportData, message: SlackMessage) {
  if (message.subtype === "bot_message" && message.username)
    return message.username;
  if (message.user && data.users.has(message.user))
    return userName(data, message.user);
  return (
    message.username ||
    message.bot_profile?.name ||
    (message.bot_id && data.bots.get(message.bot_id)?.name) ||
    (message.user ? userName(data, message.user) : "봇")
  );
}

/** 사람이면 프로필 사진, 봇이면 봇 아이콘(둘 다 있으면 사람 사진이 먼저). */
export function avatarPaths(
  data: ExportData,
  message: Pick<SlackMessage, "user" | "bot_id">,
) {
  const image = message.user
    ? data.users.get(message.user)?.profile?.image_72
    : undefined;
  const ext = image?.split("?")[0].match(/\.(\w{2,5})$/)?.[1] ?? "png";
  const botIcon = message.bot_id
    ? data.bots.get(message.bot_id)?.icon
    : undefined;
  return [image && `avatars/${message.user}.${ext}`, botIcon].filter(
    (p): p is string => !!p,
  );
}

/** DM·그룹 DM의 상대(사이드바 사진용). 그룹 DM은 이름 "mpdm-a--b--c-1"에서 찾는다. */
export function dmUsers(data: ExportData, c: SlackConversation): string[] {
  if (c.is_im) return c.user ? [c.user] : [];
  if (!c.is_mpim) return [];
  return (c.name ?? "")
    .replace(/^mpdm-/, "")
    .replace(/-\d+$/, "")
    .split("--")
    .map((n) => data.usersByName.get(n)?.id)
    .filter((id): id is string => !!id);
}

export function conversationLabel(data: ExportData, c: SlackConversation) {
  if (c.is_im) return userName(data, c.user);
  if (c.is_mpim) {
    // 그룹 DM 이름은 "mpdm-a--b--c-1" 모양이다.
    const names = (c.name ?? "")
      .replace(/^mpdm-/, "")
      .replace(/-\d+$/, "")
      .split("--");
    return names
      .map((n) =>
        data.usersByName.has(n)
          ? userName(data, data.usersByName.get(n)!.id)
          : n,
      )
      .join(", ");
  }
  return c.name ?? c.id;
}

// 폴더 안 파일 → blob URL. 같은 파일은 한 번만 만든다.
// ponytail: blob URL을 해제하지 않는다. 한 세션에서 아주 많은 파일을 열면 메모리가 늘어난다.
const urlCache = new WeakMap<Folder, Map<string, Promise<string | null>>>();
export function fileUrl(folder: Folder, path: string) {
  let cache = urlCache.get(folder);
  if (!cache) urlCache.set(folder, (cache = new Map()));
  let url = cache.get(path);
  if (!url) {
    url = folder
      .readBlob(path)
      .then(async (blob) => (blob ? URL.createObjectURL(isGzipped(path) ? await gunzip(blob) : blob) : null));
    cache.set(path, url);
  }
  return url;
}

/** undefined = 읽는 중, null = 없음 */
/** paths를 차례로 보고 처음 있는 파일(압축본 → 원본). undefined = 읽는 중, null = 없음 */
export function useFileUrl(
  folder: Folder,
  paths: string | string[] | undefined,
) {
  const [url, setUrl] = useState<string | null | undefined>();
  const key = [paths ?? []].flat().join("\n");
  useEffect(() => {
    let alive = true;
    setUrl(undefined);
    if (!key) return setUrl(null);
    (async () => {
      for (const path of key.split("\n")) {
        const next = await fileUrl(folder, path);
        if (next) return alive && setUrl(next);
      }
      if (alive) setUrl(null);
    })();
    return () => {
      alive = false;
    };
  }, [folder, key]);
  return url;
}

const KST = "Asia/Seoul";
export const dayKey = (ts: string) =>
  new Date(Number(ts) * 1000).toLocaleDateString("sv-SE", { timeZone: KST });
/** 슬랙처럼 "1월 2일 토요일". 올해가 아니면 연도를 붙인다. */
export const dayLabel = (ts: string) => {
  const sameYear = dayKey(ts).slice(0, 4) === dayKey(String(Date.now() / 1000)).slice(0, 4);
  return new Date(Number(ts) * 1000).toLocaleDateString("ko-KR", {
    timeZone: KST,
    year: sameYear ? undefined : "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  });
};
export const timeLabel = (ts: string) =>
  new Date(Number(ts) * 1000).toLocaleTimeString("ko-KR", {
    timeZone: KST,
    hour: "numeric",
    minute: "2-digit",
  });
/** 이어 쓴 메시지 왼쪽에 뜨는 시각. 오전·오후 없이 "11:50"(붙이면 좁은 칸에서 두 줄이 되어 메시지가 벌어진다). */
export const shortTime = (ts: string) => timeLabel(ts).replace(/^\S+\s/, "");
