import { formatStamp } from "@/lib/date";
import type { ReactNode } from "react";
import { useState } from "react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag } from "@/components/ui/app-tag";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Company, SendRecord } from "../models/outreach";
import { stageLabel } from "../models/policy";
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Status({
  company,
  cycleId,
}: {
  company: Company;
  cycleId: string;
}) {
  return <AppTag>{stageLabel(company, cycleId)}</AppTag>;
}
export function CompanyEvidence({ company: c }: { company: Company }) {
  const [source, setSource] = useState(false);
  const rows: [string, ReactNode][] = [
    ["제품·서비스", c.product],
    ["도메인", c.domain],
    ["판단 요약", c.reason],
    ["기존 컨택", c.history.at(-1) || "컨택 이력 없음"],
    [
      "조사 출처",
      <Button type="link" onClick={() => setSource(true)}>
        샘플 조사 근거 보기
      </Button>,
    ],
  ];
  return (
    <>
      <dl className="grid grid-cols-[max-content_1fr] overflow-hidden rounded-md border border-border text-sm [&>div:last-child>*]:border-b-0">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="border-b border-border bg-muted px-3 py-2 text-muted-foreground">
              {label}
            </dt>
            <dd className="m-0 border-b border-border px-3 py-2">{value}</dd>
          </div>
        ))}
      </dl>
      <Dialog open={source} onOpenChange={setSource}>
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>조사 근거</DialogTitle>
          </DialogHeader>
          <p>{c.reason}</p>
          <p className="muted">
            가상 기업의 샘플 근거입니다. 실제 연결 시 원문 URL과 조사 시점을
            제공합니다.
          </p>
          <DialogFooter>
            <Button onClick={() => setSource(false)}>닫기</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
export function Collaboration({ company: c }: { company: Company }) {
  return (
    <div className="hint">
      <strong>이전 협업 기록</strong>
      <p>
        {c.history
          .filter((x) => x.includes("협업 완료") || x.includes("후기"))
          .join(" · ") || "이전 협업 기록 확인"}
      </p>
      <Button disabled>학회 노션 · 지난 협업 자료</Button>
      <p className="meta">연결 방식 미정 · 진행 사유는 필요하지 않습니다.</p>
    </div>
  );
}
export function History({ company: c }: { company: Company }) {
  const [selected, setSelected] = useState<SendRecord>();
  return (
    <div className="stack">
      {c.sentRecords.map((r) => (
        <div className="contact row" key={r.id}>
          <div>
            <strong>{r.subject}</strong>
            <div className="meta">
              {r.recipient.name} · {formatStamp(r.time)}
            </div>
          </div>
          <Button onClick={() => setSelected(r)}>발송 내용 보기</Button>
        </div>
      ))}
      {!c.sentRecords.length && c.lastSentCycleId && (
        <Alert>
          <AlertTitle>과거 샘플의 발송 본문은 기록되지 않았습니다.</AlertTitle>
        </Alert>
      )}
      <ol className="m-0 grid list-none gap-3 border-l-2 border-border p-0 pl-4">
        {(c.history.length ? c.history : ["컨택 이력이 없습니다."])
          .slice()
          .reverse()
          .map((text, i) => (
            <li key={i}>{text}</li>
          ))}
      </ol>
      <Dialog
        open={!!selected}
        onOpenChange={(open) => !open && setSelected(undefined)}
      >
        <DialogContent
          className="sm:max-w-[760px]"
          aria-describedby={undefined}
        >
          <DialogHeader>
            <DialogTitle>발송한 메시지</DialogTitle>
          </DialogHeader>
          {selected && (
            <div>
              <p>
                {selected.recipient.name} · {selected.recipient.email}
              </p>
              <p>
                {selected.cycleName} ·{" "}
                {formatStamp(selected.time)}
              </p>
              <strong>{selected.subject}</strong>
              <p className="message-body">{selected.body}</p>
              <Alert>
                <AlertTitle>
                  발송 당시 스냅샷 · 읽기 전용 · 실제 발송 없음
                </AlertTitle>
              </Alert>
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setSelected(undefined)}>닫기</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
