import { createContext, useContext, useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { CheckIcon, ChevronsUpDownIcon, CircleAlertIcon, CopyIcon, InfoIcon, SearchIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { contractApi, fetchOverview } from "./api";
import type { Claim, FinanceOverview, PayMethod, ProjectContract, ProjectSuggestion, TaxClass } from "./types";

export function money(value: number) {
  return value.toLocaleString("ko-KR") + "원";
}

// 수입은 +, 지출은 −를 붙인다. 거래 내역처럼 방향이 중요한 곳에서만 쓴다.
export function signed(value: number) {
  if (value === 0) return "0원";
  return (
    (value > 0 ? "+" : "−") + Math.abs(value).toLocaleString("ko-KR") + "원"
  );
}

export function dateLabel(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  const weekday = ["일", "월", "화", "수", "목", "금", "토"][
    new Date(Date.UTC(year!, month! - 1, day!)).getUTCDay()
  ];
  return `${month}월 ${day}일 (${weekday})`;
}

export function shortDate(value: string) {
  const [, month, day] = value.split("-");
  return `${Number(month)}.${Number(day)}`;
}

export function today() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

// 반기 안이면 오늘, 지난 반기를 보고 있으면 그 반기의 마지막 날을 기본 날짜로 쓴다.
export function defaultDate(period: { start: string; end: string }) {
  const value = today();
  if (value < period.start) return period.start;
  if (value > period.end) return period.end;
  return value;
}

// 거래·청구서를 옮길 수 있는 예산(반기): 지금 반기와 그 앞뒤, 그리고 지금 속한 반기.
// 예산은 날짜로 딱 잘리지 않는다 — 1월에 쓴 돈도 지난 반기 예산에서 나갈 수 있다.
export function budgetPeriodOptions(data: Pick<FinanceOverview, "periods">, ownId: string) {
  const periods = [...data.periods].sort((a, b) => a.start.localeCompare(b.start));
  const started = periods.filter((period) => period.start <= today()).length - 1;
  return periods
    .filter((period, index) => Math.abs(index - started) <= 1 || period.id === ownId)
    .map((period) => ({ value: period.id, label: `${period.operatingCohort}기 예산` }));
}

// 청구서를 어느 반기 예산에서 지급할지: 지난 임기를 보고 있으면 그 임기, 아니면 청구서에 정해진 반기.
// 이 화면에서 예산 칩으로 직접 고른 반기가 있으면 그게 먼저다.
export const claimBudgetPeriod = (
  view: { id: string; isPast: boolean },
  claimPeriodId: string,
  picked: { view: string; periodId: string } | null,
) => (picked?.view === view.id ? picked.periodId : view.isPast ? view.id : claimPeriodId);

// 청구서에 정해진 항목을 지급할 반기의 항목으로. 반기가 다르면 같은 이름의 항목, 없거나 여럿이면 비워서 고르게 한다.
export function claimCategory(data: FinanceOverview, claim: Pick<Claim, "periodId" | "bucket" | "budgetNodeId">) {
  if (claim.periodId === data.period.id)
    return { bucket: claim.bucket === "미분류" ? "" : claim.bucket, budgetNodeId: claim.budgetNodeId };
  const same = expenseCategories(data).filter((node) => node.name === claim.bucket);
  return same.length === 1 ? { bucket: same[0]!.name, budgetNodeId: same[0]!.id } : { bucket: "", budgetNodeId: undefined };
}

// 통장 잔액에 섞인 지난 반기 몫: "19기 예산에서 더 나갈 돈"·"19기 예산에 더 들어올 돈". 0원인 줄은 뺀다.
export const overlapLines = ({ overlap }: Pick<FinanceOverview, "overlap">) =>
  overlap
    ? [
        { sign: "+", label: `${overlap.operatingCohort}기 예산에 더 들어올 돈`, amount: overlap.toCome },
        { sign: "−", label: `${overlap.operatingCohort}기 예산에서 더 나갈 돈`, amount: overlap.toPay },
      ].filter((line) => line.amount !== 0)
    : [];

// 다른 반기 예산으로 적을 때 그 반기의 항목·팀·프로젝트를 고르게 한다. 보고 있는 반기면 화면 데이터 그대로, 읽는 중이면 null.
// 같은 반기를 여러 줄이 한꺼번에 부르면 한 번만 읽는다.
const overviewInflight = new Map<string, Promise<FinanceOverview>>();
function fetchPeriodOverview(periodId: string) {
  const running = overviewInflight.get(periodId);
  if (running) return running;
  const next = fetchOverview(periodId).finally(() => overviewInflight.delete(periodId));
  overviewInflight.set(periodId, next);
  return next;
}
export function usePeriodOverview(periodId: string) {
  const { data } = useNut();
  const [other, setOther] = useState<FinanceOverview | null>(null);
  const viewing = data.period.id;
  useEffect(() => {
    if (periodId === viewing) return;
    let alive = true;
    fetchPeriodOverview(periodId).then(
      (next) => alive && setOther(next),
      (error: unknown) => alive && toast.error(error instanceof Error ? error.message : "예산을 불러오지 못했어요."),
    );
    return () => {
      alive = false;
    };
  }, [periodId, viewing]);
  return periodId === viewing ? data : other?.period.id === periodId ? other : null;
}

export function taxClassFor(kind: "income" | "expense" | "tax"): TaxClass {
  return kind === "income"
    ? "taxable_gain"
    : kind === "tax"
      ? "tax"
      : "tax_deductible_expense";
}

// 거래·청구서에서 고를 수 있는 항목: 지출은 예산의 가장 아래 항목, 수입은 수입 계획 줄.
export function expenseCategories(data: FinanceOverview) {
  const parents = new Set(
    data.budgetTree.map((node) => node.parentId).filter(Boolean),
  );
  return inBudgetOrder(data.budgetTree).filter(
    (node) => node.kind === "expense" && !parents.has(node.id),
  );
}

// 예산안 화면과 같은 순서. order는 같은 부모 안에서의 순서라, 전체를 order로만 줄 세우면 묶음이 뒤섞인다.
export function inBudgetOrder<T extends { id: string; parentId?: string | null; order: number }>(nodes: T[]): T[] {
  const ids = new Set(nodes.map((node) => node.id));
  const children = new Map<string, T[]>();
  nodes.forEach((node) => {
    const parent = node.parentId && ids.has(node.parentId) ? node.parentId : "";
    children.set(parent, [...(children.get(parent) ?? []), node]);
  });
  const walk = (parent: string): T[] =>
    (children.get(parent) ?? []).sort((a, b) => a.order - b.order).flatMap((node) => [node, ...walk(node.id)]);
  return walk("");
}

// 수입 계획의 대분류 순서(예산안 화면과 같다): 잔금, 프로젝트 수입, 벌금, 이자, 기타.
function incomeRank(line: { name: string; projectGroup?: unknown }) {
  if (line.name.includes("잔금")) return 0;
  if (line.projectGroup || line.name.includes("인턴 학회비")) return 1;
  if (line.name.includes("벌금")) return 2;
  return line.name.includes("이자") ? 3 : 4;
}

export function incomeCategories(data: FinanceOverview) {
  // 지난 반기와 자동으로 이어진 잔금은 따로 기록하지 않는다.
  const names = new Set<string>([...data.incomeLines].filter((line) => !line.carryAuto).sort((a, b) => incomeRank(a) - incomeRank(b)).map((line) => line.name));
  data.ledger
    .filter((entry) => entry.type === "income")
    .forEach((entry) => names.add(entry.bucket));
  return [...names];
}

// 검색 칸이 있는 고르기 칸(LabelSelect) 공통. 보이는 이름(label)으로 찾고 — 항목 id로 찾으면
// "26-2"를 쳐도 엉뚱한 게 떴다 — 잘 맞는 것부터 보여 준다. 띄어쓰기·하이픈·점은 무시("26-2"·"26.2"·"262" 같음).
const squash = (text: string) => text.toLowerCase().replace(/[\s.\-_/·()[\]]/g, "");
export function matchRank(label: string, query: string): number {
  const q = squash(query);
  if (!q) return 0;
  const l = squash(label);
  if (l === q) return 0;
  if (l.startsWith(q)) return 1;
  if (label.split(/[\s·/()[\]]+/).some((word) => squash(word).startsWith(q))) return 2;
  if (l.includes(q)) return 3;
  // 여러 낱말을 치면 다 들어 있으면 맞는 것으로("정규 지원비" → "26-2Q 정규 프로젝트 지원비").
  const words = query.split(/\s+/).map(squash).filter(Boolean);
  if (words.length > 1 && words.every((word) => l.includes(word))) return 4;
  return Number.POSITIVE_INFINITY;
}
const labelOf = (option?: { label?: ReactNode }) => (typeof option?.label === "string" ? option.label : "");
export const labelSearch = {
  showSearch: true,
  filterOption: (input: string, option?: { label?: ReactNode }) => matchRank(labelOf(option), input) < Number.POSITIVE_INFINITY,
  filterSort: (a: { label?: ReactNode }, b: { label?: ReactNode }, info: { searchValue: string }) =>
    info.searchValue
      ? matchRank(labelOf(a), info.searchValue) - matchRank(labelOf(b), info.searchValue) || labelOf(a).length - labelOf(b).length
      : 0,
};

// 항목 고르기: 지출은 예산 항목 id로 고른다(항목 이름을 바꿔도 거래가 그 항목에 남는다), 수입은 수입 계획 이름.
export function categoryOptions(data: FinanceOverview, type: "income" | "expense") {
  return type === "expense"
    ? expenseCategories(data).map((node) => ({ value: node.id, label: node.name }))
    : incomeCategories(data).map((name) => ({ value: name, label: name }));
}

// 고른 값(지출은 항목 id, 수입은 이름) → 저장할 이름과 항목 id.
export function pickCategory(data: FinanceOverview, value: string) {
  const node = data.budgetTree.find((item) => item.id === value);
  return node
    ? { bucket: node.name, budgetNodeId: node.id }
    : { bucket: value, budgetNodeId: null };
}

// 항목 이름(지금 이름). 기록한 뒤 항목 이름이 바뀌었으면 마우스를 올리면 기록 당시 이름이 보인다.
export function BucketName({
  row,
}: {
  row: { bucket: string; bucketRecorded?: string };
}) {
  return row.bucketRecorded ? (
    <span title={`기록 당시 이름: ${row.bucketRecorded}`}>{row.bucket}</span>
  ) : (
    <>{row.bucket}</>
  );
}

// 회계 항목 이름으로 어느 팀 돈인지 판단한다. 팀을 고르게 할지, 어떤 팀 목록을 보여줄지에 쓴다.
// ponytail: 이름 규칙에 기댄다("방학/정규 프로젝트 … 지원비", "HR팀 지원비" 등). 항목 이름을 크게 바꾸면 여기도 고친다.
const OPS_TEAM_BY_BUCKET: Record<string, string> = {
  "HR팀 지원비": "HR팀",
  "PR팀 지원비": "PR팀",
  "대외협력팀 지원비": "대외협력팀",
  "NUT 지원비": "NUT",
  "운영팀 회의 지원비": "운영진",
};
export function teamTarget(
  bucket: string,
):
  | { scope: "project"; term: "summer" | "regular" }
  | { scope: "team"; teamName: string }
  | null {
  if (/방학 프로젝트/.test(bucket) && /지원비/.test(bucket))
    return { scope: "project", term: "summer" };
  if (/정규 프로젝트/.test(bucket) && /지원비/.test(bucket))
    return { scope: "project", term: "regular" };
  const teamName = OPS_TEAM_BY_BUCKET[bucket];
  return teamName ? { scope: "team", teamName } : null;
}

// 운영팀 지원비 순서: 운영진 → NUT → DH(대외협력) → HR → PR, 그 밖의 팀은 뒤에 이름 순(Jay, 2026-12-14).
const OPS_TEAM_ORDER = [/운영진/, /NUT/i, /대외협력|DH/i, /HR/i, /PR/i];
const opsTeamRank = (name: string) => {
  const index = OPS_TEAM_ORDER.findIndex((pattern) => pattern.test(name));
  return index < 0 ? OPS_TEAM_ORDER.length : index;
};
export function byOpsTeamOrder(a: { name: string }, b: { name: string }) {
  return opsTeamRank(a.name) - opsTeamRank(b.name) || a.name.localeCompare(b.name, "ko");
}

export function teamsFor(data: FinanceOverview, bucket: string) {
  const target = teamTarget(bucket);
  if (!target) return [];
  const teams = data.accountingSummaries.filter((team) =>
    target.scope === "project"
      ? team.scope === "project" && team.term === target.term
      : team.scope === "team",
  );
  return target.scope === "team" ? [...teams].sort(byOpsTeamOrder) : teams;
}

// '인건비' 항목(또는 그 아래 분기 묶음)인지. 이런 지출은 팀 지원비처럼 프로젝트를 꼭 고른다(Jay 2026-12-18).
// 원천징수세·부가세는 여러 프로젝트를 한 번에 내기도 해서 고르기만 하고 꼭은 아니다.
export function isPayroll(data: FinanceOverview, bucket: string, budgetNodeId?: string | null) {
  const node = data.budgetTree.find((item) => (budgetNodeId ? item.id === budgetNodeId : item.name === bucket));
  const parent = node?.parentId ? data.budgetTree.find((item) => item.id === node.parentId) : undefined;
  return node?.name.trim() === "인건비" || parent?.name.trim() === "인건비";
}

// 거래를 이을 프로젝트 금액(계약). 수입: 프로젝트 수입 줄('26-2 정규 프로젝트')이면 그 줄의 계약(받을 돈).
// 지출: '인건비' 항목(또는 그 아래)·'원천징수세'면 팀원 용역비가 있는 계약(방학·사이드), '부가세'면 부가세가 있는 계약.
// 해당 없으면 빈 배열. 이은 계약은 예산의 프로젝트별 하위 줄에서 쓴 돈으로 잡힌다.
export function contractsFor(data: FinanceOverview, type: "income" | "expense", bucket: string, budgetNodeId?: string | null) {
  const all = [...data.contracts, ...(data.incomingContracts ?? [])].filter(
    (contract, index, list) =>
      contract.status !== "cancelled" && !contract.internal && list.findIndex((item) => item.id === contract.id) === index,
  );
  if (type === "income") {
    const line = data.incomeLines.find((item) => item.name === bucket);
    if (!line?.projectGroup) return [];
    const same = all.filter((contract) => contract.incomeGroup === bucket);
    return same.length ? same : all.filter((contract) => contract.total > 0);
  }
  const node = data.budgetTree.find((item) => (budgetNodeId ? item.id === budgetNodeId : item.name === bucket));
  const name = node?.name.trim();
  const payroll = isPayroll(data, bucket, budgetNodeId) || name === "원천징수세" || name === "원천세";
  if (payroll) return all.filter((contract) => contract.payout > 0);
  return name === "부가세" ? all.filter((contract) => contract.vat > 0) : [];
}

// 같은 기업의 프로젝트를 가르는 표시: "26-4Q 사이드", 정규·방학은 분기만.
export const contractTag = ({ quarter, type }: Pick<ProjectContract, "quarter" | "type">) =>
  `${String(quarter.year % 100).padStart(2, "0")}-${quarter.quarter}Q${type === "side" ? " 사이드" : ""}`;

// 프로젝트 금액 고르기 칸: "볼라 (26.4Q) · 받을 돈 5,500,000원 (남은 돈 …)".
export function contractOptions(contracts: ProjectContract[], type: "income" | "expense") {
  return contracts.map((contract) => ({
    value: contract.id,
    label: `${contract.name} (${contractTag(contract)}) · ${
      type === "income"
        ? `받을 돈 ${money(contract.toReceive)}`
        : `용역비 ${money(Math.max(0, contract.payout - contract.paidOut))} 남음`
    }`,
  }));
}

// 운영팀 지원비처럼 항목 이름으로 팀이 정해지면 그 팀을 바로 고른다.
export function defaultTeamId(data: FinanceOverview, bucket: string) {
  const target = teamTarget(bucket);
  if (target?.scope !== "team") return undefined;
  return data.accountingSummaries.find(
    (team) => team.scope === "team" && team.name === target.teamName,
  )?.id;
}

type NutContextValue = {
  data: FinanceOverview;
  // 저장 요청을 보내고, 성공하면 화면 데이터를 바꾸고 안내를 띄운다. 성공하면 새 데이터, 실패하면 null.
  // success를 함수로 주면 새 데이터를 보고 안내 문구를 만든다.
  // null이면 안내 없이 조용히 저장한다(칸을 벗어나면 바로 저장하는 폼).
  run: (
    action: () => Promise<FinanceOverview>,
    success: ReactNode | ((next: FinanceOverview) => ReactNode),
  ) => Promise<FinanceOverview | null>;
  isPastPeriod: boolean;
};

export const NutContext = createContext<NutContextValue | null>(null);

export function useNut() {
  const value = useContext(NutContext);
  if (!value) throw new Error("useNut must be used inside NutContext");
  return value;
}

// 이 반기 분기(하반기면 3Q·4Q)의 DH 프로젝트와, 거기 붙은 금액·팀 지원비 id. 프로젝트 화면이 쓴다.
// 금액·팀이 바뀔 때마다 다시 읽는다.
// 반기별로 마지막에 받은 프로젝트 목록. 탭을 다시 열 때 로딩 화면 없이 바로 그리고, 뒤에서 새로 받는다
// (예산 → 프로젝트로 옮길 때마다 빈 화면이 떴다 채워지며 깜빡이던 것).
const periodProjectsCache = new Map<string, ProjectSuggestion[]>();
const periodProjectsInflight = new Map<string, Promise<ProjectSuggestion[]>>();

function fetchPeriodProjects(periodId: string) {
  const running = periodProjectsInflight.get(periodId);
  if (running) return running;
  const next = contractApi
    .projects(periodId)
    .then((list) => {
      periodProjectsCache.set(periodId, list);
      return list;
    })
    .finally(() => periodProjectsInflight.delete(periodId));
  periodProjectsInflight.set(periodId, next);
  return next;
}

/** NUT 화면이 뜨면 프로젝트 탭 목록을 미리 받아 둔다(처음 열 때도 기다리지 않게). */
export function prefetchPeriodProjects(periodId: string) {
  if (!periodProjectsCache.has(periodId)) void fetchPeriodProjects(periodId).catch(() => {});
}

export function usePeriodProjects() {
  const { data } = useNut();
  const [list, setList] = useState<ProjectSuggestion[] | null>(() => periodProjectsCache.get(data.period.id) ?? null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const cached = periodProjectsCache.get(data.period.id);
    if (cached) setList(cached);
    fetchPeriodProjects(data.period.id).then(
      (next) => {
        if (!alive) return;
        setList(next);
        setError(null);
      },
      (err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : "프로젝트를 불러오지 못했어요.");
      },
    );
    return () => {
      alive = false;
    };
  }, [data.period.id, data.contracts, data.accountingSummaries]);
  return { list, error };
}

