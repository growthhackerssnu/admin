export type TaxClass =
  | "non_taxable_gain"
  | "taxable_gain"
  | "tax_deductible_expense"
  | "non_tax_deductible_expense"
  | "tax";

export type LedgerType = "income" | "expense";
export type ClaimStatus = "review" | "approved" | "paid" | "rejected";
export type BucketKind = "income" | "expense" | "tax";
export type BucketLevel = "major" | "middle" | "minor";
// 언제 내는 돈인지: 매 반기, 봄·여름 반기만, 가을·겨울 반기만, 이번 반기만(새 반기로 복사하지 않음).
export type Billing = "every" | "spring" | "fall" | "once";

export interface BudgetNode {
  id: string;
  name: string;
  parentId: string | null;
  level: BucketLevel;
  kind: BucketKind;
  taxClass: TaxClass;
  budget: number;
  spent: number;
  actual: number;
  remaining: number;
  variance: number;
  order: number;
  // 항목 자체 금액(직접 입력 또는 계산식). 결제 시기가 아닌 반기에는 budget이 0이어도 이 값은 남는다.
  amount: number;
  billing: Billing;
  offSeason: boolean;
  formula?: string;
  formulaKey?: string;
  formulaExpression?: string;
  note?: string;
  // 종료 = 이번 반기에 이 항목으로 더 나갈 돈 없음. 지출 항목이면 어느 단계에나 있다.
  // closed는 자기 표시, closedByParent는 상위 항목이 종료돼서 종료로 보는지.
  closed?: boolean;
  closedByParent?: boolean;
  // 아래 값은 가장 아래 지출 항목에만 있다.
  // 정기 지출: 회당 금액 × 이번 반기 총 횟수. paidCount는 이 항목으로 기록된 지출 건수.
  recurringAmount?: number;
  recurringCount?: number;
  paidCount?: number;
  projection?: LineProjection;
  // 부가세·인건비·원천징수세 줄: 금액은 손으로 적지 않고 이 반기에 들어오는 프로젝트에서 계산한다(서버 계산).
  // 프로젝트별 하위 줄. contractId가 없으면 계약 없는 프로젝트 수입 줄이거나 '프로젝트 미연결'(budget 0, 어느 프로젝트에도 못 붙인 거래).
  // group: 인건비 줄의 묶음('3Q 정규 프로젝트 인건비'). 있으면 화면은 인건비 줄 대신 묶음별로 나눠 보여 준다.
  projectLines?: Array<{ name: string; contractId?: string; group?: string; budget: number; spent: number }>;
  // 인건비 줄의 묶음 순서. 돈이 없는 묶음도 0원으로 보인다.
  projectGroups?: string[];
}

// 반기 말까지 이 항목으로 쓸 돈. 종료면 쓴 돈, 정기 지출이면 쓴 돈 + 남은 횟수분, 아니면 max(예산, 쓴 돈).
export interface LineProjection {
  basis: "closed" | "recurring" | "budget";
  expected: number;
  toSpend: number;
  // > 0 초과 예상, < 0 남김.
  overrun: number;
  remainingCount: number;
}

export interface BudgetParameter {
  id: string;
  label: string;
  value: number;
  unit: string;
  description: string;
  category: string;
  sortOrder: number;
}

// 직접 입력하지 않고 다른 기준에서 계산되는 값(19기 총원 = 대협+HR+PR 등).
export interface DerivedParameter {
  id: string;
  label: string;
  category: string;
  unit: string;
  expression: string;
  value: number;
}

export interface BudgetLine {
  id: string;
  name: string;
  parentId: string;
  taxClass: TaxClass;
  budget: number;
  spent: number;
  actual: number;
  remaining: number;
  variance: number;
  note?: string;
}

export interface IncomeLine {
  id: string;
  name: string;
  budget: number;
  actual: number;
  remaining: number;
  variance: number;
  sortOrder: number;
  note?: string;
  taxClass: TaxClass;
  // 대분류(IncomeGroup) id.
  groupId: string | null;
  // 이번 반기에 더 들어올 돈 없음. closedByParent는 대분류가 잠겨서 잠근 것으로 보는지.
  closed: boolean;
  closedByParent: boolean;
  // 프로젝트 줄: 계획 금액은 이 반기에 들어올 계약 합계다(서버가 계산, 손으로 고치지 않는다).
  byContract: boolean;
  contracts?: Array<{
    id: string;
    name: string;
    amount: number;
    pastProjectId?: string | null;
    thumbnailUrl?: string | null;
  }>;
  // 잔금 줄: 계획 금액을 지난 반기 예상 잔액에서 자동으로 가져온다.
  carryAuto?: boolean;
  // 프로젝트 수입 줄('26-2 정규 프로젝트' 꼴).
  projectGroup?: boolean;
}

