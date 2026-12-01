import { Tag } from "antd";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { contractApi } from "./api";
import type { BudgetNode, FinanceOverview, PayMethod, ProjectSuggestion, TaxClass } from "./types";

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
  return data.budgetTree.filter(
    (node) => node.kind === "expense" && !parents.has(node.id),
  );
}

export function incomeCategories(data: FinanceOverview) {
  const names = new Set<string>(data.incomeLines.map((line) => line.name));
  data.ledger
    .filter((entry) => entry.type === "income")
    .forEach((entry) => names.add(entry.bucket));
  return [...names];
}

// 검색 칸이 있는 Select 공통. 보이는 이름(label)으로 찾고 — antd 기본은 value(항목 id)로 찾아서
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

// 항목이 속한 대분류 이름. 목록에서 "어디에 쓴 돈인지"를 한눈에 보여주는 데 쓴다.
export function majorOf(data: FinanceOverview, name: string) {
  const byId = new Map(data.budgetTree.map((node) => [node.id, node]));
  let node: BudgetNode | undefined = data.budgetTree.find(
    (item) => item.name === name,
  );
  while (node?.parentId) node = byId.get(node.parentId);
  return node && node.name !== name ? node.name : undefined;
}

// 회계 항목 이름으로 어느 팀 돈인지 판단한다. 팀을 고르게 할지, 어떤 팀 목록을 보여줄지에 쓴다.
// ponytail: 이름 규칙에 기댄다("방학/정규 프로젝트 … 지원비", "HR팀 지원비" 등). 항목 이름을 크게 바꾸면 여기도 고친다.
const OPS_TEAM_BY_BUCKET: Record<string, string> = {
  "HR팀 지원비": "HR팀",
  "PR팀 지원비": "PR팀",
  "대외협력팀 지원비": "대외협력팀",
  "회장단 지원비": "회장단",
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

export function teamsFor(data: FinanceOverview, bucket: string) {
  const target = teamTarget(bucket);
  if (!target) return [];
  return data.accountingSummaries.filter((team) =>
    target.scope === "project"
      ? team.scope === "project" && team.term === target.term
      : team.scope === "team",
  );
}

// 거래를 이을 프로젝트 금액(계약). 수입: 프로젝트 수입 줄('26-2 정규 프로젝트')이면 그 줄의 계약(받을 돈).
// 지출: '인건비' 항목(또는 그 아래)이면 팀원 용역비가 있는 계약(방학·사이드). 해당 없으면 빈 배열.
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
  const parent = node?.parentId ? data.budgetTree.find((item) => item.id === node.parentId) : undefined;
  const payroll = node?.name.trim() === "인건비" || parent?.name.trim() === "인건비";
  return payroll ? all.filter((contract) => contract.payout > 0) : [];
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
export function usePeriodProjects() {
  const { data } = useNut();
  const [list, setList] = useState<ProjectSuggestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    contractApi.projects(data.period.id).then(
      (next) => {
        if (!alive) return;
        setList(next);
        setError(null);
      },
      (err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : "프로젝트를 불러오지 못했습니다.");
      },
    );
    return () => {
      alive = false;
    };
  }, [data.period.id, data.contracts, data.accountingSummaries]);
  return { list, error };
}

// 프로젝트는 기업마다 분기에 하나라 기업 이름이 곧 프로젝트 이름이다(분기·유형은 칩으로).
export const projectName = (project: Pick<ProjectSuggestion, "company">) => project.company;
// 제목이 기업 이름의 되풀이('볼라 (26.4Q)')가 아니면 한 줄 설명으로 보여준다.
export const projectSubtitle = (project: Pick<ProjectSuggestion, "company" | "title">) =>
  project.title.startsWith(project.company) || /\(\d{2}\.\dQ(-S)?\)$/.test(project.title) ? undefined : project.title;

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

// 내용으로 고른 추천 항목. 누르면 그 항목으로 바꾼다(지금 고른 것은 눌린 모양).
export function SuggestedCategories({
  options,
  current,
  onPick,
}: {
  options: { value: string; label: string }[];
  current?: string | null;
  onPick: (value: string) => void;
}) {
  if (!options.length) return null;
  return (
    <div className="nut-suggest" role="group" aria-label="추천 항목">
      <span>추천</span>
      {options.map((option) => (
        <Tag.CheckableTag
          key={option.value}
          checked={current === option.value}
          onChange={() => onPick(option.value)}
        >
          {option.label}
        </Tag.CheckableTag>
      ))}
    </div>
  );
}
