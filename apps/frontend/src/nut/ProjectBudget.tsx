import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { LoadingScreen } from "@/lib/LoadingScreen";
import { contractApi, fetchOverview } from "./api";
import { NutContext, today, usePeriodProjects, useNut, projectName, projectSubtitle } from "./shared";
import type { FinanceOverview, ProjectContract } from "./types";
import { EditorBody, ProjectRow, ReceiptControl, receiptRequest, type ReceiptChoice, type Row } from "./views/ContractsView";
import "./nut.css";

// 프로젝트 페이지의 "예산 현황" 탭: NUT > 프로젝트의 그 프로젝트 줄과 편집 칸(금액·입금, 팀 지원비, 쓴 내역).
// 프로젝트 분기가 속한 반기의 NUT 데이터를 읽는다(1·2Q 상반기, 3·4Q 하반기). NUT를 못 보는 사람이면 onDenied.

/** "26-4Q", "25-3Q Side" → 반기 id "2026-2h". 분기를 모르면 null. */
export function periodOfQuarter(label: string | null): string | null {
  const m = /^(\d{2})-([1-4])Q/.exec(label ?? "");
  if (!m) return null;
  return `20${m[1]}-${Number(m[2]) <= 2 ? "1h" : "2h"}`;
}

const sameId = (a: string | null, b: string) => (a ?? "").replace(/-/g, "") === b.replace(/-/g, "");

export default function ProjectBudget({ notionPageId, quarter, onDenied }: { notionPageId: string; quarter: string | null; onDenied: () => void }) {
  const periodId = periodOfQuarter(quarter);
  const [data, setData] = useState<FinanceOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [noPeriod, setNoPeriod] = useState(false);

  useEffect(() => {
    if (!periodId) return;
    let alive = true;
    fetchOverview(periodId).then(
      (next) => alive && setData(next),
      (err: unknown) => {
        if (!alive) return;
        const status = (err as { status?: number }).status;
        if (status === 401 || status === 403) onDenied();
        else if (status === 404) setNoPeriod(true);
        else setError(err instanceof Error ? err.message : "예산을 불러오지 못했어요.");
      },
    );
    return () => {
      alive = false;
    };
  }, [periodId, onDenied]);

  const run = useCallback(async (action: () => Promise<FinanceOverview>, success: ReactNode | ((next: FinanceOverview) => ReactNode)) => {
    try {
      const next = await action();
      setData(next);
      if (success !== null) toast.success(typeof success === "function" ? success(next) : success);
      return next;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "저장하지 못했어요. 다시 시도하세요.");
      return null;
    }
  }, []);
  const context = useMemo(() => data && { data, run, isPastPeriod: data.period.end < today() }, [data, run]);

  if (!periodId) return <p className="nut-empty">분기가 없는 프로젝트라 예산을 볼 수 없어요.</p>;
  if (noPeriod) return <p className="nut-empty">이 분기는 NUT 기록이 없어요.</p>;
  if (error) return <p className="nut-negative">{error}</p>;
  if (!context) return <LoadingScreen inline />;
  return (
    <NutContext.Provider value={context}>
      <Budget notionPageId={notionPageId} />
    </NutContext.Provider>
  );
}

function Budget({ notionPageId }: { notionPageId: string }) {
  const { data, run } = useNut();
  const projects = usePeriodProjects();
  if (projects.error) return <p className="nut-negative">{projects.error}</p>;
  if (!projects.list) return <LoadingScreen inline />;
  const project = projects.list.find((p) => sameId(p.notionPageId, notionPageId));
  if (!project) return <p className="nut-empty">NUT에 이 프로젝트가 없어요.</p>;

  const contract = data.contracts.find((row) => row.pastProjectId === project.id);
  const listed = new Set(projects.list.map((p) => p.id));
  const unlinkedTeams = data.accountingSummaries.filter(
    (team) => team.scope === "project" && (!team.pastProjectId || !listed.has(team.pastProjectId)),
  );
  const setReceipt = (target: ProjectContract, choice: ReceiptChoice, date?: string) => {
    const request = receiptRequest(choice, data.period.id, data.period, date);
    void run(() => contractApi.moveReceipt(data.period.id, target.id, request.target, request.receivedOn), "입금 상태를 바꿨어요.");
  };
  const row: Row = {
    key: project.id,
    company: projectName(project),
    subtitle: projectSubtitle(project),
    quarter: project.label,
    project,
    contract,
    team: data.accountingSummaries.find((t) => t.pastProjectId === project.id),
    open: () => {},
  };
  return (
    <div className="nut nut-contracts nut-budget">
      <div className="nut-proj-table" role="table" aria-label="예산 현황">
        <div className="nut-proj-row nut-proj-row--head nut-proj-row--noname" role="row">
          <span role="columnheader">입금액</span>
          <span role="columnheader">입금</span>
          <span role="columnheader">남은 지원비</span>
        </div>
        <ProjectRow
          noName
          row={row}
          readOnly
          status={contract && data.viewer.canEdit ? <ReceiptControl contract={contract} periodId={data.period.id} onPick={(choice) => setReceipt(contract, choice)} /> : undefined}
        />
      </div>
      {/* 고치는 칸은 총무·admin만(NUT에서도 줄을 눌러 여는 건 그들뿐이다). */}
      {data.viewer.canEdit && (
        <div className="nut-proj-inline">
          <EditorBody meta={false} project={project} unlinkedTeams={unlinkedTeams} onClose={() => {}} shown={(c) => c} onReceipt={setReceipt} />
        </div>
      )}
    </div>
  );
}