// 수입 계획의 대분류. kind: project(계약에서 생긴 줄이 들어가는 곳, 뺄 수 없다), carry(잔금).
export interface IncomeGroup {
  id: string;
  name: string;
  sortOrder: number;
  closed: boolean;
  kind?: string;
}

// 수입 계획의 더미 프로젝트(아직 이을 계약이 없을 때 숫자만).
export interface IncomePlaceholder {
  id: string;
  groupName: string;
  name: string;
  amount: number;
}

export interface MonthlyFlow {
  month: string;
  label: string;
  budget: number;
  actual: number;
  remaining: number;
  variance: number;
  income: number;
}

export interface LedgerEntry {
  id: string;
  date: string;
  month: number;
  type: LedgerType;
  // 항목 이름. 예산 항목에 이어져 있으면 그 항목의 지금 이름이다.
  bucket: string;
  // 기록 당시 이름. 그 뒤 항목 이름을 바꿔 지금 이름과 다를 때만 있다(툴팁).
  bucketRecorded?: string;
  // 이은 예산 항목(지출만). 없으면 이름으로 집계된다.
  budgetNodeId?: string;
  detail: string;
  income: number;
  expense: number;
  balance: number;
  amount: number;
  // 청구인 이름(그핵드인 명단의 이름, 명단에 없는 사람이면 적힌 이름)과 그핵드인 페이지·사진(명단에 있을 때만).
  claimant?: string;
  claimantPersonId?: string;
  claimantPhoto?: string;
  note?: string;
  source: string;
  taxClass: TaxClass;
  claimId?: string;
  teamId?: string;
  // 이 거래가 들어온(또는 나간) 프로젝트 계약.
  contractId?: string;
  // 지출의 결제 수단: 청구서에서 온 행은 청구서 값, 직접 적은 행은 거래 값. 예전에 직접 적은 행은 비어 있다.
  payMethod?: PayMethod;
  // 서비스 지출(기술지원비·구독료·미분류)만: 해외 서비스면 true. 고른 적 없으면 내용으로 추정한 값.
  overseas?: boolean;
}

export type ContractType = "regular" | "vacation" | "side";
export type ContractStatus = "planned" | "signed" | "active" | "done" | "cancelled";

// 프로젝트 계약(발생 기준). 금액은 서버(src/nut/lib/contracts.ts)가 계산한다.
export type ReceiptSource = "received" | "override" | "rule";

// 부가세·인건비가 나가는 때. source: set(직접 정함) · paid(이은 지급 거래) · receipt(대금과 같이) · payroll(원천세: 인건비와 같이). quarter는 "2027-1q", 반기만 알면 없음.
export interface PartTiming {
  periodId: string;
  quarter?: string;
  source: "set" | "paid" | "receipt" | "payroll";
  // 이은 지급 거래의 분기.
  paidQuarter?: string;
  // 직접 정하지 않으면 따라갈 분기(부가세·인건비는 대금, 원천세는 인건비).
  followQuarter?: string;
  // 다 냈다(더 옮길 돈이 없어 잠긴다).
  settled?: boolean;
}

