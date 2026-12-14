import { LoadingScreen } from "@/lib/LoadingScreen";
import { TabBar, TabBarItem } from "@/components/ui/tab-bar";
import { toast } from "sonner";
import { LiveNumber } from "@/components/ui/live-number";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AppButton as Button } from "@/components/ui/app-button";
import { fetchOverview } from "./api";
import { NutContext, Notice, PlainSelect, prefetchPeriodProjects, today } from "./shared";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { FinanceOverview } from "./types";
import OverviewView from "./views/OverviewView";
import LedgerView from "./views/LedgerView";
import ClaimsView from "./views/ClaimsView";
import BudgetView, { NewPeriod } from "./views/BudgetView";
import ContractsView from "./views/ContractsView";
import SettingsView from "./views/SettingsView";
import TaxView from "./views/TaxView";
import RefundAccountsView from "./views/RefundAccountsView";
import { PageHeader } from "@/components/ui/page-header";

type View =
  | "overview"
  | "ledger"
  | "claims"
  | "budget"
  | "contracts"
  | "settings"
  | "accounts"
  | "corporate"
  | "vat"
  | "withholding";

// 사이드바의 NUT 세 항목: 재무 현황(요약·거래 내역·청구서) / 예산·운영(예산·프로젝트(팀 지원비 포함)·설정·환급 계좌) / 세금.
export type NutSection = "status" | "budget" | "tax";
const SECTION_TITLE: Record<NutSection, string> = { status: "학회비 사용 내역", budget: "예산", tax: "세금" };
const SECTION_VIEWS: Record<NutSection, View[]> = {
  status: ["overview", "ledger", "claims"],
  budget: ["budget", "contracts", "settings", "accounts"],
  tax: ["corporate", "vat", "withholding"],
};

function initialView(section: NutSection): View {
  const tab = new URLSearchParams(window.location.search).get("tab");
  // 세금이 한 화면이던 때의 링크(?tab=tax)는 첫 탭(법인세)으로 연다.
  // 팀별 지원비가 따로 있던 때의 링크(?tab=teams)는 팀 지원비가 들어간 프로젝트 탭으로 연다.
  const saved = (tab === "tax" ? "corporate" : tab === "teams" ? "contracts" : tab) as View | null;
  return saved && SECTION_VIEWS[section].includes(saved) ? saved : SECTION_VIEWS[section][0]!;
}

const NEW_PERIOD = "__new-period";
// 마지막으로 받은 NUT 데이터. 다른 앱에 갔다 와도 뼈대(스켈레톤) 대신 이걸 먼저 그리고 뒤에서 새로 받는다.
let cached: FinanceOverview | null = null;
const cachedFor = () => {
  const asked = new URLSearchParams(window.location.search).get("period");
  return cached && (!asked || asked === cached.period.id) ? cached : null;
};

