import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { PersonName } from "@/components/ui/person-avatar";
import { LoadingScreen } from "../../lib/LoadingScreen";
import { pageLabel, splitSessions } from "../../lib/activity";
import { ApiClientError, listMemberActivity, type AdminMember, type MemberActivity } from "../lib/api";

const p = (n: number) => String(n).padStart(2, "0");
const dayOf = (at: string) => {
  const d = new Date(at);
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
};
const timeOf = (at: string) => {
  const d = new Date(at);
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
};

// 회원 한 명의 활동 기록(최근 180일, 최신순). 마스터만 연다.
export function MemberActivityDialog({
  token,
  member,
  onClose,
}: {
  token: string;
  member: AdminMember | null;
  onClose: () => void;
}) {
  const [items, setItems] = useState<MemberActivity[]>();
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function load(before?: string) {
    if (!member) return;
    setBusy(true);
    setError(undefined);
    try {
      const page = await listMemberActivity(token, member.id, before);
      setItems((prev) => (before ? [...(prev ?? []), ...page.items] : page.items));
      setNextBefore(page.nextBefore);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "활동 기록을 불러오지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    setItems(undefined);
    setNextBefore(null);
    void load();
  }, [member?.id]);

  // 접속 단위(30분 넘게 비면 새 세션). 최신순이라 첫 줄이 끝, 마지막 줄이 시작.
  const sessions = splitSessions(items ?? []).map((rows) => {
    const start = rows.at(-1)!.at;
    const end = rows[0]!.at;
    const minutes = Math.round((Date.parse(end) - Date.parse(start)) / 60_000);
    const pages = rows.filter((r) => r.type === "page_view").length;
    return { key: rows[0]!.id, rows, title: `${dayOf(start)} ${timeOf(start)}–${timeOf(end)}`, meta: `${minutes < 1 ? "1분 미만" : `${minutes}분`} · 페이지 ${pages} · 동작 ${rows.length - pages}` };
  });

  return (
    <Dialog open={member !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="member-activity" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>
            {member && <PersonName name={`${member.displayName} 활동 기록`} photo={member.photo} size={24} />}
          </DialogTitle>
        </DialogHeader>
        <div className="member-activity__body">
          {error ? (
            <p className="text-[var(--ds-danger-foreground)]">{error}</p>
          ) : !items ? (
            <LoadingScreen inline />
          ) : items.length === 0 ? (
            <p className="text-muted-foreground">최근 180일 동안 기록이 없어요.</p>
          ) : (
            sessions.map(({ key, rows, title, meta }, i) => (
              <details key={key} open={i === 0}>
                <summary className="member-activity__day">
                  {title} <span className="meta">{meta}</span>
                </summary>
                <ol>
                  {rows.map((e) => (
                    <li key={e.id} className="member-activity__row">
                      <span className="member-activity__time tabular-nums">{timeOf(e.at)}</span>
                      <Tag color={e.type === "action" ? "blue" : "default"}>{e.type === "action" ? "동작" : "페이지"}</Tag>
                      {/* 누르면 그 페이지로(동작이면 그 동작을 한 페이지로) 간다. */}
                      <Link to={e.path} onClick={onClose} className="member-activity__what">
                        <span>{e.type === "action" ? e.label : (e.title ?? pageLabel(e.path) ?? e.path)}</span>
                        <span className="meta">{e.path}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </details>
            ))
          )}
          {nextBefore && (
            <Button disabled={busy} onClick={() => void load(nextBefore)}>
              더 보기
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