export interface ProjectContract {
  id: string;
  // 계약의 반기(프로젝트 분기가 속한 반기).
  periodId: string;
  name: string;
  quarter: { year: number; quarter: number };
  // 수입 계획의 프로젝트 줄 이름('26-2 정규 프로젝트').
  incomeGroup: string;
  // 입금 반기: 이은 입금 거래(received) → 직접 정함(override, 미리 입금됨) → 규칙(방학 같은 반기, 정규·사이드 다음 반기).
  receiptPeriodId: string;
  receiptPeriodLabel: string;
  receiptSource: ReceiptSource;
  receiptPeriodInput?: string;
  // 입금 분기("2027-1q"). 반기만 정해졌으면 없다.
  receiptQuarter?: string;
  vatTiming?: PartTiming;
  payrollTiming?: PartTiming;
  withholdingTiming?: PartTiming;
  receivedOnInput?: string;
  // 보고 있는 반기에 들어오는(들어온) 돈.
  landingHere: number;
  type: ContractType;
  status: ContractStatus;
  contractDate?: string;
  // 청구(세금계산서) 일정. supply는 공급가액. 비면 계약일(없으면 반기 말)에 전액.
  schedule: Array<{ date: string; supply: number }>;
  payoutMonthInput?: string;
  memberCount?: number;
  note?: string;
  // 이은 DH 프로젝트(dh.past_projects.id).
  pastProjectId?: string;
  thumbnailUrl?: string | null;
  // 개인 계약(법인화 전, 26-3Q까지): 인당 금액 × 인원. 부가세·용역비·원천세 없음, 학회 몫은 (금액 − 3.3%)의 절반.
  personal: boolean;
  // 내부 프로젝트(학회 자체): 받는 돈이 없어 금액이 모두 0이고 수입·부가세 계산에서 빠진다.
  internal?: boolean;
  // 입금일을 적었는데(프로젝트 탭 '입금 완료') 이은 입금 거래가 없음. 더 받을 돈은 0, 실제 수입은 회계 내역에서만.
  receivedWithoutRecord?: boolean;
  supply: number;
  vat: number;
  total: number;
  share: number;
  clubShare: number;
  // 팀원 용역비(원천징수 대상 지급액)와 그 원천세.
  payout: number;
  withholding: number;
  payoutMonth: string;
  received: number;
  paidOut: number;
  toReceive: number;
  toPay: number;
  installments: Array<{ date: string; supply: number; vat: number }>;
}

// 이 반기 분기의 DH 프로젝트와, 거기 붙은 금액(계약)·팀 지원비. 금액이 없으면 draft(금액 초안)가 온다.
export interface ProjectSuggestion {
  id: string;
  notionPageId: string | null;
  thumbnailUrl?: string | null;
  // DH 프로젝트 상태(won·in_progress·completed·cancelled). 과거에 가져온 행은 null.
  status?: string | null;
  title: string;
  company: string;
  year: number;
  quarter: number;
  // "26-3Q Side" 같은 분기 표기(백서 우선).
  label: string;
  memberCount: number | null;
  contractId: string | null;
  // 이 프로젝트의 팀 지원비(AccountingSummary.id)와, 없을 때 만들 팀의 이름·학기.
  teamId: string | null;
  team: { name: string; term: "summer" | "regular" };
  draft: {
    name: string;
    type: ContractType;
    status: ContractStatus;
    memberCount: number | null;
    personal: boolean;
    pastProjectId: string;
  } | null;
}

export interface ContractRules {
  share: Record<ContractType, number>;
  withholdingRate: number;
}

// 팀이 지정된 회계 행(거래 내역)을 팀별로 모은 것. id는 회계 행 id.
export interface AccountingDetail {
  id: string;
  teamId: string;
  scope: "project" | "team";
  owner: string;
  category: "support" | "technical";
  date: string;
  detail: string;
  amount: number;
  balance: number;
  claimant?: string;
}

export interface AccountingSummary {
  id: string;
  scope: "project" | "team";
  term: "summer" | "regular" | "";
  name: string;
  supportBudget: number;
  supportSpent: number;
  technicalBudget: number;
  technicalSpent: number;
  entryCount: number;
  note?: string;
  // 프로젝트 팀의 DH 프로젝트(dh.past_projects.id). 운영팀·예전 팀은 없다.
  pastProjectId?: string;
  // 예산이 예산안에서 왔는지. 프로젝트 팀은 설정(1인당 팀지원비 × 인원, 팀당 한 달 기술지원비 × 개월 수, 사이드는 0원), 운영팀은 예산안의 그 팀 항목.
  budgetAuto?: boolean;
}