export default function App({ section = "status" }: { section?: NutSection }) {
  const navigate = useNavigate();
  const [data, setData] = useState<FinanceOverview | null>(cachedFor);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(() => (cachedFor() ? initialView(section) : null));
  useEffect(() => {
    if (data) cached = data;
  }, [data]);
  // 같은 화면 안에서 주소로 옮겨 올 때(⌘K: 예산 > 환급 계좌) ?tab=을 다시 읽는다. ?project=면 그 프로젝트 편집기를 연다.
  const location = useLocation();
  const openProject = new URLSearchParams(location.search).get("project") ?? undefined;
  useEffect(() => {
    setView((current) => (current === null ? current : initialView(section)));
  }, [location.key, section]);
  const [creatingPeriod, setCreatingPeriod] = useState(false);

  const load = useCallback(async (periodId?: string) => {
    setError(null);
    try {
      const next = await fetchOverview(periodId);
      setData(next);
      setView((current) => current ?? initialView(section));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "NUT 데이터를 불러오지 못했어요.",
      );
    }
  }, [section]);

  useEffect(() => {
    void load(
      new URLSearchParams(window.location.search).get("period") ?? undefined,
    );
  }, [load]);

  // 프로젝트 탭이 있는 화면이면 그 목록을 미리 받아 둔다(탭을 누를 때 로딩·깜빡임 없이).
  const periodId = data?.period.id;
  useEffect(() => {
    if (periodId && SECTION_VIEWS[section].includes("contracts")) prefetchPeriodProjects(periodId);
  }, [periodId, section]);

  // 탭·반기를 주소에 남겨서 새로고침하거나 링크를 공유해도 같은 화면이 열리게 한다.
  useEffect(() => {
    if (!data || !view) return;
    const params = new URLSearchParams(window.location.search);
    params.set("tab", view);
    params.set("period", data.period.id);
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}?${params}`,
    );
  }, [data, view]);

  const run = useCallback(
    async (
      action: () => Promise<FinanceOverview>,
      success: ReactNode | ((next: FinanceOverview) => ReactNode),
    ) => {
      try {
        const next = await action();
        setData(next);
        // 바로 저장(칸을 벗어날 때)은 success를 null로 줘 안내를 띄우지 않는다.
        if (success !== null)
          toast.success(
            typeof success === "function" ? success(next) : success,
          );
        return next;
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : "저장하지 못했어요. 다시 시도하세요.",
        );
        return null;
      }
    },
    [],
  );

  const context = useMemo(
    () =>
      data && {
        data,
        run,
        isPastPeriod: data.period.end < today(),
      },
    [data, run],
  );

  if (error && !data)
    return (
      <div className="nut">
        <Notice
          tone="error"
          title="NUT를 열 수 없어요"
          description={error}
          action={<Button onClick={() => void load()}>다시 시도</Button>}
        />
      </div>
    );

  if (!data || !context || !view)
    return (
      <div className="nut"><LoadingScreen inline /></div>
    );

  const waiting = data.claims.filter((claim) =>
    data.viewer.canEdit
      ? claim.status === "review" || claim.status === "approved"
      : claim.mine && claim.status === "review",
  ).length;
  const allTabs: Array<{ id: View; label: string; badge?: number; total?: number }> = [
    { id: "overview", label: "요약" },
    // 개수는 그핵드인·프로젝트 탭처럼 탭 이름 옆에(본문에 "이번 반기 거래 N건"을 따로 쓰지 않는다).
    { id: "ledger", label: "거래 내역", total: data.ledger.length },
    // 청구서·설정·환급 계좌는 총무(와 admin)만 본다. 세금은 사이드바에서 회장단·총무만(roleNav TEAM_APPS.nutTax).
    ...(data.viewer.canEdit ? [{ id: "claims" as const, label: "청구서", badge: waiting || undefined }] : []),
    { id: "budget", label: "예산" },
    { id: "contracts", label: "프로젝트" },
    { id: "corporate", label: "법인세" },
    { id: "vat", label: "부가세" },
    { id: "withholding", label: "원천징수세" },
    ...(data.viewer.canEdit
      ? [
          { id: "settings" as const, label: "설정" },
          { id: "accounts" as const, label: "환급 계좌" },
        ]
      : []),
  ];
  const tabs = allTabs.filter((tab) => SECTION_VIEWS[section].includes(tab.id));
  // 못 보는 탭 주소(?tab=claims 등)로 들어오면 첫 탭을 연다.
  const current = tabs.some((tab) => tab.id === view) ? view : tabs[0]!.id;

  return (
    <NutContext.Provider value={context}>
      <div className="nut">
        {/* 머리는 HR 화면과 같은 꼴: 위 작은 글씨 영역(NUT) · 큰 글씨 페이지 이름 · 기간 고르기는 오른쪽. */}
        <PageHeader
          eyebrow="NUT"
          title={SECTION_TITLE[section]}
          actions={
            section === "tax" ? (
              // 세금은 반기가 아니라 회계연도로 본다 — TaxView가 회계연도 고르기를 이 자리에 넣는다(같은 위치).
              <span id="nut-period-slot" />
            ) : (
            <>
            {/* 기간 날짜는 고른 반기에 따라 바뀐다는 걸 보이게 고르기 바로 옆에 둔다. */}
            <LiveNumber title="고른 반기의 기간">
              <span className="nut-header__dates">
                {data.period.start.replaceAll("-", ".")} – {data.period.end.replaceAll("-", ".")}
              </span>
            </LiveNumber>
            <PlainSelect
              className="nut-period-select"
              value={data.period.id}
              aria-label="반기 선택"
              options={[
                // 반기 목록 맨 위: 새 반기(임기) 추가. 총무·admin만.
                ...(data.viewer.canEdit
                  ? [{ value: NEW_PERIOD, label: "+ 새 반기 추가" }]
                  : []),
                ...data.periods.map((period) => ({
                  value: period.id,
                  label: period.label,
                })),
              ]}
              onChange={(periodId) =>
                periodId === NEW_PERIOD
                  ? setCreatingPeriod(true)
                  : void load(periodId)
              }
            />
            </>
            )
          }
        />

        <Dialog open={creatingPeriod} onOpenChange={setCreatingPeriod}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>새 반기 추가</DialogTitle>
            </DialogHeader>
            <NewPeriod
              onClose={() => setCreatingPeriod(false)}
              onCreated={(id) => void load(id)}
            />
          </DialogContent>
        </Dialog>

        {context.isPastPeriod && (
          <Notice
            className="nut-past-banner"
            tone="info"
            title={`지난 반기(${data.period.label})를 보고 있어요. 고칠 수는 있지만 새 거래는 지금 반기에 기록하세요.`}
          />
        )}

        {tabs.length > 1 && (
          <TabBar indicator={`nut-${section}`} label="NUT 화면">
            {tabs.map((tab) => (
              <TabBarItem key={tab.id} active={current === tab.id} count={tab.badge || undefined} onClick={() => setView(tab.id)}>
                {tab.label}
                {tab.total !== undefined && <span className="ds-tab-bar__total">{tab.total}</span>}
              </TabBarItem>
            ))}
          </TabBar>
        )}

        <section className="nut-body">
          {current === "overview" && (
            <OverviewView
              onOpen={(next) => {
                // 요약에서 다른 항목(예산 등)으로 가는 링크는 그 항목 주소로 옮긴다.
                const target = (Object.keys(SECTION_VIEWS) as NutSection[]).find((key) => SECTION_VIEWS[key].includes(next));
                if (!target || target === section) setView(next);
                else navigate(`${target === "status" ? "/nut/overview" : `/nut/${target}`}?tab=${next}&period=${data.period.id}`);
              }}
            />
          )}
          {current === "ledger" && <LedgerView />}
          {current === "claims" && <ClaimsView />}
          {current === "budget" && <BudgetView />}
          {current === "contracts" && <ContractsView key={openProject} initialOpen={openProject} />}
          {current === "settings" && <SettingsView />}
          {(current === "corporate" || current === "vat" || current === "withholding") && (
            <TaxView kind={current} />
          )}
          {current === "accounts" && data.viewer.canEdit && (
            <RefundAccountsView />
          )}
        </section>
      </div>
    </NutContext.Provider>
  );
}
