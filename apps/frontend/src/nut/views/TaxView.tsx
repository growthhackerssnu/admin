import { LoadingScreen } from "@/lib/LoadingScreen";
import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { createPortal } from "react-dom";
import { LiveNumber } from "@/components/ui/live-number";
import { CircleAlert, Trash2, TriangleAlert } from "lucide-react";
import {
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AppButton as Button } from "@/components/ui/app-button";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { claimApi, fetchTax, ledgerApi, saveTaxInput } from "../api";
import {
  CheckLabel,
  money,
  NumberInput,
  payMethodLabel,
  PlainSelect,
  shortDate,
  taxClassLabel,
  today,
  useNut,
} from "../shared";
import {
  CORPORATE_STEPS,
  VAT_STEPS,
  WITHHOLDING_STEPS,
  dDayLabel,
  daysLeft,
  toCsv,
  type TaxStep,
} from "../taxWorkflow";
import {
  balanceSheet,
  corporateWorkbook,
  incomeStatement,
  evidenceLabel,
  evidenceOf,
  needsEvidence,
  vatWorkbook,
  withholdingWorkbook,
  xlsx,
  type Sheet,
} from "../taxDocs";
import type {
  PayMethod,
  TaxClass,
  TaxDeadline,
  TaxOverview,
  TaxRow,
} from "../types";

export type TaxKind = "corporate" | "vat" | "withholding";

const dotted = (date: string) => date.replaceAll("-", ".");
const monthLabel = (month: string) =>
  `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`;
const vatLabel = (key: string) =>
  `${key.slice(0, 4)}년 ${key.endsWith("-1") ? "1기" : "2기"}`;

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
// 엑셀이 한글을 깨뜨리지 않게 BOM을 붙여 내려받는다.
const downloadCsv = (name: string, rows: Array<Array<string | number>>) =>
  download(
    name,
    new Blob(["\ufeff" + toCsv(rows)], { type: "text/csv;charset=utf-8" }),
  );
