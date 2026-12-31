import { ConfirmDialog } from "@/components/ui/confirmation-dialog";
import { LoadingScreen } from "@/lib/LoadingScreen";
import { LiveNumber } from "@/components/ui/live-number";
import { ChevronDown, Lock, Trash2, X } from "lucide-react";
import { Fragment, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { projectPath } from "../../projects/api";
import { AppButton as Button } from "@/components/ui/app-button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { InlineCell, InlineMenu } from "@/components/ui/inline-edit";
import { accountingApi, contractApi, type ContractInput, type ReceiptMove } from "../api";
import { LabelSelect, Meter, NumberInput, PlainSelect, ProjectMeta, byOpsTeamOrder, dateLabel, defaultDate, money, projectName, shortDate, useNut, usePeriodProjects } from "../shared";
import type {
  AccountingSummary,
  ContractStatus,
  ContractType,
  FinanceOverview,
  LedgerEntry,
  PartTiming,
  ProjectContract,
  ProjectSuggestion,
} from "../types";
import { LedgerDays } from "./LedgerView";
import { TeamColumn, TeamForm } from "./TeamSupport";

const contractTypeLabel: Record<ContractType, string> = {
  regular: "정규",
  vacation: "방학",
  side: "사이드",
};
const statusLabel: Record<ContractStatus, string> = {
  planned: "예정",
  signed: "계약",
  active: "진행",
  done: "완료",
  cancelled: "취소",
};
const options = <T extends string>(labels: Record<T, string>) =>
  (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

const amountProps = { min: 0, money: true, suffix: "원" };

const PERSONAL_CHIP = "개인 계약 · 법인화 전";
// 개인 계약(법인화 전): 기본 인당 금액과 학회 몫 — 기업이 뗀 3.3%를 빼고 남은 돈의 절반.
// 서버(src/nut/lib/contracts.ts personalClubShare)와 같은 식이다. 여기 것은 폼 미리보기용.
export const PERSONAL_PER_PERSON = 800_000;
export const personalClubShare = (amount: number) => Math.round((amount * (100 - 3.3)) / 100 / 2);

// 저장된 금액을 폼 값으로. 연결·수정 모두 이걸 고쳐서 보낸다.
// 계약일·용역비 지급 달·청구 일정은 화면에서 뺐다 — 저장된 값을 그대로 돌려보내 DB를 건드리지 않는다.
const inputOf = (contract: ProjectContract, ledger: LedgerEntry[]): ContractInput => ({
  id: contract.id,
  name: contract.name,
  type: contract.type,
  status: contract.status,
  supplyAmount: contract.supply,
  personal: contract.personal,
  internal: Boolean(contract.internal),
  contractDate: contract.contractDate ?? null,
  schedule: contract.schedule,
  payoutMonth: contract.payoutMonthInput ?? null,
  memberCount: contract.memberCount ?? null,
  note: contract.note ?? null,
  ledgerIds: ledger.filter((entry) => entry.contractId === contract.id).map((entry) => entry.id),
});

// 폼 값 → 보낼 값. 개인 계약은 금액 = 인당 금액 × 인원이고 청구 일정·지급 달이 없다.
// 금액이 아직 없는 프로젝트는 id 없이 보내고, 서버가 그 프로젝트(pastProjectId)에 붙여 만든다.
// 입금 상태(입금 반기·입금일)는 줄·편집기의 입금 칸이 바로 저장하므로 여기서는 보내지 않는다(서버가 그대로 둔다).
export function financeSave(value: ContractInput, perPerson: number): ContractInput {
  const name = value.name.trim();
  // 내부 프로젝트는 받는 돈이 없다 — 금액·청구·입금 반기를 비운다.
  if (value.internal)
    return { ...value, name, personal: false, supplyAmount: 0, schedule: [], payoutMonth: null, receiptPeriodId: null, receivedOn: null };
  if (!value.personal) return { ...value, name };
  return {
    ...value,
    name,
    supplyAmount: perPerson * (value.memberCount ?? 0),
    schedule: [],
    payoutMonth: null,
  };
}

// 열린 편집기: 이 반기 프로젝트(projectId) 또는 프로젝트 줄이 없는 금액(contractId — 예전 행, 지난 반기 계약).
type Editing = { projectId: string } | { contractId: string } | null;

// 입금 반기 규칙(서버 contracts.ts receiptPeriod와 같다): 방학은 같은 반기, 정규·사이드는 다음 반기.
export const nextPeriodId = (periodId: string) =>
  periodId.endsWith("1h") ? `${periodId.slice(0, 4)}-2h` : `${Number(periodId.slice(0, 4)) + 1}-1h`;
export const rulePeriod = (type: ContractType, periodId: string) =>
  type === "vacation" ? periodId : nextPeriodId(periodId);
const periodEndOf = (periodId: string) => `${periodId.slice(0, 4)}-${periodId.endsWith("1h") ? "06-30" : "12-31"}`;
const periodStartOf = (periodId: string) => `${periodId.slice(0, 4)}-${periodId.endsWith("1h") ? "01-01" : "07-01"}`;
// 부가세 과세기간(1기 1–6월, 2기 7–12월).
// "2027-1h" → "2027-1"(반기 이름이 없을 때).
const shortPeriod = (periodId: string) => periodId.replace("h", "");

export type ReceiptState = "none" | "draft" | "internal" | "done" | "now" | "next" | "late" | "cancelled";

// 줄의 입금 상태: 금액 없음 → 내부 프로젝트 → 입금 완료 → 이번 반기 예정 / 다음 반기 / 지난 반기 미입금.
// 입금 완료는 이은 입금 거래로 다 받았거나, 입금일을 적은 것(receivedWithoutRecord — 프로젝트 탭의 '입금 완료').
export function receiptState(contract: ProjectContract | undefined, periodId: string): ReceiptState {
  if (!contract) return "none";
  if (contract.status === "cancelled") return "cancelled";
  if (contract.internal) return "internal";
  if (contract.supply === 0) return "draft";
  if ((contract.received > 0 && contract.toReceive === 0) || contract.receivedWithoutRecord) return "done";
  if (contract.receiptPeriodId === periodId) return "now";
  return contract.receiptPeriodId > periodId ? "next" : "late";
}

// 남은 일 하나: 가장 먼저 할 것만 보여준다.
export function nextTask(
  contract: ProjectContract | undefined,
  team: AccountingSummary | undefined,
  periodId: string,
): string | undefined {
  if (!contract) return "금액 입력";
  if (contract.status === "cancelled") return undefined;
  if (!contract.internal && contract.supply === 0) return contract.personal ? "인원 입력" : "공급가액 입력";
  if (contract.toReceive > 0 && contract.receiptPeriodId <= periodId) return "입금 확인";
  if (contract.payout > 0 && contract.paidOut < contract.payout)
    return `용역비 ${Number(contract.payoutMonth.slice(5))}월 지급`;
  if (!team && contract.periodId === periodId) return "팀 지원비 잇기";
  return undefined;
}

export type Row = {
  key: string;
  name: string;
  quarter: string;
  project?: ProjectSuggestion;
  contract?: ProjectContract;
  team?: AccountingSummary;
  open: () => void;
};

// 입금 상태를 바꿀 수 있는지. 이은 입금 거래로 다 받았으면 그 거래가 이겨서 잠근다(locked — '입금 완료'로 고정).
// 일부만 받았으면 남은 돈의 분기를 바꿀 수 있다. 이 반기 계약과 앞 반기에서 넘어온 계약만.
export function movable(contract: ProjectContract | undefined, periodId: string): "yes" | "locked" | "no" {
  if (!contract || contract.status === "cancelled" || contract.internal || contract.supply === 0) return "no";
  if (contract.periodId > periodId) return "no";
  return contract.received > 0 && contract.toReceive === 0 ? "locked" : "yes";
}

// 분기 id "2027-1q" → 화면 표기 "27-1Q".
export const quarterLabel = (id: string) => `${id.slice(2, 5)}${id[5]}Q`;
const periodOfQuarter = (id: string) => `${id.slice(0, 4)}-${Number(id[5]) <= 2 ? "1h" : "2h"}`;
// 고를 수 있는 분기: 반기의 첫 분기부터 2년. 지금 값이 그 밖이면 같이 넣는다.
export function quarterOptions(fromPeriodId: string, current?: string): string[] {
  const first = Number(fromPeriodId.slice(0, 4)) * 4 + (fromPeriodId.endsWith("1h") ? 0 : 2);
  const list = Array.from({ length: 8 }, (_, i) => `${Math.floor((first + i) / 4)}-${((first + i) % 4) + 1}q`);
  return current && !list.includes(current) ? [...list, current].sort() : list;
}

// 입금 칸에서 고르는 값: 입금 완료(이 반기 + 입금일) 또는 들어올 분기("2027-1q").
export type ReceiptChoice = string;
export const receiptChoiceLabel = (choice: ReceiptChoice) => (choice === "done" ? "입금 완료" : quarterLabel(choice));
export function receiptChoices(contract: ProjectContract, periodId: string): ReceiptChoice[] {
  const quarters = quarterOptions(periodId, contract.receiptQuarter);
  // 일부를 거래로 받은 계약은 나머지 입금 거래를 이어야 완료가 된다.
  return contract.received > 0 ? quarters : ["done", ...quarters];
}
export function currentChoice(contract: ProjectContract, periodId: string): ReceiptChoice | undefined {
  return receiptState(contract, periodId) === "done" ? "done" : contract.receiptQuarter;
}
// 고른 값 → 서버에 보낼 입금 시기. 입금일 기본값은 오늘(반기 밖이면 반기 끝 날).
export function receiptRequest(choice: ReceiptChoice, periodId: string, period: { start: string; end: string }, date?: string): ReceiptMove {
  if (choice === "done") return { target: periodId, quarter: null, receivedOn: date ?? defaultDate(period) };
  return { target: periodOfQuarter(choice), quarter: choice, receivedOn: null };
}

// 대금과 다른 때에 나가는 부가세·인건비("인건비 26-4Q"). 줄의 입금 칸 아래에 작게 보인다.
export function apartParts(contract: ProjectContract): string[] {
  const parts = [
    ["부가세", contract.vat, contract.vatTiming],
    ["인건비", contract.payout, contract.payrollTiming],
    ["원천세", contract.withholding, contract.withholdingTiming],
  ] as const;
  return parts.flatMap(([label, amount, timing]) => {
    if (!amount || !timing?.quarter || timing.source === "receipt" || timing.source === "payroll") return [];
    const same = contract.receiptQuarter ? timing.quarter === contract.receiptQuarter : timing.periodId === contract.receiptPeriodId;
    return same ? [] : [`${label} ${quarterLabel(timing.quarter)}`];
  });
}

// 을/를: 받침이 있으면 '을'. 영문은 L·M·N·R(엘·엠·엔·알)로 끝나면 받침으로 본다.
export const objectParticle = (word: string) => {
  const last = word.trim().at(-1) ?? "";
  const code = last.charCodeAt(0) - 0xac00;
  if (code >= 0 && code < 11172) return code % 28 ? "을" : "를";
  return /[lmnr]$/i.test(last) ? "을" : "를";
};

const quarterOf = (contract: ProjectContract) =>
  `${String(contract.quarter.year % 100).padStart(2, "0")}-${contract.quarter.quarter}Q`;
const nameOf = (contract: ProjectContract) => contract.name;

// '되돌리기'가 있는 안내.
const undoToast = (text: string, undo: () => void) => (
  <span className="nut-move-toast">
    {text} ·{" "}
    <button type="button" className="nut-move-toast__undo" onClick={undo}>
      되돌리기
    </button>
  </span>
);

// 입금 상태 바꾸기(프로젝트 탭·프로젝트 페이지·예산 탭의 수입 줄이 같이 쓴다).
export function useMoveReceipt() {
  const { data, run } = useNut();
  const periodId = data.period.id;
  return (contract: ProjectContract, choice: ReceiptChoice, date?: string) => {
    const request = receiptRequest(choice, periodId, data.period, date);
    const receivedOn = contract.receivedOnInput ?? null;
    const before: ReceiptMove = { target: contract.receiptPeriodId, quarter: receivedOn ? null : (contract.receiptQuarter ?? null), receivedOn };
    const name = nameOf(contract);
    const what = request.receivedOn
      ? date ? `입금일 ${dateLabel(date)}` : `입금 완료 (${dateLabel(request.receivedOn)})`
      : `입금 ${receiptChoiceLabel(choice)}`;
    return run(
      () => contractApi.moveReceipt(periodId, contract.id, request),
      undoToast(`${name} · ${what}`, () =>
        void run(() => contractApi.moveReceipt(periodId, contract.id, before), `${name}${objectParticle(name)} 원래대로 되돌렸어요.`),
      ),
    );
  };
}

// 프로젝트: 프로젝트(기업)마다 금액·입금 상태·팀 지원비를 한 줄에 보고, 분기(쿼터)로 묶는다. 입금 반기는 줄의 입금 칸에 보인다.
// 프로젝트 수입은 여기 금액이 원천이다 — 수입 계획의 프로젝트 줄('26-2 정규 프로젝트')과 예산의 부가세 줄은 이 금액에서 계산된다.
// 입금 상태는 줄의 입금 칸에서 바로 바꾼다(회원 관리의 상태 칸처럼).
// 줄을 누르면 편집기(모바일은 아래 시트)가 열린다. 계산은 서버(src/nut/lib/contracts.ts).
export default function ContractsView({ initialOpen }: { initialOpen?: string } = {}) {
  const { data } = useNut();
  const navigate = useNavigate();
  const [editing, setEditing] = useState<Editing>(initialOpen ? { projectId: initialOpen } : null);
  // 주소로 연 프로젝트(⌘K)는 처음 한 번 그 줄이 화면 위에 오게 한다.
  const scrolled = useRef(false);
  const scrollToInitial = (row: { project?: { id: string } }) => (el: HTMLDivElement | null) => {
    if (!el || scrolled.current || !initialOpen || row.project?.id !== initialOpen) return;
    scrolled.current = true;
    (el.previousElementSibling ?? el).scrollIntoView({ block: "start" });
  };
  // 입금 상태를 바꾸면 서버 응답 전까지 바꾼 값을 먼저 보여준다(실패하면 되돌린다).
  const [moved, setMoved] = useState<Record<string, ReceiptMove>>({});
  const projects = usePeriodProjects();
  const periodId = data.period.id;
  const incoming = data.incomingContracts ?? [];
  // 프로젝트 목록에 안 보이는 금액: 예전에 이름으로만 만든 것, 이 반기 분기 밖 프로젝트에 이은 것.
  const listed = new Set((projects.list ?? []).map((project) => project.id));
  const unlinked = projects.list
    ? data.contracts.filter((row) => !row.pastProjectId || !listed.has(row.pastProjectId))
    : [];
  // 프로젝트 줄에 안 보이는 프로젝트 팀 지원비(예전에 이름으로만 만든 것 등) — 지우지 않고 아래에서 잇게 한다.
  const unlinkedTeams = projects.list
    ? data.accountingSummaries.filter(
        (team) => team.scope === "project" && (!team.pastProjectId || !listed.has(team.pastProjectId)),
      )
    : [];
  const opsTeams = data.accountingSummaries.filter((team) => team.scope === "team").sort(byOpsTeamOrder);
  const nextId = nextPeriodId(periodId);

  // 바꾸는 중인 계약은 바꾼 상태로 보여준다.
  const shown = (contract: ProjectContract | undefined): ProjectContract | undefined => {
    const change = contract && moved[contract.id];
    if (!contract || !change) return contract;
    const paid = Boolean(change.receivedOn);
    return {
      ...contract,
      receiptPeriodId: change.target,
      receiptQuarter: change.quarter ?? undefined,
      receiptSource: change.target === rulePeriod(contract.type, contract.periodId) ? "rule" : "override",
      receivedOnInput: change.receivedOn ?? undefined,
      receivedWithoutRecord: paid,
      toReceive: paid ? 0 : Math.max(0, contract.total - contract.received),
      landingHere: change.target === periodId ? contract.total : 0,
    };
  };
  const unmove = (id: string) =>
    setMoved((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)));
  // 서버 응답 전까지 바꾼 값을 먼저 보여준다.
  const saveReceipt = useMoveReceipt();
  const setReceipt = async (contract: ProjectContract, choice: ReceiptChoice, date?: string) => {
    setMoved((current) => ({ ...current, [contract.id]: receiptRequest(choice, periodId, data.period, date) }));
    await saveReceipt(contract, choice, date);
    unmove(contract.id);
  };
  const receiptControl = (contract: ProjectContract) => (
    <ReceiptControl contract={contract} periodId={periodId} onPick={(choice) => void setReceipt(contract, choice)} />
  );
  const isOpen = (row: Row) =>
    Boolean(editing && ("projectId" in editing ? editing.projectId === row.project?.id : editing.contractId === row.contract?.id && !row.project));
  // 줄을 누르면 그 줄 바로 아래에 편집 칸이 펼쳐진다(다시 누르면 접힌다).
  const item = (row: Row) => (
    <Fragment key={row.key}>
      <ProjectRow row={row} status={row.contract && data.viewer.canEdit ? receiptControl(row.contract) : undefined} />
      {isOpen(row) && (
        <div className="nut-proj-inline" ref={scrollToInitial(row)}>
          <EditorBody
            project={row.project}
            contract={row.project ? undefined : row.contract}
            unlinkedTeams={unlinkedTeams}
            onClose={() => setEditing(null)}
            shown={shown}
            onReceipt={(contract, choice, date) => void setReceipt(contract, choice, date)}
          />
        </div>
      )}
    </Fragment>
  );

  const rows: Row[] = [
    // 무산 프로젝트는 줄을 두지 않는다(금액은 무산 처리 때 함께 취소된다). listed에는 남겨 '연결 필요'로도 안 뜨게 한다.
    ...(projects.list ?? []).filter((project) => project.status !== "cancelled").map((project) => ({
      key: project.id,
      name: projectName(project),
      quarter: project.label,
      project,
      contract: shown(data.contracts.find((row) => row.pastProjectId === project.id)),
      team: data.accountingSummaries.find((row) => row.pastProjectId === project.id),
      // 백서가 있는 프로젝트는 그 프로젝트 페이지의 예산 현황 탭에서 고친다. 백서가 없으면 줄 아래에 펼친다.
      open: project.notionPageId
        ? () => navigate(`${projectPath(project.notionPageId!)}?tab=budget`)
        : () => setEditing((current) => (current && "projectId" in current && current.projectId === project.id ? null : { projectId: project.id })),
    })),
    ...incoming.map((contract) => ({
      key: contract.id,
      name: nameOf(contract),
      quarter: quarterOf(contract),
      contract: shown(contract),
      open: () => setEditing((current) => (current && "contractId" in current && current.contractId === contract.id ? null : { contractId: contract.id })),
    })),
  ];
  const state = (row: Row) => receiptState(row.contract, periodId);
  // 이번 반기 입금(들어온·들어올 돈)과 다음 반기로 넘어가는 돈. 묶음은 분기로 하고 합계만 위에 둔다.
  const here = rows.filter((row) => ["done", "now", "late"].includes(state(row)) && row.contract!.landingHere > 0);
  const later = rows.filter((row) => state(row) === "next");
  const sum = (list: Row[], pick: (contract: ProjectContract) => number) =>
    list.reduce((total, row) => total + (row.contract ? pick(row.contract) : 0), 0);
  const quarterKey = (row: Row) => row.quarter.replace(/ Side$/i, "");
  const quarters = [...new Set(rows.map(quarterKey))].sort();
  const nextLabel = data.periods.find((item) => item.id === nextId)?.label ?? shortPeriod(nextId);
  const openContract =
    editing && "contractId" in editing
      ? [...data.contracts, ...incoming].find((row) => row.id === editing.contractId)
      : undefined;
  return (
    <div className="nut-contracts">
      {projects.error ? (
        <p className="nut-negative">{projects.error}</p>
      ) : !projects.list ? (
        <LoadingScreen inline />
      ) : rows.length === 0 ? (
        <p className="nut-empty">이 반기 분기에 등록된 프로젝트가 없어요. 프로젝트 탭에서 만드세요.</p>
      ) : (
        <>
          <p className="nut-proj-summary">
            이번 반기 입금 <b><LiveNumber>{money(sum(here, (c) => c.landingHere))}</LiveNumber></b>
            {later.length > 0 && (
              <>
                {" "}· {later.every((row) => row.contract!.receiptPeriodId === nextId) ? nextLabel : "다음 반기 이후"}로 넘어감 <b><LiveNumber>{money(sum(later, (c) => c.toReceive))}</LiveNumber></b>
              </>
            )}
          </p>
          {quarters.map((quarter) => {
            const list = rows.filter((row) => quarterKey(row) === quarter);
            return (
              <ProjectGroup
                key={quarter}
                title={quarter}
                total={sum(list, (c) => c.total)}
                rows={list}
                item={item}
              />
            );
          })}
        </>
      )}
      {unlinked.length > 0 && (
        <UnlinkedContracts
          contracts={unlinked}
          projects={projects.list ?? []}
          onOpen={(id) => setEditing({ contractId: id })}
        />
      )}

      {unlinkedTeams.length > 0 && (
        <TeamColumn
          title="팀 지원비 · 프로젝트 연결 필요"
          teams={unlinkedTeams}
          projects={projects.list ?? []}
        />
      )}

      <TeamColumn
        title="운영팀 지원비"
        teams={opsTeams}
        projects={[]}
        addable
      />

      {/* 줄이 없는(프로젝트에 안 이은) 금액만 옆 패널로 연다. 줄이 있으면 줄 아래에 펼친다. */}
      <Editor
        project={undefined}
        contract={shown(openContract)}
        unlinkedTeams={unlinkedTeams}
        open={Boolean(openContract && !incoming.some((row) => row.id === openContract.id))}
        onClose={() => setEditing(null)}
        shown={shown}
        onReceipt={(contract, choice, date) => void setReceipt(contract, choice, date)}
      />
    </div>
  );
}

// 입금 칸: 지금 상태 칩. 바꿀 수 있으면 누르면 메뉴(입금 완료 / 들어올 분기)가 뜬다.
export function ReceiptControl({
  contract,
  periodId,
  onPick,
}: {
  contract: ProjectContract;
  periodId: string;
  onPick: (choice: ReceiptChoice) => void;
}) {
  const { data } = useNut();
  const [open, setOpen] = useState(false);
  const can = movable(contract, periodId);
  const chip = <ReceiptChip contract={contract} periodId={periodId} />;
  if (can === "locked")
    return (
      <span className="nut-receipt-lock" title="이은 입금 거래가 있어 거래 날짜로 정해져요. 바꾸려면 거래 연결을 푸세요.">
        {chip}
        <Lock size={12} aria-label="잠김" />
      </span>
    );
  if (can === "no" || !data.viewer.canEdit) return chip;
  const current = currentChoice(contract, periodId);
  return (
    <InlineCell
      editable
      open={open}
      onOpenChange={setOpen}
      label={`${nameOf(contract)} 입금 상태 바꾸기`}
      content={
        <InlineMenu
          current={current}
          items={receiptChoices(contract, periodId).map((value) => ({
            value,
            label: <span className={`nut-receipt-chip nut-receipt-chip--${value === "done" ? "done" : periodOfQuarter(value) > periodId ? "next" : "now"}`}>{receiptChoiceLabel(value)}</span>,
          }))}
          onPick={(value) => {
            setOpen(false);
            if (value !== current) onPick(value);
          }}
        />
      }
    >
      {chip}
      <ChevronDown size={12} aria-hidden className="nut-receipt-caret" />
    </InlineCell>
  );
}

// 분기 메뉴의 값. 이미 지급한 돈은 분기만(지급한 분기를 고르면 자동으로 되돌아간다), 아니면 맨 위에 '대금과 같이'·'인건비와 같이'(AUTO).
const AUTO = "auto";
export function timingChoices(timing: PartTiming, fromPeriodId: string) {
  const quarters = quarterOptions(fromPeriodId, timing.quarter);
  const paid = timing.paidQuarter ?? (timing.source === "paid" ? timing.quarter : undefined);
  if (!paid) return { values: [AUTO, ...quarters], current: timing.source === "set" ? timing.quarter! : AUTO, auto: AUTO };
  return { values: quarters.includes(paid) ? quarters : [...quarters, paid].sort(), current: timing.quarter!, auto: paid };
}

// 부가세·인건비가 나가는 분기 칩. 누르면 분기 메뉴(입금 칸과 같은 모양). 따로 정하지 않으면 '대금과 같이' 움직인다.
// 편집 칸과 예산 탭의 부가세·인건비·원천징수세 프로젝트 줄이 같이 쓴다. 다 냈으면 입금 칸처럼 잠긴다.
export type TimingPart = "vat" | "payroll" | "withholding";
const partOf = (contract: ProjectContract, part: TimingPart) =>
  ({
    vat: { label: "부가세", timing: contract.vatTiming, key: "vatQuarter", follow: "대금과 같이" },
    payroll: { label: "인건비", timing: contract.payrollTiming, key: "payoutQuarter", follow: "대금과 같이" },
    withholding: { label: "원천세", timing: contract.withholdingTiming, key: "withholdingQuarter", follow: "인건비와 같이" },
  })[part];
export function TimingControl({ contract, part }: { contract: ProjectContract; part: TimingPart }) {
  const { data, run } = useNut();
  const [open, setOpen] = useState(false);
  const { label, timing, key, follow } = partOf(contract, part);
  if (!timing) return null;
  // 따로 정하지 않았을 때: 이은 지급 거래가 있으면 그 분기, 없으면 대금과 같이.
  const { values, current, auto } = timingChoices(timing, contract.periodId);
  const chosen = timing.source === "set" ? (timing.quarter ?? null) : null;
  const paid = timing.source === "paid" && timing.quarter;
  const text = paid ? `${timing.settled ? "지급함" : "일부 지급"} · ${quarterLabel(paid)}` : chosen ? quarterLabel(chosen) : follow;
  const chip = <span className={`nut-receipt-chip nut-receipt-chip--${timing.settled ? "done" : chosen ? "now" : "next"}`}>{text}</span>;
  if (timing.settled)
    return (
      <span className="nut-receipt-lock" title="다 낸 돈이라 지급한 거래의 분기로 정해져요.">
        {chip}
        <Lock size={12} aria-label="잠김" />
      </span>
    );
  const save = (quarter: string | null) =>
    contractApi.setTiming(data.period.id, contract.id, { [key]: quarter });
  const name = nameOf(contract);
  return (
    <InlineCell
      editable={data.viewer.canEdit}
      open={open}
      onOpenChange={setOpen}
      label={`${name} ${label} 분기 바꾸기`}
      content={
        <InlineMenu
          current={current}
          items={values.map((value) => ({ value, label: value === AUTO ? follow : quarterLabel(value) }))}
          onPick={(value) => {
            setOpen(false);
            if (value === current) return;
            const quarter = value === auto ? null : value;
            // 다른 반기로 옮기면 예산 탭에서는 줄이 사라지므로 바로 되돌릴 수 있게 한다.
            void run(
              () => save(quarter),
              undoToast(`${name} · ${label} ${value === AUTO ? follow : quarterLabel(value)}`, () =>
                void run(() => save(chosen), `${name}${objectParticle(name)} 원래대로 되돌렸어요.`),
              ),
            );
          }}
        />
      }
    >
      {chip}
      {data.viewer.canEdit && <ChevronDown size={12} aria-hidden className="nut-receipt-caret" />}
    </InlineCell>
  );
}

function TimingField({ contract, part }: { contract: ProjectContract; part: TimingPart }) {
  const { label } = partOf(contract, part);
  return (
    <div className="nut-receipt" role="group" aria-label={label}>
      <span className="nut-receipt__label">{label}</span>
      <div className="nut-receipt__now">
        <TimingControl contract={contract} part={part} />
      </div>
    </div>
  );
}

function ReceiptChip({ contract, periodId }: { contract?: ProjectContract; periodId: string }) {
  const state = receiptState(contract, periodId);
  const chip: Record<ReceiptState, string> = {
    none: "금액 없음",
    draft: "금액 입력 전",
    internal: "내부 프로젝트 · 받는 돈 없음",
    done: contract?.receivedOnInput && contract.receivedWithoutRecord ? `입금 완료 · ${shortDate(contract.receivedOnInput)}` : "입금 완료",
    now: contract?.receiptQuarter ? `입금 예정 · ${quarterLabel(contract.receiptQuarter)}` : "이번 반기 입금 예정",
    next: contract?.receiptQuarter
      ? `입금 예정 · ${quarterLabel(contract.receiptQuarter)}`
      : `다음 반기 · ${contract ? shortPeriod(contract.receiptPeriodId) : ""}`,
    late: "입금 안 됨",
    cancelled: "취소",
  };
  return (
    <span
      className={`nut-receipt-chip nut-receipt-chip--${state}`}
      title={contract?.receivedWithoutRecord ? "입금일만 적혀 있고 이은 입금 거래가 없어요. 거래를 이으면 받은 돈이 회계 내역 기준이 돼요." : undefined}
    >
      {chip[state]}
    </span>
  );
}

function ProjectGroup({
  title,
  caption,
  total,
  rows,
  item,
}: {
  title: string;
  caption?: string;
  total?: number;
  rows: Row[];
  item?: (row: Row) => ReactNode;
}) {
  // 분기마다 접을 수 있다(처음엔 펼침).
  return (
    <details className="nut-panel nut-proj-group" aria-label={title} open>
      <summary className="nut-proj-group__head">
        <h2>
          <ChevronDown className="nut-proj-group__chevron" size={16} aria-hidden />
          {title}
          {caption && <small>{caption}</small>}
        </h2>
        {total !== undefined && <strong><LiveNumber>{money(total)}</LiveNumber></strong>}
      </summary>
      <ProjectTable title={title} rows={rows} item={item} />
    </details>
  );
}

// 정규(방학 포함) 프로젝트 먼저, 사이드는 뒤로. 같은 종류 안에서는 원래 순서를 지킨다.
const isSide = (row: Row) =>
  (row.contract?.type ?? row.project?.draft?.type) === "side" || / Side$/i.test(row.quarter);
const sortRegularFirst = (rows: Row[]) => [...rows].sort((a, b) => Number(isSide(a)) - Number(isSide(b)));

function ProjectTable({ title, rows, item }: { title: string; rows: Row[]; item?: (row: Row) => ReactNode }) {
  return (
        <div className="nut-proj-table" role="table" aria-label={title}>
          <div className="nut-proj-row nut-proj-row--head" role="row">
            <span role="columnheader">프로젝트</span>
            <span role="columnheader">입금액</span>
            <span role="columnheader">입금</span>
            <span role="columnheader">팀 지원비 · 기술 지원비</span>
          </div>
          {sortRegularFirst(rows).map((row) => (item ? item(row) : <ProjectRow key={row.key} row={row} />))}
        </div>
  );
}

const typeChip: Record<ContractType, string> = { regular: "정규", vacation: "방학", side: "사이드" };

// status: 입금 칸에 넣을 조작(ReceiptControl). 없으면 상태 칩만. readOnly면 눌러도 열리지 않는다(프로젝트 페이지의 예산 현황).
// noName: 프로젝트 페이지(예산 현황)처럼 제목에 이미 이름·분기·설명이 있는 곳에서는 이름 칸을 뺀다.
export function ProjectRow({ row, status, readOnly, noName }: { row: Row; status?: ReactNode; readOnly?: boolean; noName?: boolean }) {
  const { data } = useNut();
  const { contract, team, project } = row;
  const canEdit = data.viewer.canEdit;
  const periodId = data.period.id;
  const state = receiptState(contract, periodId);
  const personal = contract ? contract.personal : Boolean(project?.draft?.personal);
  const type = contract?.type ?? project?.draft?.type;
  const cells = (
    <>
      {!noName && <span className="nut-proj-row__name" role="cell">
        <strong>{row.name}</strong>
        <span className="nut-proj-row__chips">
          <span className="nut-card-chip">{row.quarter.replace(/ Side$/i, "")}</span>
          {type && <span className="nut-card-chip">{typeChip[type]}</span>}
          {personal && !contract?.internal && <span className="nut-card-chip nut-card-chip--personal">개인 계약</span>}
          {contract && contract.periodId !== periodId && <span className="nut-card-chip">지난 반기</span>}
        </span>
      </span>}
      <span className="nut-proj-row__amount" role="cell">
        {contract && contract.supply > 0 ? (
          <>
            <b><LiveNumber>{money(contract.total)}</LiveNumber></b>
          </>
        ) : (
          <span className="nut-hint">—</span>
        )}
      </span>
      <span className="nut-proj-row__receipt" role="cell">
        {status ?? <ReceiptChip contract={contract} periodId={periodId} />}
        {contract && state === "now" && contract.received > 0 && (
          <small><LiveNumber>{money(contract.received)}</LiveNumber> 받음</small>
        )}
        {contract && contract.status !== "cancelled" && apartParts(contract).map((part) => <small key={part}>{part}</small>)}
      </span>
      <span className="nut-proj-row__team" role="cell">
        {team ? (
          <>
            {([
              ["팀", team.supportSpent, team.supportBudget, "팀 지원비"],
              ["기술", team.technicalSpent, team.technicalBudget, "기술 지원비"],
            ] as const).map(([short, used, total, label]) => (
              <span key={short} className="nut-proj-row__fund">
                {/* 얼마 더 쓸 수 있는지를 크게(운영팀 지원비와 같은 "남음/초과"). 쓴 돈은 막대로, 숫자는 툴팁으로. */}
                <span title={`쓴 돈 ${money(used)} / 예산 ${money(total)}`}>
                  <small className="nut-proj-row__fund-label">{short}</small>{" "}
                  {used > total ? (
                    <>
                      <span className="nut-negative"><LiveNumber>{money(used - total)}</LiveNumber></span>
                      <small> 초과</small>
                    </>
                  ) : (
                    <>
                      <LiveNumber>{money(total - used)}</LiveNumber>
                      <small> 남음</small>
                    </>
                  )}
                </span>
                <Meter used={used} total={total} label={`${row.name} ${label}`} />
              </span>
            ))}
          </>
        ) : (
          <span className="nut-hint">—</span>
        )}
      </span>
    </>
  );
  const className = ["nut-proj-row", noName && "nut-proj-row--noname", contract?.status === "cancelled" && "nut-contracts__cancelled"]
    .filter(Boolean)
    .join(" ");
  // 줄 어디를 눌러도 편집기가 열린다(모바일에서 옆으로 밀어 버튼을 찾지 않게).
  // <button>이 아니라 div다: 버튼 안에서는 Safari·Firefox가 끌기를 시작하지 않고, 입금 칸(버튼)을 안에 둘 수 없다.
  return canEdit && !readOnly ? (
    <div
      role="row"
      tabIndex={0}
      className={`${className} nut-proj-row--editable`}
      aria-label={`${row.name} 편집`}
      onClick={row.open}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          row.open();
        }
      }}
    >
      {cells}
    </div>
  ) : (
    <div role="row" className={className}>
      {cells}
    </div>
  );
}