export interface Claim {
  id: string;
  // 어느 반기 예산에서 나갈 돈인지. 처리할 청구서는 다른 반기 것도 같이 온다.
  periodId: string;
  date: string;
  detail: string;
  amount: number;
  claimant: string;
  // 청구인의 그핵드인 페이지·사진(명단 ID로 찾는다). 명단에 없는 사람이면 이름만 있다.
  claimantPersonId?: string;
  claimantPhoto?: string;
  // 예산 항목 이름(이어져 있으면 지금 이름). Slack으로 들어오면 '미분류'.
  bucket: string;
  bucketRecorded?: string;
  budgetNodeId?: string;
  status: ClaimStatus;
  source: string;
  // true = 개인카드(돌려줄 돈, 영수증 필요). payMethod === "personal_card"와 같다.
  prepaid: boolean;
  payMethod: PayMethod;
  // 세금계산서·지출증빙을 받았는지(개인카드·법인계좌이체는 이게 있어야 매입세액 공제).
  taxInvoice: boolean;
  // 해외 서비스 결제인지(해외는 매입세액 공제 안 됨, 해외지급수수료). 없으면 내용으로 추정.
  overseas?: boolean;
  slackLink?: string;
  mine: boolean;
  bankAccount?: string;
  note?: string;
  rejectReason?: string;
  reviewedAt?: string;
  paidAt?: string;
  ledgerEntryId?: string;
}

export interface RefundAccount {
  id: string;
  name: string;
  cohort?: string;
  // 계좌 주인의 그핵드인 페이지·사진(명단에 있을 때만).
  personId?: string;
  photo?: string;
  email?: string;
  bankAccount: string;
}

export interface PeriodSummary {
  id: string;
  label: string;
  operatingCohort: number;
  start: string;
  end: string;
}

export interface TaxSummary {
  taxableGains: number;
  nonTaxableGains: number;
  deductibleExpenses: number;
  nonDeductibleExpenses: number;
  freelanceContractCost: number;
  corporateTax: number;
  withholdingTax: number;
  vat: number;
  totalTax: number;
}

export interface FinanceOverview {
  periods: PeriodSummary[];
  // 고치기(모든 쓰기)는 총무·admin만. false면 화면은 보기 전용.
  viewer: { canEdit: boolean };
  period: {
    id: string;
    label: string;
    operatingCohort: number;
    start: string;
    end: string;
    asOf: string;
  };
  fiscalYear: { label: string; start: string; end: string };
  openingCash: number;
  currentCash: number;
  // 아직 시작하지 않은 반기에서만: 지금 통장 잔액 = 바로 전 반기의 잔액.
  carriedCash?: { periodId: string; label: string; amount: number };
  // 지난 반기 예산에서 아직 돈이 오가는 동안(통장은 하나, 예산은 둘): 지난 반기 예산에서 더 나갈 돈·더 들어올 돈.
  overlap?: { periodId: string; label: string; operatingCohort: number; toPay: number; toCome: number };
  incomeBudget: number;
  incomeActual: number;
  expenseBudget: number;
  expenseActual: number;
  plan: { income: number; expense: number; net: number };
  actual: { income: number; expense: number; net: number };
  variance: { income: number; expense: number; net: number };
  remaining: { income: number; expense: number; net: number };
  // 예상 잔액: closing = currentCash + incomeToCome − budgetRest − scheduled + overlap.toCome − overlap.toPay.
  // closedSaved는 종료한 항목이 예산보다 덜 쓴 돈(−면 더 쓴 돈), overrun은 초과 예상 합계(설명용).
  projection: {
    currentCash: number;
    incomeToCome: number;
    budgetRest: number;
    scheduled: number;
    closedSaved: number;
    overrun: number;
    closing: number;
    // 예산안 기준 잔액 → 지금 기준 예상 잔액: 무엇 때문에 얼마(+ 늘림, − 줄임). 합치면 두 잔액의 차이와 같다.
    bridge?: { key: string; label: string; amount: number }[];
    // 프로젝트 계약: + toReceive − toPay(= vat + payout − paidOut).
    // vatInBudget: 예산에 '부가세' 줄이 있어 부가세는 그 줄(남은 예산)로 빠진다 — 여기 vat는 0.
    contracts: { toReceive: number; vat: number; vatInBudget?: boolean; payout: number; payoutInBudget?: boolean; paidOut: number; toPay: number };
  };
  contracts: ProjectContract[];
  // 다른 반기 계약 중 이 반기에 들어오는 것(지난 반기 4Q 정규 등).
  incomingContracts: ProjectContract[];
  contractRules: ContractRules;
  budgetTree: BudgetNode[];
  parameters: BudgetParameter[];
  derivedParameters: DerivedParameter[];
  budgetLines: BudgetLine[];
  incomeGroups: IncomeGroup[];
  incomeLines: IncomeLine[];
  incomePlaceholders?: IncomePlaceholder[];
  monthlyFlows: MonthlyFlow[];
  ledger: LedgerEntry[];
  // 지난 반기 거래의 (종류, 항목 이름, 내용). 항목 추천(suggest.ts)용, 편집 권한자에게만 온다.
  categoryHints?: { type: LedgerType; bucket: string; detail: string }[];
  accountingDetails: AccountingDetail[];
  accountingSummaries: AccountingSummary[];
  claims: Claim[];
  // 총무·admin에게만 내려온다. 그 외에는 빈 배열.
  refundAccounts: RefundAccount[];
  tax: TaxSummary;
}

