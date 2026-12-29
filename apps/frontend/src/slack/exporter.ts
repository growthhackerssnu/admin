// 슬랙 백업 본체. 브라우저에서 돌고, 슬랙 클라이언트·폴더·파일 받기를 넘겨받아서 테스트가 쉽다.
//
// 이어 하기·동기화 규칙: 대화 하나를 다 받으면 manifest에 done을 남긴다. 끊긴 실행(finishedAt=null)을 다시 열면 done인
// 대화는 건너뛴다. 끝난 실행 다음에는 대화마다 마지막 메시지 30일 전부터만 다시 받는다.
// 그 30일 안의 스레드도 답글 수·마지막 답글이 저장본과 같으면 conversations.replies를 다시 부르지 않는다
// (replies는 스레드마다 한 번씩이라 분당 50회 제한에 걸려 동기화가 가장 느려지던 곳).
import {
  AUTH_ERRORS,
  paginate,
  SlackError,
  type SlackClient,
} from "./slackClient";
import { gzip, readJson, safeName, writeJson, type Folder } from "./folder";
import {
  compressedPath,
  compressImage,
  compressVideo,
  isMov,
  DEFAULT_FILE_OPTIONS,
  fileKind,
  filePath,
  gzipPath,
  savedFilePaths,
  type FileOptions,
} from "./files";
import type {
  BotInfo,
  ConversationState,
  SlackBotProfile,
  Manifest,
  SlackConversation,
  SlackFile,
  SlackMessage,
  SlackUser,
} from "./types";

// ponytail: 30일 넘은 스레드에 새로 달린 답글은 일반 동기화로는 못 받는다. 필요하면 "전체 다시 받기".
export const OVERLAP_SECONDS = 30 * 24 * 60 * 60;
const KST = 9 * 60 * 60 * 1000;

export type Progress = {
  phase: "meta" | "messages" | "done";
  index: number;
  total: number;
  name: string;
  messages: number;
  /** 끝난 대화 수(지난 실행에서 끝낸 것 포함) — 전체 진행률은 done/total */
  done?: number;
  /** 이번 실행에서 저장한 첨부 파일 수 */
  files?: number;
  /** 지금 하는 일: "메시지" | "스레드 답글" | "파일" */
  step?: string;
};

export type ExportOptions = {
  client: SlackClient;
  folder: Folder;
  /** 슬랙 파일 주소를 받아 내용을 돌려준다(백엔드 프록시 경유). */
  download: (url: string) => Promise<Blob>;
  full?: boolean;
  /** 받을 파일 종류와 사진 압축. 새 실행이면 manifest에 남겨서 이어 하기·동기화가 같은 설정을 쓴다. */
  fileOptions?: FileOptions;
  /** 사진 압축(테스트에서 바꿔 끼운다) */
  compress?: (blob: Blob) => Promise<Blob | null>;
  /** .mov를 mp4로(테스트에서 바꿔 끼운다) */
  compressMovie?: (blob: Blob) => Promise<Blob | null>;
  onProgress?: (progress: Progress) => void;
  signal?: AbortSignal;
};

export const monthKey = (ts: string) =>
  new Date(Number(ts) * 1000 + KST).toISOString().slice(0, 7);

// 그 달이 끝나는 시각(한국 시간 다음 달 1일 0시)의 슬랙 ts(초)
function monthEnd(month: string) {
  const [year, m] = month.split("-").map(Number);
  return (Date.UTC(year, m, 1) - KST) / 1000;
}

/** oldest 이전 메시지는 그대로 두고, 그 뒤는 새로 받은 것으로 바꾼다(그 사이 지워진 메시지는 빠진다). */
export function mergeWindow(
  existing: SlackMessage[],
  fetched: SlackMessage[],
  oldest: string | undefined,
) {
  const kept =
    oldest === undefined
      ? []
      : existing.filter((m) => Number(m.ts) < Number(oldest));
  return [...kept, ...fetched].sort((a, b) => Number(a.ts) - Number(b.ts));
}

const extension = (url: string, fallback: string) =>
  url.split("?")[0].match(/\.(\w{2,5})$/)?.[1] ?? fallback;

export const conversationName = (c: SlackConversation) =>
  c.name ?? c.user ?? c.id;