// 프로젝트에 안 이은 금액의 편집기(가운데 창). 프로젝트 줄은 줄 아래에 EditorBody를 펼친다.
function Editor({
  project,
  contract,
  unlinkedTeams,
  open,
  onClose,
  shown,
  onReceipt,
}: {
  project?: ProjectSuggestion;
  contract?: ProjectContract;
  unlinkedTeams: AccountingSummary[];
  open: boolean;
  onClose: () => void;
  shown: (contract: ProjectContract | undefined) => ProjectContract | undefined;
  onReceipt: (contract: ProjectContract, choice: ReceiptChoice, date?: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="nut-editor max-h-[calc(100dvh-32px)] overflow-y-auto sm:max-w-[640px]" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{project ? projectName(project) : contract && nameOf(contract)}</DialogTitle>
        </DialogHeader>
        <EditorBody project={project} contract={contract} unlinkedTeams={unlinkedTeams} onClose={onClose} shown={shown} onReceipt={onReceipt} />
      </DialogContent>
    </Dialog>
  );
}

// 편집 칸 내용: 금액·입금, 팀 지원비, 사용 내역. 프로젝트 페이지의 예산 현황 탭도 쓴다.
export function EditorBody({
  project,
  contract,
  unlinkedTeams,
  onClose,
  shown,
  onReceipt,
  meta = true,
}: {
  meta?: boolean;
  project?: ProjectSuggestion;
  contract?: ProjectContract;
  unlinkedTeams: AccountingSummary[];
  onClose: () => void;
  shown: (contract: ProjectContract | undefined) => ProjectContract | undefined;
  onReceipt: (contract: ProjectContract, choice: ReceiptChoice, date?: string) => void;
}) {
  const { data } = useNut();
  const finance = project ? shown(data.contracts.find((row) => row.pastProjectId === project.id)) : contract;
  const team = project && data.accountingSummaries.find((row) => row.pastProjectId === project.id);
  return (
        <div className="flex flex-col gap-4">
          {project && meta && (
            <p className="nut-editor__meta">
              <ProjectMeta project={project} />
            </p>
          )}
          <section className="nut-editor__section" aria-label="금액">
            <h3>금액 · 입금</h3>
            <FinanceForm
              key={finance?.id ?? project?.id}
              contract={finance}
              draft={project?.draft}
              // 새 금액이 생기면 그 프로젝트 팀 지원비도 자동 계산으로 함께 만든다(따로 저장할 것 없이).
              ensureTeam={
                project && !team && unlinkedTeams.length === 0
                  ? () =>
                      accountingApi.saveTeam(data.period.id, {
                        scope: "project",
                        term: project.team.term,
                        name: project.team.name,
                        pastProjectId: project.id,
                        supportBudget: 0,
                        technicalBudget: 0,
                        budgetAuto: true,
                      })
                  : undefined
              }
              onDone={onClose}
              onReceipt={onReceipt}
            />
          </section>
          {project && (
            <section className="nut-editor__section" aria-label="프로젝트 지원비">
              <h3>프로젝트 지원비</h3>
              {!team && unlinkedTeams.length > 0 && (
                <LinkExistingTeam project={project} teams={unlinkedTeams} />
              )}
              <TeamForm
                key={team?.id ?? project.id}
                scope="project"
                term={team?.term || project.team.term}
                team={team}
                project={team ? undefined : project}
                onDone={onClose}
              />
            </section>
          )}
          {team && <SpentSection teamId={team.id} />}
        </div>
  );
}


// 사용 내역: 운영팀 지원비처럼 이 프로젝트 팀으로 지정한 거래를 거래 내역 줄 그대로 보여준다. 항목 이름에 '기술'이 있으면 기술 지원비.
// 제목 오른쪽에서 전체 · 팀 지원비 · 기술 지원비로 나눠 본다(전체는 날짜순으로 섞는다).
type SpentFilter = "all" | "support" | "technical";
const spentLabels: Record<SpentFilter, string> = { all: "전체", support: "팀 지원비", technical: "기술 지원비" };
function SpentSection({ teamId }: { teamId: string }) {
  const { data } = useNut();
  const [filter, setFilter] = useState<SpentFilter>("all");
  const entries = data.ledger.filter(
    (entry) => entry.teamId === teamId && (filter === "all" || entry.bucket.includes("기술") === (filter === "technical")),
  );
  return (
    <section className="nut-editor__section" aria-label="사용 내역">
      <div className="nut-editor__head">
        <h3>사용 내역</h3>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          aria-label="사용 내역 나눠 보기"
          value={filter}
          onValueChange={(next) => next && setFilter(next as SpentFilter)}
        >
          {(Object.keys(spentLabels) as SpentFilter[]).map((key) => (
            <ToggleGroupItem key={key} value={key}>
              {spentLabels[key]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <LedgerDays entries={entries} empty={`아직 ${filter === "all" ? "" : `${spentLabels[filter]}로 `}쓴 거래가 없어요.`} />
    </section>
  );
}

// 프로젝트에 이은 팀이 없을 때, 예전에 이름으로만 만든 팀이 있으면 새로 만들기 전에 그 팀을 잇게 한다
// (볼라: 이름만 있던 '볼라' 팀을 두고 빈 팀을 새로 만들어 예산·사용이 따로 놀았다).
function LinkExistingTeam({ project, teams }: { project: ProjectSuggestion; teams: AccountingSummary[] }) {
  const { data, run } = useNut();
  const free = teams.filter((team) => !team.pastProjectId);
  const guess = free.find((team) => team.name.includes(project.company) || project.title.includes(team.name));
  const [picked, setPicked] = useState<string | undefined>(guess?.id);
  if (!free.length) return null;
  const team = free.find((row) => row.id === picked);
  return (
    <div className="nut-inline-form nut-editor__link">
      <label className="nut-inline-form__wide">
        이미 있는 팀 지원비 잇기
        <span className="flex items-center gap-1">
          <PlainSelect
            className="w-full"
            placeholder="프로젝트에 안 이은 팀 고르기"
            value={picked}
            onChange={setPicked}
            options={free.map((row) => ({
              value: row.id,
              label: `${row.name} · ${money(row.supportBudget + row.technicalBudget)} · 내역 ${row.entryCount}건`,
            }))}
          />
          {picked && (
            <Button type="text" size="small" aria-label="지우기" title="지우기" icon={<X size={14} aria-hidden />} onClick={() => setPicked(undefined)} />
          )}
        </span>
      </label>
      <div className="nut-form-actions">
        <span className="nut-spacer" />
        <Button
          type="primary"
          disabled={!team}
          onClick={() =>
            team &&
            run(
              () =>
                accountingApi.saveTeam(data.period.id, {
                  id: team.id,
                  scope: team.scope,
                  term: team.term,
                  name: team.name,
                  supportBudget: team.supportBudget,
                  technicalBudget: team.technicalBudget,
                  note: team.note ?? null,
                  pastProjectId: project.id,
                }),
              `${team.name}을 ${projectName(project)}에 이었어요.`,
            )
          }
        >
          이 팀 잇기
        </Button>
      </div>
    </div>
  );
}

// 예전에 프로젝트 없이 이름으로만 만든 금액(또는 이 반기 분기 밖 프로젝트에 이은 금액).
// 지우지 않는다 — 계산에는 그대로 들어가고, 프로젝트를 고르면 위 프로젝트 줄로 옮겨진다.
function UnlinkedContracts({
  contracts,
  projects,
  onOpen,
}: {
  contracts: ProjectContract[];
  projects: ProjectSuggestion[];
  onOpen: (contractId: string) => void;
}) {
  const { data, run } = useNut();
  const free = projects.filter((project) => !project.contractId && project.status !== "cancelled");
  return (
    <section className="nut-panel" aria-labelledby="unlinked-contracts">
      <header className="nut-panel__head">
        <div>
          <h2 id="unlinked-contracts">프로젝트 연결 필요</h2>
        </div>
      </header>
      <div className="nut-accounts__table-wrap">
        <table className="nut-accounts__table nut-contracts__table">
          <thead>
            <tr>
              <th>이름</th>
              <th>프로젝트</th>
              <th>공급가액</th>
              <th>받은 돈</th>
              <th>남은 돈</th>
              <th>원천세 (예상)</th>
            </tr>
          </thead>
          <tbody>
            {contracts.map((row) => (
              <tr key={row.id} className={row.status === "cancelled" ? "nut-contracts__cancelled" : undefined}>
                <th>
                  {data.viewer.canEdit ? (
                    <button type="button" className="nut-contracts__open" onClick={() => onOpen(row.id)}>
                      {row.name}
                    </button>
                  ) : (
                    row.name
                  )}
                  <small>
                    {row.personal ? PERSONAL_CHIP : `${contractTypeLabel[row.type]} ${row.share}%`} ·{" "}
                    {statusLabel[row.status]}
                  </small>
                </th>
                <td>
                  {data.viewer.canEdit ? (
                    <LabelSelect
                      size="small"
                      className="min-w-56"
                      placeholder="프로젝트 고르기"
                      aria-label={`${row.name} 프로젝트 연결`}
                      value={null}
                      options={free.map((project) => ({
                        value: project.id,
                        label: `${project.label} ${projectName(project)}`,
                      }))}
                      onChange={(pastProjectId) =>
                        run(
                          () => contractApi.save(data.period.id, { ...inputOf(row, data.ledger), pastProjectId }),
                          `'${row.name}'을 프로젝트에 이었어요.`,
                        )
                      }
                    />
                  ) : (
                    !row.pastProjectId && <span className="nut-hint">연결 안 됨</span>
                  )}
                </td>
                <td>{money(row.supply)}</td>
                <td><LiveNumber>{money(row.received)}</LiveNumber></td>
                <td><LiveNumber>{money(row.toReceive)}</LiveNumber></td>
                <td><LiveNumber>{money(row.withholding)}</LiveNumber></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// 학회 몫(%)과 원천징수율. 반기와 상관없이 하나다. NUT 설정 탭에 둔다.
export function ContractRules() {
  const { data, run } = useNut();
  const rules = data.contractRules;
  const save = (key: string, current: number) => (value: number | null) => {
    if (value !== current)
      void run(() => contractApi.setRule(data.period.id, key, value), "규칙을 바꿨어요.");
  };
  const field = (key: string, label: string, value: number, step = 1) => (
    <label key={key}>
      {label}
      {data.viewer.canEdit ? (
        <NumberInput
          key={`${key}:${value}`}
          min={0}
          max={100}
          step={step}
          suffix="%"
          value={value}
          onCommit={save(key, value)}
        />
      ) : (
        <span>{value}%</span>
      )}
    </label>
  );
  return (
    <section className="nut-panel" aria-labelledby="contract-rules">
      <header className="nut-panel__head">
        <div>
          <h2 id="contract-rules">배분 규칙</h2>
        </div>
      </header>
      <div className="nut-contracts__rules">
        {(Object.keys(contractTypeLabel) as ContractType[]).map((type) =>
          field(`rule:share:${type}`, `${contractTypeLabel[type]} 학회 몫`, rules.share[type]),
        )}
        {field("rule:withholding-rate", "원천징수율", rules.withholdingRate, 0.1)}
      </div>
    </section>
  );
}

// 프로젝트 금액 폼. 금액이 아직 없으면 프로젝트 초안(draft)에서 이름·유형·상태·인원·개인 계약 여부를 채운다.
// 저장 버튼 없이 칸을 벗어나거나 스위치를 바꾸면 바로 저장한다(새 금액은 금액이 들어가는 순간 생긴다).
// 거래는 거래 내역에서 프로젝트를 골라 잇는다(여기서는 잇지 않고, 저장할 때 연결을 건드리지 않는다).
// 계약일·용역비 지급 달·청구 일정은 뺐다: 부가세 날짜는 입금일(없으면 입금 반기 말), 용역비는 입금 반기 말 달로 정해진다.
function FinanceForm({
  contract,
  draft,
  onDone,
  onReceipt,
  ensureTeam,
}: {
  ensureTeam?: () => Promise<FinanceOverview>;
  contract?: ProjectContract;
  draft?: ProjectSuggestion["draft"];
  onDone: () => void;
  onReceipt: (contract: ProjectContract, choice: ReceiptChoice, date?: string) => void;
}) {
  const { data, run } = useNut();
  const [value, setValue] = useState<ContractInput>(() =>
    contract
      ? inputOf(contract, data.ledger)
      : {
          name: draft?.name ?? "",
          type: draft?.type ?? "regular",
          status: draft?.status ?? "planned",
          supplyAmount: 0,
          personal: draft?.personal ?? false,
          contractDate: null,
          schedule: [],
          payoutMonth: null,
          memberCount: draft?.memberCount ?? null,
          note: null,
          pastProjectId: draft?.pastProjectId ?? null,
          ledgerIds: [],
        },
  );
  const [perPerson, setPerPerson] = useState(() =>
    contract?.personal && contract.memberCount
      ? Math.round(contract.supply / contract.memberCount)
      : PERSONAL_PER_PERSON,
  );
  const set = (patch: Partial<ContractInput>) => setValue({ ...value, ...patch });
  const out = financeSave(value, perPerson);
  const save = (patch: Partial<ContractInput> = {}, per = perPerson) => {
    const next = { ...value, ...patch };
    setValue(next);
    const body = financeSave(next, per);
    if (!body.name || (!contract && !body.internal && !body.supplyAmount) || (!contract && !body.pastProjectId)) return;
    const { ledgerIds: _linked, ...rest } = body;
    void run(async () => {
      const saved = await contractApi.save(data.period.id, rest);
      return !contract && ensureTeam ? ensureTeam() : saved;
    }, null);
  };
  const personal = Boolean(value.personal);
  const internal = Boolean(value.internal);
  // 새 금액은 금액을 꼭 적는다(개인 계약은 인당 금액과 인원).
  const needsSupply = !contract && !internal && !out.supplyAmount;
  const periodId = data.period.id;
  const periodName = (id: string) => data.periods.find((item) => item.id === id)?.label ?? shortPeriod(id);
  // 부가세가 잡히는 과세기간: 서버가 계산한 공급시기(입금일 → 입금 반기 말). 새 금액은 규칙 반기 말.
  const landing = contract?.receiptPeriodId ?? rulePeriod(value.type, periodId);
  const paidOn = contract?.receiptSource === "received" ? contract.installments[0]?.date : contract?.receivedOnInput;
  const can = contract ? movable(contract, periodId) : "no";
  const members = (
    <label>
      참여 인원
      <NumberInput
        min={1}
        integer
        suffix="명"
        value={value.memberCount}
        onChange={(memberCount) => set({ memberCount: memberCount || null })}
        onCommit={(memberCount) => save({ memberCount: memberCount || null })}
      />
    </label>
  );

  return (
    <div className="nut-inline-form">
      {contract && !contract.pastProjectId && (
        <label>
          이름
          <Input value={value.name} onChange={(event) => set({ name: event.target.value })} onBlur={() => save()} />
        </label>
      )}
      {/* 스위치는 이름 바로 옆에(줄 끝으로 밀지 않는다), 둘을 한 줄에. */}
      <div className="nut-inline-form__wide nut-inline-form__toggles">
        <label className="nut-inline-form__switch">
          <span>받는 돈 없는 내부 프로젝트</span>
          <Switch checked={internal} onCheckedChange={(next) => save({ internal: next })} />
        </label>
        {!internal && (
          <label className="nut-inline-form__switch">
            <span>법인화 전 개인 계약</span>
            <Switch checked={personal} onCheckedChange={(next) => save({ personal: next })} />
          </label>
        )}
      </div>
      {internal ? null : personal ? (
        <>
          <label>
            인당 금액
            <NumberInput {...amountProps} value={perPerson} onChange={(next) => setPerPerson(next ?? 0)} onCommit={(next) => save({}, next ?? 0)} />
          </label>
          {members}
          {needsSupply && <small className="nut-negative">인당 금액과 참여 인원을 입력하세요.</small>}
        </>
      ) : (
        <>
          <label>
            공급가액
            <NumberInput
              {...amountProps}
              value={value.supplyAmount}
              onChange={(supplyAmount) => set({ supplyAmount: supplyAmount ?? 0 })}
              onCommit={(supplyAmount) => save({ supplyAmount: supplyAmount ?? 0 })}
            />
            {needsSupply && <small className="nut-negative">공급가액을 입력하세요.</small>}
          </label>
          {members}
        </>
      )}

      {!internal && (
        <div className="nut-receipt-row">
        <div className="nut-receipt" role="group" aria-label="입금">
          <span className="nut-receipt__label">입금</span>
          <div className="nut-receipt__now">
            {contract ? (
              <ReceiptControl contract={contract} periodId={periodId} onPick={(choice) => onReceipt(contract, choice)} />
            ) : (
              <span className="nut-receipt-chip nut-receipt-chip--next">{periodName(landing)} 입금 예정</span>
            )}
            {contract && receiptState(contract, periodId) === "done" && paidOn && (
              can === "yes" ? (
                <label className="nut-receipt__date">
                  입금일
                  <Input
                    type="date"
                    className="h-8 w-[9.5rem]"
                    value={paidOn}
                    min={periodStartOf(periodId)}
                    max={periodEndOf(periodId)}
                    onChange={(event) => {
                      const date = event.target.value;
                      if (date && date !== paidOn) onReceipt(contract, "done", date);
                    }}
                  />
                </label>
              ) : (
                <small>입금일 {dateLabel(paidOn)}</small>
              )
            )}
          </div>
        </div>
        {contract && contract.status !== "cancelled" && !personal && (
          <>
            {contract.vat > 0 && <TimingField contract={contract} part="vat" />}
            {contract.payout > 0 && <TimingField contract={contract} part="payroll" />}
            {contract.withholding > 0 && <TimingField contract={contract} part="withholding" />}
          </>
        )}
        </div>
      )}

      <label className="nut-inline-form__wide">
        메모
        <Input value={value.note ?? ""} onChange={(event) => set({ note: event.target.value || null })} onBlur={() => save()} />
      </label>

      <div className="nut-form-actions">
        {contract && (
          <ConfirmDialog danger cancelText="그대로 두기"
            title="이 프로젝트 금액을 삭제할까요?"
            description="프로젝트는 그대로 남아요. 이은 거래도 남고 연결만 풀려요."
            okText="삭제"
            onConfirm={async () => {
              if (await run(() => contractApi.remove(contract.id), "금액을 삭제했어요.")) onDone();
            }}
          >
            <Button type="text" danger icon={<Trash2 size={14} aria-hidden />}>
              금액 삭제
            </Button>
          </ConfirmDialog>
        )}
      </div>
    </div>
  );
}
