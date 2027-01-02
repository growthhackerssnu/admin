import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ChevronRight, FileText } from "lucide-react";
import type { SlackFile, SlackMessage, SlackReaction } from "../types";
import { fileKind, savedFilePaths } from "../files";
import {
  avatarPaths,
  conversationLabel,
  dayLabel,
  messageAuthor,
  shortTime,
  timeLabel,
  useFileUrl,
  userName,
  type ExportData,
} from "./data";
import { Mrkdwn, type MrkdwnContext } from "./mrkdwn";
import { standardEmoji } from "./emoji";

function CustomEmoji({
  data,
  name,
  depth = 0,
}: {
  data: ExportData;
  name: string;
  depth?: number;
}): ReactNode {
  const entry = data.emoji[name];
  const alias = entry?.startsWith("alias:") ? entry.slice(6) : undefined;
  const url = useFileUrl(data.folder, entry && !alias ? entry : undefined);
  if (alias)
    return depth < 3 ? (
      <EmojiChar data={data} name={alias} depth={depth + 1} />
    ) : (
      `:${name}:`
    );
  return url ? (
    <img
      className="slk-emoji"
      src={url}
      alt={`:${name}:`}
      title={`:${name}:`}
    />
  ) : (
    `:${name}:`
  );
}

export function EmojiChar({
  data,
  name,
  depth = 0,
}: {
  data: ExportData;
  name: string;
  depth?: number;
}) {
  const char = standardEmoji(name);
  if (char) return <span title={`:${name}:`}>{char}</span>;
  return <CustomEmoji data={data} name={name} depth={depth} />;
}

export function useMrkdwnContext(data: ExportData): MrkdwnContext {
  return useMemo(
    () => ({
      me: data.manifest.exportedBy,
      userName: (id) => userName(data, id),
      userGroupName: (id) => data.userGroups.get(id) ?? null,
      channelName: (id) => {
        const c = data.conversations.find((x) => x.id === id);
        return c ? conversationLabel(data, c) : id;
      },
      emoji: (name) =>
        standardEmoji(name) || data.emoji[name] ? (
          <EmojiChar data={data} name={name} />
        ) : null,
      mention: (kind, id, node) => {
        const title = kind === "user" ? userCard(data, id) : groupTitle(data, id);
        if (!title) return node;
        // Viewer가 TooltipProvider 하나로 감싼다.
        return (
          <Tooltip>
            <TooltipTrigger asChild>{node}</TooltipTrigger>
            <TooltipContent className={kind === "user" ? "slk-mention-tip slk-profile-tip" : "slk-mention-tip"}>{title}</TooltipContent>
          </Tooltip>
        );
      },
    }),
    [data],
  );
}

// 사람 멘션: 슬랙처럼 프로필 사진과 이름(실명이 표시 이름과 다르면 아래에 같이).
function userCard(data: ExportData, id: string): ReactNode {
  const user = data.users.get(id);
  if (!user) return null;
  const real = user.profile?.real_name || user.real_name;
  const shown = userName(data, id);
  return (
    <span className="slk-profile">
      <Avatar data={data} message={{ user: id }} large />
      <span className="slk-profile-names">
        <b>{shown}</b>
        {real && real !== shown && <small>{real}</small>}
      </span>
    </span>
  );
}

// 그룹 멘션: 그룹 이름과 사람들. 예전 백업(사람 목록 없음)은 이름만.
function groupTitle(data: ExportData, id: string): ReactNode {
  const group = data.userGroupInfo.get(id);
  if (!group) return null;
  const names = (group.users ?? []).map((u) => userName(data, u));
  const head = `${group.name ?? group.handle}${names.length ? ` · ${names.length}명` : ""}`;
  if (!names.length) return head;
  const shown = names.slice(0, 12).join(", ");
  return (
    <>
      <b>{head}</b>
      <br />
      {names.length > 12 ? `${shown} 외 ${names.length - 12}명` : shown}
    </>
  );
}

