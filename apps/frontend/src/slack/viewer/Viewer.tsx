import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Hash, Lock, Search, X } from "lucide-react";
import type { SlackConversation, SlackMessage } from "../types";
import { TooltipProvider } from "@/components/ui/tooltip";
import { conversationLabel, dmUsers, type ExportData } from "./data";
import { MessageList, type Target } from "./MessageList";
import { Avatar, isCompact, MessageView, useMrkdwnContext } from "./Message";
import { SearchPanel } from "./Search";

type Group = { title: string; items: SlackConversation[]; collapsed?: boolean };

function groups(data: ExportData): Group[] {
  const state = data.manifest.conversations;
  const visible = data.conversations
    .filter((c) => state[c.id]?.months.length)
    .sort(
      (a, b) =>
        Number(state[b.id]?.latestTs ?? 0) - Number(state[a.id]?.latestTs ?? 0),
    );
  const active = visible.filter((c) => !c.is_archived);
  return [
    {
      title: "채널",
      items: active.filter((c) => !c.is_im && !c.is_mpim),
    },
    {
      title: "다이렉트 메시지",
      items: active.filter((c) => c.is_im || c.is_mpim),
    },
    {
      title: "보관된 채널",
      items: visible.filter((c) => c.is_archived),
      collapsed: true,
    },
  ].filter((g) => g.items.length);
}

// 읽기 전용 슬랙 화면: 왼쪽 대화 목록, 가운데 메시지, 오른쪽 스레드·검색.
export function Viewer({ data }: { data: ExportData }) {
  const sidebar = useMemo(() => groups(data), [data]);
  const [selectedId, setSelectedId] = useState<string | undefined>(
    () => sidebar[0]?.items[0]?.id,
  );
  const [target, setTarget] = useState<Target>();
  const [thread, setThread] = useState<{
    parent: SlackMessage;
    focusTs?: string;
  }>();
  // 스레드를 열면 찾던 댓글이 보이는 자리로 내린다.
  const threadPane = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!thread?.focusTs) return;
    threadPane.current?.querySelector(`[data-ts="${thread.focusTs}"]`)?.scrollIntoView({ block: "center" });
  }, [thread]);
  const datePicker = useRef<HTMLInputElement>(null);
  const [searching, setSearching] = useState(false);
  const ctx = useMrkdwnContext(data);
  const selected = data.conversations.find((c) => c.id === selectedId);

  function open(id: string) {
    setSelectedId(id);
    setTarget(undefined);
    setThread(undefined);
  }

  function jumpToDate(date: string) {
    if (!selected || !date) return;
    // 그날 한국 시간 0시
    const ts = String((Date.parse(`${date}T00:00:00+09:00`) / 1000).toFixed(6));
    setTarget({ conversationId: selected.id, ts, nonce: Date.now() });
  }

  return (
    <TooltipProvider delayDuration={200}>
    <div className={`slk-viewer${thread || searching ? " slk-with-side" : ""}`}>
      <nav className="slk-sidebar" aria-label="대화 목록">
        <div className="slk-team">{data.manifest.team.name}</div>
        {sidebar.map((group) => (
          <details key={group.title} open={!group.collapsed}>
            <summary>{group.title}</summary>
            {group.items.map((c) => (
              <button
                key={c.id}
                type="button"
                className={c.id === selectedId ? "slk-active" : ""}
                onClick={() => open(c.id)}
              >
                <ConversationIcon data={data} conversation={c} />
                <span>{conversationLabel(data, c)}</span>
              </button>
            ))}
          </details>
        ))}
      </nav>

      <section className="slk-main">
        <header className="slk-header">
          <b className="slk-title">
            {selected && <ConversationIcon data={data} conversation={selected} />}
            <span>{selected ? conversationLabel(data, selected) : "대화를 고르세요"}</span>
          </b>
          {selected && (
            <span className="slk-date">
              <input ref={datePicker} type="date" tabIndex={-1} aria-hidden onChange={(e) => jumpToDate(e.target.value)} />
              <button type="button" className="slk-icon-button" aria-label="날짜로 이동" title="날짜로 이동" onClick={() => datePicker.current?.showPicker()}>
                <CalendarDays size={18} />
              </button>
            </span>
          )}
          <button
            type="button"
            className="slk-icon-button"
            aria-label="검색"
            title="검색"
            onClick={() => setSearching((v) => !v)}
          >
            <Search size={18} />
          </button>
        </header>
        {selected && (
          <MessageList
            key={selected.id}
            data={data}
            conversation={selected}
            target={target}
            onOpenThread={(parent, focusTs) => {
              setSearching(false);
              setThread({ parent, focusTs });
            }}
          />
        )}
      </section>

      {(thread || searching) && (
        <aside className="slk-side">
          <header className="slk-header">
            <b className="slk-title">
              {searching ? "검색" : "스레드"}
              {!searching && selected && <small>{conversationLabel(data, selected)}</small>}
            </b>
            <button
              type="button"
              className="slk-icon-button"
              aria-label="닫기"
              onClick={() =>
                searching ? setSearching(false) : setThread(undefined)
              }
            >
              <X size={18} />
            </button>
          </header>
          {searching ? (
            <SearchPanel
              data={data}
              onPick={(hit) => {
                setSelectedId(hit.conversationId);
                setTarget({
                  conversationId: hit.conversationId,
                  ts: hit.parent?.ts ?? hit.ts,
                  nonce: Date.now(),
                });
                if (hit.parent) {
                  setSearching(false);
                  setThread({ parent: hit.parent, focusTs: hit.ts });
                }
              }}
            />
          ) : (
            thread && (
              <div className="slk-messages" ref={threadPane}>
                <MessageView
                  data={data}
                  ctx={ctx}
                  message={thread.parent}
                  compact={false}
                />
                <div className="slk-reply-count">
                  {thread.parent.replies?.length ?? 0}개의 댓글
                </div>
                {thread.parent.replies?.map((reply, i, all) => (
                  <MessageView
                    key={reply.ts}
                    data={data}
                    ctx={ctx}
                    message={reply}
                    compact={isCompact(all[i - 1], reply)}
                    focused={reply.ts === thread.focusTs}
                    inThread
                  />
                ))}
              </div>
            )
          )}
        </aside>
      )}
    </div>
    </TooltipProvider>
  );
}

function ConversationIcon({ data, conversation: c }: { data: ExportData; conversation: SlackConversation }) {
  if (c.is_im || c.is_mpim) return <DmAvatar data={data} users={dmUsers(data, c)} />;
  return c.is_private || c.is_group ? <Lock size={16} aria-label="비공개 채널" /> : <Hash size={16} aria-hidden />;
}

// DM은 상대 사진, 그룹 DM은 두 사람 사진을 겹쳐서(슬랙처럼).
function DmAvatar({ data, users }: { data: ExportData; users: string[] }) {
  const others = users.filter((u) => u !== data.manifest.exportedBy);
  const shown = (others.length ? others : users).slice(0, 2);
  if (!shown.length) return <span className="slk-dm-dot" />;
  return (
    <span className={`slk-dm-avatars${shown.length > 1 ? " slk-dm-pair" : ""}`}>
      {shown.map((u) => (
        <Avatar key={u} data={data} message={{ user: u }} small />
      ))}
    </span>
  );
}
