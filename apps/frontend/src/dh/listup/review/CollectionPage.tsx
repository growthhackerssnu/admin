import { ExternalLink, RefreshCw } from "lucide-react";
import { formatStamp } from "@/lib/date";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { CompanyName } from "@/components/ui/company-logo";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import { LiveNumber } from "@/components/ui/live-number";
import { PageHeader } from "@/components/ui/page-header";
import { TableCell, TableRow } from "@/components/ui/table";
import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { WorkspaceTable } from "@/components/ui/workspace-table";
import { LoadingScreen } from "@/lib/LoadingScreen";
import { useState } from "react";
import { researchLabels, safeUrl, type Candidate, type CandidateCommand, type ReviewData } from "./contracts";
import "./collection.css";

const SHOW = 5;
const ROWS = 30;

/** 수집·조사 현황(/dh/discovery?view=collection). 검색(⌘K)으로 온다. 기업을 누르면 신규 기업 발굴에서 그 기업이 열린다. */
export function CollectionPage({ data, error, pending, change, onOpen }: {
  data?: ReviewData;
  error: string;
  pending: boolean;
  change: (candidate: Candidate, command: CandidateCommand) => Promise<boolean>;
  onOpen: (id: string) => void;
}) {
  const role = useAppRole();
  const [allRuns, setAllRuns] = useState(false);
  const [rows, setRows] = useState(ROWS);
  // 오류 → 조사 중 → 대기 → 완료 순(손볼 것이 위로).
  const order = { error: 0, running: 1, queued: 2, ready: 3 } as const;
  const companies = [...(data?.candidates ?? [])].sort((a, b) => order[a.researchStatus] - order[b.researchStatus]);
  const count = (...status: Candidate["researchStatus"][]) => companies.filter((c) => status.includes(c.researchStatus)).length;
  const runs = data?.runs ?? [];
  return (
    <AppShell role={role} current="dh">
      <main className="dh-collection">
        <PageHeader eyebrow="DH" title="수집·조사 현황" />
        {error && <p role="alert" className="dh-collection__error">{error}</p>}
        {!data || data.partial ? (!error && <LoadingScreen inline />) : (
          <>
            <dl className="dh-collection__counts">
              <div><dt>조사 대기·진행</dt><dd><LiveNumber value={count("queued", "running")} /></dd></div>
              <div><dt>조사 오류</dt><dd data-danger={count("error") > 0 || undefined}><LiveNumber value={count("error")} /></dd></div>
              <div><dt>조사 완료</dt><dd><LiveNumber value={count("ready")} /></dd></div>
            </dl>
            <section>
              <h2>수집</h2>
              {!runs.length && <p className="dh-collection__empty">수집 기록이 없어요.</p>}
              <Accordion type="multiple">
                {(allRuns ? runs : runs.slice(0, SHOW)).map((run) => (
                  <AccordionItem key={run.id} value={run.id}>
                    <AccordionTrigger>
                      <span className="dh-collection__run">
                        <span>{formatStamp(run.at)}</span>
                        <small>기업 {run.items.reduce((n, i) => n + i.names.length, 0)}곳</small>
                        {run.status !== "completed" && <WorkspaceStatus tone="warning">일부 오류</WorkspaceStatus>}
                      </span>
                    </AccordionTrigger>
                    <AccordionContent>
                      <ul className="dh-collection__items">
                        {run.items.map((item) => (
                          <li key={item.id}>
                            {safeUrl(item.url) ? (
                              <a href={safeUrl(item.url)} target="_blank" rel="noopener noreferrer">{item.title} <ExternalLink size={13} aria-hidden /></a>
                            ) : item.title}
                            {item.names.length > 0 && <p>{item.names.join(", ")}</p>}
                            {item.error && <p className="dh-collection__error">{item.error}</p>}
                          </li>
                        ))}
                      </ul>
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
              {runs.length > SHOW && <button type="button" className="sales-more" onClick={() => setAllRuns(!allRuns)}>{allRuns ? "접기" : `${runs.length - SHOW}번 더 보기`}</button>}
            </section>
            <section>
              <h2>조사</h2>
              <WorkspaceTable
                caption="기업별 조사"
                columns={[{ key: "company", label: "기업" }, { key: "status", label: "상태" }, { key: "retry", label: <span className="sr-only">다시 조사</span> }]}
                empty={!companies.length}
                emptyTitle="수집된 기업이 없어요."
              >
                {companies.slice(0, rows).map((c) => (
                  <TableRow key={c.id} data-nav-row style={{ cursor: "pointer" }} onClick={() => onOpen(c.id)}>
                    <TableCell className="ds-table-primary"><CompanyName name={c.name} domain={c.website} /></TableCell>
                    <TableCell>
                      <span className="dh-collection__status">
                        <WorkspaceStatus tone={c.researchStatus === "error" ? "danger" : c.researchStatus === "ready" ? "success" : "info"}>{researchLabels[c.researchStatus]}</WorkspaceStatus>
                        {c.error?.message && <small>{c.error.message}</small>}
                      </span>
                    </TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      {c.error?.retryable && <HeaderIconButton icon={RefreshCw} label="다시 조사" disabled={pending} onClick={() => void change(c, { type: "retry" })} />}
                    </TableCell>
                  </TableRow>
                ))}
              </WorkspaceTable>
              {companies.length > rows && <button type="button" className="sales-more" onClick={() => setRows(rows + ROWS)}>{companies.length - rows}곳 더 보기</button>}
            </section>
          </>
        )}
      </main>
    </AppShell>
  );
}