export async function runExport({
  client,
  folder,
  download,
  full = false,
  fileOptions,
  compress = compressImage,
  compressMovie = compressVideo,
  onProgress,
  signal,
}: ExportOptions): Promise<Manifest> {
  const auth = await client.call("auth.test");
  let manifest = await readJson<Manifest>(folder, "manifest.json");
  if (manifest && manifest.team.id !== auth.team_id) {
    throw new Error(
      `이 폴더는 다른 워크스페이스(${manifest.team.name})의 백업이에요.`,
    );
  }
  if (!manifest || manifest.finishedAt !== null) {
    // 새 실행. 지난 실행의 done은 지우고, 대화마다 받은 범위(latestTs, months)는 남긴다.
    const conversations: Record<string, ConversationState> = {};
    for (const [id, state] of Object.entries(manifest?.conversations ?? {}))
      conversations[id] = {
        latestTs: state.latestTs,
        months: state.months,
        done: false,
      };
    manifest = {
      version: 1,
      team: { id: auth.team_id, name: auth.team },
      exportedBy: auth.user_id,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      fullRun: full,
      fileOptions,
      conversations,
    };
  } else if (fileOptions) {
    manifest.fileOptions = fileOptions;
  }
  const run = manifest;
  const saveManifest = () => writeJson(folder, "manifest.json", run);
  await saveManifest();

  let fileCount = 0;
  // ponytail: 파일은 하나씩 받는다. 느리면 동시 4개 정도로.
  async function saveFile(path: string, url: string | undefined) {
    if (!url || (await folder.exists(path))) return;
    try {
      await folder.write(path, await download(url));
    } catch {
      // 지워졌거나 권한이 없는 파일. 뷰어가 "파일을 불러올 수 없음"으로 보여준다.
    }
  }

  // 첨부 파일: 고른 종류만, 사진은 압축본(.webp)으로. 이미 받은 것(원본이든 압축본이든)은 건너뛴다.
  const options = run.fileOptions ?? DEFAULT_FILE_OPTIONS;
  async function saveMessageFile(file: SlackFile) {
    const url = file.url_private_download ?? file.url_private;
    const kind = fileKind(file);
    if (!url || !options[kind]) return;
    for (const path of savedFilePaths(file))
      if (await folder.exists(path)) return;
    try {
      const blob = await download(url);
      // 사진은 "사진 압축"을 켰을 때만, .mov는 늘 mp4로.
      const video = isMov(file);
      const target = video || options.compressPhotos ? compressedPath(file) : null;
      const smaller = target ? await (video ? compressMovie : compress)(blob) : null;
      const gz = smaller ? null : gzipPath(file);
      if (gz) await folder.write(gz, await gzip(blob));
      else await folder.write(smaller ? target! : filePath(file), smaller ?? blob);
      fileCount += 1;
    } catch {
      // 지워졌거나 권한이 없는 파일. 뷰어가 "파일을 불러올 수 없음"으로 보여준다.
    }
  }

  // 예전 백업(평문 메시지·글 첨부)을 무손실 압축(.gz)으로 바꿔 둔다. 이미 바꾼 것은 건너뛴다.
  onProgress?.({ phase: "meta", index: 0, total: 0, name: "예전 백업 압축", messages: 0 });
  await compactFolder(folder, run, signal);

  onProgress?.({
    phase: "meta",
    index: 0,
    total: 0,
    name: "멤버·이모지·대화 목록",
    messages: 0,
  });
  const users = await paginate<SlackUser>(
    client,
    "users.list",
    {},
    "members",
    signal,
  );
  await writeJson(folder, "users.json", users);
  for (const user of users) {
    const url = user.profile?.image_72;
    if (url) await saveFile(`avatars/${user.id}.${extension(url, "png")}`, url);
  }

  const emoji = (await client.call("emoji.list")).emoji as Record<
    string,
    string
  >;
  // 슬랙에서 지운 이모지도 옛 메시지에 계속 보이게, 지난 백업의 목록에 지금 목록을 덮어 합친다.
  const emojiMap: Record<string, string> =
    (await readJson<Record<string, string>>(folder, "emoji.json")) ?? {};
  for (const [name, url] of Object.entries(emoji)) {
    if (url.startsWith("alias:")) emojiMap[name] = url;
    else {
      emojiMap[name] = `emoji/${safeName(name)}.${extension(url, "png")}`;
      await saveFile(emojiMap[name], url);
    }
  }
  // 예전 백업은 지운 이모지를 목록에서 뺐다. 그림이 남아 있으면 파일 이름으로 되살린다.
  const known = new Set(Object.keys(emojiMap).map(safeName));
  for (const file of await folder.list("emoji")) {
    const name = file.replace(/\.\w{2,5}$/, "");
    if (!known.has(name)) emojiMap[name] = `emoji/${file}`;
  }
  await writeJson(folder, "emoji.json", emojiMap);

  // 본문의 <!subteam^S…> 태그(@cm 같은 사용자 그룹)를 이름으로 보이려고. 예전 로그인(usergroups:read 없음)이면 건너뛴다.
  try {
    const groups = await client.call("usergroups.list", {
      include_disabled: true,
      include_users: true, // 멘션에 마우스를 올리면 그룹 사람들 이름을 보여 주려고
    });
    await writeJson(folder, "usergroups.json", groups.usergroups ?? []);
  } catch (error) {
    if (!(error instanceof SlackError) || AUTH_ERRORS.has(error.code))
      throw error;
  }

  const conversations = await paginate<SlackConversation>(
    client,
    "conversations.list",
    {
      types: "public_channel,private_channel,mpim,im",
      exclude_archived: false,
    },
    "channels",
    signal,
  );
  await writeJson(folder, "conversations.json", conversations);

  let messageCount = 0;
  const touchedFiles: string[] = [];
  // 끝난 대화 수(이어 하기면 지난번에 끝낸 대화부터 센다) — 진행률은 대화 단위 + 지금 대화 안의 진척.
  let doneCount = conversations.filter((c) => run.conversations[c.id]?.done).length;
  for (const [index, conversation] of conversations.entries()) {
    signal?.throwIfAborted();
    const state = (run.conversations[conversation.id] ??= {
      done: false,
      months: [],
    });
    if (state.done) continue;
    const progress = (messages: number, step = "메시지") =>
      onProgress?.({
        phase: "messages",
        index: index + 1,
        total: conversations.length,
        name: conversationName(conversation),
        messages,
        done: doneCount,
        files: fileCount,
        step,
      });
    progress(messageCount);
    try {
      const oldest =
        !run.fullRun && state.latestTs
          ? String(Number(state.latestTs) - OVERLAP_SECONDS)
          : undefined;
      // 다시 받는 범위의 저장본. 답글이 그대로인 스레드는 여기서 답글을 가져다 쓴다.
      const windowMonths = state.months.filter(
        (month) => oldest === undefined || monthEnd(month) > Number(oldest),
      );
      const saved = new Map<string, SlackMessage[]>();
      const savedByTs = new Map<string, SlackMessage>();
      if (!run.fullRun)
        for (const month of windowMonths) {
          const list =
            (await readJson<SlackMessage[]>(
              folder,
              `messages/${conversation.id}/${month}.json`,
            )) ?? [];
          saved.set(month, list);
          for (const m of list) savedByTs.set(m.ts, m);
        }
      const fetched = await paginate<SlackMessage>(
        client,
        "conversations.history",
        { channel: conversation.id, oldest },
        "messages",
        signal,
        (count) => progress(messageCount + count),
      );
      for (const message of fetched) {
        const before = savedByTs.get(message.ts);
        if (
          message.reply_count &&
          before?.replies &&
          before.reply_count === message.reply_count &&
          before.latest_reply === message.latest_reply
        ) {
          message.replies = before.replies;
        } else if (message.reply_count && message.thread_ts === message.ts) {
          const thread = await paginate<SlackMessage>(
            client,
            "conversations.replies",
            { channel: conversation.id, ts: message.ts },
            "messages",
            signal,
          );
          message.replies = thread.filter((reply) => reply.ts !== message.ts);
        }
        messageCount += 1 + (message.replies?.length ?? 0);
        if (message.reply_count) progress(messageCount, "스레드 답글");
      }

      for (const message of fetched) {
        for (const file of [message, ...(message.replies ?? [])].flatMap(
          (m) => m.files ?? [],
        )) {
          if (file.mode !== "tombstone" && file.mode !== "hidden_by_limit") {
            await saveMessageFile(file);
            progress(messageCount, "파일");
          }
        }
      }

      const byMonth = new Map<string, SlackMessage[]>();
      for (const message of fetched) {
        const key = monthKey(message.ts);
        byMonth.set(key, [...(byMonth.get(key) ?? []), message]);
      }
      const touched = new Set([...byMonth.keys(), ...windowMonths]);
      const months = new Set(state.months);
      for (const month of touched) {
        const path = `messages/${conversation.id}/${month}.json`;
        const existing =
          saved.get(month) ??
          (await readJson<SlackMessage[]>(folder, path)) ??
          [];
        touchedFiles.push(path);
        const merged = mergeWindow(existing, byMonth.get(month) ?? [], oldest);
        await writeJson(folder, path, merged);
        if (merged.length) months.add(month);
        else months.delete(month);
      }
      state.months = [...months].sort();
      const latest = fetched.reduce(
        (max, m) => (Number(m.ts) > Number(max) ? m.ts : max),
        state.latestTs ?? "0",
      );
      if (latest !== "0") state.latestTs = latest;
      delete state.error;
    } catch (error) {
      if (!(error instanceof SlackError) || AUTH_ERRORS.has(error.code)) {
        await saveManifest();
        throw error;
      }
      state.error = error.code;
    }
    state.done = true;
    doneCount += 1;
    await saveManifest();
  }

  // 봇 이름·아이콘. 봇 메시지 대부분은 bot_id만 갖고 있어서 bots.info로 찾아 bots.json에 둔다.
  // 받은 달 전체를 훑으므로 예전 백업도 다음 실행 때 채워진다. 이미 아는 봇은 다시 찾지 않는다.
  onProgress?.({
    phase: "meta",
    index: 0,
    total: 0,
    name: "봇 정보",
    messages: messageCount,
  });
  // bots.json이 이미 있으면 이번에 쓴 달만 훑는다(전체 훑기는 처음 한 번 — 달 파일이 수천 개라 느리다).
  const knownBots = await readJson<Record<string, BotInfo>>(folder, "bots.json");
  const bots = knownBots ?? {};
  const scan = knownBots
    ? touchedFiles
    : Object.entries(run.conversations).flatMap(([id, state]) =>
        state.months.map((month) => `messages/${id}/${month}.json`),
      );
  const unknown = new Map<string, SlackBotProfile | undefined>();
  for (const path of scan) {
    for (const message of (await readJson<SlackMessage[]>(folder, path)) ?? []) {
      for (const m of [message, ...(message.replies ?? [])]) {
        if (m.bot_id && !bots[m.bot_id] && !unknown.get(m.bot_id))
          unknown.set(m.bot_id, m.bot_profile);
      }
    }
  }
  for (const [id, embedded] of unknown) {
    signal?.throwIfAborted();
    let profile = embedded;
    if (!profile) {
      try {
        profile = (await client.call("bots.info", { bot: id })).bot;
      } catch (error) {
        if (!(error instanceof SlackError) || AUTH_ERRORS.has(error.code))
          throw error;
      }
    }
    const url =
      profile?.icons?.image_72 ??
      profile?.icons?.image_48 ??
      profile?.icons?.image_36;
    const icon = url
      ? `avatars/bots/${safeName(id)}.${extension(url, "png")}`
      : undefined;
    if (icon) await saveFile(icon, url);
    bots[id] = { name: profile?.name, icon };
  }
  await writeJson(folder, "bots.json", bots);

  run.finishedAt = new Date().toISOString();
  await saveManifest();
  onProgress?.({
    phase: "done",
    index: conversations.length,
    total: conversations.length,
    name: "",
    messages: messageCount,
  });
  return run;
}

/** 평문으로 저장된 메시지 달 파일과 글 첨부를 .gz로 바꾼다(무손실). 이미 .gz면 아무것도 안 한다. */
export async function compactFolder(folder: Folder, manifest: Manifest, signal?: AbortSignal) {
  for (const [id, state] of Object.entries(manifest.conversations))
    for (const month of state.months) {
      signal?.throwIfAborted();
      const path = `messages/${id}/${month}.json`;
      if (!(await folder.exists(path))) continue;
      const list = (await readJson<SlackMessage[]>(folder, path)) ?? [];
      await writeJson(folder, path, list); // .gz로 쓰고 평문은 지운다
      for (const m of list)
        for (const file of [...(m.files ?? []), ...(m.replies ?? []).flatMap((r) => r.files ?? [])]) {
          const gz = gzipPath(file);
          const plain = folder.remove && gz ? await folder.readBlob(filePath(file)) : null;
          if (!gz || !plain) continue;
          await folder.write(gz, await gzip(plain));
          await folder.remove!(filePath(file));
        }
    }
}
