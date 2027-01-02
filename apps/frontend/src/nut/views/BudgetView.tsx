import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { ConfirmDialog } from "@/components/ui/confirmation-dialog";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Download, Lock, LockOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { Fragment, useState, type ReactNode, type CSSProperties } from "react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { AppButton as Button } from "@/components/ui/app-button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  budgetApi,
  createPeriod,
  downloadBudgetExcel,
  incomeApi,
  incomeGroupApi,
  placeholderApi,
} from "../api";
import { ProjectThumbnail } from "../../projects/components/ProjectThumbnail";
import {
  asUnitPrice,
  chainToExpression,
  checkFormula,
  opLabel,
  parseChain,
  type Chain,
  type Op,
  type Term,
} from "../formula";
import { CheckLabel, LabelSelect, Meter, NumberInput, PlainSelect, contractTag, money, overlapLines, projectLineKey, taxClassFor, useNut } from "../shared";
import { LiveNumber } from "@/components/ui/live-number";
import { ReceiptControl, TimingControl, useMoveReceipt } from "./ContractsView";
import type {
  Billing,
  BudgetNode,
  FinanceOverview,
  IncomeGroup,
  IncomeLine,
  ProjectContract,
} from "../types";

// 계산식을 설정 이름으로 읽기 쉽게: "summer-support-per-person * summer-participants"
// → "팀지원비 (1인당) × 방학 프로젝트 참여 인원".
function readableFormula(data: FinanceOverview, expression: string) {
  const labels = new Map<string, string>([
    ...data.parameters.map(
      (parameter) => [parameter.id, parameter.label] as [string, string],
    ),
    ...data.derivedParameters.map(
      (derived) => [derived.id, derived.label] as [string, string],
    ),
  ]);
  const functions: Record<string, string> = {
    round: "반올림",
    ceil: "올림",
    floor: "내림",
    min: "최소",
    max: "최대",
    abs: "절댓값",
  };
  // 이름을 먼저 맞추므로 "hr-19"의 19는 숫자로 읽지 않는다. 숫자는 천 단위로 끊는다.
  return expression
    .replace(/[a-z][a-z0-9-]*|\d[\d,]*(?:\.\d+)?/g, (token) =>
      /^\d/.test(token)
        ? Number(token.replaceAll(",", "")).toLocaleString("ko-KR")
        : (labels.get(token) ?? functions[token] ?? token),
    )
    .replaceAll("*", "×")
    .replaceAll("/", "÷");
}

// 같은 계산식에 지금 설정 값을 넣어 보여준다: "20,000 × 올림((13명 + 13명) ÷ 2)".
// 값의 "1,400"은 readableFormula가 다시 끊어도 그대로다.
// 메모에 숫자를 따로 적지 않아도 설정을 바꾸면 바로 맞는 계산 내역이 나온다.
function formulaWithValues(data: FinanceOverview, expression: string) {
  const values = new Map<string, string>([
    ...data.parameters.map(
      (parameter) =>
        [parameter.id, withUnit(parameter.value, parameter.unit)] as [
          string,
          string,
        ],
    ),
    ...data.derivedParameters.map(
      (derived) =>
        [derived.id, withUnit(derived.value, derived.unit)] as [
          string,
          string,
        ],
    ),
  ]);
  return readableFormula(
    data,
    expression.replace(
      /[a-z][a-z0-9-]*/g,
      (name) => values.get(name) ?? name,
    ),
  );
}

function withUnit(value: number, unit: string) {
  const number = value.toLocaleString("ko-KR");
  if (unit === "$") return `$${number}`;
  if (unit === "원/$") return `${number}원`;
  return `${number}${unit}`;
}

export const billingLabel: Record<Billing, string> = {
  every: "매 반기",
  spring: "1·2Q 반기만 (봄·여름)",
  fall: "3·4Q 반기만 (가을·겨울)",
  once: "이번 반기만",
};

const levelBelow = { major: "middle", middle: "minor" } as const;
const levelName = {
  major: "대분류",
  middle: "중분류",
  minor: "소분류",
} as const;

// 예산: 반기 예산을 트리로 보고, 그 자리에서 고친다.
export default function BudgetView() {
  const { data } = useNut();
  const [exporting, setExporting] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<{ parent: BudgetNode | null } | null>(
    null,
  );
  const children = new Map<string | null, BudgetNode[]>();
  data.budgetTree.forEach((node) =>
    children.set(node.parentId, [...(children.get(node.parentId) ?? []), node]),
  );
  children.forEach((list) => list.sort((a, b) => a.order - b.order));

  // 반기마다 번갈아 내는 항목(후리스는 가을·겨울, 반팔은 봄·여름 등): 이번 반기에 안 내는 항목은 접어 두고
  // 아래 버튼으로만 펼친다. 이번 반기에 쓴 돈이 있으면 숨기지 않는다.
  const [showOffSeason, setShowOffSeason] = useState(false);
  const isHiddenOff = (node: BudgetNode) => node.offSeason && node.actual === 0;
  const offSeasonCount = data.budgetTree.filter(isHiddenOff).length;
  const rows: Array<{ node: BudgetNode; depth: number }> = [];
  const visit = (parentId: string | null, depth: number) =>
    (children.get(parentId) ?? []).forEach((node) => {
      if (!showOffSeason && isHiddenOff(node)) return;
      rows.push({ node, depth });
      if (!collapsed.has(node.id)) visit(node.id, depth + 1);
    });
  visit(null, 0);

  const toggle = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="nut-budget">
      <ProjectedBalance />

      <section className="nut-panel" aria-labelledby="expense-budget">
        <header className="nut-panel__head">
          <div>
            <h2 id="expense-budget">지출 예산</h2>
            <p className="nut-panel__sub">
              예산 <LiveNumber>{money(data.expenseBudget)}</LiveNumber> · 사용{" "}
              <LiveNumber>{money(data.expenseActual)}</LiveNumber> · 남음{" "}
              <span
                className={
                  data.expenseBudget - data.expenseActual < 0
                    ? "nut-negative"
                    : undefined
                }
              >
                <LiveNumber>{money(data.expenseBudget - data.expenseActual)}</LiveNumber>
              </span>
            </p>
          </div>
          <div className="nut-panel__tools">
            <Button
              type="text"
              loading={exporting}
              icon={<Download size={14} aria-hidden />}
              onClick={() => {
                setExporting(true);
                downloadBudgetExcel(
                  data.period.id,
                  `GH_${data.period.label}_예산안.xlsx`.replace(
                    /[\\/:*?"<>|]/g,
                    "-",
                  ),
                )
                  .catch((error: Error) => toast.error(error.message))
                  .finally(() => setExporting(false));
              }}
            >
              엑셀로 내보내기
            </Button>
            <Button
              type="text"
              icon={collapsed.size ? <ChevronsUpDown size={14} aria-hidden /> : <ChevronsDownUp size={14} aria-hidden />}
              onClick={() =>
                setCollapsed(
                  collapsed.size
                    ? new Set()
                    : new Set(
                        data.budgetTree
                          .filter((node) => node.level === "major")
                          .map((node) => node.id),
                      ),
                )
              }
            >
              {collapsed.size ? "모두 펼치기" : "대분류만 보기"}
            </Button>
            {data.viewer.canEdit && (
              <Button
              type="text"
                icon={<Plus size={14} aria-hidden />}
                onClick={() => setAdding({ parent: null })}
              >
                대분류
              </Button>
            )}
          </div>
        </header>
        {adding?.parent === null && (
          <NodeForm parent={null} onDone={() => setAdding(null)} />
        )}
        <div className="nut-tree" role="treegrid" aria-label="지출 예산">
          <div className="nut-tree__row nut-tree__row--head" role="row">
            <span role="columnheader">항목</span>
            <span role="columnheader">예산</span>
            <span role="columnheader">쓴 돈</span>
            <span role="columnheader">남은 돈</span>
            <span role="columnheader" className="nut-visually-hidden">
              관리
            </span>
          </div>
          {rows.map(({ node, depth }) => (
            <TreeRow
              key={node.id}
              node={node}
              depth={depth}
              siblings={children.get(node.parentId) ?? []}
              hasChildren={(children.get(node.id) ?? []).length > 0}
              collapsed={collapsed.has(node.id)}
              onToggle={() => toggle(node.id)}
              adding={adding?.parent?.id === node.id}
              onAddChild={() => setAdding({ parent: node })}
              onAddDone={() => setAdding(null)}
            />
          ))}
        </div>
        {offSeasonCount > 0 && (
          <Button type="text" size="small" className="nut-offseason-toggle" onClick={() => setShowOffSeason((v) => !v)}>
            {showOffSeason
              ? "이번 반기에 안 내는 항목 숨기기"
              : `이번 반기에 안 내는 항목 ${offSeasonCount}개 보기 (다른 반기에만 내는 항목)`}
          </Button>
        )}
      </section>

      <IncomePlan />

    </div>
  );
}