export function Avatar({
  data,
  message,
  small,
  large,
}: {
  data: ExportData;
  message: Pick<SlackMessage, "user" | "bot_id">;
  small?: boolean;
  large?: boolean;
}) {
  const url = useFileUrl(data.folder, avatarPaths(data, message));
  const className = `slk-avatar${small ? " slk-avatar-small" : ""}${large ? " slk-avatar-large" : ""}`;
  // 사진이 없으면 이름 첫 글자(다른 화면의 동그란 아바타와 같게).
  const name = message.user ? userName(data, message.user) : (message.bot_id && data.bots.get(message.bot_id)?.name) || "";
  return url ? (
    <img className={className} src={url} alt="" />
  ) : (
    <span className={`${className} slk-avatar-empty`} aria-hidden>
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

// 슬랙처럼 답글 단 사람 사진(최대 5명) + "답글 N개" + 마지막 답글 시각
function RepliesBar({
  data,
  message,
  onOpen,
}: {
  data: ExportData;
  message: SlackMessage;
  onOpen: () => void;
}) {
  const replies = message.replies ?? [];
  const repliers = [
    ...new Map(
      replies.map((r) => [r.user ?? r.bot_id ?? r.username ?? r.ts, r]),
    ).values(),
  ].slice(0, 5);
  const last = replies[replies.length - 1];
  return (
    <button type="button" className="slk-replies" onClick={onOpen}>
      <span className="slk-reply-avatars">
        {repliers.map((r) => (
          <Avatar key={r.ts} data={data} message={r} small />
        ))}
      </span>
      <b>{replies.length}개의 댓글</b>
      {last && (
        <span className="slk-muted">
          마지막 댓글 {dayLabel(last.ts)}
        </span>
      )}
      <ChevronRight size={16} aria-hidden />
    </button>
  );
}

// 첨부는 화면 가까이 올 때만 읽는다 — 한 달 치 사진을 한꺼번에 폴더에서 읽으면 대화를 여는 게 느려진다.
function FileView({ data, file }: { data: ExportData; file: SlackFile }) {
  const [seen, setSeen] = useState(false);
  const spot = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = spot.current;
    if (!el || seen) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: "600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  if (!seen) return <span ref={spot} className="slk-file-spot" data-kind={fileKind(file)} />;
  return <LoadedFileView data={data} file={file} />;
}

function LoadedFileView({ data, file }: { data: ExportData; file: SlackFile }) {
  const missing = file.mode === "tombstone" || file.mode === "hidden_by_limit";
  const url = useFileUrl(
    data.folder,
    missing ? undefined : savedFilePaths(file),
  );
  const name = file.title || file.name || "파일";
  const excluded = data.manifest.fileOptions?.[fileKind(file)] === false;
  const [preview, setPreview] = useState(false);
  if (url && file.mimetype?.startsWith("image/"))
    // 누르면 새 탭 대신 화면 안 미리보기(Esc로 닫기)
    return (
      <>
        <button
          type="button"
          className="slk-image-wrap"
          onClick={() => setPreview(true)}
        >
          <img className="slk-image" src={url} alt={name} decoding="async" />
        </button>
        <Dialog open={preview} onOpenChange={setPreview}>
          <DialogContent
            className="slk-preview w-auto max-w-[calc(100vw-2rem)] sm:max-w-[calc(100vw-2rem)]"
            aria-describedby={undefined}
          >
            <DialogTitle className="sr-only">{name}</DialogTitle>
            <img src={url} alt={name} />
          </DialogContent>
        </Dialog>
      </>
    );
  if (url && file.mimetype?.startsWith("video/"))
    return <video className="slk-image" src={url} controls />;
  // 백업에 없는 파일은 슬랙 원본으로 연결한다(슬랙에 로그인돼 있어야 열린다).
  return (
    <a
      className={`slk-file${url ? "" : " slk-file-missing"}`}
      href={url ?? file.permalink}
      download={url ? file.name : undefined}
      target={url ? undefined : "_blank"}
      rel="noreferrer"
    >
      <FileText size={18} />
      <span>
        <b>{name}</b>
        <small>
          {url === null
            ? `${excluded ? "백업에서 제외한 파일" : "파일을 불러올 수 없음"}${file.permalink ? " · 슬랙에서 열기" : ""}`
            : (file.filetype ?? "").toUpperCase()}
        </small>
      </span>
    </a>
  );
}

// 슬랙처럼 "민아, 이준님이 :+1: 반응". 슬랙이 users를 일부만 줄 때는 나머지를 "외 N명"으로.
function ReactionChip({
  data,
  reaction,
}: {
  data: ExportData;
  reaction: SlackReaction;
}) {
  const users = reaction.users ?? [];
  const names = users.map((u) => userName(data, u)).join(", ");
  const rest = reaction.count - users.length;
  const title = (
    <span className="slk-reaction-tip">
      <span className="slk-reaction-tip-emoji">
        <EmojiChar data={data} name={reaction.name} />
      </span>
      <span>
        {names || "누군가"}
        {rest > 0 && ` 외 ${rest}명`}님이 :{reaction.name}: 반응
      </span>
    </span>
  );
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={users.includes(data.manifest.exportedBy) ? "slk-reaction slk-reaction-mine" : "slk-reaction"} tabIndex={0}>
            <span><EmojiChar data={data} name={reaction.name} /></span>
            {reaction.count}
          </span>
        </TooltipTrigger>
        <TooltipContent>{title}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

// 참여·나가기·주제 변경 같은 알림 줄은 흐리게, 이모지만 보낸 메시지는 크게(슬랙처럼).
const SYSTEM = /^(channel|group)_/;
const EMOJI_ONLY = /^(?:\s*:[^\s:<>`]+(?:::skin-tone-\d)?:){1,23}\s*$/;

// 사진 위의 작은 이름 줄: 한 장이면 파일 이름, 여럿이면 개수. 문서 하나는 카드에 이름이 있어 없다.
function filesLabel(files: SlackFile[]) {
  if (files.length > 1) return `파일 ${files.length}개`;
  return fileKind(files[0]!) === "files" ? null : files[0]!.title || files[0]!.name;
}

// 한 달치 메시지를 한 번에 그리므로, 달을 더 불러와도 이미 그린 메시지는 다시 그리지 않게 memo.
export const MessageView = memo(function MessageView({
  data,
  ctx,
  message,
  compact,
  focused,
  onOpenThread,
  onOpenBroadcastThread,
  newerReplies,
  inThread,
}: {
  data: ExportData;
  ctx: MrkdwnContext;
  message: SlackMessage;
  compact: boolean;
  focused?: boolean;
  onOpenThread?: (message: SlackMessage) => void;
  /** 채널에도 보낸 스레드 답글의 "스레드에 답글" 줄을 눌렀을 때(부모 ts) */
  onOpenBroadcastThread?: (threadTs: string, focusTs: string) => void;
  /** 채널에도 보낸 답글 뒤로 스레드에 댓글이 더 달렸으면 "최신 댓글 보기"를 보인다 */
  newerReplies?: boolean;
  /** 스레드 패널 안이면 "채널에도 보냄" 표시 */
  inThread?: boolean;
}) {
  const broadcast = message.subtype === "thread_broadcast";
  return (
    <div
      className={`slk-message${compact ? " slk-compact" : ""}${focused ? " slk-focused" : ""}`}
      data-ts={message.ts}
    >
      <div className="slk-gutter">
        {compact ? (
          <span className="slk-hover-time">{shortTime(message.ts)}</span>
        ) : (
          <Avatar data={data} message={message} />
        )}
      </div>
      <div className="slk-body">
        {broadcast && !inThread && (
          <button
            type="button"
            className="slk-broadcast"
            onClick={() =>
              message.thread_ts && onOpenBroadcastThread?.(message.thread_ts, message.ts)
            }
          >
            스레드에 댓글을 달았습니다:{" "}
            <span>
              {(message.root?.text ?? "").replace(/\s+/g, " ").slice(0, 80)}
            </span>
          </button>
        )}
        {!compact && (
          <div className="slk-meta">
            <b>{messageAuthor(data, message)}</b>
            {message.bot_id && <span className="slk-app">앱</span>}
            <span>{timeLabel(message.ts)}</span>
            {broadcast && inThread && (
              <span>채널에도 전송됨</span>
            )}
          </div>
        )}
        {message.text && (
          <div className={`slk-text${SYSTEM.test(message.subtype ?? "") ? " slk-system" : ""}${EMOJI_ONLY.test(message.text) ? " slk-jumbo" : ""}`}>
            <Mrkdwn text={message.text} ctx={ctx} />
            {message.edited && <span className="slk-edited"> (편집됨)</span>}
          </div>
        )}
        {!!message.files?.length && (
          <>
            {filesLabel(message.files) && <div className="slk-files-label">{filesLabel(message.files)}</div>}
            <div className="slk-files">
              {message.files.map((file) => (
                <FileView key={file.id} data={data} file={file} />
              ))}
            </div>
          </>
        )}
        {!!message.reactions?.length && (
          <div className="slk-reactions">
            {message.reactions.map((r) => (
              <ReactionChip key={r.name} data={data} reaction={r} />
            ))}
          </div>
        )}
        {newerReplies && message.thread_ts && (
          <button type="button" className="slk-newer" onClick={() => onOpenBroadcastThread?.(message.thread_ts!, message.ts)}>
            최신 댓글 보기
          </button>
        )}
        {!!message.replies?.length && onOpenThread && (
          <RepliesBar
            data={data}
            message={message}
            onOpen={() => onOpenThread(message)}
          />
        )}
      </div>
    </div>
  );
});

/** 채널에도 보낸 답글보다 뒤에 달린 댓글이 스레드에 있는지. 부모를 읽어 두지 않았으면 백업 때 받은 부모 정보로 본다. */
export function hasNewerReplies(message: SlackMessage, parent: SlackMessage | undefined) {
  if (message.subtype !== "thread_broadcast") return false;
  const latest = parent?.replies?.at(-1)?.ts ?? parent?.latest_reply ?? message.root?.latest_reply;
  return !!latest && Number(latest) > Number(message.ts);
}

/** 같은 사람이 5분 안에 이어 쓴 메시지는 이름·사진 없이 붙인다. */
export const isCompact = (
  previous: SlackMessage | undefined,
  message: SlackMessage,
) =>
  !!previous &&
  !previous.subtype &&
  !message.subtype &&
  previous.user === message.user &&
  Number(message.ts) - Number(previous.ts) < 5 * 60;