// 프로젝트는 어디서나 기업 이름으로 부른다. 기업마다 분기에 하나라 기업 이름이 곧 프로젝트 이름이다(분기·유형은 칩으로).
export const projectName = (project: Pick<ProjectSuggestion, "company">) => project.company;

// 분기 · 인원 · 백서 한 줄(기업 이름은 제목에 있다).
export function ProjectMeta({ project }: { project: ProjectSuggestion }) {
  return (
    <small>
      <span className="nut-card-chip">{project.label}</span>{" "}
      {project.memberCount ? `${project.memberCount}명` : "인원 미상"}
      {project.notionPageId && (
        <>
          {" · "}
          <a href={`/dh/projects/${project.notionPageId}`}>백서</a>
        </>
      )}
    </small>
  );
}

export function Meter({
  used,
  total,
  label,
}: {
  used: number;
  total: number;
  label: string;
}) {
  const ratio = total > 0 ? used / total : used > 0 ? 1.01 : 0;
  // 예산을 넘겼을 때만 색을 바꾼다.
  const state = ratio > 1 ? "over" : "ok";
  return (
    <div
      className={"nut-meter nut-meter--" + state}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={used}
    >
      <span style={{ transform: `scaleX(${Math.min(ratio, 1)})` }} />
    </div>
  );
}

