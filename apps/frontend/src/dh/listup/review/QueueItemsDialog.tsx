import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CompanyLogo } from "@/components/ui/company-logo";
import { PersonName } from "@/components/ui/person-avatar";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { LoadingScreen } from "@/lib/LoadingScreen";
import type { Candidate } from "./contracts";
import type { QueueItem, QueueItemKind } from "./liveRepository";
import { CandidateFacts } from "./UnifiedReviewPanel";

const titles: Record<QueueItemKind, string> = { researching: "조사 대기", assignable: "배정 가능", sent: "이번 분기 발송" };
const day = (at: string) => new Date(at).toLocaleDateString("ko-KR");
const errorText = (failure: unknown, fallback: string) => (failure instanceof Error ? failure.message : fallback);

/**
 * 대협 설정 '현재 검토 큐' 숫자를 누르면 뜨는 큰 모달. 왼쪽은 목록, 오른쪽은 고른 기업 —
 * 보낸 것이면 누가 누구에게 무엇을 보냈는지, 그리고 사전조사(검토 화면 오른쪽 칸과 같은 CandidateFacts).
 */
export function QueueItemsDialog({
  kind,
  total,
  onClose,
  loadItems,
  loadCandidate,
}: {
  kind: QueueItemKind | null;
  /** 숫자 칸에 보이던 수. 목록은 500건까지만 오니 제목은 이 수를 쓴다. */
  total: number;
  onClose: () => void;
  loadItems: (kind: QueueItemKind) => Promise<QueueItem[]>;
  loadCandidate: (id: string) => Promise<Candidate>;
}) {
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [picked, setPicked] = useState<QueueItem | null>(null);
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");

  useEffect(() => {
    if (!kind) return;
    setItems(null);
    setPicked(null);
    setError("");
    let live = true;
    loadItems(kind)
      .then((rows) => {
        if (!live) return;
        setItems(rows);
        setPicked(rows[0] ?? null);
      })
      .catch((failure) => live && setError(errorText(failure, "목록을 불러오지 못했어요.")));
    return () => { live = false; };
  }, [kind, loadItems]);

  useEffect(() => {
    setCandidate(null);
    setDetailError("");
    if (!picked?.candidateId) return;
    let live = true;
    loadCandidate(picked.candidateId)
      .then((row) => live && setCandidate(row))
      .catch((failure) => live && setDetailError(errorText(failure, "기업 정보를 불러오지 못했어요.")));
    return () => { live = false; };
  }, [picked, loadCandidate]);

  const keyOf = (item: QueueItem, index: number) => `${item.candidateId ?? item.name}-${item.at}-${index}`;

  return (
    <Dialog open={kind !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="uw-queue-items" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{kind ? `${titles[kind]} ${total.toLocaleString("ko-KR")}` : ""}</DialogTitle>
        </DialogHeader>
        {error ? <WorkspaceError message={error} /> : !items ? <LoadingScreen inline /> : (
          <div className="uw-queue-items-body">
            <ul className="uw-queue-items-list">
              {items.map((item, index) => (
                <li key={keyOf(item, index)}>
                  <button type="button" aria-current={item === picked || undefined} onClick={() => setPicked(item)}>
                    <CompanyLogo name={item.name} domain={item.website} size={28} />
                    <span>
                      <strong>{item.name}</strong>
                      <small>{item.sent ? `${item.sent.by.name} · ${day(item.at)}` : [item.source, day(item.at)].filter(Boolean).join(" · ")}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="uw-details uw-queue-items-detail">
              {picked && (
                <div className="uw-details-scroll">
                  <section>
                    <strong>{picked.name}</strong>
                    {picked.summary && <p>{picked.summary}</p>}
                  </section>
                  {picked.sent && (
                    <section>
                      <h3>보낸 메시지</h3>
                      <div className="uw-queue-items-sent">
                        <PersonName name={picked.sent.by.name} photo={picked.sent.by.photo} size={20} />
                        <span>→ {picked.sent.recipient} ({picked.sent.channel === "linkedin" ? "LinkedIn" : picked.sent.address}) · {day(picked.at)}</span>
                      </div>
                      {picked.sent.subject && <p><b>{picked.sent.subject}</b></p>}
                      <p className="uw-queue-items-message">{picked.sent.body}</p>
                    </section>
                  )}
                  {detailError ? <WorkspaceError message={detailError} /> : picked.candidateId && !candidate ? <LoadingScreen inline /> : candidate && <CandidateFacts candidate={candidate} />}
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