// 예상 잔액: 반기 말에 남을 돈. 계산은 서버(projectPeriod)가 한다.
// 잠근 항목은 쓴 돈 그대로, 정기 지출은 남은 횟수만큼 더, 나머지는 남은 예산을 다 쓴다고 본다.
function ProjectedBalance() {
  const { data } = useNut();
  const planned = data.openingCash + data.plan.income - data.plan.expense;
  const p = data.projection;
  const started = data.ledger.length > 0 || Boolean(data.overlap);
  return (
    <section className="nut-panel" aria-labelledby="projected-balance">
      <header className="nut-panel__head">
        <div>
          <h2 id="projected-balance">예상 잔액</h2>
          <p className="nut-panel__sub">
            {data.openingCash ? <>기초 잔액 <LiveNumber>{money(data.openingCash)}</LiveNumber> + </> : null}
            수입 계획 <LiveNumber>{money(data.plan.income)}</LiveNumber> − 지출 예산{" "}
            <LiveNumber>{money(data.plan.expense)}</LiveNumber>
          </p>
        </div>
      </header>
      {/* 큰 숫자 둘은 왼쪽, 두 잔액의 차이·내역 표는 오른쪽(좁은 화면에선 아래). */}
      <div className="nut-projection-layout">
        <dl className="nut-balance__facts nut-projection">
          <div>
            <dt>예산안 기준 반기 말 잔액</dt>
            <dd className={planned < 0 ? "nut-negative" : undefined}>
              <LiveNumber>{money(planned)}</LiveNumber>
            </dd>
          </div>
          {started && (
            <div>
              <dt>지금 기준 예상 잔액</dt>
              <dd className={p.closing < 0 ? "nut-negative" : undefined}>
                <LiveNumber>{money(p.closing)}</LiveNumber>
              </dd>
            </div>
          )}
        </dl>
        <div className="nut-projection-layout__detail">
          {started && (p.bridge?.length ?? 0) > 0 && (
            // 두 잔액이 왜 다른지: 예산안 기준에서 출발해 한 줄씩 더하고 빼면 지금 기준 예상 잔액이 된다.
            <dl className="nut-tax__lines nut-projection__lines" aria-label="두 잔액의 차이">
              <div>
                <dt>예산안 기준 잔액</dt>
                <dd><LiveNumber>{money(planned)}</LiveNumber></dd>
              </div>
              {p.bridge!.map((item) => (
                <div key={item.key}>
                  <dt>{item.amount > 0 ? "+ " : "− "}{item.label}</dt>
                  <dd className={item.amount < 0 ? "nut-negative" : "nut-positive"}>
                    <LiveNumber>{money(Math.abs(item.amount))}</LiveNumber>
                  </dd>
                </div>
              ))}
              <div className="nut-tax__sub">
                <dt>지금 기준 예상 잔액</dt>
                <dd className={p.closing < 0 ? "nut-negative" : undefined}>
                  <LiveNumber>{money(p.closing)}</LiveNumber>
                </dd>
              </div>
            </dl>
          )}
          {started && (
            <details className="nut-projection__how">
              <summary>예상 잔액 내역</summary>
            <dl className="nut-tax__lines nut-projection__lines">
              <div>
                <dt>지금 있는 돈</dt>
                <dd><LiveNumber>{money(p.currentCash)}</LiveNumber></dd>
              </div>
              <div>
                <dt>+ 들어올 돈</dt>
                <dd><LiveNumber>{money(p.incomeToCome)}</LiveNumber></dd>
              </div>
              <div>
                <dt>− 남은 예산</dt>
                <dd><LiveNumber>{money(p.budgetRest)}</LiveNumber></dd>
              </div>
              {overlapLines(data).map((line) => (
                <div key={line.label}>
                  <dt>{line.sign} {line.label}</dt>
                  <dd><LiveNumber>{money(line.amount)}</LiveNumber></dd>
                </div>
              ))}
              {p.scheduled > 0 && (
                <div>
                  <dt>− 정기 지출</dt>
                  <dd><LiveNumber>{money(p.scheduled)}</LiveNumber></dd>
                </div>
              )}
              {/* 예산에 부가세·용역비 줄이 있으면 남은 예산으로 이미 빠진다(여기서 또 빼지 않는다). */}
              {p.contracts.toPay > 0 && !p.contracts.vatInBudget && (
                <div>
                  <dt>− 프로젝트 부가세</dt>
                  <dd><LiveNumber>{money(p.contracts.vat)}</LiveNumber></dd>
                </div>
              )}
              {p.contracts.toPay > 0 && !p.contracts.payoutInBudget && (
                <div>
                  <dt>− 프로젝트 용역비</dt>
                  <dd><LiveNumber>{money(p.contracts.payout)}</LiveNumber></dd>
                </div>
              )}
              {p.contracts.toPay > 0 && p.contracts.paidOut > 0 && (
                <div>
                  <dt>+ 프로젝트로 이미 나간 돈</dt>
                  <dd><LiveNumber>{money(p.contracts.paidOut)}</LiveNumber></dd>
                </div>
              )}
              <div className="nut-tax__sub">
                <dt>예상 잔액</dt>
                <dd className={p.closing < 0 ? "nut-negative" : undefined}>
                  <LiveNumber>{money(p.closing)}</LiveNumber>
                </dd>
              </div>
            </dl>
            </details>
          )}
        </div>
      </div>
    </section>
  );
}

// 남은 돈 칸 아래: 이 항목을 어떻게 예상했는지와 초과 예상.
function ProjectionNote({ node }: { node: BudgetNode }) {
  const p = node.projection;
  // 잠긴 항목은 이름 옆 '잠금' 칩으로 충분하다(더 나갈 돈이 없으니 초과 예상도 없다).
  if (!p || p.basis === "closed" || node.closed || node.closedByParent || (p.basis === "budget" && p.overrun <= 0)) return null;
  return (
    <small className="nut-tree__projection">
      {p.basis === "recurring" ? (
        <>
          정기 {money(node.recurringAmount ?? 0)} × <LiveNumber value={p.remainingCount} unit="회" /> 남음
        </>
      ) : null}
      {p.overrun > 0 && (
        <>
          {p.basis === "budget" ? "" : " · "}초과 예상{" "}
          <span className="nut-negative"><LiveNumber>{money(p.overrun)}</LiveNumber></span>
        </>
      )}
    </small>
  );
}

// 이 반기에 보이는 계약(이 반기 계약 + 다른 반기에서 넘어온 계약).
const contractOf = (data: FinanceOverview, id?: string) =>
  id ? [...data.contracts, ...(data.incomingContracts ?? [])].find((item) => item.id === id) : undefined;

// 프로젝트 줄의 이름: 썸네일 · 기업 이름 · 프로젝트 분기(같은 기업이 분기를 바꿔 또 나와도 헷갈리지 않게).
export function ProjectName({ name, contract }: { name: string; contract?: ProjectContract }) {
  return (
    <span className="nut-income-project">
      <ProjectThumbnail className="nut-income-thumb" project={{ title: name, thumbnailUrl: contract?.thumbnailUrl ?? null }} />
      {name}
      {contract && <span className="nut-card-chip">{contractTag(contract)}</span>}
    </span>
  );
}

type ProjectLine = NonNullable<BudgetNode["projectLines"]>[number];

// 묶음이 있는 줄(인건비)만 묶음별로. order의 묶음은 비어 있어도 나온다. 묶음이 없는 줄('프로젝트 미연결')은 name null로 맨 뒤에.
function groupLines(lines: ProjectLine[], order?: string[]) {
  if (!order && !lines.some((line) => line.group)) return null;
  const groups: Array<{ name: string | null; lines: ProjectLine[] }> = (order ?? []).map((name) => ({ name, lines: [] }));
  for (const line of lines) {
    const name = line.group ?? null;
    const group = name === null ? undefined : groups.find((item) => item.name === name);
    if (group) group.lines.push(line);
    else if (name !== null) groups.push({ name, lines: [line] });
  }
  const rest = lines.filter((line) => !line.group);
  return rest.length ? [...groups, { name: null, lines: rest }] : groups;
}