// 세금 탭 분류 라벨. 문서(엑셀) 생성 코드도 쓰므로 화면 파일이 아니라 여기 둔다.
export const taxClassLabel: Record<TaxClass, string> = {
  taxable_gain: "과세 수익",
  non_taxable_gain: "비과세 수익",
  tax_deductible_expense: "손금 비용",
  non_tax_deductible_expense: "손금불산입 비용",
  tax: "세금",
};

export const payMethodLabel: Record<PayMethod, string> = {
  biz_card: "법인카드",
  personal_card: "개인카드",
  biz_transfer: "법인계좌이체",
};

export const payMethodOptions = (Object.keys(payMethodLabel) as PayMethod[]).map((value) => ({
  value,
  label: payMethodLabel[value],
}));

// 개인카드만 주황 칩, 나머지(학회 돈으로 직접 낸 것)는 같은 색.
export const payMethodChipClass = (method: PayMethod) =>
  "nut-card-chip nut-card-chip--" + (method === "personal_card" ? "personal" : "biz");

// 내용으로 고른 추천 항목(또는 팀). 누르면 그 항목으로 바꾸고 칩은 사라진다.
export function SuggestedCategories({
  options,
  current,
  onPick,
  label = "추천 항목",
}: {
  options: { value: string; label: string }[];
  current?: string | null;
  onPick: (value: string) => void;
  label?: string;
}) {
  // 추천 중 하나를 골랐으면(미리 골라 둔 것 포함) 칩을 감춘다. 다른 걸 고르려면 목록에서(추천이 맨 위).
  if (!options.length || options.some((option) => option.value === current)) return null;
  return (
    // 칩이 <label> 안에 있어서, 막지 않으면 칩 클릭이 라벨을 타고 옆 드롭다운까지 연다.
    <div className="nut-suggest" role="group" aria-label={label} onClick={(event) => event.preventDefault()}>
      <span>추천</span>
      {options.map((option) => (
        <Toggle
          key={option.value}
          size="sm"
          variant="outline"
          className="nut-suggest__tag"
          pressed={current === option.value}
          onPressedChange={() => onPick(option.value)}
        >
          {option.label}
        </Toggle>
      ))}
    </div>
  );
}

