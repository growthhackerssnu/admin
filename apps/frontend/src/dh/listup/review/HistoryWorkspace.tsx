import { PersonName, RoundAvatar } from "@/components/ui/person-avatar";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Search, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { ListFilter } from "@/components/ui/list-filter";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { TableCell, TableRow } from "@/components/ui/table";
import { WorkspaceTable } from "@/components/ui/workspace-table";
import { DataTablePagination } from "@/components/ui/data-table-pagination";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { WorkspaceDisclosure } from "@/components/ui/workspace-disclosure";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import {
  WorkspaceStatus,
  type WorkspaceTone,
} from "@/components/ui/workspace-status";
import { WorkspaceIconButton } from "@/components/ui/workspace-icon-button";
import { Skeleton } from "@/components/ui/skeleton";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { PageHeader } from "@/components/ui/page-header";
import { PrioritySelect, SalesLensSwitch, SalesTabs } from "../../sales/SalesParts";
import { CompanyProfile } from "../../sales/CompanyProfile";
import { safeUrl } from "./contracts";
import {
  canRecordReply,
  collaborationCompany,
  outcomeLabels,
  projectLabels,
  sendOutreachId,
  type Outcome,
  type HistoryCompany,
  type HistoryData,
  type HistoryKind,
  type HistoryCommand,
  type HistoryProject,
  type HistoryRepository,
  type HistoryFilters as Filters,
  type HistorySend,
  type PipelineCard,
  pipelineStageLabel,
  SavedHistoryRefreshError,
} from "./historyContracts";
import { PipelineBoard, type BoardFilters } from "./PipelineBoard";
import type { HistoryTab } from "./historyNavigation";
import { ReplyStatusSection } from "./ReplyStatusSection";
import type { ReplyRecordInput } from "./replyStatus";
import { HistoryComposer, type ComposerForms } from "./HistoryComposer";
import {
  HistoryProjectForm,
  type ProjectFormMemory,
} from "./HistoryProjectForm";
import { ProjectCreateForm } from "../../../projects/components/ProjectCreateForm";
import type { CreateProjectPayload } from "../../../projects/lib/projectForm";
import { CompanyCrmPanel } from "./CompanyCrmPanel";
import { CrmAgenda } from "./CrmAgenda";
import "./history-workspace.css";

// 만들기 폼 본문 → 목업 저장소도 알아듣는 이력 프로젝트(실서버는 command.create를 그대로 보낸다).
function historyProjectFromPayload(payload: CreateProjectPayload): HistoryProject {
  return {
    id: crypto.randomUUID(),
    title: payload.title,
    year: payload.year,
    quarter: payload.quarter,
    status: payload.status,
    summary: payload.summary ?? "",
    ownerName: "",
    contactName: "",
    resultUrl: payload.resultUrl ?? "",
    version: 0,
    sourceOutreachId: payload.sourceOutreachId,
    expectedSourceOutreachVersion: payload.expectedSourceOutreachVersion,
  };
}

const initialFilters = (): Filters => ({
  query: "",
  outcome: "all",
  quarter: "all",
  owner: "all",
  work: "all",
  sort: "recent",
  page: 1,
});
const savedNotices: Partial<Record<HistoryCommand["type"], string>> = {
  purpose: "연락 목적을 저장했습니다.",
  recipient: "수신자를 저장했습니다.",
  draft: "수정한 메시지를 저장했습니다.",
  project: "프로젝트를 저장했습니다.",
  send: "발송 완료를 기록했습니다.",
  outcome: "회신 상태를 기록했습니다.",
};
export interface HistoryMemory {
  forms: ComposerForms;
  projects: Record<string, ProjectFormMemory>;
  filters: Record<HistoryKind, Filters>;
  scroll: Record<HistoryKind, { top: number; left: number }>;
  selected: Record<HistoryKind, string | null>;
  cursors: Record<HistoryKind, (string | null)[]>;
  /** 기업 목록은 표가 기본이고, 예전 기업 관리 보드(기업 단계별)로 바꿀 수 있다. */
  layout: "board" | "table";
  board: BoardFilters;
}
export const createHistoryMemory = (): HistoryMemory => ({
  forms: {},
  projects: {},
  filters: {
    "contact-history": initialFilters(),
    "collaboration-history": initialFilters(),
  },
  scroll: {
    "contact-history": { top: 0, left: 0 },
    "collaboration-history": { top: 0, left: 0 },
  },
  selected: { "contact-history": null, "collaboration-history": null },
  cursors: { "contact-history": [null], "collaboration-history": [null] },
  layout: "table",
  board: { owner: "all", industry: "all", focus: null },
});
function Status({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: WorkspaceTone;
}) {
  return <WorkspaceStatus tone={tone}>{label}</WorkspaceStatus>;
}
const outcomeTone = (outcome?: Outcome | null): WorkspaceTone =>
  outcome === "won"
    ? "success"
    : outcome === "rejected"
      ? "danger"
      : outcome === "in_discussion"
        ? "info"
        : "neutral";
function latestProject(company: HistoryCompany) {
  if (company.list) return company.list.latestProject;
  return [...company.projects].sort(
    (a, b) =>
      (b.year ?? 0) * 4 +
      (b.quarter ?? 0) -
      ((a.year ?? 0) * 4 + (a.quarter ?? 0)),
  )[0];
}
const quarterLabel = (q: string) =>
  /^\d{4}-Q[1-4]$/.test(q) ? q.replace("-Q", "년 ") + "분기" : q;
const dateLabel = (date?: string) =>
  date ? new Date(date).toLocaleDateString("ko-KR") : "—";
function previousSend(company: HistoryCompany) {
  if (company.list) return company.list.previousContact;
  return company.sends.find((send) => send.id !== company.work?.sent?.id);
}

const emptyProfile = { summary: null, website: null, domain: null, industries: [], researchedAt: null, missing: [], claims: [], sources: [] };
// 목록의 수주 단계(가장 최근 컨택). 시즌 보드의 칸 이름과 맞춘다.
const dealStageLabels: Record<string, string> = {
  candidate: "발굴",
  contacted: "연락함",
  discussing: "논의 중",
  won: "확정",
  completed: "프로젝트 완료",
  closed: "무산",
};
const dealStageTone = (stage: string | null): WorkspaceTone =>
  stage === "won" || stage === "completed" ? "success" : stage === "closed" ? "danger" : stage === "discussing" ? "info" : "neutral";