// 프로젝트에서 계산한 줄(묶음·프로젝트별 하위 줄). 손으로 고치지 않아 관리 버튼이 없다.
function ComputedRow({
  level,
  depth,
  dim,
  label,
  name,
  budget,
  spent,
  noRemaining,
  toggle,
  onOpen,
  actions,
}: {
  level: BudgetNode["level"];
  depth: number;
  dim: boolean;
  label: string;
  name: ReactNode;
  budget: number;
  spent: number;
  noRemaining?: boolean;
  toggle?: { open: boolean; onToggle: () => void };
  // 누르면 그 줄의 거래 내역으로 간다(예산 항목 이름과 같다).
  onOpen?: () => void;
  // 오른쪽 끝 칸: 프로젝트 줄은 나가는 분기.
  actions?: ReactNode;
}) {
  return (
    <div className={`nut-tree__row nut-tree__row--${level}${dim ? " nut-tree__row--dim" : ""}`} role="row">
      <span className="nut-tree__name" role="gridcell" style={{ "--depth": depth } as CSSProperties}>
        {toggle ? (
          <button
            type="button"
            className="nut-tree__toggle"
            aria-expanded={toggle.open}
            aria-label={`${label} ${toggle.open ? "접기" : "펼치기"}`}
            onClick={toggle.onToggle}
          >
            {toggle.open ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
          </button>
        ) : (
          <span className="nut-tree__toggle" aria-hidden />
        )}
        <span>
          <strong>
            {onOpen ? (
              <button type="button" className="nut-tree__link" title={`${label} 거래 내역 보기`} onClick={onOpen}>
                {name}
              </button>
            ) : (
              name
            )}
          </strong>
        </span>
      </span>
      <span role="gridcell" className="nut-tree__num" data-label="예산">
        <LiveNumber>{money(budget)}</LiveNumber>
      </span>
      <span role="gridcell" className="nut-tree__num" data-label="쓴 돈">
        <LiveNumber>{money(spent)}</LiveNumber>
        <Meter used={spent} total={budget} label={`${label} 예산 사용`} />
      </span>
      <span role="gridcell" className="nut-tree__num" data-label="남은 돈">
        {noRemaining ? null : budget - spent < 0 ? (
          <span>
            <span className="nut-negative"><LiveNumber>{money(spent - budget)}</LiveNumber></span> 초과
          </span>
        ) : (
          <LiveNumber>{money(budget - spent)}</LiveNumber>
        )}
      </span>
      <span role="gridcell" className="nut-tree__actions">{actions}</span>
    </div>
  );
}

// 지출 예산과 수입 계획이 같이 쓰는 줄 버튼: 위로·아래로 → 추가 → 잠금 → 수정.
function RowActions({
  name,
  index,
  count,
  onMove,
  addLabel,
  onAdd,
  lock,
  onEdit,
}: {
  name: string;
  // 같은 부모 안의 자리와 개수. onMove가 없으면 순서 버튼을 두지 않는다.
  index?: number;
  count?: number;
  onMove?: (offset: number) => void;
  addLabel?: string;
  onAdd?: () => void;
  lock?: { closed: boolean; hasChildren: boolean; direction: "나갈" | "들어올"; onToggle: () => void };
  onEdit?: () => void;
}) {
  return (
    <>
      {onMove && (
        <>
          <Button type="text" size="small" disabled={index! <= 0} aria-label={`${name} 위로`} title="위로" icon={<ArrowUp size={14} aria-hidden />} onClick={() => onMove(-1)} />
          <Button type="text" size="small" disabled={index! >= count! - 1} aria-label={`${name} 아래로`} title="아래로" icon={<ArrowDown size={14} aria-hidden />} onClick={() => onMove(1)} />
        </>
      )}
      {onAdd && (
        <Button type="text" size="small" aria-label={`${name} 아래 ${addLabel}`} title={addLabel} icon={<Plus size={14} aria-hidden />} onClick={onAdd} />
      )}
      {lock && (
        <Button
          type="text"
          size="small"
          aria-pressed={lock.closed}
          aria-label={lock.closed ? `${name} 잠금 풀기` : `${name} 잠그기`}
          title={
            lock.closed
              ? "잠금 풀기"
              : `잠그기 — 이번 반기에 이 항목${lock.hasChildren ? "과 아래 항목" : ""}으로 더 ${lock.direction} 돈이 없어요.`
          }
          icon={lock.closed ? <Lock size={14} aria-hidden /> : <LockOpen size={14} aria-hidden />}
          onClick={lock.onToggle}
        />
      )}
      {onEdit && (
        <Button type="text" size="small" aria-label={`${name} 수정`} title="수정" icon={<Pencil size={14} aria-hidden />} onClick={onEdit} />
      )}
    </>
  );
}

function LockChip({ closed, closedByParent }: { closed?: boolean; closedByParent?: boolean }) {
  if (!closed && !closedByParent) return null;
  return <WorkspaceStatus className="ml-2">{closed ? "잠금" : "상위 잠금"}</WorkspaceStatus>;
}

const moved = (ids: string[], index: number, offset: number) => {
  const next = [...ids];
  const [item] = next.splice(index, 1);
  next.splice(index + offset, 0, item!);
  return next;
};

// 새 항목 양식. 지출·수입, 대분류·아래 항목이 모두 같다. amountLabel이 없으면 이름만 받는다.
function AddForm({
  nameLabel,
  amountLabel,
  onAdd,
  onDone,
}: {
  nameLabel: string;
  amountLabel?: string;
  onAdd: (name: string, amount: number) => Promise<unknown>;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  return (
    <form
      className="nut-inline-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (name.trim() && (await onAdd(name.trim(), amount ?? 0))) onDone();
      }}
    >
      <label>
        {nameLabel}
        <Input autoFocus value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      {amountLabel && (
        <label>
          {amountLabel}
          <NumberInput min={0} money suffix="원" value={amount} onChange={setAmount} />
        </label>
      )}
      <div className="nut-form-actions">
        <Button onClick={onDone}>취소</Button>
        <Button type="primary" htmlType="submit" disabled={!name.trim()}>
          추가
        </Button>
      </div>
    </form>
  );
}