// ---------- 화면 공통 입력 칸 ----------

type Option<V> = { value: V; label: string };
type OptionGroup<V> = { label: string; options: Option<V>[] };
const isGroup = <V,>(option: Option<V> | OptionGroup<V>): option is OptionGroup<V> => "options" in option;

// 값이 있을 때 칸 오른쪽에 뜨는 지우기 버튼.
function ClearButton({ onClear }: { onClear: () => void }) {
  return (
    <button type="button" className="nut-select__clear" aria-label="지우기" onClick={onClear}>
      <XIcon className="size-3.5" aria-hidden />
    </button>
  );
}

// 검색해서 고르는 칸. 보이는 이름으로 찾고 잘 맞는 것부터 보여준다(labelSearch). 묶음(추천·전체 등)도 받고,
// 묶음 없는 항목은 이웃끼리 한 묶음으로 본다. multiple이면 값은 배열이고 여러 개를 켜고 끈다.
// onClear를 주면 지우기 버튼이 생긴다.
type LabelSelectProps<V> = {
  id?: string;
  options: Array<Option<V> | OptionGroup<V>>;
  onClear?: () => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  size?: "small";
  "aria-label"?: string;
} & (
  | { multiple?: false; value?: V | null; onChange: (value: V) => void }
  | { multiple: true; value: V[]; onChange: (value: V[]) => void }
);
export function LabelSelect<V extends string | number>(props: LabelSelectProps<V>) {
  const { id, options, onClear, placeholder = "선택", disabled, className, size, "aria-label": ariaLabel } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const groups: OptionGroup<V>[] = [];
  options.forEach((item) => {
    const last = groups.at(-1);
    if (isGroup(item)) groups.push(item);
    else if (last && !last.label) last.options = [...last.options, item];
    else groups.push({ label: "", options: [item] });
  });
  const flat = groups.flatMap((group) => group.options);
  const picked: V[] = props.multiple ? props.value : props.value == null ? [] : [props.value];
  const pickedLabels = picked.flatMap((value) => {
    const label = flat.find((option) => option.value === value)?.label ?? (props.multiple ? String(value) : undefined);
    return label === undefined ? [] : [label];
  });
  const shown = groups
    .map((group) => ({
      ...group,
      options: group.options
        .filter((option) => labelSearch.filterOption(query, option))
        .sort((a, b) => labelSearch.filterSort(a, b, { searchValue: query })),
    }))
    .filter((group) => group.options.length);
  const close = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery("");
  };
  return (
    <span className={cn("nut-select", className)}>
      {/* modal: 대화창 안에서도 목록이 휠로 스크롤되게(person-select.tsx와 같은 이유). */}
      <Popover modal open={open} onOpenChange={close}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            size={size === "small" ? "sm" : "default"}
            role="combobox"
            aria-expanded={open}
            aria-label={ariaLabel}
            disabled={disabled}
            className="nut-select__trigger"
          >
            <span className={cn("truncate", !pickedLabels.length && "text-muted-foreground")}>
              {pickedLabels.length ? pickedLabels.join(", ") : placeholder}
            </span>
            <ChevronsUpDownIcon className="opacity-50" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto min-w-(--radix-popover-trigger-width) max-w-[min(32rem,90vw)] p-0">
          <Command shouldFilter={false}>
            <CommandInput aria-label="검색" placeholder="검색" value={query} onValueChange={setQuery} />
            <CommandList>
              <CommandEmpty>맞는 항목이 없어요</CommandEmpty>
              {shown.map((group, index) => (
                <CommandGroup key={`${index}:${group.label}`} heading={group.label || undefined}>
                  {group.options.map((option) => (
                    <CommandItem
                      key={String(option.value)}
                      value={String(option.value)}
                      onSelect={() => {
                        if (!props.multiple) {
                          props.onChange(option.value);
                          close(false);
                        } else
                          props.onChange(
                            picked.includes(option.value)
                              ? picked.filter((value) => value !== option.value)
                              : [...picked, option.value],
                          );
                      }}
                    >
                      <span>{option.label}</span>
                      {picked.includes(option.value) && <CheckIcon className="ml-auto" aria-label="선택됨" />}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {onClear && picked.length > 0 && !disabled && <ClearButton onClear={onClear} />}
    </span>
  );
}

// 검색 없는 고르기 칸. 값은 문자열(Radix Select). onClear를 주면 지우기 버튼이 생긴다.
export function PlainSelect<V extends string>({
  id,
  value,
  options,
  onChange,
  onClear,
  placeholder,
  disabled,
  className,
  triggerClassName,
  size,
  "aria-label": ariaLabel,
}: {
  id?: string;
  value?: V | null;
  options: Option<V>[];
  onChange: (value: V) => void;
  onClear?: () => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  size?: "small";
  "aria-label"?: string;
}) {
  return (
    <span className={cn("nut-select", className)}>
      <Select value={value ?? ""} onValueChange={(next) => onChange(next as V)} disabled={disabled}>
        <SelectTrigger id={id} aria-label={ariaLabel} size={size === "small" ? "sm" : "default"} className={cn("nut-select__trigger", triggerClassName)}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent position="popper" align="start">
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {onClear && value && !disabled && <ClearButton onClear={onClear} />}
    </span>
  );
}

const groupDigits = (text: string) => {
  const [whole = "", fraction] = text.split(".");
  return whole.replace(/\B(?=(\d{3})+$)/g, ",") + (fraction === undefined ? "" : `.${fraction}`);
};

// 숫자 칸(음수 없음). 치는 동안은 친 글자를 두고(소수점 "1."이 사라지지 않게, 정수면 쉼표만 다시 찍는다),
// 칸을 벗어나면 min·max로 맞추고 천 단위로 끊는다. 위·아래 화살표로 step만큼 바꾼다. 비우면 null.
// money: 0은 빈칸으로 보이고 소수점은 못 친다. integer: 소수점을 못 친다.
// onCommit: 칸을 벗어날 때 맞춘 값(빈칸이면 null).
export function NumberInput({
  value,
  onChange,
  onCommit,
  min,
  max,
  step = 1,
  money: isMoney,
  integer,
  prefix,
  suffix,
  size,
  className,
  ...rest
}: Omit<ComponentProps<"input">, "value" | "defaultValue" | "onChange" | "min" | "max" | "step" | "prefix" | "size"> & {
  value: number | null | undefined;
  onChange?: (value: number | null) => void;
  onCommit?: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  money?: boolean;
  integer?: boolean;
  prefix?: ReactNode;
  suffix?: ReactNode;
  size?: "small";
}) {
  const whole = isMoney || integer;
  const show = (number: number | null | undefined) =>
    number == null || (isMoney && !number) ? "" : groupDigits(String(number));
  const read = (input: string) => {
    const raw = input.replace(whole ? /[^\d]/g : /[^\d.]/g, "");
    const number = raw === "" ? null : Number(raw);
    return number === null || Number.isNaN(number) ? null : number;
  };
  const fit = (number: number | null) =>
    number === null ? null : Math.min(max ?? Infinity, Math.max(min ?? -Infinity, number));
  const [text, setText] = useState(() => show(value));
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== read(text)) setText(show(value));
  }
  return (
    <InputGroup className={cn(size === "small" && "h-8", className)}>
      {prefix && (
        <InputGroupAddon>
          <InputGroupText>{prefix}</InputGroupText>
        </InputGroupAddon>
      )}
      <InputGroupInput
        {...rest}
        inputMode={whole ? "numeric" : "decimal"}
        value={text}
        onChange={(event) => {
          const typed = event.target.value;
          setText(whole ? groupDigits(typed.replace(/[^\d]/g, "")) : typed);
          onChange?.(read(typed));
        }}
        onKeyDown={(event) => {
          rest.onKeyDown?.(event);
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          const next = fit(Math.round(((read(text) ?? 0) + (event.key === "ArrowUp" ? step : -step)) * 1e6) / 1e6);
          setText(show(next));
          onChange?.(next);
        }}
        onBlur={(event) => {
          rest.onBlur?.(event);
          const typed = read(text);
          const next = fit(integer && typed !== null ? Math.round(typed) : typed);
          setText(show(next));
          if (next !== typed) onChange?.(next);
          onCommit?.(next);
        }}
      />
      {suffix && (
        <InputGroupAddon align="inline-end">
          <InputGroupText>{suffix}</InputGroupText>
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}

// 글이 붙은 체크박스.
export function CheckLabel({
  checked,
  disabled,
  onChange,
  className,
  children,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    // nut-inline-form의 label 규칙(세로 쌓기·굵은 글씨)을 덮어쓴다.
    <label className={cn("inline-flex flex-row! items-center! gap-2! min-w-0! font-normal! text-sm!", className)}>
      <Checkbox checked={checked} disabled={disabled} onCheckedChange={(next) => onChange(next === true)} />
      <span>{children}</span>
    </label>
  );
}

// 찾기 칸(돋보기 + 지우기).
export function SearchInput({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <InputGroup className={className}>
      <InputGroupAddon>
        <SearchIcon aria-hidden />
      </InputGroupAddon>
      <InputGroupInput
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton size="icon-xs" aria-label="지우기" onClick={() => onChange("")}>
            <XIcon aria-hidden />
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}

// 하나만 고르는 버튼 묶음(목록/달력, 지출/수입 등). 눌린 것을 다시 눌러도 풀리지 않는다.
export function Choice<V extends string>({
  value,
  options,
  onChange,
  size,
  block,
  className,
  "aria-label": ariaLabel,
}: {
  value?: V;
  options: { value: V; label?: ReactNode; icon?: ReactNode; title?: string }[];
  onChange: (value: V) => void;
  size?: "small";
  block?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size={size === "small" ? "sm" : "default"}
      value={value ?? ""}
      onValueChange={(next) => next && onChange(next as V)}
      aria-label={ariaLabel}
      className={cn("nut-choice", block && "w-full", className)}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          title={option.title}
          aria-label={option.label ? undefined : option.title}
          className={block ? "flex-1" : undefined}
        >
          {option.icon}
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

// 삭제처럼 되돌릴 수 없는 일을 묻는 창. children(버튼)을 누르면 열린다 — 또는 open/onOpenChange로 연다.
// onConfirm이 끝날 때까지 확인 버튼이 돌아가고, 끝나면 닫힌다.

// 화면 위 안내 띠(지난 반기·지각 시간 없음·불러오기 실패).
export function Notice({
  tone,
  title,
  description,
  action,
  className,
}: {
  tone: "info" | "warning" | "error";
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const Icon = tone === "error" ? CircleAlertIcon : tone === "warning" ? TriangleAlertIcon : InfoIcon;
  return (
    <Alert variant={tone === "error" ? "destructive" : tone === "warning" ? "warning" : "default"} className={cn("nut-notice nut-notice--" + tone, className)}>
      <Icon aria-hidden />
      <AlertTitle className="line-clamp-none">{title}</AlertTitle>
      {description && <AlertDescription>{description}</AlertDescription>}
      {action && <div className="col-start-2 mt-2">{action}</div>}
    </Alert>
  );
}

// 예산의 프로젝트 하위 줄 중 이 거래가 속한 줄(서버 projectLineSpend와 같은 규칙). 이은 계약이 있으면 그 계약,
// 없으면 내용에 프로젝트 이름(끝의 분기 표시 뺀)이 하나만 들어 있을 때 그 줄. 못 찾으면 null('프로젝트 미연결').
// lines에는 '프로젝트 미연결' 줄을 넣지 않는다(서버도 그 줄은 나중에 붙인다).
export function projectLineOf<L extends { name: string; contractId?: string }>(
  entry: { contractId?: string; detail: string },
  lines: L[],
): L | null {
  const own = entry.contractId ? lines.find((line) => line.contractId && line.contractId === entry.contractId) : undefined;
  if (own) return own;
  const hits = lines.filter((line) => {
    const base = line.name.replace(/\s*\([^)]*\)\s*$/, "").trim();
    return Boolean(base) && entry.detail.includes(base);
  });
  return hits.length === 1 ? hits[0]! : null;
}
export const UNLINKED_PROJECT = "프로젝트 미연결";
// 하위 줄의 열쇠: 계약이 있으면 계약 id, 없으면 이름(계약 없는 예상 줄, '프로젝트 미연결').
export const projectLineKey = (line: { name: string; contractId?: string }) => line.contractId ?? line.name;

/** 계좌번호 옆 작은 복사 아이콘. 누르면 계좌를 클립보드에 넣고 잠깐 체크로 바뀐다. */
export function CopyAccount({ account }: { account: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = () =>
    navigator.clipboard.writeText(account).then(
      () => {
        setCopied(true);
        toast.success("계좌번호를 복사했어요.");
      },
      () => toast.error("복사하지 못했어요. 브라우저 권한을 확인해 주세요."),
    );
  const Icon = copied ? CheckIcon : CopyIcon;
  return (
    <span className="nut-copy">
      {account}
      <button type="button" className="nut-copy__btn" aria-label="계좌번호 복사" title="복사" onClick={() => void copy()}>
        <Icon size={13} aria-hidden />
      </button>
    </span>
  );
}
