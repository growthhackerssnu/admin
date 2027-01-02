import { LoadingScreen } from "@/lib/LoadingScreen";
import "@/design-system/workspace.css";
import "@/design-system/globals.css";
import "../listup/review/crm.css";
import "./sales.css";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { PersonName } from "@/components/ui/person-avatar";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import { PageHeader } from "@/components/ui/page-header";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { CompanyLogo } from "@/components/ui/company-logo";
import { EngagementDialog } from "../listup/review/CrmDialogs";
import { SeasonPicker, GoalCard, SalesTabs } from "./SalesParts";
import { meetingLabel, salesPath } from "./salesApi";
import { useIsExternalLead, useSales } from "./useSales";

// ① 이번 주 — 대외협력 → 수주 관리의 첫 탭(파이프라인·재컨택할 곳과 함께). 시즌 목표와 이번 주 미팅.
// "할 일"(다음 할 일·완료·메일 보내기 버튼)은 2026-12-03에 없앴다 — 단계는 파이프라인과 컨택 상세에서 옮긴다.
export function SalesHome() {
  const role = useAppRole();
  const { api, board, error, reload, season, pickSeason, people } = useSales();
  const [adding, setAdding] = useState(false);
  const canManage = useIsExternalLead();

  return (
    <AppShell role={role} current="dhSales">
      <main className="sales-page">
        <PageHeader
          eyebrow="DH"
          title="수주 관리"
          actions={
            <div className="sales-actions">
              {board && <SeasonPicker seasons={board.seasons} value={board.season} onChange={pickSeason} />}
              <HeaderIconButton icon={Plus} label="컨택 추가" disabled={!people} onClick={() => setAdding(true)} />
            </div>
          }
        />
        <SalesTabs current="home" season={season} />
        {error && <WorkspaceError message={error} onRetry={() => void reload()} />}
        {!board && !error && <LoadingScreen inline />}
        {board && (
          <>
            <GoalCard
              compact
              board={board}
              onSaveSettings={canManage ? async (next) => {
                try {
                  await api.saveSettings(next);
                  toast.success("목표를 바꿨어요.");
                  await reload();
                } catch (failure) {
                  toast.error(failure instanceof Error ? failure.message : "저장하지 못했어요.");
                  throw failure;
                }
              } : undefined}
            />
            <section className="sales-card sales-side-card" aria-label="이번 주 미팅">
              <h2>이번 주 미팅</h2>
              {!board.meetings.length && <p className="sales-muted">이번 주 미팅이 없어요.</p>}
              {board.meetings.map((m) => {
                const d = new Date(m.occurredAt);
                return (
                  <Link key={m.id} to={salesPath.deal(m.company.id, m.engagementId)} className="sales-meeting">
                    <div className="sales-meeting-day">
                      <span>{"일월화수목금토"[d.getDay()]}</span>
                      <strong>{d.getDate()}</strong>
                    </div>
                    <div className="sales-meeting-body">
                      <strong className="sales-meeting-company" title={m.company.name}>
                        <CompanyLogo name={m.company.name} domain={m.company.domain} size={20} />
                        <span className="sales-ellipsis">{m.company.name} · {meetingLabel(m.occurredAt).split(" ").pop()}</span>
                      </strong>
                      <span className="sales-muted">
                        {m.attendees.length || m.owner ? (
                          <PersonName size={16} photo={m.personId && board.photos?.[m.personId]} name={m.attendees.length ? `${m.attendees[0]}${m.attendees.length > 1 ? ` 외 ${m.attendees.length - 1}명` : ""}` : m.owner!} />
                        ) : "참석자 미정"}
                      </span>
                      <span className="sales-when" data-tone={m.researcher ? "success" : "danger"}>{m.researcher ? <>사전조사 <PersonName size={16} photo={m.researcherId && board.photos?.[m.researcherId]} name={m.researcher} /></> : "사전조사 담당자 없음"}</span>
                    </div>
                  </Link>
                );
              })}
            </section>
          </>
        )}
      </main>
      {people && (
        <EngagementDialog
          open={adding}
          onOpenChange={setAdding}
          api={api.crm}
          members={people.members}
          actor={people.me}
          searchCompanies={(q) => api.searchCompanies(q)}
          onCreated={() => void reload()}
        />
      )}
    </AppShell>
  );
}