function TreeRow({
  node,
  depth,
  siblings,
  hasChildren,
  collapsed,
  onToggle,
  adding,
  onAddChild,
  onAddDone,
}: {
  node: BudgetNode;
  depth: number;
  siblings: BudgetNode[];
  hasChildren: boolean;
  collapsed: boolean;
  onToggle: () => void;
  adding: boolean;
  onAddChild: () => void;
  onAddDone: () => void;
}) {
  const { data, run } = useNut();
  const navigate = useNavigate();
  const canEdit = data.viewer.canEdit;
  const [editing, setEditing] = useState(false);
  const [showFormula, setShowFormula] = useState(false);
  const [closedGroups, setClosedGroups] = useState<Set<string>>(new Set());
  const toggleGroup = (name: string) =>
    setClosedGroups((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  const index = siblings.findIndex((item) => item.id === node.id);
  // 부가세·인건비·원천징수세 줄은 프로젝트별 하위 줄을 접고 편다(손으로 만든 하위 항목처럼).
  const projectLines = node.projectLines ?? [];
  const foldable = hasChildren || projectLines.length > 0;

  const dim = Boolean(node.closed || node.closedByParent);
  // 이 항목(과 하위)의 거래 내역 탭. extra로 프로젝트 줄(&line=)·인건비 묶음(&group=)까지 좁힌다.
  const openLedger = (extra = "") => navigate(`/nut/overview?tab=ledger&period=${data.period.id}&node=${node.id}${extra}`);
  const lineRow = (line: ProjectLine, lineDepth: number) => {
    const contract = contractOf(data, line.contractId);
    return <ComputedRow
      key={line.contractId ?? line.name}
      level="minor"
      depth={lineDepth}
      dim={dim}
      label={`${node.name} ${line.name}`}
      name={
        line.contractId ? (
          <ProjectName name={line.name} contract={contract} />
        ) : (
          line.name
        )
      }
      budget={line.budget}
      spent={line.spent}
      // 프로젝트 미연결 줄은 예산이 없다 — 남은 돈 대신 비워 둔다.
      noRemaining={!line.contractId && line.budget === 0}
      onOpen={() => openLedger(`&line=${encodeURIComponent(projectLineKey(line))}`)}
      actions={contract && <TimingControl contract={contract} part={node.name.trim() === "부가세" ? "vat" : node.name.trim().startsWith("원천") ? "withholding" : "payroll"} />}
    />;
  };

  // 인건비 줄: '프로젝트 인건비' 한 줄 대신 분기·정규/비정규 묶음('3Q 정규 프로젝트 인건비')으로 나누고, 그 아래 프로젝트.
  // 거래는 여전히 이 항목 하나로 기록된다(묶음은 화면에서만 나눈다).
  const groups = groupLines(projectLines, node.projectGroups);
  if (groups) {
    return (
      <>
        {groups.map(({ name, lines }) =>
          name === null ? (
            lines.map((line) => lineRow(line, depth))
          ) : (
            <Fragment key={name}>
              <ComputedRow
                level={node.level}
                depth={depth}
                dim={dim}
                label={name}
                name={name}
                budget={lines.reduce((sum, line) => sum + line.budget, 0)}
                spent={lines.reduce((sum, line) => sum + line.spent, 0)}
                toggle={{ open: !closedGroups.has(name), onToggle: () => toggleGroup(name) }}
                onOpen={() => openLedger(`&group=${encodeURIComponent(name)}`)}
              />
              {!closedGroups.has(name) && lines.map((line) => lineRow(line, depth + 1))}
            </Fragment>
          ),
        )}
      </>
    );
  }

  return (
    <>
      <div
        className={
          "nut-tree__row nut-tree__row--" +
          node.level +
          (node.closed || node.closedByParent ? " nut-tree__row--dim" : "")
        }
        role="row"
      >
        <span
          className="nut-tree__name"
          role="gridcell"
          style={{ "--depth": depth } as CSSProperties}
        >
          {foldable ? (
            <button
              type="button"
              className="nut-tree__toggle"
              aria-expanded={!collapsed}
              aria-label={`${node.name} ${collapsed ? "펼치기" : "접기"}`}
              onClick={onToggle}
            >
              {collapsed ? <ChevronRight size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
            </button>
          ) : (
            <span className="nut-tree__toggle" aria-hidden />
          )}
          <span>
            <strong>
              {/* 누르면 이 항목(하위 항목 포함)으로 기록된 거래만 거래 내역 탭에서 본다. */}
              <button
                type="button"
                className="nut-tree__link"
                title={`${node.name} 거래 내역 보기`}
                onClick={() => openLedger()}
              >
                {node.name}
              </button>
              <LockChip closed={node.closed} closedByParent={node.closedByParent} />
            </strong>
            {node.billing !== "every" && (
              <small className="nut-billing">
                {billingLabel[node.billing]}
                {node.offSeason && ` · 이번 반기 0원 (평소 ${money(node.amount)})`}
              </small>
            )}
            {node.formulaExpression && (
              <small>{formulaWithValues(data, node.formulaExpression)}</small>
            )}
            {!node.projectLines && node.note && <small>{node.note}</small>}
            {node.formulaExpression && (
              <button
                type="button"
                className="nut-formula-toggle"
                aria-expanded={showFormula}
                onClick={() => setShowFormula((value) => !value)}
              >
                {showFormula
                  ? readableFormula(data, node.formulaExpression)
                  : "계산식 보기"}
              </button>
            )}
          </span>
        </span>
        <span role="gridcell" className="nut-tree__num" data-label="예산">
          {/* 하위 합계·계산식·프로젝트 연동 예산은 데이터에서 나오고, 직접 적은 예산은 그대로다. */}
          {hasChildren || node.formulaExpression || node.projectLines ? (
            <LiveNumber>{money(node.budget)}</LiveNumber>
          ) : (
            money(node.budget)
          )}
        </span>
        <span role="gridcell" className="nut-tree__num" data-label="쓴 돈">
          <LiveNumber>{money(node.actual)}</LiveNumber>
          <Meter
            used={node.actual}
            total={node.budget}
            label={`${node.name} 예산 사용`}
          />
        </span>
        <span role="gridcell" className="nut-tree__num" data-label="남은 돈">
          {node.remaining < 0 ? (
            <span>
              <span className="nut-negative"><LiveNumber>{money(-node.remaining)}</LiveNumber></span> 초과
            </span>
          ) : (
            <LiveNumber>{money(node.remaining)}</LiveNumber>
          )}
          <ProjectionNote node={node} />
        </span>
        <span role="gridcell" className="nut-tree__actions">
          {canEdit && (
            <RowActions
              name={node.name}
              index={index}
              count={siblings.length}
              onMove={(offset) =>
                void run(() => budgetApi.reorder(moved(siblings.map((item) => item.id), index, offset)), "순서를 바꿨어요.")
              }
              addLabel={node.level === "minor" ? undefined : `${levelName[levelBelow[node.level]]} 추가`}
              onAdd={node.level === "minor" ? undefined : onAddChild}
              lock={
                node.kind === "expense" && !node.closedByParent
                  ? {
                      closed: Boolean(node.closed),
                      hasChildren,
                      direction: "나갈",
                      onToggle: () =>
                        void run(
                          () => budgetApi.updateNode(node.id, { closed: !node.closed }),
                          node.closed ? `${node.name} 잠금을 풀었어요.` : `${node.name}을 잠갔어요.`,
                        ),
                    }
                  : undefined
              }
              onEdit={() => setEditing((value) => !value)}
            />
          )}
        </span>
      </div>
      {!collapsed && projectLines.map((line) => lineRow(line, depth + 1))}
      {editing && (
        <NodeEditor
          node={node}
          hasChildren={hasChildren}
          onDone={() => setEditing(false)}
        />
      )}
      {adding && <NodeForm parent={node} onDone={onAddDone} />}
    </>
  );
}

type BudgetMode = "amount" | "unit" | "formula";
const NUMBER = "__number";

// 설정 탭의 기준(입력값 + 자동 계산값)을 드롭다운 옵션과 값 표로.
function useParameters() {
  const { data } = useNut();
  const all = [...data.parameters, ...data.derivedParameters];
  const groups = new Map<string, Array<{ value: string; label: string }>>();
  all.forEach((parameter) =>
    groups.set(parameter.category || "기타", [
      ...(groups.get(parameter.category || "기타") ?? []),
      {
        value: parameter.id,
        label: `${parameter.label} · ${withUnit(parameter.value, parameter.unit)}`,
      },
    ]),
  );
  return {
    values: new Map(all.map((parameter) => [parameter.id, parameter.value])),
    options: [...groups].map(([label, options]) => ({ label, options })),
  };
}

// 값 하나: 설정에서 고르거나 숫자를 넣는다. 영문 이름은 보이지 않는다.
function TermPicker({
  term,
  onChange,
  label,
}: {
  term: Term;
  onChange: (term: Term) => void;
  label: string;
}) {
  const { options } = useParameters();
  return (
    <span className="nut-term">
      <LabelSelect
        aria-label={label}
        className="w-auto min-w-[88px]"
        value={term.type === "param" ? term.id : NUMBER}
        options={[{ value: NUMBER, label: "숫자" }, ...options]}
        onChange={(picked) =>
          onChange(
            picked === NUMBER
              ? { type: "number", value: term.type === "number" ? term.value : 1 }
              : { type: "param", id: picked },
          )
        }
      />
      {term.type === "number" && (
        <NumberInput
          min={0}
          className="w-[120px]"
          aria-label={`${label} 숫자`}
          value={term.value}
          onChange={(value) => onChange({ type: "number", value: value ?? 0 })}
        />
      )}
    </span>
  );
}

// 계산식 만들기: [값] [× ÷ + −] [값] …. 저장은 서버가 읽는 글자 식 그대로.
// 괄호·함수가 든 식은 만들기로 못 나타내서 읽기 전용으로 보여주고 '고급 편집'에서 고친다.
function FormulaBuilder({
  expression,
  onChange,
}: {
  expression: string;
  onChange: (expression: string) => void;
}) {
  const { data } = useNut();
  const chain = parseChain(expression);
  const [raw, setRaw] = useState(false);
  if (raw)
    return (
      <div className="nut-formula">
        <label>
          고급 편집
          <Textarea
            value={expression}
            onChange={(event) => onChange(event.target.value)}
          />
          <small>
            설정 이름(영문)과 숫자, + − × ÷(* /), 괄호, round·ceil·floor·min·max를
            쓸 수 있어요.
          </small>
        </label>
        {chain && (
          <Button type="link" size="small" onClick={() => setRaw(false)}>
            드롭다운으로 편집
          </Button>
        )}
      </div>
    );
  if (!chain)
    return (
      <div className="nut-formula">
        <p className="nut-formula__readonly">
          {readableFormula(data, expression)}
        </p>
        <Button type="link" size="small" onClick={() => setRaw(true)}>
          고급 편집
        </Button>
      </div>
    );
  const update = (next: Chain) => onChange(chainToExpression(next));
  return (
    <div className="nut-formula">
      <div className="nut-formula__chips">
        <TermPicker
          label="첫 번째 값"
          term={chain.first}
          onChange={(first) => update({ ...chain, first })}
        />
        {chain.rest.map(({ op, term }, index) => (
          <span className="nut-formula__step" key={index}>
            <PlainSelect
              aria-label={`${index + 2}번째 연산`}
              className="nut-formula__op"
              value={op}
              options={(Object.keys(opLabel) as Op[]).map((value) => ({
                value,
                label: opLabel[value],
              }))}
              onChange={(next: Op) =>
                update({
                  ...chain,
                  rest: chain.rest.map((step, at) =>
                    at === index ? { ...step, op: next } : step,
                  ),
                })
              }
            />
            <TermPicker
              label={`${index + 2}번째 값`}
              term={term}
              onChange={(next) =>
                update({
                  ...chain,
                  rest: chain.rest.map((step, at) =>
                    at === index ? { ...step, term: next } : step,
                  ),
                })
              }
            />
            <Button
              type="text"
              size="small"
              aria-label={`${index + 2}번째 값 빼기`}
              onClick={() =>
                update({
                  ...chain,
                  rest: chain.rest.filter((_, at) => at !== index),
                })
              }
            >
              ✕
            </Button>
          </span>
        ))}
        <Button
          size="small"
          onClick={() =>
            update({
              ...chain,
              rest: [...chain.rest, { op: "*", term: { type: "number", value: 1 } }],
            })
          }
        >
          + 이어서 계산
        </Button>
      </div>
      <Button type="link" size="small" onClick={() => setRaw(true)}>
        고급 편집
      </Button>
    </div>
  );
}

// 계산 결과 미리보기: "80,000 × 13명 = 1,040,000원", 틀리면 이유.
function FormulaPreview({ expression }: { expression: string }) {
  const { data } = useNut();
  const { values } = useParameters();
  const result = checkFormula(expression, values);
  if ("error" in result)
    return (
      <p className="nut-formula__preview nut-negative" role="alert">
        {result.error}
      </p>
    );
  return (
    <p className="nut-formula__preview">
      {formulaWithValues(data, expression)} = <strong><LiveNumber>{money(result.value)}</LiveNumber></strong>
    </p>
  );
}

const termExpression = (price: number, quantity: Term) =>
  chainToExpression({ first: { type: "number", value: price }, rest: [{ op: "*", term: quantity }] });

function NodeEditor({
  node,
  hasChildren,
  onDone,
}: {
  node: BudgetNode;
  hasChildren: boolean;
  onDone: () => void;
}) {
  const { run } = useNut();
  const { values } = useParameters();
  const saved = node.formulaExpression ?? "";
  const savedUnit = asUnitPrice(parseChain(saved));
  const [mode, setMode] = useState<BudgetMode>(
    !saved ? "amount" : savedUnit ? "unit" : "formula",
  );
  const [unit, setUnit] = useState(
    savedUnit ?? { price: node.amount, quantity: { type: "number", value: 1 } as Term },
  );
  const [formula, setFormula] = useState(saved || String(node.amount));
  const [value, setValue] = useState({
    name: node.name,
    budget: node.amount,
    note: node.note ?? "",
    billing: node.billing,
    closed: node.closed ?? false,
    recurringAmount: node.recurringAmount ?? null,
    recurringCount: node.recurringCount ?? null,
  });
  const expense = node.kind === "expense";
  const leafExpense = !hasChildren && expense;
  const expression = hasChildren
    ? null
    : mode === "unit"
      ? termExpression(unit.price, unit.quantity)
      : mode === "formula"
        ? formula.trim()
        : null;
  const formulaError =
    expression !== null && "error" in checkFormula(expression, values);
  const hasExtras =
    !!value.note ||
    value.closed ||
    !!value.recurringAmount;
  return (
    <div className="nut-inline-form nut-node-editor">
      <label className="nut-node-editor__name">
        이름
        <Input
          value={value.name}
          onChange={(event) => setValue({ ...value, name: event.target.value })}
        />
      </label>
      {hasChildren || node.projectLines ? null : (
        <div className="nut-node-editor__budget">
          <span className="nut-node-editor__label" id={`mode-${node.id}`}>
            예산 정하는 방법
          </span>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-labelledby={`mode-${node.id}`}
            value={mode}
            onValueChange={(next) => next && setMode(next as BudgetMode)}
          >
            <ToggleGroupItem value="amount">직접 입력</ToggleGroupItem>
            <ToggleGroupItem value="unit">단가 × 수량</ToggleGroupItem>
            <ToggleGroupItem value="formula">계산식</ToggleGroupItem>
          </ToggleGroup>
          {mode === "amount" && (
            <label>
              예산
              <NumberInput
                min={0}
                money
                suffix="원"
                value={value.budget}
                onChange={(budget) =>
                  setValue({ ...value, budget: budget ?? 0 })
                }
              />
            </label>
          )}
          {mode === "unit" && (
            <div className="nut-unit">
              <label>
                단가
                <NumberInput
                  min={0}
                  money
                  suffix="원"
                  value={unit.price}
                  onChange={(price) => setUnit({ ...unit, price: price ?? 0 })}
                />
              </label>
              <span className="nut-unit__times" aria-hidden>
                ×
              </span>
              <div className="nut-unit__quantity">
                <span className="nut-node-editor__label">수량</span>
                <TermPicker
                  label="수량"
                  term={unit.quantity}
                  onChange={(quantity) => setUnit({ ...unit, quantity })}
                />
              </div>
            </div>
          )}
          {mode === "formula" && (
            <FormulaBuilder expression={formula} onChange={setFormula} />
          )}
          {expression !== null && <FormulaPreview expression={expression} />}
        </div>
      )}
      {/* 결제 시기는 메모와 상관없이 늘 보이는 칸(전엔 '더보기' 안에 메모와 같이 숨어 있어 매 반기 항목은 바꿀 방법이 안 보였다). */}
      <div className="nut-node-editor__billing">
        <label>
            결제 시기
            <PlainSelect
              value={value.billing}
              options={(Object.keys(billingLabel) as Billing[]).map(
                (billing) => ({
                  value: billing,
                  label: billingLabel[billing],
                }),
              )}
              onChange={(billing) => setValue({ ...value, billing })}
            />
            <small>
              {value.billing === "once"
                ? "새 반기를 시작할 때 복사하지 않아요."
                : value.billing === "every"
                  ? "매 반기 예산에 잡혀요."
                  : "다른 반기에는 0원으로 잡히고 금액은 남겨 둬요."}
            </small>
          </label>
      </div>
      <details className="nut-more" open={hasExtras}>
        <summary>
          더보기 <small>메모{expense ? " · 잠금" : ""}{leafExpense ? " · 정기 지출" : ""}</small>
        </summary>
        <div className="nut-more__body">
          <label className="nut-inline-form__wide">
            메모
            <Input
              value={value.note}
              onChange={(event) =>
                setValue({ ...value, note: event.target.value })
              }
            />
          </label>
          {expense && (
            <div className="nut-projection-fields">
              <CheckLabel
                checked={value.closed}
                onChange={(closed) => setValue({ ...value, closed })}
              >
                잠금 — 이번 반기에 더 나갈 돈 없음
                {hasChildren && " (아래 항목도 모두 잠근 것으로 봐요)"}
              </CheckLabel>
              {node.closedByParent && (
                <small>상위 항목이 잠겨서 이 항목도 잠근 것으로 봐요.</small>
              )}
              {leafExpense && !value.closed && !node.closedByParent && (
                <>
                  <div className="nut-recurring">
                    <span>매번 같은 돈이 나가면(구독료 등) 한 번에</span>
                    <NumberInput
                      min={0}
                      money
                      suffix="원"
                      className="w-40"
                      aria-label="한 번에 나가는 돈"
                      value={value.recurringAmount}
                      onChange={(recurringAmount) =>
                        setValue({ ...value, recurringAmount })
                      }
                    />
                    <span>× 이번 반기 총</span>
                    <NumberInput
                      min={0}
                      integer
                      className="w-40"
                      suffix="번"
                      aria-label="이번 반기 총 횟수"
                      value={value.recurringCount}
                      onChange={(recurringCount) =>
                        setValue({ ...value, recurringCount })
                      }
                    />
                  </div>
                  <small>
                    {value.recurringAmount && value.recurringCount
                      ? `지금까지 ${node.paidCount ?? 0}번 냈으니 ${Math.max(0, value.recurringCount - (node.paidCount ?? 0))}번 더 나간다고 봐요(이 항목의 지출 건수로 세요).`
                      : "비워 두면 남은 예산을 모두 쓴다고 보고 예상 잔액을 계산해요."}
                  </small>
                </>
              )}
              {value.closed && (
                <small>
                  남은 예산은 예상 잔액에 그대로 남고, 넘긴 돈은 확정돼요.
                </small>
              )}
            </div>
          )}
        </div>
      </details>
      <EditorActions
        name={node.name}
        description={hasChildren ? "하위 항목도 함께 빠져요. 기록된 거래는 그대로 남아요." : "이 항목으로 기록된 거래는 그대로 남아요."}
        onRemove={() => run(() => budgetApi.removeNode(node.id), `${node.name}을 예산에서 뺐어요.`)}
        onDone={onDone}
        disabled={!value.name.trim() || formulaError}
        onSave={() =>
          run(
            () =>
              budgetApi.updateNode(node.id, {
                name: value.name.trim(),
                note: value.note || null,
                billing: value.billing,
                ...(expense ? { closed: value.closed } : {}),
                ...(leafExpense
                  ? {
                      recurringAmount: value.recurringAmount || null,
                      recurringCount: value.recurringCount || null,
                    }
                  : {}),
                ...(hasChildren || node.projectLines
                  ? {}
                  : expression !== null
                    ? { formulaExpression: expression }
                    : { budget: value.budget, formulaExpression: null }),
              }),
            "예산을 고쳤어요.",
          )
        }
      />
    </div>
  );
}

function NodeForm({
  parent,
  onDone,
}: {
  parent: BudgetNode | null;
  onDone: () => void;
}) {
  const { data, run } = useNut();
  const level = parent
    ? levelBelow[parent.level as "major" | "middle"]
    : "major";
  const kind = parent?.kind ?? "expense";
  return (
    <AddForm
      nameLabel={parent ? `${parent.name} 아래 ${levelName[level]} 이름` : "새 대분류 이름"}
      amountLabel="예산"
      onAdd={(name, budget) =>
        run(
          () =>
            budgetApi.createNode(data.period.id, {
              name,
              parentId: parent?.id ?? null,
              level,
              kind,
              taxClass: parent?.taxClass ?? taxClassFor(kind),
              budget,
            }),
          `${name}을 추가했어요.`,
        )
      }
      onDone={onDone}
    />
  );
}

// 수입 계획: 저장된 대분류(IncomeGroup) 아래 수입 줄. 줄·잠금·추가·순서는 지출 예산과 같은 조각을 쓴다.
// 실제 수입은 같은 이름의 회계 수입을 더한 값.

// 이 반기에 들어오는 프로젝트 수입의 중분류(수입 줄 이름). 상반기(1–6월)면 지난 2학기·겨울방학·이번 1학기,
// 하반기면 지난 1학기·여름방학·이번 2학기.
export function projectMiddles(periodId: string) {
  const year = Number(periodId.slice(0, 4));
  const first = periodId.endsWith("1h");
  const yy = (value: number) => String(value % 100).padStart(2, "0");
  const prev = first ? `${yy(year - 1)}-2` : `${yy(year)}-1`;
  const vacation = first ? `${yy(year - 1)}-W` : `${yy(year)}-S`;
  const current = first ? `${yy(year)}-1` : `${yy(year)}-2`;
  return [
    { name: `${prev} 정규 프로젝트`, label: `${prev} 학기 정규` },
    { name: `${prev} 비정규 프로젝트`, label: `${prev} 학기 비정규` },
    { name: `${vacation} 방학 프로젝트`, label: `${vacation} 방학 정규` },
    { name: `${vacation} 비정규 프로젝트`, label: `${vacation} 방학 비정규` },
    { name: `${vacation} 인턴 학회비`, label: `${vacation} 인턴 학회비` },
    { name: `${current} 정규 프로젝트`, label: `${current} 학기 정규` },
    { name: `${current} 비정규 프로젝트`, label: `${current} 학기 비정규` },
  ];
}

function IncomePlan() {
  const { data, run } = useNut();
  const moveReceipt = useMoveReceipt();
  // 프로젝트 줄의 입금 칸(프로젝트 탭과 같은 칩).
  const receiptOf = (id: string) => {
    const contract = contractOf(data, id);
    return contract && (
      <ReceiptControl contract={contract} periodId={data.period.id} onPick={(choice) => void moveReceipt(contract, choice)} />
    );
  };
  const navigate = useNavigate();
  // 수입 줄·대분류·프로젝트를 누르면 그 수입 거래만(들어온 돈과 같은 규칙: 같은 이름의 수입, 프로젝트는 이은 계약).
  const openIncome = (label: string, names: string[], contractId?: string) => {
    const params = new URLSearchParams({ tab: "ledger", period: data.period.id, label });
    names.forEach((name) => params.append("income", name));
    if (contractId) params.set("contract", contractId);
    navigate(`/nut/overview?${params}`);
  };
  const canEdit = data.viewer.canEdit;
  const [adding, setAdding] = useState(false);
  // 접은 대분류·중분류(키). 지출 예산처럼 처음엔 다 펼친다.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [dummyFor, setDummyFor] = useState<string | null>(null);
  // 대분류 줄의 +로 그 밑에 중분류(수입 줄)를 더하는 중인 대분류 id.
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const lines = data.incomeLines;
  const actualOf = (line?: IncomeLine) => line?.actual ?? 0;
  const sum = (list: IncomeLine[], pick: (line: IncomeLine) => number) => list.reduce((total, line) => total + pick(line), 0);

  const middles = projectMiddles(data.period.id);
  const sections = data.incomeGroups.map((group) => ({ group, lines: lines.filter((line) => line.groupId === group.id) }));
  const project = sections.find((section) => section.group.kind === "project")?.lines ?? [];
  // 프로젝트 수입의 중분류: 이 반기의 학기·방학별 줄(아직 없어도 보인다) → 그 밖의 줄.
  const middleRows = [
    ...middles.map((middle) => ({ ...middle, line: project.find((line) => line.name === middle.name) })),
    ...project
      .filter((line) => !middles.some((middle) => middle.name === line.name))
      .map((line) => ({ name: line.name, label: line.name, line })),
  ];
  const toggle = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const planned = sum(lines, (line) => line.budget);
  const actual = sum(lines, actualOf);
  // 더 들어올 돈: 잠근 줄은 0, 계획보다 더 들어온 줄도 0(음수로 두면 '남은 돈'이 마이너스로 보여 헷갈린다).
  // 서버 예상 잔액도 같은 기준이다(잠금이면 받은 돈, 아니면 max(계획, 받은 돈)).
  const toCome = (line?: IncomeLine) => (!line || line.closed || line.closedByParent ? 0 : Math.max(0, line.budget - actualOf(line)));

  // 한 줄: 항목 | 계획 | 들어온 돈 | 남은 돈 | 관리 (지출 예산과 같은 칸).
  const row = (opts: {
    key: string;
    level: "major" | "middle" | "minor";
    depth: number;
    name: ReactNode;
    // name이 글자가 아닐 때(태그를 붙인 줄) 접기 버튼 이름.
    label?: string;
    sub?: ReactNode;
    // 이름 옆 칩(잠금).
    chip?: ReactNode;
    budget: number;
    // 계획 금액이 다른 데이터에서 오는 줄(잔금 연동·프로젝트·대분류 합계).
    live?: boolean;
    actual?: number;
    toCome?: number;
    closed?: boolean;
    toggleKey?: string;
    actions?: ReactNode;
    // 오른쪽 끝 칸의 값(프로젝트 줄의 입금 칩). 버튼과 달리 보기만 하는 사람에게도 보인다.
    status?: ReactNode;
    onOpen?: () => void;
  }) => {
    const open = opts.toggleKey ? !collapsed.has(opts.toggleKey) : false;
    const extra = (opts.actual ?? 0) - opts.budget;
    return (
      <div
        key={opts.key}
        className={`nut-tree__row nut-tree__row--${opts.level}${opts.closed ? " nut-tree__row--dim" : ""}`}
        role="row"
      >
        <span className="nut-tree__name" role="gridcell" style={{ "--depth": opts.depth } as CSSProperties}>
          {opts.toggleKey ? (
            <button
              type="button"
              className="nut-tree__toggle"
              aria-expanded={open}
              aria-label={`${opts.label ?? opts.name} ${open ? "접기" : "펼치기"}`}
              onClick={() => toggle(opts.toggleKey!)}
            >
              {open ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
            </button>
          ) : (
            <span className="nut-tree__toggle" aria-hidden />
          )}
          <span>
            <strong>
              {opts.onOpen ? (
                <button
                  type="button"
                  className="nut-tree__link"
                  title={`${opts.label ?? opts.name} 거래 내역 보기`}
                  onClick={opts.onOpen}
                >
                  {opts.name}
                </button>
              ) : (
                opts.name
              )}
              {opts.chip}
            </strong>
            {opts.sub && <small>{opts.sub}</small>}
          </span>
        </span>
        <span role="gridcell" className="nut-tree__num" data-label="계획">
          {!opts.live ? money(opts.budget) : <LiveNumber>{money(opts.budget)}</LiveNumber>}
        </span>
        <span role="gridcell" className="nut-tree__num" data-label="들어온 돈">
          {opts.actual === undefined ? "" : <LiveNumber>{money(opts.actual)}</LiveNumber>}
        </span>
        <span role="gridcell" className="nut-tree__num" data-label="남은 돈">
          {opts.actual === undefined ? "" : <LiveNumber>{money(opts.toCome ?? 0)}</LiveNumber>}
          {opts.actual !== undefined && extra > 0 && (
            <small className="nut-tree__projection"><LiveNumber>{money(extra)}</LiveNumber> 초과</small>
          )}
        </span>
        <span role="gridcell" className="nut-tree__actions">{opts.status ?? (canEdit && opts.actions)}</span>
      </div>
    );
  };
  const startEdit = (key: string) => setEditing(editing === key ? null : key);
  const projectGroup = data.incomeGroups.find((group) => group.kind === "project");
  // 줄 잠금. 계약에서 자동으로 생긴 줄(auto:)이나 아직 없는 프로젝트 줄은 저장된 줄이 아니라서, 잠글 때 줄을 만든다.
  const lineLock = (name: string, line?: IncomeLine) =>
    line?.closedByParent || (!line && projectGroup?.closed)
      ? undefined
      : {
          closed: Boolean(line?.closed),
          hasChildren: false,
          direction: "들어올" as const,
          onToggle: () =>
            void run(
              () =>
                line && !line.id.startsWith("auto:")
                  ? incomeApi.save(data.period.id, {
                      id: line.id,
                      name: line.name,
                      budget: line.budget,
                      note: line.note ?? null,
                      closed: !line.closed,
                    })
                  : incomeApi.save(data.period.id, { name: line?.name ?? name, budget: 0, closed: true, groupId: projectGroup?.id }),
              line?.closed ? `${name} 잠금을 풀었어요.` : `${name}을 잠갔어요.`,
            ),
        };
  const lineRows = (line: IncomeLine, siblings: IncomeLine[]) => {
    const index = siblings.indexOf(line);
    return [
      row({
        key: line.id,
        level: "middle",
        depth: 1,
        name: line.name,
        label: line.name,
        chip: <LockChip closed={line.closed} closedByParent={line.closedByParent} />,
        onOpen: () => openIncome(line.name, [line.name]),
        sub: line.carryAuto ? "지난 반기 예상 잔액 연동" : line.note,
        budget: line.budget,
        live: line.carryAuto,
        actual: actualOf(line),
        toCome: toCome(line),
        closed: line.closed || line.closedByParent,
        actions: (
          <RowActions
            name={line.name}
            index={index}
            count={siblings.length}
            onMove={(offset) =>
              void run(() => incomeApi.reorder(moved(siblings.map((item) => item.id), index, offset)), "순서를 바꿨어요.")
            }
            lock={lineLock(line.name, line)}
            onEdit={line.byContract ? undefined : () => startEdit(line.id)}
          />
        ),
      }),
      editing === line.id && <IncomeEditor key={`${line.id}-edit`} line={line} onDone={() => setEditing(null)} />,
    ];
  };
  // 프로젝트 수입: 학기·방학 줄 아래에 이은 프로젝트와 더미 프로젝트.
  const projectRows = () =>
    middleRows.flatMap(({ name, label, line }) => {
      const key = `group:${name}`;
      const contracts = line?.contracts ?? [];
      const dummies = (data.incomePlaceholders ?? []).filter((item) => item.groupName === name);
      const termRow = middles.some((middle) => middle.name === name) && !name.includes("인턴 학회비");
      const locked = Boolean(line?.closed || line?.closedByParent || projectGroup?.closed);
      const hasKids = contracts.length + dummies.length > 0 || dummyFor === name;
      const open = !collapsed.has(key);
      return [
        row({
          key,
          level: "middle",
          depth: 1,
          name: label,
          label,
          chip: <LockChip closed={line?.closed} closedByParent={projectGroup?.closed} />,
          onOpen: () => openIncome(label, [line?.name ?? name]),
          sub: line?.byContract ? undefined : line?.note,
          budget: line?.budget ?? 0,
          live: line?.byContract,
          actual: actualOf(line),
          toCome: toCome(line),
          closed: locked,
          toggleKey: hasKids ? key : undefined,
          actions: (
            <RowActions
              name={label}
              addLabel="더미 프로젝트 추가"
              onAdd={
                termRow || line?.projectGroup
                  ? () => {
                      setDummyFor(name);
                      if (!open) toggle(key);
                    }
                  : undefined
              }
              lock={lineLock(name, line)}
              onEdit={line?.byContract ? undefined : () => startEdit(key)}
            />
          ),
        }),
        editing === key && (
          <IncomeEditor key={`${key}-edit`} line={line} presetName={name} groupId={projectGroup?.id} onDone={() => setEditing(null)} />
        ),
        ...(open
          ? [
              ...contracts.map((item) =>
                row({
                  key: item.id,
                  level: "minor",
                  depth: 2,
                  name: <ProjectName name={item.name} contract={contractOf(data, item.id)} />,
                  label: item.name,
                  onOpen: () => openIncome(item.name, [], item.id),
                  budget: item.amount,
                  closed: locked,
                  status: receiptOf(item.id),
                }),
              ),
              ...dummies.map((dummy) =>
                editing === dummy.id ? (
                  <DummyForm key={dummy.id} dummy={dummy} onDone={() => setEditing(null)} />
                ) : (
                  row({
                    key: dummy.id,
                    level: "minor",
                    depth: 2,
                    // 칩이 '더미'라고 하니 이름 끝의 '(더미)'는 뗀다.
                    name: dummy.name.replace(/\s*\(더미\)\s*$/, ""),
                    chip: <WorkspaceStatus className="ml-2">더미</WorkspaceStatus>,
                    budget: dummy.amount,
                    closed: locked,
                    actions: <RowActions name={dummy.name} onEdit={() => startEdit(dummy.id)} />,
                  })
                ),
              ),
              dummyFor === name && <DummyForm key={`${key}-dummy`} groupName={name} onDone={() => setDummyFor(null)} />,
            ]
          : []),
      ];
    });

  return (
    <section className="nut-panel" aria-labelledby="income-plan">
      <header className="nut-panel__head">
        <div>
          <h2 id="income-plan">수입 계획</h2>
          <p className="nut-panel__sub">
            계획 <LiveNumber>{money(planned)}</LiveNumber> · 들어옴 <LiveNumber>{money(actual)}</LiveNumber>
          </p>
        </div>
        <div className="nut-panel__tools">
          <Button
              type="text"
            icon={collapsed.size ? <ChevronsUpDown size={14} aria-hidden /> : <ChevronsDownUp size={14} aria-hidden />}
            onClick={() => setCollapsed(collapsed.size ? new Set() : new Set(data.incomeGroups.map((group) => group.id)))}
          >
            {collapsed.size ? "모두 펼치기" : "대분류만 보기"}
          </Button>
          {canEdit && (
            <Button type="text" icon={<Plus size={14} aria-hidden />} onClick={() => setAdding(true)}>
              대분류
            </Button>
          )}
        </div>
      </header>
      {adding && (
        <AddForm
          nameLabel="새 대분류 이름"
          onAdd={(name) => run(() => incomeGroupApi.create(data.period.id, name), `${name}을 추가했어요.`)}
          onDone={() => setAdding(false)}
        />
      )}
      <div className="nut-tree" role="treegrid" aria-label="수입 계획">
        <div className="nut-tree__row nut-tree__row--head" role="row">
          <span role="columnheader">항목</span>
          <span role="columnheader">계획</span>
          <span role="columnheader">들어온 돈</span>
          <span role="columnheader">남은 돈</span>
          <span role="columnheader" className="nut-visually-hidden">관리</span>
        </div>
        {sections.map(({ group, lines: groupLines }, index) => {
          const isProject = group.kind === "project";
          return [
            row({
              key: group.id,
              level: "major",
              depth: 0,
              name: group.name,
              label: group.name,
              chip: <LockChip closed={group.closed} />,
              budget: sum(groupLines, (line) => line.budget),
              live: true,
              actual: sum(groupLines, actualOf),
              toCome: sum(groupLines, toCome),
              closed: group.closed,
              toggleKey: isProject || groupLines.length ? group.id : undefined,
              onOpen: groupLines.length ? () => openIncome(group.name, groupLines.map((line) => line.name)) : undefined,
              actions: (
                <RowActions
                  name={group.name}
                  index={index}
                  count={sections.length}
                  onMove={(offset) =>
                    void run(
                      () => incomeGroupApi.reorder(moved(sections.map((section) => section.group.id), index, offset)),
                      "순서를 바꿨어요.",
                    )
                  }
                  addLabel="중분류 추가"
                  onAdd={() => {
                    setAddingTo(group.id);
                    if (collapsed.has(group.id)) toggle(group.id);
                  }}
                  lock={{
                    closed: group.closed,
                    hasChildren: isProject || groupLines.length > 0,
                    direction: "들어올",
                    onToggle: () =>
                      void run(
                        () => incomeGroupApi.update(group.id, { closed: !group.closed }),
                        group.closed ? `${group.name} 잠금을 풀었어요.` : `${group.name}을 잠갔어요.`,
                      ),
                  }}
                  onEdit={() => startEdit(group.id)}
                />
              ),
            }),
            editing === group.id && <IncomeGroupEditor key={`${group.id}-edit`} group={group} onDone={() => setEditing(null)} />,
            addingTo === group.id && (
              <AddForm
                key={`${group.id}-add`}
                nameLabel={`${group.name} 아래 중분류 이름`}
                amountLabel="계획 금액"
                onAdd={(name, budget) =>
                  run(() => incomeApi.save(data.period.id, { name, budget, groupId: group.id }), `${name}을 추가했어요.`)
                }
                onDone={() => setAddingTo(null)}
              />
            ),
            !collapsed.has(group.id) && (isProject ? projectRows() : groupLines.flatMap((line) => lineRows(line, groupLines))),
          ];
        })}
      </div>
    </section>
  );
}

// 편집 칸의 아래 단추: 예산에서 빼기(지출과 같은 말·같은 확인) · 취소 · 저장.
function EditorActions({
  name,
  description,
  onRemove,
  onDone,
  disabled,
  onSave,
}: {
  name: string;
  description: string;
  onRemove?: () => Promise<unknown>;
  onDone: () => void;
  disabled: boolean;
  onSave: () => Promise<unknown>;
}) {
  return (
    <div className="nut-form-actions">
      {onRemove && (
        <ConfirmDialog danger cancelText="그대로 두기" okText="빼기"
          title={`'${name}'을 예산에서 뺄까요?`}
          description={description}
          onConfirm={async () => {
            if (await onRemove()) onDone();
          }}
        >
          <Button type="text" danger>예산에서 빼기</Button>
        </ConfirmDialog>
      )}
      <span className="nut-spacer" />
      <Button onClick={onDone}>취소</Button>
      <Button
        type="primary"
        disabled={disabled}
        onClick={async () => {
          if (await onSave()) onDone();
        }}
      >
        저장
      </Button>
    </div>
  );
}

function IncomeGroupEditor({ group, onDone }: { group: IncomeGroup; onDone: () => void }) {
  const { run } = useNut();
  const [value, setValue] = useState({ name: group.name, closed: group.closed });
  return (
    <div className="nut-inline-form nut-node-editor">
      <label className="nut-node-editor__name">
        이름
        <Input value={value.name} onChange={(event) => setValue({ ...value, name: event.target.value })} />
      </label>
      <details className="nut-more" open={group.closed}>
        <summary>더보기 <small>잠금</small></summary>
        <div className="nut-more__body">
          <CheckLabel checked={value.closed} onChange={(closed) => setValue({ ...value, closed })}>
            잠금 — 이번 반기에 더 들어올 돈 없음 (아래 항목도 모두 잠근 것으로 봐요)
          </CheckLabel>
        </div>
      </details>
      <EditorActions
        name={group.name}
        description="하위 항목도 함께 빠져요. 기록된 수입 거래는 그대로 남아요."
        // 프로젝트 수입은 프로젝트 탭에서 생긴 줄이 들어오는 곳이라 뺄 수 없다.
        onRemove={group.kind === "project" ? undefined : () => run(() => incomeGroupApi.remove(group.id), `${group.name}을 예산에서 뺐어요.`)}
        onDone={onDone}
        disabled={!value.name.trim()}
        onSave={() => run(() => incomeGroupApi.update(group.id, { name: value.name.trim(), closed: value.closed }), "예산을 고쳤어요.")}
      />
    </div>
  );
}

// 더미 프로젝트 고치기·넣기: 아직 이을 프로젝트가 없을 때 이름·금액(부가세 포함 입금액)만.
// 프로젝트 탭에서 실제 금액을 적으면 같은 줄의 더미 하나가 자동으로 지워진다.
function DummyForm({
  dummy,
  groupName,
  onDone,
}: {
  dummy?: { id: string; groupName: string; name: string; amount: number };
  groupName?: string;
  onDone: () => void;
}) {
  const { data, run } = useNut();
  const [value, setValue] = useState({ name: dummy?.name ?? "미정 프로젝트", amount: dummy?.amount ?? 0 });
  return (
    <form
      className="nut-inline-form"
      onSubmit={async (event) => {
        event.preventDefault();
        const ok = await run(
          () =>
            placeholderApi.save(data.period.id, {
              id: dummy?.id,
              groupName: dummy?.groupName ?? groupName!,
              name: value.name.trim(),
              amount: value.amount,
            }),
          dummy ? "더미 프로젝트를 고쳤어요." : "더미 프로젝트를 넣었어요.",
        );
        if (ok) onDone();
      }}
    >
      <label>
        더미 프로젝트 이름
        <Input autoFocus value={value.name} onChange={(event) => setValue({ ...value, name: event.target.value })} />
      </label>
      <label>
        입금 예상액(부가세 포함)
        <NumberInput
          min={0}
          money
          suffix="원"
          value={value.amount}
          onChange={(input) => setValue({ ...value, amount: input ?? 0 })}
        />
      </label>
      <div className="nut-form-actions">
        {dummy && (
          <Button
            type="text"
            danger
            aria-label="삭제"
            title="삭제"
            icon={<Trash2 size={14} aria-hidden />}
            onClick={async () => {
              if (await run(() => placeholderApi.remove(dummy.id), `${dummy.name}을 삭제했어요.`)) onDone();
            }}
          />
        )}
        <span className="nut-spacer" />
        <Button onClick={onDone}>취소</Button>
        <Button type="primary" htmlType="submit" disabled={!value.name.trim()}>
          저장
        </Button>
      </div>
    </form>
  );
}

function IncomeEditor({
  line,
  presetName,
  groupId,
  onDone,
}: {
  line?: IncomeLine;
  // 프로젝트 수입 중분류처럼 이름이 정해진 줄을 처음 적을 때.
  presetName?: string;
  groupId?: string;
  onDone: () => void;
}) {
  const { data, run } = useNut();
  const [value, setValue] = useState({
    name: line?.name ?? presetName ?? "",
    budget: line?.budget ?? 0,
    note: line?.note ?? "",
    closed: line?.closed ?? false,
    carryAuto: line?.carryAuto ?? false,
  });
  const isCarry =
    value.name.includes("잔금") || data.incomeGroups.find((group) => group.id === line?.groupId)?.kind === "carry";
  return (
    <div className="nut-inline-form nut-node-editor">
      <label className="nut-node-editor__name">
        이름
        <Input value={value.name} onChange={(event) => setValue({ ...value, name: event.target.value })} />
      </label>
      <label className="nut-node-editor__name">
        계획 금액
        <NumberInput
          min={0}
          money
          suffix="원"
          disabled={isCarry && value.carryAuto}
          value={value.budget}
          onChange={(budget) => setValue({ ...value, budget: budget ?? 0 })}
        />
      </label>
      {isCarry && (
        <CheckLabel checked={value.carryAuto} onChange={(carryAuto) => setValue({ ...value, carryAuto })}>
          지난 반기 '지금 기준 예상 잔액'과 자동 연동
        </CheckLabel>
      )}
      <details className="nut-more" open={Boolean(value.note || line?.closed)}>
        <summary>더보기 <small>메모 · 잠금</small></summary>
        <div className="nut-more__body">
          <label className="nut-inline-form__wide">
            메모
            <Input value={value.note} onChange={(event) => setValue({ ...value, note: event.target.value })} />
          </label>
          <CheckLabel checked={value.closed} onChange={(closed) => setValue({ ...value, closed })}>
            잠금 — 이번 반기에 더 들어올 돈 없음
          </CheckLabel>
          {line?.closedByParent && <small>상위 항목이 잠겨서 이 항목도 잠근 것으로 봐요.</small>}
        </div>
      </details>
      <EditorActions
        name={line?.name ?? value.name}
        description="이 항목으로 기록된 거래는 그대로 남아요."
        onRemove={line ? () => run(() => incomeApi.remove(line.id), `${line.name}을 예산에서 뺐어요.`) : undefined}
        onDone={onDone}
        disabled={!value.name.trim()}
        onSave={() =>
          run(
            () =>
              incomeApi.save(data.period.id, {
                id: line?.id,
                name: value.name.trim(),
                budget: value.budget,
                note: value.note || null,
                closed: value.closed,
                groupId,
                ...(isCarry ? { carryAuto: value.carryAuto } : {}),
              }),
            "예산을 고쳤어요.",
          )
        }
      />
    </div>
  );
}

// 반기가 바뀔 때 한 번. 지금 보고 있는 반기의 예산 구조·계산 기준·운영팀을 복사해서 시작한다.
// 기초 잔액은 0 — 잔금은 '잔금' 수입 줄로 계획하고 인계될 때 수입으로 기록한다.
// 잔금 줄의 계획 금액은 이번 반기의 예상 잔액으로 채우고, 시작 전에 고칠 수 있다.
export function NewPeriod({
  onCreated,
  onClose,
}: {
  onCreated: (id: string) => void;
  onClose: () => void;
}) {
  const { data, run } = useNut();
  const nextStart = new Date(`${data.period.end}T00:00:00Z`);
  nextStart.setUTCDate(nextStart.getUTCDate() + 1);
  const year = nextStart.getUTCFullYear();
  const half = nextStart.getUTCMonth() < 6 ? 1 : 2;
  const [value, setValue] = useState({
    id: `${year}-${half}h`,
    label: `${year}-${half} · ${data.period.operatingCohort + 1}기 운영팀 임기`,
    start: nextStart.toISOString().slice(0, 10),
    end: `${year}-${half === 1 ? "06-30" : "12-31"}`,
    carryOver: Math.max(0, data.projection.closing),
  });
  const exists = data.periods.some((period) => period.id === value.id);

  return (
    <div>
      <p className="nut-panel__sub">
        {data.period.label}의 예산 구조·계산 기준·운영팀 목록을 복사해요
        ('이번 반기만' 항목은 빼고). 잔금 줄은 이 반기 예상 잔액과 연동돼요.
      </p>
      {(
        <div className="nut-inline-form">
          <label>
            이름
            <Input
              value={value.label}
              onChange={(event) =>
                setValue({ ...value, label: event.target.value })
              }
            />
          </label>
          <label>
            시작
            <Input
              type="date"
              value={value.start}
              onChange={(event) =>
                setValue({ ...value, start: event.target.value })
              }
            />
          </label>
          <label>
            끝
            <Input
              type="date"
              value={value.end}
              onChange={(event) =>
                setValue({ ...value, end: event.target.value })
              }
            />
          </label>
          <label>
            잔금 이월 계획
            <NumberInput
              min={0}
              money
              suffix="원"
              value={value.carryOver}
              onChange={(carryOver) =>
                setValue({ ...value, carryOver: carryOver ?? 0 })
              }
            />
            <small>
              {data.period.label} 예상 잔액 <LiveNumber>{money(data.projection.closing)}</LiveNumber>에서
              가져왔어요. 새 반기 수입 계획의 잔금 줄이 돼요.
            </small>
          </label>
          {exists && (
            <p className="nut-negative">
              {value.id} 반기가 이미 있어요. 위에서 반기를 바꿔 보세요.
            </p>
          )}
          <div className="nut-form-actions">
            <Button onClick={onClose}>취소</Button>
            <Button
              type="primary"
              disabled={exists || !value.label.trim()}
              onClick={async () => {
                const ok = await run(
                  () => createPeriod({ ...value, copyFromId: data.period.id }),
                  `${value.label}을 시작했어요.`,
                );
                if (ok) {
                  onClose();
                  onCreated(value.id);
                }
              }}
            >
              {value.label} 시작
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