export interface TaxOverview {
  fiscalYear: number;
  fiscalYears: number[];
  range: { start: string; end: string };
  taxStart: string;
  filingDue: string;
  // 법인세 중간예납(둘째 사업연도부터)·신고·지방소득세 기한. 주말·고정 공휴일이면 다음 날로 미룬 날짜.
  deadlines: TaxDeadline[];
  totals: {
    taxableGains: number;
    nonTaxableGains: number;
    deductibleExpenses: number;
    nonDeductibleExpenses: number;
  };
  corporate: {
    // 과세 수익에 반영된 선수금: 지난 회계연도에서 넘어온 것 / 다음 회계연도로 넘긴 것.
    deferredIn: number;
    deferredOut: number;
    outputVat: number;
    inputVat: number;
    businessIncome: number;
    // 이월결손금: 지난해까지 남은 것 / 이번에 쓴 것 / 다음 해로 넘길 것.
    lossIn: number;
    lossUsed: number;
    lossOut: number;
    // 회계상 당기순손익과 지난해까지 쌓인 이익잉여금(결손이면 마이너스).
    netIncome: number;
    retainedIn: number;
    taxBase: number;
    tax: number;
    lines: Array<{ from: number; to: number; rate: number; tax: number }>;
    rates: number[];
    newRates: boolean;
    local: number;
    total: number;
    // 회계연도 말 거래 내역 잔액과 그날 아직 안 낸 부가세(음수면 환급받을 돈).
    cashEnd: number;
    vatOwed: number;
  };
  vat: Array<{
    key: string;
    start: string;
    end: string;
    due: string;
    // 예정신고기간이 세금 계산 시작 전에 끝났으면 null. notice면 예정신고 대신 예정고지(직전 공급가액 1.5억 미만).
    prelim: {
      end: string;
      due: string;
      prevSupply: number;
      notice: boolean;
      noticeAmount: number;
    } | null;
    salesRows: TaxRow[];
    inputRows: TaxRow[];
    // 이 기의 손금 지출 전부. 매입 증빙(세금계산서·카드 전표·영수증) 확인용.
    expenseRows: TaxRow[];
    receipts: number;
    included: boolean;
    supply: number;
    outputTax: number;
    inputTax: number;
    // 지출에서 자동으로 계산한 매입세액과 그 근거. inputTaxManual이면 직접 고친 값이 inputTax다.
    inputTaxAuto: number;
    inputTaxSpend: number;
    inputTaxCount: number;
    inputTaxManual: boolean;
    payable: number;
    // 계약 청구 일정(공급시기) 기준 매출. 아직 안 들어온 돈 포함.
    contracts: {
      supply: number;
      outputTax: number;
      lines: Array<{ name: string; date: string; supply: number; vat: number }>;
    };
  }>;
  withholding: {
    semiannual: boolean;
    months: Array<{
      month: string;
      // 그 달 지급분의 원천징수율(%, 지방소득세 포함). 2026년까지 3.3, 2027년부터 설정값(2.2).
      rate: number;
      due: string;
      simpleDue: string;
      // 사업소득: 회계 내역의 용역비 지급(인건비 항목)에서 계산한 세전 지급액. 손으로 적지 않는다.
      business: WithheldTax;
      // 받는 사람 수와 사람별 지급액(간이지급명세서 줄). 이름은 거래 내용 끝의 '(박지윤, 2)'에서 읽는다.
      people: number;
      lines: Array<{ name: string; project?: string; paid: number; tax: number }>;
      // 방학·사이드 계약의 용역비를 이 달에 준다고 본 예상.
      forecast: {
        paid: number;
        tax: number;
        names: string[];
        lines: Array<{ name: string; paid: number; tax: number }>;
      };
    }>;
    // 지급명세서는 지급한 해 단위. 그 해에 저장된 모든 달의 합계와 제출 기한.
    years: Array<{ year: number; businessPaid: number; business: string }>;
  };
  entries: Array<{
    id: string;
    periodId: string;
    date: string;
    type: LedgerType;
    bucket: string;
    detail: string;
    amount: number;
    taxClass: TaxClass;
    // 청구서로 들어온 행만: 법인카드 / 개인카드 / 법인계좌이체(영수증은 slackLink 스레드).
    payMethod?: PayMethod;
    taxInvoice?: boolean;
    overseas?: boolean;
    slackLink?: string;
    claimId?: string;
    // 선수금: in = 지난 회계연도에 들어와 이번 수익, out = 이번에 들어와 다음 회계연도 수익(계산에서 빠짐).
    deferred?: "in" | "out";
    // 표준손익계산서 계정(null이면 손익에 안 넣음)과 매입세액 공제 대상인지.
    account: { code: string; name: string } | null;
    vatEligible: boolean;
  }>;
}

