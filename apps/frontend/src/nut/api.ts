import type {
  AttendanceData,
  AttendanceType,
  Billing,
  ContractStatus,
  ContractType,
  Excuse,
  FinanceOverview,
  PayMethod,
  ProjectSuggestion,
  TaxClass,
  TaxOverview,
} from "./types";
import { supabase } from "../lib/supabase";
import type { RefundCandidate } from "./refundAccounts";
import { refreshNotifications } from "@/components/ui/use-notifications";

const baseUrl = (
  import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000"
).replace(/\/$/, "");

export class NutApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "NutApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const session = supabase
    ? (await supabase.auth.getSession()).data.session
    : null;
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.headers ?? {}),
      ...(session?.access_token
        ? { Authorization: `Bearer ${session.access_token}` }
        : {}),
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok)
    throw new NutApiError(
      payload?.error?.message ?? "NUT 데이터를 불러오지 못했어요.",
      response.status,
    );
  return payload.data as T;
}

export type NutMember = {
  id: string;
  displayName: string;
  role: "admin" | "acting" | "alumni";
};

// 로그인한 회원 정보. NUT 권한(admin·acting)이 없으면 403으로 실패한다.
export function fetchMe() {
  return request<{ member: NutMember }>("/api/v1/ping").then((d) => d.member);
}