// A drawer opened within this window of its last fetch (or prefetch) skips the network.
const DETAIL_MAX_AGE_MS = 60_000;

export function HistoryWorkspace({
  kind,
  repository,
  memory,
  onTabChange,
  selectedId,
  onSelect,
  scenario = "",
}: {
  kind: HistoryKind;
  repository: HistoryRepository;
  memory: HistoryMemory;
  onTabChange: (tab: HistoryTab) => void | boolean | Promise<void | boolean>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  scenario?: string;
}) {
  const role = useAppRole();
  const [data, setData] = useState<HistoryData>();
  const [loading, setLoading] = useState(repository.mode !== "unavailable");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [detail, setDetail] = useState<HistoryCompany>();
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [refreshFailure, setRefreshFailure] = useState(false);
  const [filters, setFilters] = useState(memory.filters[kind]);
  const [mode, setMode] = useState<"detail" | "compose" | "project">("detail");
  const [project, setProject] = useState<HistoryProject>();
  const [addingProject, setAddingProject] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(Boolean(selectedId));
  const [layout, setLayout] = useState(
    repository.loadPipeline ? memory.layout : "table",
  );
  // 예전 재수주 링크(collaboration-history)는 보드의 "프로젝트한 기업"으로 연다.
  const [boardFilters, setBoardFilters] = useState<BoardFilters>(() =>
    kind === "collaboration-history" && !memory.board.focus
      ? { ...memory.board, focus: "projects" }
      : memory.board,
  );
  const [boardRefresh, setBoardRefresh] = useState(0);
  const [importingNotion, setImportingNotion] = useState(false);
  // 노션 "프로젝트 수주 현황"을 지금 가져온다(평소엔 10분마다 자동). 팀장·관리자만.
  const importFromNotion = async () => {
    if (!repository.crm) return;
    setImportingNotion(true);
    try {
      const r = await repository.crm.importFromNotion();
      const made = [
        r.companiesCreated && `기업 ${r.companiesCreated}곳 추가`,
        r.engagementsCreated && `컨택 ${r.engagementsCreated}건 추가`,
        r.engagementsLinked && `기존 컨택 ${r.engagementsLinked}건 연결`,
        r.engagementsUpdated && `${r.engagementsUpdated}건 갱신`,
      ].filter(Boolean);
      toast.success(`노션 ${r.rows}행을 확인했습니다. ${made.length ? made.join(", ") : "바뀐 내용은 없습니다"}.`);
      if (r.errors.length) toast.error(`노션 ${r.errors.length}행을 가져오지 못했습니다: ${r.errors.map((e) => e.title).join(", ")}`);
      setBoardRefresh((n) => n + 1);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "노션에서 가져오지 못했습니다.");
    } finally {
      setImportingNotion(false);
    }
  };
  const [openCard, setOpenCard] = useState<PipelineCard>();
  const scroll = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  const busy = useRef(false);
  const requestNumber = useRef(0);
  const savedCompany = useRef<string>();
  const live = repository.mode === "live";
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const searchCompanies = useCallback(
    (query: string) =>
      repository.searchCompanies?.(query) ?? Promise.resolve([]),
    [repository],
  );
  const fetchCompany = useCallback(
    (id: string) =>
      repository.loadCompany
        ? repository.loadCompany(id)
        : Promise.reject(new Error("기업 조회를 사용할 수 없습니다.")),
    [repository],
  );
  const load = useCallback(async () => {
    if (repository.mode === "unavailable") return;
    const request = ++requestNumber.current;
    setLoading(true);
    setError("");
    try {
      if (!live && scenario === "error")
        throw new Error("이력 자료를 불러오지 못했습니다.");
      const current = filtersRef.current;
      const result = await repository.load({
        kind,
        filters: current,
        cursor: memory.cursors[kind][current.page - 1],
      });
      if (alive.current && request === requestNumber.current) {
        setData(
          !live && scenario === "empty"
            ? { ...result, companies: [] }
            : !live && scenario === "no-round"
              ? { ...result, round: null }
              : result,
        );
        void repository.prefetchCompanies?.(
          result.companies.map((c) => c.id),
          DETAIL_MAX_AGE_MS,
        );
      }
      return true;
    } catch (e) {
      if (alive.current && request === requestNumber.current)
        setData((previous) =>
          previous ? { ...previous, companies: [], page: undefined } : previous,
        );
      if (alive.current && request === requestNumber.current)
        setError(
          e instanceof Error ? e.message : "자료를 불러오지 못했습니다.",
        );
      return false;
    } finally {
      if (alive.current && request === requestNumber.current) setLoading(false);
    }
  }, [repository, scenario, live, kind, memory]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      requestNumber.current++;
    };
  }, []);
  useEffect(() => {
    const timer = setTimeout(
      () => void load(),
      live && filters.query ? 300 : 0,
    );
    return () => {
      clearTimeout(timer);
      requestNumber.current++;
    };
  }, [load, live ? filters : null]);
  const loadDetail = useCallback(async () => {
    if (!selectedId || !repository.loadCompany) return;
    setDetailLoading(true);
    setDetailError("");
    try {
      const company = await repository.loadCompany(selectedId);
      if (alive.current) {
        setDetail(company);
        setRefreshFailure(false);
      }
    } catch (e) {
      if (alive.current)
        setDetailError(
          e instanceof Error ? e.message : "기업 이력을 불러오지 못했습니다.",
        );
    } finally {
      if (alive.current) setDetailLoading(false);
    }
  }, [repository, selectedId]);
  useEffect(() => {
    if (!live || !selectedId || !repository.loadCompany) return;
    let active = true;
    // Show a cached copy immediately and refresh behind it; only a miss shows the loading state.
    const cached = repository.getCompany?.(selectedId);
    setDetail(cached);
    setDetailLoading(!cached);
    setDetailError("");
    void repository
      .loadCompany(selectedId, { maxAge: DETAIL_MAX_AGE_MS })
      .then((c) => {
        if (active) setDetail(c);
      })
      .catch((e) => {
        if (active && !cached)
          setDetailError(
            e instanceof Error ? e.message : "기업 이력을 불러오지 못했습니다.",
          );
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [repository, selectedId, live]);
  const retry = async () => {
    if (!(await load())) return;
    if (refreshFailure && savedCompany.current && repository.loadCompany) {
      try {
        const company = await repository.loadCompany(savedCompany.current);
        if (alive.current) {
          if (selectedId === company.id) setDetail(company);
          setRefreshFailure(false);
          setError("");
        }
      } catch (e) {
        if (alive.current)
          setError(
            e instanceof Error ? e.message : "저장된 자료를 다시 조회해주세요.",
          );
      }
    } else await loadDetail();
  };
  useEffect(() => {
    const f = memory.filters[kind];
    setFilters(f);
    setMode("detail");
  }, [kind, memory]);
  useEffect(() => {
    setDrawerOpen(Boolean(selectedId));
  }, [selectedId]);
  useEffect(() => {
    if (scroll.current) {
      scroll.current.scrollTop = memory.scroll[kind].top;
      scroll.current.scrollLeft = memory.scroll[kind].left;
    }
  }, [kind, loading, memory]);
  const updateFilter = (patch: Partial<Filters>) => {
    if (busy.current) return;
    if (live) setLoading(true);
    if (patch.page === undefined) memory.cursors[kind] = [null];
    const next = { ...filters, ...patch, page: patch.page ?? 1 };
    memory.filters[kind] = next;
    setFilters(next);
  };
  const execute = async (
    command: HistoryCommand,
    companyId = selectedId,
  ): Promise<boolean> => {
    if (!companyId || !data || busy.current || refreshFailure) return false;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      const company =
        detail?.id === companyId
          ? detail
          : data.companies.find((c) => c.id === companyId);
      const next = await repository.execute(
        companyId,
        company?.work?.version ?? null,
        command,
      );
      if (alive.current) {
        setData(next);
        if (live && selectedId === companyId)
          setDetail(repository.getCompany?.(companyId));
        const notice = savedNotices[command.type];
        if (notice) toast.success(notice);
        setBoardRefresh((n) => n + 1);
      }
      return true;
    } catch (e) {
      if (e instanceof SavedHistoryRefreshError && alive.current) {
        savedCompany.current = e.companyId;
        setRefreshFailure(true);
      }
      if (alive.current)
        setError(
          e instanceof Error
            ? e.message
            : "저장하지 못했습니다. 입력은 유지됩니다.",
        );
      return false;
    } finally {
      busy.current = false;
      if (alive.current) setPending(false);
    }
  };
  // 기업 관리는 두 목록을 "프로젝트 이력" 필터로 묶는다. 있음은 예전 재수주 목록(collaboration-history),
  // 전체·없음은 contact-history 목록을 projects 범위로 조회한다.
  const collaboration = kind === "collaboration-history";
  const allScope = !collaboration && filters.projects !== "none";
  const changeScope = (scope: string) => {
    if (busy.current) return;
    if (scope === "with") {
      if (!collaboration) void onTabChange("collaboration-history");
      return;
    }
    const projects = scope === "none" ? "none" : "all";
    if (!collaboration) return updateFilter({ projects });
    memory.filters["contact-history"] = {
      ...memory.filters["contact-history"],
      projects,
      page: 1,
    };
    memory.cursors["contact-history"] = [null];
    void onTabChange("contact-history");
  };
  const companies = data?.companies ?? [];
  const selected = live
    ? detail?.id === selectedId
      ? detail
      : companies.find((c) => c.id === selectedId)
    : companies.find((c) => c.id === selectedId);
  // List rows contain summaries, not loaded history. Hide their empty detail fields
  // immediately on selection, before the fetch effect runs after the first paint.
  const detailPending =
    detailLoading ||
    (live && Boolean(selectedId) && detail?.id !== selectedId && !detailError);
  const actionPending = pending || refreshFailure;
  const start = async () => {
    if (await execute({ type: "start" })) setMode("compose");
  };
  const all = live
    ? companies
    : companies.filter((c) =>
        collaboration
          ? collaborationCompany(c)
          : allScope
            ? c.sends.length > 0 || collaborationCompany(c)
            : c.sends.length > 0 && !collaborationCompany(c),
      );
  const owners = [
    ...new Set(
      all
        .map((c) =>
          collaboration
            ? latestProject(c)?.ownerName
            : previousSend(c)?.owner.name,
        )
        .filter(Boolean),
    ),
  ] as string[];
  const quarters =
    data?.quarters ??
    [
      ...new Set(
        all.flatMap((c) =>
          collaboration
            ? [
                ...c.projects
                  .filter((p) => p.year && p.quarter)
                  .map((p) => `${p.year}-Q${p.quarter}`),
                ...(c.wonQuarter ? [c.wonQuarter] : []),
              ]
            : previousSend(c)
              ? [previousSend(c)!.quarter]
              : [],
        ),
      ),
    ]
      .sort()
      .reverse();
  const filtered = live
    ? all
    : all
        .filter((c) => {
          const previous = previousSend(c);
          const p = latestProject(c);
          const w = c.work;
          if (
            !`${c.name} ${c.description}`
              .toLocaleLowerCase()
              .includes(filters.query.toLocaleLowerCase())
          )
            return false;
          if (
            filters.outcome !== "all" &&
            (collaboration
              ? (p?.status ?? (c.projects.length ? "unknown" : "won_only"))
              : (previous?.outcome ?? "unrecorded")) !== filters.outcome
          )
            return false;
          if (
            filters.owner !== "all" &&
            (collaboration ? p?.ownerName : previous?.owner.name) !==
              filters.owner
          )
            return false;
          if (
            filters.quarter !== "all" &&
            (collaboration
              ? !c.projects.some(
                  (p) => `${p.year}-Q${p.quarter}` === filters.quarter,
                ) && c.wonQuarter !== filters.quarter
              : previous?.quarter !== filters.quarter)
          )
            return false;
          if (filters.work === "none" && w) return false;
          if (
            filters.work === "mine" &&
            (!w || w.owner.id !== data?.actor.id || w.sent)
          )
            return false;
          if (
            filters.work === "others" &&
            (!w || w.owner.id === data?.actor.id || w.sent)
          )
            return false;
          if (filters.work === "sent" && !w?.sent) return false;
          return true;
        })
        .sort((a, b) => {
          if (filters.sort === "name")
            return a.name.localeCompare(b.name, "ko");
          const value = (c: HistoryCompany) =>
            collaboration
              ? (latestProject(c)?.year ?? 0) * 4 +
                  (latestProject(c)?.quarter ?? 0) ||
                Number(c.wonQuarter?.replace(/\D/g, "")) ||
                0
              : Date.parse(c.sends[0]?.at ?? "") || 0;
          return (
            (filters.sort === "oldest"
              ? value(a) - value(b)
              : value(b) - value(a)) || a.id.localeCompare(b.id)
          );
        });
  const maxPage = Math.max(1, Math.ceil(filtered.length / 15));
  const page = live ? filters.page : Math.min(filters.page, maxPage);
  const rows = live ? filtered : filtered.slice((page - 1) * 15, page * 15);
  const open = Boolean((drawerOpen && selectedId) || addingProject);
  const openCompany = (id: string) => {
    if (pending) return;
    setDrawerOpen(true);
    setAddingProject(false);
    setMode("detail");
    onSelect(id);
  };
  // 컨택 담당자·미팅 참석자 후보: 지금 대외협력 팀원(없으면 활동 회원).
  const crmMembers = data?.ownerFilter ?? data?.members ?? [];
  // 담당자 필터: 지금 대외협력 팀원. 예시 데이터에는 명단이 없어 발송 담당자로 채운다.
  const boardOwners =
    data?.ownerFilter ??
    data?.owners ??
    [
      ...new Map(
        companies.flatMap((c) => c.sends.map((s) => [s.owner.id, s.owner] as const)),
      ).values(),
    ];
  return (
    <AppShell role={role} current="dhSales">
      <main className="sales-page dw-section-workspace hw-page">
        <PageHeader
          eyebrow="대외협력"
          title="수주 관리"
          subtitle={
            (repository.mode !== "live" || data?.round) && (
              <span className="hw-top-meta">
                {repository.mode === "mock" && <WorkspaceStatus className="hw-mock-label">목업 데이터</WorkspaceStatus>}
                {repository.mode === "preview" ? "개발용 예시 데이터" : ""}
                {data?.round && <span>대협봇 회차 {quarterLabel(data.round.quarter)}</span>}
              </span>
            )
          }
          actions={
            <div className="sales-actions">
              {data?.canManage && repository.crm && (
                <Button variant="outline" disabled={importingNotion} onClick={() => void importFromNotion()}>
                  {importingNotion ? "노션에서 가져오는 중…" : "노션에서 가져오기"}
                </Button>
              )}
              {data?.canManage && (
                <Button
                  onClick={() => {
                    onSelect(null);
                    setAddingProject(true);
                    setMode("project");
                    setProject(undefined);
                  }}
                >
                  <Plus size={15} />
                  협업 추가
                </Button>
              )}
            </div>
          }
        />
        <SalesTabs current="pipeline" />
        {repository.mode === "unavailable" ? (
          <div className="hw-unavailable">
            <Empty>
              <EmptyHeader>
                <EmptyTitle>이력 API 연결 준비 중</EmptyTitle>
              </EmptyHeader>
              <p>
                이 화면은 준비되어 있으며, 실제 이력 조회는 API 연결 후 사용할
                수 있습니다.
              </p>
              <Button variant="outline" onClick={() => onTabChange("review")}>
                신규 발굴로 이동
              </Button>
            </Empty>
          </div>
        ) : (
          <div className="hw-data-region">
            <section className="hw-table-tools" aria-label="기업 검색 및 필터">
              <SalesLensSwitch current="companies" />
              <InputGroup className="hw-search">
                <InputGroupAddon>
                  <Search size={16} />
                </InputGroupAddon>
                <InputGroupInput
                  aria-label="기업명 또는 설명 검색"
                  placeholder="기업명 또는 설명 검색"
                  value={filters.query}
                  onChange={(e) => updateFilter({ query: e.target.value })}
                />
              </InputGroup>
              {layout === "board" ? (
                <div className="hw-tool-filters" />
              ) : (
              <div className="hw-tool-filters">
                <ListFilter
                  label="프로젝트 이력 필터"
                  value={collaboration ? "with" : allScope ? "all" : "none"}
                  options={[
                    { value: "all", label: "프로젝트 이력 전체" },
                    { value: "with", label: "프로젝트 있음" },
                    { value: "none", label: "프로젝트 없음" },
                  ]}
                  onChange={changeScope}
                />
                <ListFilter
                  label="분기 필터"
                  value={filters.quarter}
                  options={[
                    { value: "all", label: "전체 분기" },
                    ...quarters.map((q) => ({
                      value: q,
                      label: quarterLabel(q),
                    })),
                  ]}
                  onChange={(quarter) => updateFilter({ quarter })}
                />
                <ListFilter
                  label="결과·진행 상태 필터"
                  value={filters.outcome}
                  options={[
                    { value: "all", label: "전체 상태" },
                    ...(collaboration
                      ? Object.entries(projectLabels).map(([value, label]) => ({
                          value,
                          label,
                        }))
                      : Object.entries(outcomeLabels)
                          .filter(([v]) => v !== "won")
                          .map(([value, label]) => ({ value, label }))),
                    {
                      value: collaboration ? "unknown" : "unrecorded",
                      label: "상태 미기록",
                    },
                    ...(collaboration
                      ? [{ value: "won_only", label: "프로젝트 미입력" }]
                      : []),
                  ]}
                  onChange={(outcome) => updateFilter({ outcome })}
                />
                <ListFilter
                  label="담당자 필터"
                  value={filters.owner}
                  options={[
                    { value: "all", label: "전체 담당" },
                    ...(live
                      ? (data?.ownerFilter ?? data?.owners ?? []).map((owner) => ({
                          value: owner.id,
                          label: owner.name,
                          icon: <RoundAvatar src={owner.photo} name={owner.name} size={16} />,
                        }))
                      : owners.map((owner) => ({
                          value: owner,
                          label: owner,
                        }))),
                  ]}
                  onChange={(owner) => updateFilter({ owner })}
                />
                {(!live || !collaboration) && (
                  <ListFilter
                    label="이번 작업 필터"
                    value={filters.work}
                    options={[
                      { value: "all", label: "이번 작업 전체" },
                      { value: "none", label: "작업 없음" },
                      { value: "mine", label: "내 작성 중" },
                      { value: "others", label: "다른 담당자" },
                      { value: "sent", label: "발송 완료" },
                    ]}
                    onChange={(work) => updateFilter({ work })}
                  />
                )}
                {(!live || !collaboration) && (
                  <ListFilter
                    label="정렬"
                    value={filters.sort}
                    options={[
                      {
                        value: "recent",
                        label: collaboration ? "최근 협업순" : "최근 연락순",
                      },
                      { value: "oldest", label: "오래된 순" },
                      { value: "name", label: "기업명순" },
                    ]}
                    onChange={(sort) => updateFilter({ sort })}
                  />
                )}
              </div>
              )}
              {repository.loadPipeline && (
                <div className="hw-layout-toggle" role="group" aria-label="기업 목록 보기 방식" title="단계별: 기업마다 기록으로 계산한 단계(직접 옮길 수 있음)·산업·재수주 후보 숫자">
                  {(["board", "table"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={layout === value}
                      onClick={() => {
                        memory.layout = value;
                        setLayout(value);
                      }}
                    >
                      {value === "board" ? "단계별" : "표"}
                    </button>
                  ))}
                </div>
              )}
            </section>
            {error && !open && (
              <WorkspaceError message={error} onRetry={() => void retry()} />
            )}
            {repository.crm && data && (
              <CrmAgenda
                api={repository.crm}
                actor={data.actor}
                members={crmMembers}
                searchCompanies={searchCompanies}
                refreshKey={boardRefresh}
                onOpenCompany={(id) => {
                  setOpenCard(undefined);
                  openCompany(id);
                }}
                onChanged={() => setBoardRefresh((n) => n + 1)}
              />
            )}
            {layout === "board" ? (
              <PipelineBoard
                repository={repository}
                search={filters.query}
                filters={boardFilters}
                onFiltersChange={(next) => {
                  memory.board = next;
                  setBoardFilters(next);
                }}
                owners={boardOwners}
                selectedId={drawerOpen ? selectedId : null}
                refreshKey={boardRefresh}
                onOpen={(card) => {
                  setOpenCard(card);
                  openCompany(card.id);
                }}
              />
            ) : (
            <>
            <WorkspaceTable
              caption={`기업 관리 ${collaboration ? "프로젝트 있는" : allScope ? "전체" : "프로젝트 없는"} 기업 목록`}
              columns={[
                { key: "company", label: "기업" },
                { key: "deal", label: "수주 단계 · 우선" },
                {
                  key: "latest",
                  label: collaboration ? "최근 프로젝트" : "최근 연락",
                },
                {
                  key: "quarter",
                  label: collaboration ? "진행 분기" : "이전 제안 분기",
                },
                {
                  key: "status",
                  label: collaboration ? "진행 상태" : "이전 연락 결과",
                },
                ...(collaboration || allScope
                  ? [{ key: "count", label: collaboration ? "협업 건수" : "프로젝트" }]
                  : []),
                {
                  key: "owner",
                  label: collaboration ? "담당자" : "이전 담당자",
                },
                { key: "work", label: "이번 작업" },
              ]}
              className="hw-table"
              loading={loading || (!live && scenario === "loading")}
              empty={!rows.length}
              emptyTitle={
                !data && error
                  ? "조회 결과 없음"
                  : all.length
                    ? "조건에 맞는 기업이 없습니다."
                    : "아직 이력이 없습니다."
              }
              emptyAction={
                all.length > 0 ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      memory.filters[kind] = initialFilters();
                      memory.cursors[kind] = [null];
                      setFilters(initialFilters());
                    }}
                  >
                    필터 초기화
                  </Button>
                ) : undefined
              }
              containerProps={{
                ref: scroll,
                onScroll: (e) => {
                  memory.scroll[kind] = {
                    top: e.currentTarget.scrollTop,
                    left: e.currentTarget.scrollLeft,
                  };
                },
              }}
            >
              {rows.map((c) => {
                const previous = previousSend(c);
                const p = latestProject(c);
                const work = c.list?.currentWork ?? c.work;
                const workSent =
                  work &&
                  ("sent" in work
                    ? Boolean(work.sent)
                    : work.sendStatus === "sent");
                // 발송한 뒤 답이 기록됐으면 발송 완료 대신 그 상태를 보여 준다.
                const workOutcome =
                  work &&
                  ("sent" in work ? work.sent?.outcome : work.outcomeStatus);
                const workReplied =
                  workSent && workOutcome && workOutcome !== "pending"
                    ? workOutcome
                    : null;
                return (
                  <TableRow
                    key={c.id}
                    data-state={selectedId === c.id ? "selected" : undefined}
                    data-clickable="true"
                    onClick={() => openCompany(c.id)}
                  >
                    <TableCell>
                      <button
                        className="hw-company-button"
                        type="button"
                        aria-label={`${c.name} 이력 보기`}
                        onClick={() => openCompany(c.id)}
                      >
                        <strong className="ds-table-primary">{c.name}</strong>
                        <span className="ds-table-secondary">
                          {c.description}
                        </span>
                      </button>
                    </TableCell>
                    <TableCell>
                      {c.list?.engagement ? (
                        // 우선순위를 고를 때 줄을 눌러 상세가 열리지 않게 막는다(드롭다운은 포털이라도 React 이벤트는 올라온다).
                        <span className="hw-deal-cell" onClick={(e) => e.stopPropagation()}>
                          <Status label={dealStageLabels[c.list.engagement.stage ?? ""] ?? "단계 미정"} tone={dealStageTone(c.list.engagement.stage)} />
                          {repository.crm && (
                            <PrioritySelect
                              compact
                              label={`${c.name} 우선순위`}
                              value={c.list.engagement.priority}
                              onSave={async (priority) => {
                                await repository.crm!.updateEngagement(c.list!.engagement!.id, { priority });
                                setData((d) =>
                                  d && {
                                    ...d,
                                    companies: d.companies.map((x) =>
                                      x.id === c.id && x.list?.engagement ? { ...x, list: { ...x.list, engagement: { ...x.list.engagement, priority } } } : x,
                                    ),
                                  },
                                );
                              }}
                            />
                          )}
                        </span>
                      ) : (
                        <span className="hw-muted">{collaboration ? "—" : "컨택 없음"}</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {collaboration ? (
                        <span className="hw-project-title">
                          {p?.title ?? "프로젝트 정보 미입력"}
                        </span>
                      ) : (
                        dateLabel(live ? previous?.at : c.sends[0]?.at)
                      )}
                    </TableCell>
                    <TableCell>
                      {collaboration
                        ? p?.year && p.quarter
                          ? quarterLabel(`${p.year}-Q${p.quarter}`)
                          : c.wonQuarter
                            ? quarterLabel(c.wonQuarter)
                            : "미기록"
                        : previous
                          ? quarterLabel(previous.quarter)
                          : "—"}
                    </TableCell>
                    <TableCell>
                      {collaboration ? (
                        <Status
                          label={
                            p?.status
                              ? projectLabels[p.status]
                              : (c.list?.projectCount ?? c.projects.length)
                                ? "상태 미기록"
                                : "프로젝트 미입력"
                          }
                          tone={
                            p?.status === "completed"
                              ? "success"
                              : p?.status === "in_progress"
                                ? "info"
                                : "neutral"
                          }
                        />
                      ) : (
                        <Status
                          label={
                            previous?.outcome
                              ? outcomeLabels[previous.outcome]
                              : "결과 미기록"
                          }
                          tone={outcomeTone(previous?.outcome)}
                        />
                      )}
                    </TableCell>
                    {collaboration && (
                      <TableCell>
                        {c.list?.projectCount ?? c.projects.length}건
                      </TableCell>
                    )}
                    {allScope && (
                      <TableCell>
                        {(c.list?.projectCount ?? c.projects.length)
                          ? `${c.list?.projectCount ?? c.projects.length}건`
                          : collaborationCompany(c)
                            ? "프로젝트 미입력"
                            : "—"}
                      </TableCell>
                    )}
                    <TableCell>
                      {collaboration ? (
                        p?.ownerName ? <PersonName name={p.ownerName} photo={p.ownerPhoto} /> : "미기록"
                      ) : previous ? (
                        <PersonName name={previous.owner.name} photo={previous.owner.photo} />
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell>
                      {work ? (
                        <div className="hw-work-cell">
                          <Status
                            label={
                              workReplied
                                ? outcomeLabels[workReplied]
                                : workSent
                                  ? "발송 완료"
                                  : work.owner.id === data?.actor.id
                                    ? "내 작성 중"
                                    : "다른 담당자 작성 중"
                            }
                            tone={
                              workReplied
                                ? outcomeTone(workReplied)
                                : workSent
                                  ? "success"
                                  : "neutral"
                            }
                          />
                          <small className="ds-table-secondary">
                            <PersonName name={work.owner.name} photo={work.owner.photo} size={16} />
                          </small>
                        </div>
                      ) : (
                        <span className="hw-muted">작업 없음</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </WorkspaceTable>
            <DataTablePagination
              summary={
                loading || (!live && scenario === "loading")
                  ? "불러오는 중"
                  : filtered.length
                    ? live
                      ? `${(page - 1) * 15 + 1}–${(page - 1) * 15 + rows.length}`
                      : `${(page - 1) * 15 + 1}–${Math.min(page * 15, filtered.length)} / ${filtered.length}`
                    : "0개"
              }
              canPrevious={page > 1}
              canNext={live ? Boolean(data?.page?.hasMore) : page < maxPage}
              pending={pending || loading || (!live && scenario === "loading")}
              onPrevious={() => updateFilter({ page: page - 1 })}
              onNext={() => {
                if (live)
                  memory.cursors[kind][page] = data?.page?.nextCursor ?? null;
                updateFilter({ page: page + 1 });
              }}
            />
            </>
            )}
          </div>
        )}
      </main>
      <Sheet
        open={open}
        modal={false}
        onOpenChange={(value) => {
          if (!value && !pending) {
            setDrawerOpen(false);
            setAddingProject(false);
          }
        }}
      >
        <SheetContent
          showOverlay={false}
          showCloseButton={false}
          className={`ds-workspace dw-section-workspace hw-drawer ${mode === "compose" ? "hw-drawer-wide" : ""}`}
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            if (pending) e.preventDefault();
          }}
        >
          <header className="hw-drawer-head">
            {mode !== "detail" && !addingProject && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="이전 이력 보기"
                disabled={pending}
                onClick={() => setMode("detail")}
              >
                <ArrowLeft size={17} />
              </Button>
            )}
            <div>
              <SheetTitle>
                {addingProject
                  ? "협업 추가"
                  : mode === "project"
                    ? project
                      ? "프로젝트 수정"
                      : "프로젝트 추가"
                    : selected?.name}
              </SheetTitle>
              <SheetDescription>
                {repository.mode === "mock" ? "목업 · " : ""}
                {mode === "compose"
                  ? "메시지 작성"
                  : (selected?.description ?? "프로젝트 등록")}
              </SheetDescription>
            </div>
            <WorkspaceIconButton
              icon="close"
              label="이력 패널 닫기"
              disabled={pending}
              onClick={() => {
                setDrawerOpen(false);
                setAddingProject(false);
              }}
            />
          </header>
          {error && (
            <WorkspaceError message={error} onRetry={() => void retry()} />
          )}
          {detailError && (
            <WorkspaceError
              message={detailError}
              onRetry={() => void loadDetail()}
            />
          )}
          {detailPending && !addingProject && (
            <div
              className="hw-drawer-scroll"
              role="status"
              aria-label="기업 이력 불러오는 중"
            >
              <Skeleton className="h-20 w-full" />
              <Skeleton className="mt-6 h-40 w-full" />
            </div>
          )}
          {mode === "project" &&
            data?.canManage &&
            !detailPending &&
            !detailError &&
            !project && (
              // 만들기는 프로젝트 탭 "프로젝트 만들기"와 같은 폼·같은 본문이다.
              <ProjectCreateForm
                key={addingProject ? "new" : (selected?.id ?? "new")}
                lockedCompany={
                  !addingProject && selected
                    ? { id: selected.id, name: selected.name }
                    : undefined
                }
                sources={addingProject ? undefined : selected?.wonSources}
                defaultQuarter={
                  addingProject
                    ? undefined
                    : selected?.wonQuarter?.replace(/^(\d{4})-Q([1-4])$/, "$1-$2")
                }
                searchCompanies={live ? searchCompanies : undefined}
                submitting={actionPending}
                bodyClassName="hw-drawer-scroll"
                footerClassName="hw-composer-footer"
                onCancel={() => {
                  if (addingProject) setAddingProject(false);
                  else setMode("detail");
                }}
                onSubmit={async (payload) => {
                  const saved = await execute(
                    {
                      type: "project",
                      project: historyProjectFromPayload(payload),
                      newCompany:
                        "name" in payload.company
                          ? {
                              name: payload.company.name,
                              description: payload.company.description ?? "",
                            }
                          : undefined,
                      create: payload,
                    },
                    "id" in payload.company ? payload.company.id : "new",
                  );
                  if (!saved) return;
                  if (addingProject) setAddingProject(false);
                  else setMode("detail");
                }}
              />
            )}
          {mode === "project" &&
            data?.canManage &&
            !detailPending &&
            !detailError &&
            project && (
              <HistoryProjectForm
                key={project.id}
                company={selected}
                project={project}
                memory={memory.projects}
                pending={actionPending}
                members={live ? data.members : undefined}
                onCancel={() => setMode("detail")}
                onSave={(id, project) => execute({ type: "project", project }, id)}
              />
            )}
          {mode === "compose" &&
            selected?.work &&
            data &&
            !detailPending &&
            !detailError && (
              <HistoryComposer
                key={selected.work.id}
                company={selected}
                data={data}
                forms={memory.forms}
                mock={repository.mode === "mock"}
                kind={
                  collaborationCompany(selected)
                    ? "collaboration-history"
                    : "contact-history"
                }
                canManage={data.canManage}
                pending={actionPending}
                execute={execute}
              />
            )}
          {mode === "detail" &&
            selected &&
            data &&
            !detailPending &&
            !detailError && (
              <>
                <div className="hw-drawer-scroll">
                  <CompanyProfile
                    profile={selected.profile ?? (live ? undefined : selected.research ? { ...emptyProfile, summary: selected.research } : null)}
                    loading={live && selected.profile === undefined}
                  />
                  <section className="hw-overview" aria-label="기업 개요">
                    <dl>
                      {openCard?.id === selected.id && (
                        <>
                          <dt>단계</dt>
                          <dd>
                            <Status label={pipelineStageLabel(openCard.stage)} tone="info" />
                            {openCard.override && (
                              <span className="hw-muted">
                                {" "}
                                직접 옮김 · 기록 기준 {pipelineStageLabel(openCard.autoStage)}
                              </span>
                            )}
                          </dd>
                        </>
                      )}
                      <dt>담당</dt>
                      <dd>
                        {selected.sends[0] ? (
                          <PersonName name={selected.sends[0].owner.name} photo={selected.sends[0].owner.photo} />
                        ) : latestProject(selected)?.ownerName ? (
                          <PersonName name={latestProject(selected)!.ownerName} photo={latestProject(selected)!.ownerPhoto} />
                        ) : (
                          "미기록"
                        )}
                      </dd>
                      <dt>상대 담당자</dt>
                      <dd>
                        {selected.contacts.length ? (
                          selected.contacts.map((r, i) => (
                            <div className="hw-contact-summary" key={`${r.address}-${i}`}>
                              <strong>{r.name}</strong>
                              <span>
                                {r.title ? `${r.title} · ` : ""}
                                {r.channel === "linkedin" ? "LinkedIn" : "이메일"}
                              </span>
                              {r.channel === "linkedin" && safeUrl(r.address) ? (
                                <a href={safeUrl(r.address)} target="_blank" rel="noreferrer">
                                  프로필 열기
                                </a>
                              ) : (
                                <span>{r.address}</span>
                              )}
                            </div>
                          ))
                        ) : (
                          <span className="hw-muted">저장된 상대 담당자가 없습니다.</span>
                        )}
                      </dd>
                    </dl>
                  </section>
                  {repository.crm && (
                    <CompanyCrmPanel
                      api={repository.crm}
                      companyId={selected.id}
                      actor={data.actor}
                      members={crmMembers}
                      canManage={data.canManage}
                      searchCompanies={searchCompanies}
                      onChanged={() => {
                        setBoardRefresh((n) => n + 1);
                        void load();
                        // 이름이 바뀌었을 수 있어 제목만 조용히 새로 고친다(로딩 화면 없이).
                        void repository
                          .loadCompany?.(selected.id)
                          .then((c) => alive.current && setDetail(c))
                          .catch(() => undefined);
                      }}
                      // 프로젝트 등록은 팀장·관리자만 할 수 있다(POST /projects).
                      onCreateProject={
                        data.canManage
                          ? () => {
                              setProject(undefined);
                              setMode("project");
                            }
                          : undefined
                      }
                    />
                  )}
                  <section className="hw-current">
                    <h3>이번 작업</h3>
                    {selected.work ? (
                      <>
                        <Status
                          label={selected.work.sent ? "발송 완료" : "작성 중"}
                          tone={selected.work.sent ? "success" : "neutral"}
                        />
                        <p><PersonName name={selected.work.owner.name} photo={selected.work.owner.photo} /> 담당</p>
                      </>
                    ) : (
                      <p className="hw-muted">아직 시작하지 않았습니다.</p>
                    )}
                  </section>
                  <section>
                    <div className="hw-section-head">
                      <h3>
                        타임라인 · 연락 {selected.sends.length}건 · 프로젝트{" "}
                        {selected.projects.length}건
                      </h3>
                      {data.canManage && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setProject(undefined);
                            setMode("project");
                          }}
                        >
                          <Plus size={15} />
                          프로젝트
                        </Button>
                      )}
                    </div>
                    {!selected.sends.length && !selected.projects.length && !selected.wonQuarter && (
                      <p className="hw-muted">아직 연락·프로젝트 기록이 없습니다.</p>
                    )}
                    <ol className="hw-timeline">
                      {timeline(selected).map((item) =>
                        item.kind === "project" ? (
                          <li key={item.project.id} data-kind="project">
                            <ProjectItem
                              project={item.project}
                              canManage={data.canManage}
                              onEdit={() => {
                                setProject(item.project);
                                setMode("project");
                              }}
                            />
                          </li>
                        ) : item.kind === "won" ? (
                          <li key="won-missing" data-kind="won">
                            <span className="hw-timeline-kind">수주</span>
                            <div className="hw-project-missing">
                              <Status label="프로젝트 정보 미입력" />
                              <p>
                                수주 완료 ·{" "}
                                {selected.wonQuarter
                                  ? quarterLabel(selected.wonQuarter)
                                  : "분기 미기록"}
                              </p>
                            </div>
                          </li>
                        ) : (
                          <li
                            key={item.send.id}
                            data-kind={item.send.outcome === "won" ? "won" : "send"}
                          >
                            <SendItem
                              send={item.send}
                              recontact={item.recontact}
                              company={selected}
                              canRecord={canRecordReply(
                                item.send,
                                selected,
                                data.actor,
                                data.canManage,
                              )}
                              pending={actionPending}
                              onRecord={(input) =>
                                execute({
                                  type: "outcome",
                                  outreachId: sendOutreachId(item.send),
                                  ...input,
                                })
                              }
                            />
                          </li>
                        ),
                      )}
                    </ol>
                  </section>
                </div>
                <footer className="hw-composer-footer">
                  {!data.round && (
                    <p className="hw-block-reason">
                      현재 수주 분기가 설정되지 않았습니다.
                    </p>
                  )}
                  <Button
                    disabled={actionPending || (!selected.work && !data.round)}
                    onClick={() =>
                      selected.work ? setMode("compose") : void start()
                    }
                  >
                    {selected.work?.sent
                      ? "발송 기록 보기"
                      : selected.work
                        ? selected.work.owner.id === data.actor.id
                          ? "이어서 작성"
                          : "작업 보기"
                        : "메시지 작성"}
                  </Button>
                </footer>
              </>
            )}
        </SheetContent>
      </Sheet>
      <Toaster
        theme="light"
        className="ds-workspace ds-toaster"
        position="bottom-right"
      />
    </AppShell>
  );
}

type TimelineItem =
  | { kind: "send"; at: number; send: HistorySend; recontact: boolean }
  | { kind: "project"; at: number; project: HistoryProject }
  | { kind: "won"; at: number };
// 진행 분기의 첫날. 분기를 모르는 예전 프로젝트는 가장 오래된 기록으로 둔다.
const projectStart = (p: HistoryProject) =>
  p.year && p.quarter ? Date.UTC(p.year, (p.quarter - 1) * 3, 1) : 0;
/** 연락(발송·회신) → 수주 → 프로젝트 → 재연락을 한 줄로, 최근 것이 위에 오게 놓는다. */
function timeline(company: HistoryCompany): TimelineItem[] {
  const firstProject = Math.min(...company.projects.map(projectStart));
  const items: TimelineItem[] = [
    ...company.sends.map((send) => ({
      kind: "send" as const,
      at: Date.parse(send.at),
      send,
      // 프로젝트를 한 뒤의 연락은 재연락이다.
      recontact:
        company.projects.length > 0 && Date.parse(send.at) > firstProject,
    })),
    ...company.projects.map((project) => ({
      kind: "project" as const,
      at: projectStart(project),
      project,
    })),
  ];
  if (
    !company.projects.length &&
    company.wonQuarter &&
    !company.sends.some((s) => s.outcome === "won")
  )
    items.push({ kind: "won", at: Date.now() });
  return items.sort((a, b) => b.at - a.at);
}
function ProjectItem({
  project: p,
  canManage,
  onEdit,
}: {
  project: HistoryProject;
  canManage: boolean;
  onEdit: () => void;
}) {
  return (
    <article>
      <div className="hw-section-head">
        <span className="hw-timeline-kind">
          프로젝트 ·{" "}
          {p.year && p.quarter
            ? quarterLabel(`${p.year}-Q${p.quarter}`)
            : "분기 미기록"}
        </span>
        {canManage && (
          <Button variant="ghost" size="sm" onClick={onEdit}>
            수정
          </Button>
        )}
      </div>
      <strong>{p.title}</strong>
      <p className="hw-muted">
        {p.status ? projectLabels[p.status] : "상태 미기록"}
        {p.ownerName && (
          <>
            {" · 담당 "}
            <PersonName name={p.ownerName} photo={p.ownerPhoto} size={16} />
          </>
        )}
        {p.contactName && ` · 관계자 ${p.contactName}`}
      </p>
      {p.summary && <p>{p.summary}</p>}
      {safeUrl(p.resultUrl) && (
        <a href={safeUrl(p.resultUrl)} target="_blank" rel="noreferrer">
          결과 자료
        </a>
      )}
      {p.notionPageId && (
        <>
          {safeUrl(p.resultUrl) && " · "}
          <Link to={`/projects/${p.notionPageId}`}>프로젝트 백서 보기</Link>
        </>
      )}
    </article>
  );
}
function SendItem({
  send: s,
  recontact,
  company,
  canRecord,
  pending,
  onRecord,
}: {
  send: HistorySend;
  recontact: boolean;
  company: HistoryCompany;
  canRecord: boolean;
  pending: boolean;
  onRecord: (input: ReplyRecordInput) => Promise<boolean>;
}) {
  return (
    <article>
      <div className="hw-section-head">
        <span className="hw-timeline-kind">
          {recontact ? "재연락" : "연락"}
          {s.outcome === "won" && " → 수주"} · {quarterLabel(s.quarter)}
        </span>
        <Status
          label={s.outcome ? outcomeLabels[s.outcome] : "결과 미기록"}
          tone={outcomeTone(s.outcome)}
        />
      </div>
      <p className="hw-muted">
        {dateLabel(s.at)} · <PersonName name={s.owner.name} photo={s.owner.photo} size={16} /> → {s.recipient.name} (
        {s.recipient.channel === "linkedin" ? "LinkedIn" : "이메일"})
      </p>
      {s.response ? (
        <p className="hw-response">{s.response}</p>
      ) : (
        !s.latestOutcome && <p className="hw-muted">답변 미기록</p>
      )}
      <ReplyStatusSection
        key={`${s.id}-${s.outcome}-${s.latestOutcome?.recordedAt}`}
        status={s.outcome}
        latest={s.latestOutcome}
        subject={company.name}
        canRecord={canRecord}
        pending={pending}
        collapsed
        showStatus={false}
        headingLevel="h4"
        onRecord={onRecord}
      />
      <WorkspaceDisclosure label="당시 메시지">
        <strong>{s.subject}</strong>
        <p className="hw-snapshot">{s.body}</p>
      </WorkspaceDisclosure>
    </article>
  );
}