export type TaxDeadline = { label: string; date: string; note?: import("react").ReactNode };
export type WithheldTax = { paid: number; national: number; local: number };
export type TaxRow = {
  id: string;
  periodId: string;
  date: string;
  detail: string;
  bucket: string;
  amount: number;
  payMethod?: PayMethod;
  taxInvoice?: boolean;
  overseas?: boolean;
  slackLink?: string;
  // 청구서로 들어온 행만. 세금계산서 받음 토글에 쓴다.
  claimId?: string;
};

export type PayMethod = "biz_card" | "personal_card" | "biz_transfer";

export type AttendanceType = "late" | "absent" | "quest";
export type Excuse = "excused" | "partial" | "unexcused";

export type AttendanceRecord = {
  id: string;
  date: string;
  name: string;
  // 그핵드인 페이지 ID(명단에 있는 사람). 명단에 없는 사람이면 null이고 이름만 있다.
  personId: string | null;
  // 사람을 묶는 키. 서버가 명단 ID로 회원을 찾아 채운다.
  email: string | null;
  // 그 쿼터 명단에 없는 회원(지금 쿼터에서 acting이 아니게 된 회원)의 기록이라 합계에서 뺀다.
  former: boolean;
  project: string | null;
  type: AttendanceType;
  excuse: Excuse;
  minutesLate: number | null;
  // 직접 고른 지각 구간(규칙 id). null이면 자동.
  tier: string | null;
  note: string | null;
  source: string;
  penalty: {
    label: string;
    points: number;
    fine: number;
    needsMinutes?: boolean;
    // 직접 고른 구간으로 매긴 벌점.
    manual?: boolean;
  };
  // 이 쿼터 중 벌점 초기화 날짜 이전 기록이라 합계에 들어가지 않는다.
  cleared: boolean;
};

// 출석체크는 쿼터(그핵 분기, "26-4Q")별로 본다. 벌점·벌금이 쿼터마다 새로 시작한다.
export type AttendanceData = {
  quarter: { key: string; start: string; end: string; current: boolean };
  // 첫 기록의 쿼터부터 지금 쿼터까지(최근 것이 위로).
  quarters: string[];
  // 벌점·벌금 기준을 가져온 NUT 반기. 없으면 기본값이고 기준을 고칠 수 없다.
  period: { id: string; label: string } | null;
  // 그 쿼터에 활동하던 기수(명단의 기준).
  cohorts: string[];
  canEdit: boolean;
  // 새 쿼터 시작(지금 쿼터 끝내기)은 총무·부회장·관리자만.
  canStartQuarter: boolean;
  clearedThrough: string | null;
  // 이 쿼터 중 초기화 기록(최근 것이 위로).
  resets: Array<{ id: string; clearedThrough: string; createdAt: string }>;
  sessionMinutes: number;
  rules: Array<{ id: string; label: string; points: number; fine: number }>;
  // photo: 그핵드인 프로필 사진(없으면 null).
  roster: Array<{
    email: string;
    name: string;
    cohort: string | null;
    personId: string | null;
    photo: string | null;
  }>;
  records: AttendanceRecord[];
};