// 예산안 엑셀(서버가 만든 xlsx)을 내려받는다.
export async function downloadBudgetExcel(periodId: string, filename: string) {
  const session = supabase
    ? (await supabase.auth.getSession()).data.session
    : null;
  const response = await fetch(
    `${baseUrl}/api/v1/finance/budget-export?period=${encodeURIComponent(periodId)}`,
    session?.access_token
      ? { headers: { Authorization: `Bearer ${session.access_token}` } }
      : undefined,
  );
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new NutApiError(
      payload?.error?.message ?? "엑셀 파일을 만들지 못했어요.",
    );
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function fetchOverview(periodId?: string) {
  const query = periodId ? `?period=${encodeURIComponent(periodId)}` : "";
  return request<FinanceOverview>(`/api/v1/finance/overview${query}`);
}

// 모든 쓰기 API는 바뀐 반기의 전체 화면 데이터를 돌려준다.
function send(
  path: string,
  method: "POST" | "PATCH" | "DELETE",
  body: unknown,
) {
  return request<FinanceOverview>(`/api/v1/finance/${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((overview) => {
    // 청구서 상태가 바뀌었을 수 있다 — 사이드바 알림 숫자를 다시 읽는다.
    void refreshNotifications();
    return overview;
  });
}

export type LedgerInput = {
  date: string;
  type: "income" | "expense";
  bucket: string;
  // 지출의 예산 항목 id. 이름을 바꿔도 거래가 그 항목에 남는다.
  budgetNodeId?: string | null;
  detail: string;
  amount: number;
  // 청구인: 그핵드인 페이지 ID. 명단에 없는 사람이면 null이고 claimant에 이름만.
  claimantPersonId?: string | null;
  claimant?: string | null;
  note?: string | null;
  taxClass: TaxClass;
  teamId?: string | null;
  // 프로젝트 금액(계약): 수입이면 받은 돈, 지출이면 팀원 용역비.
  contractId?: string | null;
  // 서비스 지출의 국내(false)·해외(true). 고칠 때만 보낸다.
  overseas?: boolean;
  // 지출의 결제 수단. 청구서에서 온 행이면 청구서 값을 고친다.
  payMethod?: PayMethod;
  // 세금계산서·지출증빙을 받았는지. 청구서에서 온 거래를 고칠 때만 보낸다.
  taxInvoice?: boolean;
};

export const ledgerApi = {
  create: (periodId: string, input: LedgerInput) =>
    send("ledger", "POST", { periodId, ...input }),
  // periodId를 주면 그 반기 예산으로 옮긴다(날짜는 그대로).
  update: (id: string, input: Partial<LedgerInput> & { periodId?: string }) =>
    send("ledger", "PATCH", { id, ...input }),
  remove: (id: string) => send("ledger", "DELETE", { id }),
};

// view: 보고 있는 반기. 다른 반기 예산의 청구서를 처리해도 보던 화면 데이터를 돌려받는다.
export const claimApi = {
  approve: (view: string, id: string, budgetNodeId?: string) =>
    send("claims", "PATCH", { view, id, type: "approve", budgetNodeId }),
  reject: (view: string, id: string) =>
    send("claims", "PATCH", { view, id, type: "reject" }),
  setTaxInvoice: (view: string, id: string, value: boolean) =>
    send("claims", "PATCH", { view, id, type: "taxInvoice", value }),
  setOverseas: (view: string, id: string, value: boolean) =>
    send("claims", "PATCH", { view, id, type: "overseas", value }),
  setCard: (view: string, id: string, payMethod: PayMethod) =>
    send("claims", "PATCH", { view, id, type: "card", payMethod }),
  // 어느 반기 예산에서 나갈 돈인지 바꾼다.
  setPeriod: (view: string, id: string, periodId: string) =>
    send("claims", "PATCH", { view, id, type: "period", periodId }),
  // periodId: 어느 반기 예산에서 나가는지. 청구서의 반기와 다르면 옮기면서 지급한다.
  // budgetNodeId를 안 주면 청구서에 이미 정해진 항목으로 지급한다.
  pay: (view: string, id: string, date: string, periodId: string, budgetNodeId?: string, teamId?: string | null, contractId?: string | null) =>
    send("claims", "PATCH", { view, id, type: "pay", date, periodId, budgetNodeId, teamId, contractId }),
};

export type TeamInput = {
  id?: string;
  scope: "project" | "team";
  term?: "summer" | "regular" | "";
  name: string;
  supportBudget: number;
  technicalBudget: number;
  note?: string | null;
  pastProjectId?: string | null;
  budgetAuto?: boolean;
};

export const accountingApi = {
  saveTeam: (periodId: string, input: TeamInput) =>
    send("accounting", input.id ? "PATCH" : "POST", { periodId, ...input }),
  removeTeam: (id: string) => send("accounting", "DELETE", { id }),
};

export const incomeApi = {
  save: (
    periodId: string,
    input: {
      id?: string;
      name: string;
      budget: number;
      note?: string | null;
      closed?: boolean;
      carryAuto?: boolean;
      groupId?: string;
    },
  ) =>
    send("income-lines", input.id ? "PATCH" : "POST", { periodId, ...input }),
  reorder: (ids: string[]) => send("income-lines", "PATCH", { ids }),
  remove: (id: string) => send("income-lines", "DELETE", { id }),
};

export const incomeGroupApi = {
  create: (periodId: string, name: string) => send("income-groups", "POST", { periodId, name }),
  update: (id: string, input: { name?: string; closed?: boolean }) => send("income-groups", "PATCH", { id, ...input }),
  reorder: (ids: string[]) => send("income-groups", "PATCH", { ids }),
  remove: (id: string) => send("income-groups", "DELETE", { id }),
};

export const placeholderApi = {
  save: (
    periodId: string,
    input: { id?: string; groupName: string; name: string; amount: number },
  ) =>
    send("income-placeholders", input.id ? "PATCH" : "POST", {
      periodId,
      ...input,
    }),
  remove: (id: string) => send("income-placeholders", "DELETE", { id }),
};

export type ContractInput = {
  id?: string;
  name: string;
  type: ContractType;
  status: ContractStatus;
  supplyAmount: number;
  personal?: boolean;
  internal?: boolean;
  contractDate: string | null;
  schedule: Array<{ date: string; supply: number }>;
  payoutMonth: string | null;
  memberCount: number | null;
  // 입금 반기(비우면 규칙)·입금일. 빠지면 그대로.
  receiptPeriodId?: string | null;
  receivedOn?: string | null;
  note: string | null;
  pastProjectId?: string | null;
  ledgerIds?: string[];
};

export type ReceiptMove = { target: string; quarter: string | null; receivedOn: string | null };

export const contractApi = {
  save: (periodId: string, input: ContractInput) =>
    send("contracts", input.id ? "PATCH" : "POST", { periodId, ...input }),
  remove: (id: string) => send("contracts", "DELETE", { id }),
  // 입금 시기 옮기기. quarter("2027-1q")가 있으면 그 분기, 없으면 target 반기. receivedOn은 받은 날(입금 완료).
  moveReceipt: (periodId: string, id: string, { target, quarter, receivedOn }: ReceiptMove) =>
    request<FinanceOverview>("/api/v1/finance/contracts/receipt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ periodId, id, receiptPeriodId: target, receiptQuarter: quarter, receivedOn }),
    }),
  // 부가세·인건비·원천세가 나가는 분기. null이면 따라간다(원천세는 인건비, 나머지는 대금).
  setTiming: (periodId: string, id: string, parts: { vatQuarter?: string | null; payoutQuarter?: string | null; withholdingQuarter?: string | null }) =>
    request<FinanceOverview>("/api/v1/finance/contracts/timing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ periodId, id, ...parts }),
    }),
  projects: (periodId: string) =>
    request<ProjectSuggestion[]>(
      `/api/v1/finance/contracts/projects?period=${encodeURIComponent(periodId)}`,
    ),
  // key: rule:share:<type> | rule:withholding-rate. null이면 기본값.
  setRule: (periodId: string, key: string, value: number | null) =>
    request<FinanceOverview>("/api/v1/finance/contracts", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ periodId, key, value }),
    }),
};

export type BudgetNodeInput = {
  name: string;
  parentId: string | null;
  level: "major" | "middle" | "minor";
  kind: "income" | "expense" | "tax";
  taxClass: TaxClass;
  budget: number;
  formulaExpression?: string | null;
  note?: string | null;
  billing?: Billing;
};

export const budgetApi = {
  createNode: (periodId: string, input: BudgetNodeInput) =>
    send("budget-nodes", "POST", { periodId, ...input }),
  updateNode: (
    id: string,
    input: Partial<
      Pick<
        BudgetNodeInput,
        "name" | "budget" | "formulaExpression" | "note" | "billing"
      > & {
        closed: boolean;
        recurringAmount: number | null;
        recurringCount: number | null;
      }
    >,
  ) => send("budget-nodes", "PATCH", { id, ...input }),
  removeNode: (id: string) => send("budget-nodes", "DELETE", { id }),
  reorder: (ids: string[]) => send("budget-nodes", "PATCH", { ids }),
  updateParameter: (periodId: string, id: string, value: number) =>
    send("parameters", "PATCH", { periodId, id, value }),
  createParameter: (
    periodId: string,
    input: {
      id: string;
      label: string;
      value: number;
      unit: string;
      description: string;
      category?: string;
    },
  ) => send("parameters", "POST", { periodId, ...input }),
  removeParameter: (periodId: string, id: string) =>
    send("parameters", "DELETE", { periodId, id }),
};

export function createPeriod(input: {
  id: string;
  label: string;
  start: string;
  end: string;
  copyFromId: string;
  carryOver?: number;
}) {
  return send("periods", "POST", input);
}

export type RefundAccountInput = {
  id?: string;
  // 그핵드인 페이지 ID. 없으면 서버가 이름·기수·이메일로 명단에서 찾는다.
  personId?: string | null;
  name: string;
  cohort?: string | null;
  email?: string | null;
  bankAccount: string;
};

export const refundApi = {
  save: (periodId: string, input: RefundAccountInput) =>
    send("refund-accounts", input.id ? "PATCH" : "POST", {
      periodId,
      ...input,
    }),
  remove: (periodId: string, id: string) =>
    send("refund-accounts", "DELETE", { periodId, id }),
  // 기수 통째로 지우기: 확인 창에 보여준 계좌들만.
  removeMany: (periodId: string, ids: string[]) =>
    send("refund-accounts", "DELETE", { periodId, ids }),
  // 빈 칸에 계좌를 넣고 '모두 저장'.
  createMany: (periodId: string, accounts: RefundAccountInput[]) =>
    send("refund-accounts", "POST", { periodId, accounts }),
  // 빈 칸을 만들 명단: 활동 회원과 그핵드인 명단(총무·admin만).
  candidates: () =>
    request<{ members: RefundCandidate[]; people: RefundCandidate[] }>(
      "/api/v1/finance/refund-accounts",
    ),
};

export function fetchTax(fy?: number) {
  return request<TaxOverview>(`/api/v1/finance/tax${fy ? `?fy=${fy}` : ""}`);
}

export function saveTaxInput(fy: number, key: string, value: number | null) {
  return request<TaxOverview>("/api/v1/finance/tax", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fy, key, value }),
  });
}

export type AttendanceInput = {
  id?: string;
  date: string;
  name: string;
  email?: string | null;
  project?: string | null;
  type: AttendanceType;
  excuse: Excuse;
  minutesLate: number | null;
  tier?: string | null;
  note?: string | null;
};

// 출석체크는 재무 화면과 따로 불러온다(쿼터별, 예: "26-4Q"). 쓰기는 그 쿼터의 출석 데이터를 돌려준다.
export const attendanceApi = {
  fetch: (quarter: string) =>
    request<AttendanceData>(
      `/api/v1/attendance?quarter=${encodeURIComponent(quarter)}`,
    ),
  save: (quarter: string, input: AttendanceInput) =>
    request<AttendanceData>("/api/v1/attendance", {
      method: input.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quarter, ...input }),
    }),
  // 그 날짜까지의 기록을 벌점·벌금 합계에서 뺀다(쿼터 중). undoClear는 그 쿼터의 가장 최근 초기화를 되돌린다.
  clear: (quarter: string, through: string) =>
    request<AttendanceData>("/api/v1/attendance/resets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quarter, through }),
    }),
  undoClear: (quarter: string) =>
    request<AttendanceData>("/api/v1/attendance/resets", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quarter }),
    }),
  // 새 쿼터 시작: 지금 쿼터를 start 전날로 끝내고 다음 쿼터를 연다.
  startQuarter: (start: string) =>
    request<AttendanceData>("/api/v1/attendance/quarters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ start }),
    }),
  // 쿼터 기간(벌금 기간). 끝을 바꾸면 다음 쿼터 시작이, 시작을 바꾸면 앞 쿼터 끝이 따라 바뀐다.
  saveQuarter: (quarter: string, change: { start: string } | { end: string }) =>
    request<AttendanceData>("/api/v1/attendance/quarters", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quarter, ...change }),
    }),
  // key: '<규칙 id>.points'·'<규칙 id>.fine'·'session-minutes'
  saveRule: (quarter: string, key: string, value: number) =>
    request<AttendanceData>("/api/v1/attendance/rules", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quarter, key, value }),
    }),
  remove: (quarter: string, id: string) =>
    request<AttendanceData>("/api/v1/attendance", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quarter, id }),
    }),
};