const downloadXlsx = (name: string, sheets: Sheet[]) =>
  download(
    name,
    new Blob([xlsx(sheets)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );

const sum = (rows: TaxRow[]) => rows.reduce((total, row) => total + row.amount, 0);

const amountProps = {
  size: "small" as const,
  min: 0,
  money: true,
  suffix: "원",
  className: "nut-tax__amount",
};

// 하나만 고르는 단추 묶음. 고른 것을 다시 눌러도 풀리지 않는다.
function Segments<T extends string>({
  value,
  options,
  onChange,
  className,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      className={className}
      value={value}
      onValueChange={(next) => next && onChange(next as T)}
    >
      {options.map((option) => (
        <ToggleGroupItem key={option.value} value={option.value}>
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

// 다가오는 기한. 가장 가까운 것을 강조하고 지난 것은 뺀다.
function Deadlines({ items }: { items: TaxDeadline[] }) {
  const now = today();
  const upcoming = items
    .filter((item) => daysLeft(item.date, now) !== null)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!upcoming.length)
    return <p className="nut-hint">이 화면의 신고 기한은 모두 지났습니다.</p>;
  return (
    <ul className="nut-deadlines" aria-label="다가오는 기한">
      {upcoming.map((item, index) => (
        <li
          key={item.label + item.date}
          className={index === 0 ? "nut-deadlines__next" : undefined}
        >
          <span className="nut-deadlines__dday">
            {dDayLabel(item.date, now)}
          </span>
          <strong>{item.label}</strong>
          <span>{dotted(item.date)}</span>
          {item.note && <small>{item.note}</small>}
        </li>
      ))}
    </ul>
  );
}

// 단계를 실제로 하는 곳: 홈택스·위택스 첫 화면 링크와 메뉴 경로.
// (홈택스 메뉴 주소는 개편 때마다 바뀌어서 첫 화면만 링크하고 경로는 글로 적는다.)
function StepLinks({ step }: { step: TaxStep }) {
  if (!step.links?.length) return null;
  return (
    <ul className="nut-steps__links">
      {step.links.map((link) => (
        <li key={link.label + link.path}>
          <a href={link.url} target="_blank" rel="noreferrer">
            {link.label} ↗
          </a>
          {link.path && <span> {link.path}</span>}
        </li>
      ))}
    </ul>
  );
}

// 신고 단계 체크리스트. 체크는 <prefix><id> 키로 기간마다 따로 저장된다.
// actions: 단계 아래 붙는 버튼(서류 내려받기·증빙 보기). ready: 그 일을 끝낸 단계 —
// 자동으로 체크하지 않고 '체크하세요'만 띄운다.
function Checklist({
  prefix,
  steps,
  checked,
  canEdit,
  onToggle,
  compact,
  actions = {},
  ready,
}: {
  prefix: string;
  steps: TaxStep[];
  checked: Set<string>;
  canEdit: boolean;
  onToggle: (key: string, done: boolean) => void;
  compact?: boolean;
  actions?: Partial<Record<string, ReactNode>>;
  ready?: Set<string>;
}) {
  const done = steps.filter((step) => checked.has(prefix + step.id)).length;
  return (
    <ol className={"nut-steps" + (compact ? " nut-steps--compact" : "")}>
      {steps.map((step) => (
        <li key={step.id}>
          <CheckLabel
            checked={checked.has(prefix + step.id)}
            disabled={!canEdit}
            onChange={(done) => onToggle(prefix + step.id, done)}
          >
            <strong>{step.title}</strong>
          </CheckLabel>
          {ready?.has(prefix + step.id) && !checked.has(prefix + step.id) && (
            <small className="nut-steps__ready">끝났으면 체크하세요</small>
          )}
          {!compact && <p>{step.detail}</p>}
          {!compact && <StepLinks step={step} />}
          {actions[step.id] && (
            <div className="nut-steps__actions">{actions[step.id]}</div>
          )}
        </li>
      ))}
      <li className="nut-steps__progress">
        {done}/{steps.length} 완료
      </li>
    </ol>
  );
}

// 세금: 회계연도(12월 1일 ~ 11월 30일)를 고르고 법인세 / 부가세 / 원천징수세 탭에서 각각 신고 절차를 따라간다.
// 금액은 회계 행의 세금 분류에서 나온다 — 법인세 탭의 '분류 확인'에서 바로 고칠 수 있다.
export default function TaxView({ kind }: { kind: TaxKind }) {
  const { data, run } = useNut();
  const canEdit = data.viewer.canEdit;
  const [tax, setTax] = useState<TaxOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [card, setCard] = useState<"all" | "missing" | PayMethod>("all");
  const [periodSlot, setPeriodSlot] = useState<HTMLElement | null>(null);
  const [showAllVat, setShowAllVat] = useState(false);
  useEffect(() => setPeriodSlot(document.getElementById("nut-period-slot")), []);
  const [vatKey, setVatKey] = useState<string | null>(null);
  const [vatFilter, setVatFilter] = useState<"all" | "eligible" | "missing">(
    "all",
  );
  // 서류를 내려받은 단계(체크 키). 새로고침하면 사라지는 '체크하세요' 안내용이다.
  const [ready, setReady] = useState<Set<string>>(new Set());
  const markReady = (...keys: string[]) =>
    setReady((current) => new Set([...current, ...keys]));

  const load = useCallback(async (fy?: number) => {
    try {
      setError(null);
      setTax(await fetchTax(fy));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "세금 정보를 불러오지 못했습니다.",
      );
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function saveInput(key: string, value: number | null) {
    if (!tax) return;
    try {
      setTax(await saveTaxInput(tax.fiscalYear, key, value));
      toast.success("저장했습니다.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "저장하지 못했습니다.",
      );
    }
  }

  async function reclassify(id: string, taxClass: TaxClass) {
    if (!tax) return;
    if (
      await run(
        () => ledgerApi.update(id, { taxClass }),
        "세금 분류를 바꿨습니다.",
      )
    )
      await load(tax.fiscalYear);
  }

  async function setInvoice(claimId: string, value: boolean) {
    if (!tax) return;
    if (
      await run(
        () => claimApi.setTaxInvoice(claimId, value),
        value
          ? "세금계산서·지출증빙을 받은 것으로 표시했습니다."
          : "세금계산서·지출증빙 표시를 해제했습니다.",
      )
    )
      await load(tax.fiscalYear);
  }
  async function setOverseas(claimId: string, value: boolean) {
    if (!tax) return;
    if (
      await run(
        () => claimApi.setOverseas(claimId, value),
        value ? "해외 서비스로 표시했습니다." : "국내 서비스로 표시했습니다.",
      )
    )
      await load(tax.fiscalYear);
  }
  const evidence = (row: TaxRow) => (
    <EvidenceTools row={row} canEdit={canEdit} onInvoice={setInvoice} onOverseas={setOverseas} />
  );

  if (error)
    return (
      <Alert variant="destructive">
        <CircleAlert aria-hidden />
        <AlertTitle>{error}</AlertTitle>
      </Alert>
    );
  if (!tax)
    return (
      <LoadingScreen inline />
    );

  const checked = new Set(tax.steps);
  const toggle = (key: string, done: boolean) =>
    void saveInput(key, done ? 1 : null);
  const fyLabel = (fy: number) => `${fy} 회계연도`;

  // ── 법인세 ──
  function corporatePage(tax: TaxOverview) {
    const c = tax.corporate;
    const shown = tax.entries.filter((entry) =>
      card === "all"
        ? true
        : card === "missing"
          ? entry.type === "expense" && needsEvidence(entry)
          : entry.payMethod === card,
    );
    const missingEvidence = tax.entries.filter(
      (entry) => entry.type === "expense" && needsEvidence(entry),
    ).length;
    const corpPrefix = `fy:${tax.fiscalYear}:corp:step:`;
    const bs = balanceSheet(tax);
    const is = incomeStatement(tax);
    const packageButton = (stepId: string, label: string) => (
      <Button
        size="small"
        onClick={() => {
          downloadXlsx(
            `법인세_세무사전달_${tax.fiscalYear}.xlsx`,
            corporateWorkbook(tax),
          );
          markReady(corpPrefix + stepId);
        }}
      >
        {label}
      </Button>
    );
    const showMissing = (
      <Button
        size="small"
        onClick={() => {
          setCard("missing");
          document.getElementById("classes")?.scrollIntoView({ behavior: "smooth" });
        }}
      >
        증빙 없음 {missingEvidence}건 보기
      </Button>
    );
    const corpActions = {
      books: (
        <Button
          size="small"
          onClick={() =>
            document.getElementById("classes")?.scrollIntoView({ behavior: "smooth" })
          }
        >
          분류 확인으로 가기
        </Button>
      ),
      statements: packageButton("statements", "손익계산서·재무상태표 초안 (엑셀)"),
      adjustment: packageButton("adjustment", "세무사 전달용 패키지 (엑셀)"),
      archive: missingEvidence ? showMissing : (
        <span className="nut-hint">지출 증빙이 모두 있습니다.</span>
      ),
    };
    const corpReady = new Set(ready);
    if (!missingEvidence) corpReady.add(corpPrefix + "archive");
    const missingReceipts = shown.filter(
      (entry) => entry.payMethod === "personal_card" && !entry.slackLink,
    ).length;
    const steps = CORPORATE_STEPS.filter(
      (step) =>
        step.id !== "interim" ||
        tax.deadlines.some((item) => item.label.includes("중간예납")),
    );
    return (
      <>
        <Deadlines items={tax.deadlines} />

        <section className="nut-panel" aria-labelledby="corp-steps">
          <header className="nut-panel__head">
            <div>
              <h2 id="corp-steps">신고 절차</h2>
              <p className="nut-panel__sub">
                {fyLabel(tax.fiscalYear)} 법인세. 수익사업에서 난 소득에만
                과세합니다(법인세법 제4조③).
              </p>
            </div>
          </header>
          <Checklist
            prefix={corpPrefix}
            steps={steps}
            checked={checked}
            canEdit={canEdit}
            onToggle={toggle}
            actions={corpActions}
            ready={corpReady}
          />
        </section>

        <section className="nut-panel" aria-labelledby="corporate">
          <header className="nut-panel__head">
            <div>
              <h2 id="corporate">법인세 계산</h2>
              <p className="nut-panel__sub">
                세율{" "}
                {c.rates.map((rate) => `${Math.round(rate * 100)}%`).join(" · ")}{" "}
                (
                {c.newRates
                  ? "2026년 이후 시작한 사업연도"
                  : "2025년 이전 시작한 사업연도"}
                )
              </p>
            </div>
            <strong className="nut-tax__total"><LiveNumber>{money(c.total)}</LiveNumber></strong>
          </header>
          <dl className="nut-tax__lines">
            <div>
              <dt>과세 수익</dt>
              <dd><LiveNumber>{money(tax.totals.taxableGains)}</LiveNumber></dd>
            </div>
            {c.deferredIn > 0 && (
              <div className="nut-tax__detail">
                <dt>└ 지난 회계연도에 들어온 선수금 포함</dt>
                <dd><LiveNumber>{money(c.deferredIn)}</LiveNumber></dd>
              </div>
            )}
            {c.deferredOut > 0 && (
              <div className="nut-tax__detail">
                <dt>└ 다음 회계연도로 넘긴 선수금 제외</dt>
                <dd><LiveNumber>{money(c.deferredOut)}</LiveNumber></dd>
              </div>
            )}
            <div className="nut-tax__detail">
              <dt>− 매출 부가세 (수익 아님)</dt>
              <dd><LiveNumber>{money(c.outputVat)}</LiveNumber></dd>
            </div>
            <div>
              <dt>− 손금 비용</dt>
              <dd><LiveNumber>{money(tax.totals.deductibleExpenses)}</LiveNumber></dd>
            </div>
            <div className="nut-tax__detail">
              <dt>+ 공제받는 매입세액 (비용 아님)</dt>
              <dd><LiveNumber>{money(c.inputVat)}</LiveNumber></dd>
            </div>
            <div className="nut-tax__sub">
              <dt>소득 (결손이면 0)</dt>
              <dd><LiveNumber>{money(c.businessIncome)}</LiveNumber></dd>
            </div>
            <div className="nut-tax__sub">
              <dt>과세표준</dt>
              <dd><LiveNumber>{money(c.taxBase)}</LiveNumber></dd>
            </div>
            {c.lines.map((line) => (
              <div key={line.from} className="nut-tax__detail">
                <dt>
                  <LiveNumber>{money(line.from)}</LiveNumber> 초과 ~ <LiveNumber>{money(line.to)}</LiveNumber> ×{" "}
                  {Math.round(line.rate * 100)}%
                </dt>
                <dd><LiveNumber>{money(line.tax)}</LiveNumber></dd>
              </div>
            ))}
            <div>
              <dt>법인세</dt>
              <dd><LiveNumber>{money(c.tax)}</LiveNumber></dd>
            </div>
            <div>
              <dt>지방소득세 (법인세의 10%, 따로 신고)</dt>
              <dd><LiveNumber>{money(c.local)}</LiveNumber></dd>
            </div>
          </dl>
          <p className="nut-hint">
            수익·비용은 부가세를 뺀 공급가액 기준입니다. 공제받지 못하는
            매입세액은 비용에 그대로 둡니다. 비과세 수익{" "}
            <LiveNumber>{money(tax.totals.nonTaxableGains)}</LiveNumber>, 손금불산입 비용{" "}
            <LiveNumber>{money(tax.totals.nonDeductibleExpenses)}</LiveNumber>은 계산에서 뺐습니다.
          </p>
        </section>

        <section className="nut-panel" aria-labelledby="income-statement">
          <header className="nut-panel__head">
            <div>
              <h2 id="income-statement">표준손익계산서</h2>
              <p className="nut-panel__sub">
                홈택스 화면의 코드 칸에 옮겨 적으세요. 부가세를 뺀 금액입니다. 여기 없는
                칸은 비워 둡니다. 계정은 예산 항목과 내용으로 나눈 것이라 이상하면 분류를
                확인하세요.
              </p>
            </div>
          </header>
          <dl className="nut-tax__lines">
            {is.lines.map((line) => (
              <div key={line.code}>
                <dt>
                  {line.section} · {line.name} ({line.code})
                </dt>
                <dd><LiveNumber>{money(line.amount)}</LiveNumber></dd>
              </div>
            ))}
            <div className="nut-tax__sub">
              <dt>영업손익</dt>
              <dd><LiveNumber>{money(is.operating)}</LiveNumber></dd>
            </div>
            <div>
              <dt>법인세비용 (법인세 + 지방소득세)</dt>
              <dd><LiveNumber>{money(is.corporateTax)}</LiveNumber></dd>
            </div>
            <div className="nut-tax__sub">
              <dt>당기순손익 (재무상태표 381, 결손금처리계산서와 같음)</dt>
              <dd><LiveNumber>{money(is.netIncome)}</LiveNumber></dd>
            </div>
          </dl>
        </section>

        <section className="nut-panel" aria-labelledby="balance">
          <header className="nut-panel__head">
            <div>
              <h2 id="balance">표준재무상태표 ({tax.range.end} 기준)</h2>
              <p className="nut-panel__sub">
                홈택스 법인세 신고의 표준재무상태표 화면에 같은 이름의 칸을 찾아
                옮겨 적으세요. 여기 없는 칸은 비워 둡니다. 신고하는 날이 아니라
                사업연도 종료일 기준입니다.
              </p>
            </div>
          </header>
          <dl className="nut-tax__lines">
            {bs.lines.map((line) => (
              <div key={line.label}>
                <dt>
                  {line.group} · {line.label}
                  {line.code && ` (${line.code})`}
                  {line.code === "003" && canEdit && (
                    <NumberInput
                      size="small"
                      min={0}
                      value={c.cashEnd ?? undefined}
                      suffix="원"
                      className="nut-tax__rate"
                      onCommit={(typed) => {
                        const value = typed ?? null;
                        if (value !== c.cashEnd)
                          void saveInput(`fy:${tax.fiscalYear}:cash-end`, value);
                      }}
                    />
                  )}
                  <small className="nut-hint"> {line.note}</small>
                </dt>
                <dd>
                  {line.amount === null ? "통장 잔액을 적으세요" : <LiveNumber>{money(line.amount)}</LiveNumber>}
                </dd>
              </div>
            ))}
            <div className="nut-tax__sub">
              <dt>자산 총계</dt>
              <dd>{bs.assets === null ? "—" : <LiveNumber>{money(bs.assets)}</LiveNumber>}</dd>
            </div>
            <div className="nut-tax__sub">
              <dt>부채 총계</dt>
              <dd><LiveNumber>{money(bs.liabilities)}</LiveNumber></dd>
            </div>
            <div className="nut-tax__sub">
              <dt>자본 총계 (자산 − 부채)</dt>
              <dd>{bs.equity === null ? "—" : <LiveNumber>{money(bs.equity)}</LiveNumber>}</dd>
            </div>
          </dl>
          <p className="nut-hint">
            법인화 전 이월액은 주식이 아니므로 자본잉여금의 직접기재 칸에 이름을
            적어 넣습니다(그런 칸이 없으면 보통주자본금 335). 결손금은 마이너스로 적습니다.
          </p>
        </section>

        <section className="nut-panel" aria-labelledby="classes">
          <header className="nut-panel__head">
            <div>
              <h2 id="classes">분류 확인 (구분경리)</h2>
              <p className="nut-panel__sub">
                이 회계연도의 거래 <LiveNumber value={tax.entries.length} unit="건" />. 분류를 바꾸면 세금이
                다시 계산됩니다. 다음 회계연도에 받을 돈이 미리 들어왔다면(예:
                12월분 11월 입금) 수입 행에서 &apos;선수금&apos;을 체크하세요.
              </p>
            </div>
            <Button
              size="small"
              onClick={() =>
                downloadCsv(`법인세_거래_${tax.fiscalYear}.csv`, [
                  ["날짜", "구분", "항목", "내용", "금액", "세금 분류", "결제 수단", "선수금"],
                  ...tax.entries.map((entry) => [
                    entry.date,
                    entry.type === "income" ? "수입" : "지출",
                    entry.bucket,
                    entry.detail,
                    entry.amount,
                    taxClassLabel[entry.taxClass],
                    entry.payMethod ? payMethodLabel[entry.payMethod] : "",
                    entry.deferred === "in"
                      ? "지난 회계연도분"
                      : entry.deferred === "out"
                        ? "다음 회계연도로 넘김"
                        : "",
                  ]),
                ])
              }
            >
              CSV 내려받기
            </Button>
          </header>
          <div className="nut-toolbar">
            <Segments
              value={card}
              options={[
                { value: "all", label: "전체" },
                { value: "biz_card", label: payMethodLabel.biz_card },
                { value: "personal_card", label: payMethodLabel.personal_card },
                { value: "biz_transfer", label: payMethodLabel.biz_transfer },
                { value: "missing", label: `증빙 없음 ${missingEvidence}` },
              ]}
              onChange={setCard}
            />
            {card !== "all" && (
              <p className="nut-summary-line">
                <LiveNumber value={shown.length} unit="건" /> ·{" "}
                <LiveNumber>{money(shown.reduce((sum, entry) => sum + entry.amount, 0))}</LiveNumber>
                {missingReceipts > 0 && (
                  <span className="nut-negative">
                    {" "}
                    · 영수증 스레드 없음 {missingReceipts}건
                  </span>
                )}
              </p>
            )}
          </div>
          {card !== "all" && (
            <p className="nut-hint">
              {card === "missing"
                ? "세금계산서·지출증빙을 못 받았거나(개인카드·계좌이체), 개인카드인데 영수증 스레드가 없거나, 청구서 없이 직접 적어 증빙을 모르는 지출입니다."
                : "청구서로 들어온 지출만 결제 수단을 압니다. 직접 적은 거래는 '전체'에서 보입니다."}
            </p>
          )}
          <ul className="nut-list">
            {shown.map((entry) => (
              <li key={entry.id} className="nut-list__row">
                <div>
                  <strong>
                    {entry.detail}
                    {entry.deferred === "in" && (
                      <>
                        {" "}
                        <WorkspaceStatus>지난 회계연도 선수금</WorkspaceStatus>
                      </>
                    )}
                    {entry.deferred === "out" && (
                      <>
                        {" "}
                        <WorkspaceStatus>다음 회계연도로 넘김</WorkspaceStatus>
                      </>
                    )}
                  </strong>
                  <RowMeta row={entry} />
                  {entry.type === "expense" && evidence(entry)}
                </div>
                <div className="nut-list__end">
                  <span className={"nut-amount nut-amount--" + entry.type}>
                    {entry.type === "income" ? "+" : "−"}
                    {entry.amount.toLocaleString("ko-KR")}원
                  </span>
                  {entry.type === "income" && (
                    <CheckLabel
                      checked={!!entry.deferred}
                      disabled={!canEdit}
                      onChange={(on) =>
                        void saveInput(`deferred:${entry.id}`, on ? 1 : null)
                      }
                    >
                      선수금
                    </CheckLabel>
                  )}
                  {canEdit ? (
                    <PlainSelect
                      size="small"
                      className="nut-tax__class"
                      value={entry.taxClass}
                      options={(entry.type === "income"
                        ? (["taxable_gain", "non_taxable_gain"] as const)
                        : ([
                            "tax_deductible_expense",
                            "non_tax_deductible_expense",
                            "tax",
                          ] as const)
                      ).map((taxClass) => ({
                        value: taxClass,
                        label: taxClassLabel[taxClass],
                      }))}
                      onChange={(taxClass) => void reclassify(entry.id, taxClass)}
                    />
                  ) : (
                    <WorkspaceStatus>
                      {taxClassLabel[entry.taxClass]}
                    </WorkspaceStatus>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </>
    );
  }

  // ── 부가세 ──
  function vatPage(taxAll: TaxOverview) {
    if (!taxAll.vat.length)
      return <p className="nut-hint">이 회계연도에 걸친 부가세 과세기간이 없어요.</p>;
    // 지금 운영팀(고른 반기)이 볼 일이 있는 기만: 과세기간이 반기와 겹치거나(그 기간 매출·매입을 챙긴다)
    // 예정·확정 신고 기한이 반기 안에 드는 기(신고·납부를 한다). 없으면 전부.
    const { start: periodStart, end: periodEnd } = data.period;
    const ownVat = taxAll.vat.filter(
      (item) =>
        (item.start <= periodEnd && item.end >= periodStart) ||
        [item.prelim?.due, item.due].some((date) => date && date >= periodStart && date <= periodEnd),
    );
    const hiddenVat = showAllVat || !ownVat.length ? 0 : taxAll.vat.length - ownVat.length;
    const tax = { ...taxAll, vat: hiddenVat ? ownVat : taxAll.vat };
    const now = today();
    // 기본은 확정신고 기한이 아직 안 지난 첫 기.
    const period =
      tax.vat.find((item) => item.key === vatKey) ??
      tax.vat.find((item) => item.due >= now) ??
      tax.vat.at(-1)!;
    const deadlines = tax.vat.flatMap((item): TaxDeadline[] => [
      ...(item.prelim
        ? [
            item.prelim.notice
              ? {
                  label: `${vatLabel(item.key)} 예정고지 납부`,
                  date: item.prelim.due,
                  note: (
                    <>
                      고지서로 납부 · 예상 <LiveNumber>{money(item.prelim.noticeAmount)}</LiveNumber>
                      {item.prelim.noticeAmount < 500_000 ? " (50만원 미만이라 고지 없음)" : ""}
                    </>
                  ),
                }
              : { label: `${vatLabel(item.key)} 예정신고·납부`, date: item.prelim.due },
          ]
        : []),
      { label: `${vatLabel(item.key)} 확정신고·납부`, date: item.due },
    ]);
    const steps = VAT_STEPS.filter(
      (step) => step.id !== "prelim" || period.prelim,
    );
    const vatPrefix = `vat:${period.key}:step:`;
    const vatDoc = (...stepIds: string[]) => {
      downloadXlsx(
        `부가세_${period.key}_신고자료.xlsx`,
        vatWorkbook(period, vatLabel(period.key)),
      );
      markReady(...stepIds.map((id) => vatPrefix + id));
    };
    const missing = period.expenseRows.filter(needsEvidence);
    const evidenceRows = period.expenseRows.filter((row) =>
      vatFilter === "missing"
        ? needsEvidence(row)
        : vatFilter === "eligible"
          ? period.inputRows.some((input) => input.id === row.id)
          : true,
    );
    const toEvidence = () => {
      setVatFilter("missing");
      document.getElementById("vat-evidence")?.scrollIntoView({ behavior: "smooth" });
    };
    const vatActions = {
      sales: (
        <>
          <Button size="small" onClick={() => vatDoc("sales")}>
            매출처별 세금계산서합계표 초안 (엑셀)
          </Button>
          <span className="nut-hint">
            과세 수익 <LiveNumber value={period.salesRows.length} unit="건" /> — 아래 &apos;매출&apos; 목록과
            홈택스 발급 목록을 맞추세요.
          </span>
        </>
      ),
      purchases: missing.length ? (
        <Button size="small" onClick={toEvidence}>
          증빙 없음 {missing.length}건 보기
        </Button>
      ) : (
        <span className="nut-hint">
          손금 지출 <LiveNumber value={period.expenseRows.length} unit="건" /> 모두 증빙이 있습니다.
        </span>
      ),
      compute: (
        <Button size="small" onClick={() => vatDoc("compute")}>
          신고서 요약·합계표 (엑셀)
        </Button>
      ),
      file: (
        <Button size="small" onClick={() => vatDoc("file")}>
          신고서 요약·합계표 (엑셀)
        </Button>
      ),
    };
    const vatReady = new Set(ready);
    if (period.expenseRows.length && !missing.length)
      vatReady.add(vatPrefix + "purchases");
    return (
      <>
        <Deadlines items={deadlines} />
        {tax.vat.length > 1 && (
          <Segments
            className="nut-tax__periods"
            value={period.key}
            options={tax.vat.map((item) => ({
              value: item.key,
              label: vatLabel(item.key),
            }))}
            onChange={setVatKey}
          />
        )}
        {(hiddenVat > 0 || showAllVat) && (
          <Button type="link" size="small" onClick={() => setShowAllVat((value) => !value)}>
            {showAllVat ? "이번 반기에 신고할 기만 보기" : `다른 기 ${hiddenVat}개도 보기`}
          </Button>
        )}

        <section className="nut-panel" aria-labelledby="vat-steps">
          <header className="nut-panel__head">
            <div>
              <h2 id="vat-steps">{vatLabel(period.key)} 신고 절차</h2>
              <p className="nut-panel__sub">
                {dotted(period.start)} – {dotted(period.end)} · 확정신고{" "}
                {dotted(period.due)}
                {period.prelim &&
                  (period.prelim.notice
                    ? <> · 직전 과세기간 공급가액 <LiveNumber>{money(period.prelim.prevSupply)}</LiveNumber> (1.5억 미만) → 예정고지 대상, {dotted(period.prelim.due)}까지 고지서 납부</>
                    : <> · 직전 과세기간 공급가액 <LiveNumber>{money(period.prelim.prevSupply)}</LiveNumber> → {dotted(period.prelim.end)}까지분 예정신고 {dotted(period.prelim.due)}</>)}
              </p>
            </div>
          </header>
          <Checklist
            prefix={vatPrefix}
            steps={steps}
            checked={checked}
            canEdit={canEdit}
            onToggle={toggle}
            actions={vatActions}
            ready={vatReady}
          />
        </section>

        <section className="nut-panel" aria-labelledby="vat">
          <header className="nut-panel__head">
            <div>
              <h2 id="vat">부가세 계산</h2>
              <p className="nut-panel__sub">
                과세 수익 입금액에서 공급가액을, 지출 내역에서 매입세액을
                계산합니다.
              </p>
            </div>
            <strong className="nut-tax__total">
              <LiveNumber>{money(Math.abs(period.payable))}</LiveNumber>
            </strong>
          </header>
          <dl className="nut-tax__lines">
            <div>
              <dt>과세 수익 입금액</dt>
              <dd><LiveNumber>{money(period.receipts)}</LiveNumber></dd>
            </div>
            <div>
              <dt>
                입금액에 부가세 포함
                <Switch
                  size="sm"
                  checked={period.included}
                  disabled={!canEdit}
                  onCheckedChange={(on) =>
                    void saveInput(`vat:${period.key}:vat-included`, on ? 1 : 0)
                  }
                />
              </dt>
              <dd>공급가액 <LiveNumber>{money(period.supply)}</LiveNumber></dd>
            </div>
            <div>
              <dt>매출세액 (10%)</dt>
              <dd><LiveNumber>{money(period.outputTax)}</LiveNumber></dd>
            </div>
            {period.contracts.lines.length > 0 && (
              <div className="nut-tax__detail">
                <dt>
                  프로젝트 금액 기준 (입금일, 없으면 입금 반기 말 = 공급시기)
                  <small>
                    {period.contracts.lines
                      .map((line) => `${shortDate(line.date)} ${line.name} ${money(line.supply)}`)
                      .join(" · ")}
                  </small>
                </dt>
                <dd>
                  <LiveNumber>{money(period.contracts.outputTax)}</LiveNumber>
                  <small>공급가액 <LiveNumber>{money(period.contracts.supply)}</LiveNumber></small>
                </dd>
              </div>
            )}
            <div>
              <dt>
                − 매입세액
                <span className="nut-hint">
                  {period.inputTaxManual
                    ? <>직접 입력</>
                    : <>자동: 공제 가능 지출 <LiveNumber>{money(period.inputTaxSpend)}</LiveNumber> (<LiveNumber value={period.inputTaxCount} unit="건" />: 법인카드 + 세금계산서 받은 건) × 10/110</>}
                </span>
              </dt>
              <dd>
                {canEdit ? (
                  <>
                    <NumberInput
                      key={`${period.key}:${period.inputTax}`}
                      {...amountProps}
                      value={period.inputTax}
                      onCommit={(typed) => {
                        const value = typed ?? 0;
                        if (value !== period.inputTax)
                          void saveInput(`vat:${period.key}:input-tax`, value);
                      }}
                    />
                    {period.inputTaxManual && (
                      <Button
                        type="link"
                        size="small"
                        onClick={() =>
                          void saveInput(`vat:${period.key}:input-tax`, null)
                        }
                      >
                        자동으로
                      </Button>
                    )}
                  </>
                ) : (
                  <LiveNumber>{money(period.inputTax)}</LiveNumber>
                )}
              </dd>
            </div>
            <div className="nut-tax__sub">
              <dt>{period.payable < 0 ? "환급 예상" : "낼 부가세"}</dt>
              <dd><LiveNumber>{money(Math.abs(period.payable))}</LiveNumber></dd>
            </div>
          </dl>
          <p className="nut-hint">
            예정신고·예정고지로 이미 낸 세액은 확정신고 때 뺍니다. 세금 계산
            시작일({dotted(tax.taxStart)}) 전 거래는 넣지 않습니다.
          </p>
        </section>

        <section className="nut-panel" aria-labelledby="vat-sales">
          <header className="nut-panel__head">
            <div>
              <h2 id="vat-sales">매출 — 세금계산서 발급 확인</h2>
              <p className="nut-panel__sub">
                <LiveNumber value={period.salesRows.length} unit="건" /> ·{" "}
                <LiveNumber>{money(sum(period.salesRows))}</LiveNumber>. 과세 수익으로 분류한
                입금입니다. 각 건에 전자세금계산서를 발급했는지 홈택스 발급
                목록과 맞추세요.
              </p>
            </div>
          </header>
          <ul className="nut-list">
            {period.salesRows.map((row) => (
              <li key={row.id} className="nut-list__row">
                <div>
                  <strong>{row.detail}</strong>
                  <RowMeta row={row} />
                </div>
                <span className="nut-amount">
                  {row.amount.toLocaleString("ko-KR")}원
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="nut-panel" aria-labelledby="vat-evidence">
          <header className="nut-panel__head">
            <div>
              <h2 id="vat-evidence">매입 증빙</h2>
              <p className="nut-panel__sub">
                이 기의 손금 지출 <LiveNumber value={period.expenseRows.length} unit="건" />. 법인카드 전표나
                세금계산서·지출증빙이 있어야 매입세액을 공제받습니다. 받았으면
                바로 체크하세요 — 매입세액이 다시 계산됩니다.
              </p>
            </div>
            <Button
              size="small"
              disabled={!period.salesRows.length && !period.expenseRows.length}
              onClick={() => vatDoc()}
            >
              엑셀 내려받기
            </Button>
          </header>
          <div className="nut-toolbar">
            <Segments
              value={vatFilter}
              options={[
                { value: "all", label: "전체" },
                {
                  value: "eligible",
                  label: `공제 대상 ${period.inputRows.length}`,
                },
                { value: "missing", label: `증빙 없음 ${missing.length}` },
              ]}
              onChange={setVatFilter}
            />
            <p className="nut-summary-line">
              <LiveNumber value={evidenceRows.length} unit="건" /> · <LiveNumber>{money(sum(evidenceRows))}</LiveNumber>
            </p>
          </div>
          <ul className="nut-list">
            {evidenceRows.map((row) => (
              <li key={row.id} className="nut-list__row">
                <div>
                  <strong>{row.detail}</strong>
                  <RowMeta row={row} />
                  {evidence(row)}
                </div>
                <span className="nut-amount">
                  {row.amount.toLocaleString("ko-KR")}원
                </span>
              </li>
            ))}
          </ul>
        </section>
      </>
    );
  }

  // ── 원천징수세 ──
  function withholdingPage(tax: TaxOverview) {
    const w = tax.withholding;
    const paidMonths = w.months.filter(
      (row) => row.business.paid + row.other.paid > 0,
    );
    const deadlines: TaxDeadline[] = [
      ...paidMonths.flatMap((row) => [
        { label: `${monthLabel(row.month)} 지급분 원천세 신고·납부`, date: row.due },
        { label: `${monthLabel(row.month)} 지급분 간이지급명세서`, date: row.simpleDue },
      ]),
      ...w.years.flatMap((year) => [
        ...(year.businessPaid
          ? [{ label: `${year.year}년 사업소득 지급명세서`, date: year.business, note: "간이지급명세서를 매월 모두 냈으면 면제" }]
          : []),
        ...(year.otherPaid
          ? [{ label: `${year.year}년 기타소득 지급명세서`, date: year.other }]
          : []),
      ]),
    ];
    return (
      <>
        {paidMonths.length ? (
          <Deadlines items={deadlines} />
        ) : (
          <p className="nut-hint">
            이 회계연도에 적은 지급액이 없어 신고할 원천세가 없습니다. 외부
            강사·프리랜서에게 돈을 주면 지급한 달에 적으세요.
          </p>
        )}

        <section className="nut-panel" aria-labelledby="wh-steps">
          <header className="nut-panel__head">
            <div>
              <h2 id="wh-steps">신고 절차 (지급한 달마다)</h2>
              <p className="nut-panel__sub">
                체크는 아래 달별 카드에서 합니다.
              </p>
            </div>
            <label className="nut-tax__toggle">
              반기별 납부 승인
              <Switch
                size="sm"
                checked={w.semiannual}
                disabled={!canEdit}
                onCheckedChange={(on) => void saveInput("wh:semiannual", on ? 1 : null)}
              />
            </label>
          </header>
          <ol className="nut-steps">
            {WITHHOLDING_STEPS.map((step) => (
              <li key={step.id}>
                <strong>{step.title}</strong>
                <p>{step.detail}</p>
                <StepLinks step={step} />
              </li>
            ))}
          </ol>
          <p className="nut-hint">
            반기별 납부는 직전 연도 상시고용인원 20명 이하일 때 6월·12월에
            관할 세무서에 신청해 승인받으면 됩니다(소득세법 제128조②). 승인을
            받았다면 켜세요 — 기한이 7월 10일·1월 10일로 바뀝니다.
          </p>
        </section>

        {w.legacy && (
          <Alert variant="warning" className="pr-12">
            <TriangleAlert aria-hidden />
            <AlertTitle>예전에 회계연도 합계로 적은 지급액이 있습니다</AlertTitle>
            <AlertDescription>
              사업소득 <LiveNumber>{money(w.legacy.business)}</LiveNumber>, 기타소득 <LiveNumber>{money(w.legacy.other)}</LiveNumber>. 원천세는 지급한 달마다 신고하므로 아래 달별로 나눠 적은 뒤 지우세요.
            </AlertDescription>
            {canEdit && (
              <Button
                size="small"
                className="absolute top-2 right-2"
                aria-label="삭제"
                title="삭제"
                icon={<Trash2 size={14} aria-hidden />}
                onClick={async () => {
                  await saveInput(`fy:${tax.fiscalYear}:business-paid`, null);
                  await saveInput(`fy:${tax.fiscalYear}:other-paid`, null);
                }}
              />
            )}
          </Alert>
        )}

        <div className="nut-vat-grid">
          {[...w.months].reverse().map((row) => {
            const total =
              row.business.national + row.business.local +
              row.other.national + row.other.local;
            const paid = row.business.paid + row.other.paid + row.forecast.paid > 0;
            return (
              <section key={row.month} className="nut-panel nut-vat">
                <div className="nut-vat__head">
                  <strong>{monthLabel(row.month)} 지급분</strong>
                  <span>
                    신고·납부 {shortDate(row.due)}
                    {paid && ` (${dDayLabel(row.due, today())})`}
                  </span>
                </div>
                <dl className="nut-tax__lines">
                  {(
                    [
                      ["business", "사업소득 (3.3%)"],
                      ["other", "기타소득 (8.8%)"],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key}>
                      <dt>
                        {label}
                        {canEdit ? (
                          <NumberInput
                            key={`${row.month}:${key}:${row[key].paid}`}
                            {...amountProps}
                            prefix="지급액"
                            value={row[key].paid}
                            onCommit={(typed) => {
                              const value = typed ?? 0;
                              if (value !== row[key].paid)
                                void saveInput(
                                  `wh:${row.month}:${key}-paid`,
                                  value || null,
                                );
                            }}
                          />
                        ) : (
                          ` 지급액 ${money(row[key].paid)}`
                        )}
                      </dt>
                      <dd>
                        <LiveNumber>{money(row[key].national + row[key].local)}</LiveNumber>
                        <small>
                          국세 <LiveNumber>{money(row[key].national)}</LiveNumber> + 지방{" "}
                          <LiveNumber>{money(row[key].local)}</LiveNumber>
                        </small>
                      </dd>
                    </div>
                  ))}
                  <div className="nut-tax__sub">
                    <dt>낼 원천세</dt>
                    <dd><LiveNumber>{money(total)}</LiveNumber></dd>
                  </div>
                  {row.forecast.paid > 0 && (
                    <div className="nut-tax__detail">
                      <dt>
                        프로젝트 금액 예상 ({w.rate}%)
                        <small>
                          {row.forecast.names.join(", ")} 용역비{" "}
                          <LiveNumber>{money(row.forecast.paid)}</LiveNumber>
                        </small>
                      </dt>
                      <dd><LiveNumber>{money(row.forecast.tax)}</LiveNumber></dd>
                    </div>
                  )}
                </dl>
                {paid ? (
                  <>
                    <Button
                      size="small"
                      onClick={() => {
                        downloadXlsx(
                          `원천세_${row.month}_신고자료.xlsx`,
                          withholdingWorkbook(row, w.rate, w.semiannual),
                        );
                        markReady(
                          `wh:${row.month}:step:file`,
                          `wh:${row.month}:step:simple`,
                        );
                      }}
                    >
                      이행상황신고서·간이지급명세서 초안 (엑셀)
                    </Button>
                    <Checklist
                      compact
                      prefix={`wh:${row.month}:step:`}
                      steps={WITHHOLDING_STEPS}
                      checked={checked}
                      canEdit={canEdit}
                      onToggle={toggle}
                      ready={ready}
                    />
                  </>
                ) : (
                  <p className="nut-hint">지급이 없으면 신고할 것이 없어요.</p>
                )}
              </section>
            );
          })}
        </div>

        <section className="nut-panel" aria-labelledby="wh-statements">
          <header className="nut-panel__head">
            <div>
              <h2 id="wh-statements">지급명세서 (지급한 해 기준)</h2>
              <p className="nut-panel__sub">
                1년치 지급 내역을 다음 해 초에 냅니다(소득세법 제164조).
                받는 사람별 내역은 지급할 때 받은 인적 사항으로 작성합니다.
              </p>
            </div>
          </header>
          <dl className="nut-tax__lines">
            {w.years.map((year) => (
              <div key={year.year}>
                <dt>
                  {year.year}년 지급분
                  <small>
                    사업소득 {dotted(year.business)}까지 · 기타소득{" "}
                    {dotted(year.other)}까지
                  </small>
                </dt>
                <dd>
                  사업 <LiveNumber>{money(year.businessPaid)}</LiveNumber>
                  <small>기타 <LiveNumber>{money(year.otherPaid)}</LiveNumber></small>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </>
    );
  }

  const fySelect = (
    <PlainSelect
      className="nut-period-select"
      aria-label="회계연도"
      value={String(tax.fiscalYear)}
      options={tax.fiscalYears.map((fy) => ({
        value: String(fy),
        label: fyLabel(fy),
      }))}
      onChange={(fy) => void load(Number(fy))}
    />
  );
  return (
    <div className="nut-tax">
      {/* 회계연도 고르기는 다른 화면의 기간 고르기처럼 제목 줄 오른쪽(App의 nut-period-slot)에. 자리가 없으면 여기. */}
      {periodSlot ? createPortal(fySelect, periodSlot) : null}
      <div className="nut-toolbar">
        {!periodSlot && fySelect}
        <p className="nut-summary-line">
          {dotted(tax.range.start)} – {dotted(tax.range.end)}
        </p>
      </div>
      <p className="nut-claims__intro">
        회계연도(사업연도)는 운영팀 반기와 달리 12월 1일부터 11월
        30일까지입니다. 부가세 과세기간과 원천세는 달력 기준입니다.
        {tax.range.start === tax.taxStart &&
          ` 학회는 ${dotted(tax.taxStart)}부터 세금을 계산하므로 그 전 거래는 넣지 않습니다(법인카드로 낸 돈은 법인세 손금에 넣습니다).`}{" "}
        아래 금액과 기한은 계산을 돕기 위한 추정이며, 신고 전에 세무사와
        확인하세요.
      </p>
      {kind === "corporate" && corporatePage(tax)}
      {kind === "vat" && vatPage(tax)}
      {kind === "withholding" && withholdingPage(tax)}
    </div>
  );
}

// 거래 한 줄의 날짜·항목·결제 수단·증빙.
function RowMeta({ row }: { row: TaxRow }) {
  return (
    <span>
      {shortDate(row.date)} · {row.bucket}
      {row.payMethod && ` · ${payMethodLabel[row.payMethod]}`}
      {row.payMethod &&
        row.payMethod !== "biz_card" &&
        (row.taxInvoice ? " · 세금계산서 받음" : " · 세금계산서 없음")}
      {row.slackLink ? (
        <>
          {" · "}
          <a href={row.slackLink} target="_blank" rel="noreferrer">
            Slack 스레드
          </a>
        </>
      ) : (
        row.payMethod === "personal_card" && (
          <span className="nut-negative"> · 영수증 스레드 없음</span>
        )
      )}
    </span>
  );
}

// 지출 한 줄의 증빙 상태와 바로 고치는 곳. 개인카드·법인계좌이체는 세금계산서·지출증빙을 받았는지
// 여기서 체크하고(청구서의 같은 칸), 거래 내역·청구서 화면으로 가서 영수증을 붙인다.
function EvidenceTools({
  row,
  canEdit,
  onInvoice,
  onOverseas,
}: {
  row: TaxRow & { account?: { code: string } | null };
  canEdit: boolean;
  onInvoice: (claimId: string, value: boolean) => void;
  onOverseas: (claimId: string, value: boolean) => void;
}) {
  const kind = evidenceOf(row);
  const tab = row.claimId ? "claims" : "ledger";
  return (
    <span className="nut-evidence">
      {/* 증빙이 빠진 건 고쳐야 할 경고라 주황(반려 빨강과 구분). */}
      <WorkspaceStatus tone={needsEvidence(row) ? "warning" : "neutral"}>
        {evidenceLabel[kind]}
      </WorkspaceStatus>
      {row.claimId && row.payMethod !== "biz_card" && canEdit && (
        <CheckLabel
          checked={!!row.taxInvoice}
          onChange={(on) => onInvoice(row.claimId!, on)}
        >
          세금계산서·지출증빙 받음
        </CheckLabel>
      )}
      {/* 지급수수료(105 국내 / 106 해외)로 간 지출만. 해외는 매입세액 공제가 안 된다. */}
      {row.claimId && canEdit && (row.account?.code === "105" || row.account?.code === "106") && (
        <CheckLabel
          checked={row.account.code === "106"}
          onChange={(on) => onOverseas(row.claimId!, on)}
        >
          해외 서비스
        </CheckLabel>
      )}
      <a href={`/nut/overview?tab=${tab}&period=${row.periodId}`}>
        {row.claimId ? "청구서 보기" : "거래 내역에서 보기"}
      </a>
    </span>
  );
}
