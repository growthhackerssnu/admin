import { ConfirmDialog } from "@/components/ui/confirmation-dialog";
import { LiveNumber } from "@/components/ui/live-number";
import { ChevronDown, GripVertical, Lock, Trash2, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { cn } from "cn";
import { AppButton as Button } from "@/components/ui/app-button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { InlineCell, InlineMenu } from "@/components/ui/inline-edit";
import { useIsMobile } from "@/hooks/use-mobile";
import { accountingApi, contractApi, type ContractInput } from "../api";
import { LabelSelect, Meter, NumberInput, PlainSelect, ProjectMeta, dateLabel, defaultDate, money, projectName, projectSubtitle, shortDate, useNut, usePeriodProjects } from "../shared";
import type {
  AccountingSummary,
  ContractStatus,
  ContractType,
  LedgerEntry,
  ProjectContract,
  ProjectSuggestion,
} from "../types";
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
const vatTerm = (date: string) => `${date.slice(0, 4)}년 ${Number(date.slice(5, 7)) <= 6 ? 1 : 2}기`;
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
  company: string;
  subtitle?: string;
  quarter: string;
  project?: ProjectSuggestion;
  contract?: ProjectContract;
  team?: AccountingSummary;
  open: () => void;
};

// 입금 상태를 바꿀 수 있는지. 이은 입금 거래가 있으면 그 거래가 이겨서 잠근다(locked — '입금 완료'로 고정).
// 이 반기 계약과, 지난 반기에서 이 반기로 넘어온 계약(입금 완료·이번 반기 예정만)을 바꿀 수 있다.
export function movable(contract: ProjectContract | undefined, periodId: string): "yes" | "locked" | "no" {
  if (!contract || contract.status === "cancelled" || contract.internal || contract.supply === 0) return "no";
  if (contract.periodId !== periodId && nextPeriodId(contract.periodId) !== periodId) return "no";
  return contract.receiptSource === "received" ? "locked" : "yes";
}

// 입금 칸에서 고르는 값. 입금 완료 = 이 반기 + 입금일, 이번 반기 입금 예정 = 이 반기(입금일 없음), 다음 반기로 = 규칙(다음 반기).
export type ReceiptChoice = "done" | "now" | "next";
export const receiptChoiceLabel: Record<ReceiptChoice, string> = {
  done: "입금 완료",
  now: "이번 반기 입금 예정",
  next: "다음 반기로",
};
export function receiptChoices(contract: ProjectContract, periodId: string): ReceiptChoice[] {
  // 다음 반기로는 이 반기 계약만(계약 반기의 다음 반기까지만 옮길 수 있다).
  return contract.periodId === periodId ? ["done", "now", "next"] : ["done", "now"];
}
export function currentChoice(contract: ProjectContract, periodId: string): ReceiptChoice | undefined {
  const state = receiptState(contract, periodId);
  return state === "done" ? "done" : state === "now" ? "now" : state === "next" ? "next" : undefined;
}
// 고른 값 → 서버에 보낼 입금 반기·입금일. 입금일 기본값은 오늘(반기 밖이면 반기 끝 날).
export function receiptRequest(choice: ReceiptChoice, periodId: string, period: { start: string; end: string }, date?: string) {
  if (choice === "next") return { target: nextPeriodId(periodId), receivedOn: null };
  return { target: periodId, receivedOn: choice === "done" ? (date ?? defaultDate(period)) : null };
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
const companyOf = (contract: ProjectContract) => contract.name.split(" · ")[0]!;

// 줄을 끄는 중: 마우스로 끌어 다른 묶음(입금 반기)에 놓는다. HTML5 드래그 대신 포인터 이벤트라 브라우저마다 같다.
type Drag = { id: string; company: string; x: number; y: number; over: string | null };

// 프로젝트: 프로젝트(기업)마다 금액·입금 상태·팀 지원비를 한 줄에 보고, 입금 반기로 묶는다.
// 프로젝트 수입은 여기 금액이 원천이다 — 수입 계획의 프로젝트 줄('26-2 정규 프로젝트')과 예산의 부가세 줄은 이 금액에서 계산된다.
// 입금 상태는 줄의 입금 칸에서 바로 바꾸거나(회원 관리의 상태 칸처럼), 줄을 끌어 다른 묶음에 놓는다.
// 줄을 누르면 편집기(모바일은 아래 시트)가 열린다. 계산은 서버(src/nut/lib/contracts.ts).
export default function ContractsView({ initialOpen }: { initialOpen?: string } = {}) {
  const { data, run } = useNut();
  const [editing, setEditing] = useState<Editing>(initialOpen ? { projectId: initialOpen } : null);
  // 입금 상태를 바꾸면 서버 응답 전까지 바꾼 값을 먼저 보여준다(실패하면 되돌린다).
  const [moved, setMoved] = useState<Record<string, { target: string; receivedOn: string | null }>>({});
  const [drag, setDrag] = useState<Drag | null>(null);
  // 끈 다음 따라오는 click은 편집기를 열지 않는다.
  const justDragged = useRef(false);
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
  const opsTeams = data.accountingSummaries.filter((team) => team.scope === "team");
  const nextId = nextPeriodId(periodId);

  // 바꾸는 중인 계약은 바꾼 상태로 보여준다.
  const shown = (contract: ProjectContract | undefined): ProjectContract | undefined => {
    const change = contract && moved[contract.id];
    if (!contract || !change) return contract;
    const paid = Boolean(change.receivedOn);
    return {
      ...contract,
      receiptPeriodId: change.target,
      receiptSource: change.target === rulePeriod(contract.type, contract.periodId) ? "rule" : "override",
      receivedOnInput: change.receivedOn ?? undefined,
      receivedWithoutRecord: paid,
      toReceive: paid ? 0 : Math.max(0, contract.total - contract.received),
      landingHere: change.target === periodId ? contract.total : 0,
    };
  };
  const unmove = (id: string) =>
    setMoved((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)));
  // 입금 상태 바꾸기. 성공하면 '되돌리기'가 있는 안내를 띄우고, 실패하면 안내와 함께 원래대로 돌린다.
  const setReceipt = async (contract: ProjectContract, choice: ReceiptChoice, date?: string, undo?: { target: string; receivedOn: string | null }) => {
    const request = undo ?? receiptRequest(choice, periodId, data.period, date);
    const before = { target: contract.receiptPeriodId, receivedOn: contract.receivedOnInput ?? null };
    const company = companyOf(contract);
    setMoved((current) => ({ ...current, [contract.id]: request }));
    await run(
      () => contractApi.moveReceipt(periodId, contract.id, request.target, request.receivedOn),
      undo ? (
        `${company}${objectParticle(company)} 원래대로 되돌렸습니다.`
      ) : (
        <span className="nut-move-toast">
          {company} · {choice === "done" && date ? `입금일 ${dateLabel(date)}` : receiptChoiceLabel[choice]}
          {choice === "done" && !date && request.receivedOn ? ` (${dateLabel(request.receivedOn)})` : ""} ·{" "}
          <button
            type="button"
            className="nut-move-toast__undo"
            onClick={() => void setReceipt(contract, choice, undefined, before)}
          >
            되돌리기
          </button>
        </span>
      ),
    );
    unmove(contract.id);
  };
  const dropTo = (target: string | null, id: string) => {
    const contract = shown(data.contracts.find((row) => row.id === id));
    if (!target || !contract || movable(contract, periodId) !== "yes" || contract.periodId !== periodId) return;
    const choice: ReceiptChoice = target === periodId ? "now" : "next";
    // 같은 묶음에 다시 놓으면 그대로(입금 완료 줄을 이번 반기 묶음에 놓아도 그대로).
    if (contract.receiptPeriodId === target) return;
    void setReceipt(contract, choice);
  };

  // 끌기: 마우스 왼쪽 버튼으로 줄을 6px 넘게 움직이면 시작한다. 입금 칸·버튼에서 누른 건 끌기가 아니다.
  const startDrag = (event: ReactPointerEvent, contract: ProjectContract) => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    if ((event.target as HTMLElement).closest(".inline-edit-cell, button:not([role=row]), a, input")) return;
    // 글자 선택·브라우저 기본 끌기(선택된 글자를 끌면 시작된다)를 막는다. 막지 않으면 pointercancel로 끌기가 끊긴다.
    event.preventDefault();
    window.getSelection()?.removeAllRanges();
    const startX = event.clientX;
    const startY = event.clientY;
    let current: Drag | null = null;
    const move = (next: PointerEvent) => {
      if (!current && Math.hypot(next.clientX - startX, next.clientY - startY) < 6) return;
      next.preventDefault();
      const zone = document.elementFromPoint(next.clientX, next.clientY)?.closest<HTMLElement>("[data-drop-period]");
      current = { id: contract.id, company: companyOf(contract), x: next.clientX, y: next.clientY, over: zone?.dataset.dropPeriod ?? null };
      document.body.classList.add("nut-dragging");
      setDrag(current);
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      document.body.classList.remove("nut-dragging");
      if (!current) return;
      justDragged.current = true;
      setTimeout(() => (justDragged.current = false), 0);
      setDrag(null);
      dropTo(current.over, current.id);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  const receiptControl = (contract: ProjectContract) => (
    <ReceiptControl contract={contract} periodId={periodId} onPick={(choice) => void setReceipt(contract, choice)} />
  );

  // 줄 하나. 옮길 수 있으면 줄 어디를 잡아도 끌 수 있다(손잡이는 마우스를 올리면 보인다).
  const item = (row: Row) => {
    const contract = row.contract;
    const can = data.viewer.canEdit && contract ? movable(contract, periodId) : "no";
    const draggable = can === "yes" && contract!.periodId === periodId;
    return (
      <div
        key={row.key}
        className={["nut-proj-item", draggable && "nut-proj-item--movable", drag?.id === contract?.id && "nut-proj-item--dragging"]
          .filter(Boolean)
          .join(" ")}
        data-contract={contract?.id}
        onPointerDown={draggable ? (event) => startDrag(event, contract!) : undefined}
      >
        {draggable && <GripVertical className="nut-proj-item__grip" aria-hidden size={14} />}
        <ProjectRow
          row={{ ...row, open: () => !justDragged.current && row.open() }}
          status={contract && data.viewer.canEdit ? receiptControl(contract) : undefined}
        />
      </div>
    );
  };

  const rows: Row[] = [
    ...(projects.list ?? []).map((project) => ({
      key: project.id,
      company: projectName(project),
      subtitle: projectSubtitle(project),
      quarter: project.label,
      project,
      contract: shown(data.contracts.find((row) => row.pastProjectId === project.id)),
      team: data.accountingSummaries.find((row) => row.pastProjectId === project.id),
      open: () => setEditing({ projectId: project.id }),
    })),
    ...incoming.map((contract) => ({
      key: contract.id,
      company: companyOf(contract),
      quarter: quarterOf(contract),
      contract: shown(contract),
      open: () => setEditing({ contractId: contract.id }),
    })),
  ];
  const state = (row: Row) => receiptState(row.contract, periodId);
  // 이번 반기 입금: 이 반기에 들어오는(들어온) 돈이 있는 것.
  const here = rows.filter((row) => ["done", "now", "late"].includes(state(row)) && row.contract!.landingHere > 0);
  const later = rows.filter((row) => state(row) === "next");
  const rest = rows.filter((row) => !here.includes(row) && !later.includes(row));
  const restLabels: Array<[ReceiptState[], string]> = [
    [["none", "draft"], "금액 입력 전"],
    [["internal"], "내부 프로젝트"],
    [["cancelled"], "취소"],
    [["done", "now", "next", "late"], "그 밖"],
  ];
  const restTitle = restLabels
    .filter(([states]) => rest.some((row) => states.includes(state(row))))
    .map(([, label]) => label)
    .join(" · ");
  const canDrag = data.viewer.canEdit && rows.some((row) => row.contract?.periodId === periodId && movable(row.contract, periodId) === "yes");
  const sum = (list: Row[], pick: (contract: ProjectContract) => number) =>
    list.reduce((total, row) => total + (row.contract ? pick(row.contract) : 0), 0);
  const nextLabel = data.periods.find((item) => item.id === nextId)?.label ?? shortPeriod(nextId);
  const openProject =
    editing && "projectId" in editing
      ? projects.list?.find((project) => project.id === editing.projectId)
      : undefined;
  const openContract =
    editing && "contractId" in editing
      ? [...data.contracts, ...incoming].find((row) => row.id === editing.contractId)
      : undefined;
  const dropZone = (target: string) => (canDrag ? { target, active: Boolean(drag), over: drag?.over === target } : undefined);

  return (
    <div className="nut-contracts">
      {projects.error ? (
        <p className="nut-negative">{projects.error}</p>
      ) : !projects.list ? (
        <p className="nut-hint">불러오는 중…</p>
      ) : rows.length === 0 ? (
        <p className="nut-empty">이 반기 분기에 등록된 프로젝트가 없습니다. 프로젝트 탭에서 만드세요.</p>
      ) : (
        <>
          {canDrag && (
            <p className="nut-hint nut-proj-dnd-hint">
              <GripVertical size={14} aria-hidden />
              줄을 끌어 다른 묶음에 놓으면 입금 반기가 바뀝니다. 입금 칸을 눌러 바꿔도 됩니다.
            </p>
          )}
          <ProjectGroup
            title="이번 반기 입금"
            caption={data.period.label}
            total={sum(here, (c) => c.landingHere)}
            rows={here}
            empty="이번 반기에 들어올 프로젝트 돈이 없습니다."
            drop={dropZone(periodId)}
            item={data.viewer.canEdit ? item : undefined}
            kinds
            amountOf={(row) => row.contract?.landingHere ?? 0}
          />
          {(later.length > 0 || canDrag) && (
            <ProjectGroup
              title="다음 반기로 넘어감"
              caption={`${nextLabel} 예산의 수입`}
              total={sum(later, (c) => c.toReceive)}
              rows={later}
              empty="다음 반기로 넘길 프로젝트가 없습니다. 줄을 여기로 끌어 오면 다음 반기 입금이 됩니다."
              drop={dropZone(nextId)}
              item={data.viewer.canEdit ? item : undefined}
              kinds
              amountOf={(row) => row.contract?.toReceive ?? 0}
            />
          )}
          {rest.length > 0 && <ProjectGroup title={restTitle} rows={rest} item={data.viewer.canEdit ? item : undefined} />}
        </>
      )}
      {drag && (
        <div className="nut-drag-ghost" style={{ transform: `translate(${drag.x + 14}px, ${drag.y + 10}px)` }} aria-hidden>
          <GripVertical size={14} />
          {drag.company}
          <small>
            {drag.over === periodId ? "→ 이번 반기 입금" : drag.over === nextId ? "→ 다음 반기로" : "묶음 위에 놓으세요"}
          </small>
        </div>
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
          intro="프로젝트 없이 만들었거나 이 반기 분기 밖 프로젝트에 이은 팀 지원비입니다. 프로젝트를 고르면 위 프로젝트 줄로 옮겨집니다."
          teams={unlinkedTeams}
          projects={projects.list ?? []}
        />
      )}

      <TeamColumn
        title="운영팀 지원비"
        intro="프로젝트와 상관없는 팀입니다. 쓴 내역은 거래 내역에서 기록할 때 팀을 고르면 여기에 모입니다. 팀을 안 고른 지원비 거래는 거래 내역에 ‘팀 미지정’으로 표시됩니다."
        teams={opsTeams}
        projects={[]}
        addable
      />

      <Rules />

      <Editor
        project={openProject}
        contract={shown(openContract)}
        unlinkedTeams={unlinkedTeams}
        open={Boolean(openProject || openContract)}
        onClose={() => setEditing(null)}
        shown={shown}
        onReceipt={(contract, choice, date) => void setReceipt(contract, choice, date)}
      />
    </div>
  );
}

// 입금 칸: 지금 상태 칩. 바꿀 수 있으면 누르면 메뉴(입금 완료 / 이번 반기 입금 예정 / 다음 반기로)가 뜬다.
export function ReceiptControl({
  contract,
  periodId,
  onPick,
}: {
  contract: ProjectContract;
  periodId: string;
  onPick: (choice: ReceiptChoice) => void;
}) {
  const [open, setOpen] = useState(false);
  const can = movable(contract, periodId);
  const chip = <ReceiptChip contract={contract} periodId={periodId} />;
  if (can === "locked")
    return (
      <span className="nut-receipt-lock" title="이은 입금 거래가 있어 거래 날짜로 정해집니다. 바꾸려면 거래 연결을 푸세요.">
        {chip}
        <Lock size={12} aria-label="잠김" />
      </span>
    );
  if (can === "no") return chip;
  const current = currentChoice(contract, periodId);
  return (
    <InlineCell
      editable
      open={open}
      onOpenChange={setOpen}
      label={`${companyOf(contract)} 입금 상태 바꾸기`}
      content={
        <InlineMenu
          current={current}
          items={receiptChoices(contract, periodId).map((value) => ({
            value,
            label: <span className={`nut-receipt-chip nut-receipt-chip--${value}`}>{receiptChoiceLabel[value]}</span>,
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

function ReceiptChip({ contract, periodId }: { contract?: ProjectContract; periodId: string }) {
  const state = receiptState(contract, periodId);
  const chip: Record<ReceiptState, string> = {
    none: "금액 없음",
    draft: "금액 입력 전",
    internal: "내부 프로젝트 · 받는 돈 없음",
    done: contract?.receivedOnInput && contract.receivedWithoutRecord ? `입금 완료 · ${shortDate(contract.receivedOnInput)}` : "입금 완료",
    now: "이번 반기 입금 예정",
    next: `다음 반기 · ${contract ? shortPeriod(contract.receiptPeriodId) : ""}`,
    late: "입금 안 됨",
    cancelled: "취소",
  };
  return (
    <span
      className={`nut-receipt-chip nut-receipt-chip--${state}`}
      title={contract?.receivedWithoutRecord ? "입금일만 적혀 있고 이은 입금 거래가 없습니다. 거래를 이으면 받은 돈이 회계 내역 기준이 됩니다." : undefined}
    >
      {chip[state]}
    </span>
  );
}

type DropZone = { target: string; active: boolean; over: boolean };

function ProjectGroup({
  title,
  caption,
  total,
  rows,
  empty,
  drop,
  item,
  kinds,
  amountOf,
}: {
  // 방학 분기 / 정규 학기 분기로 나눠 접을 수 있게.
  kinds?: boolean;
  amountOf?: (row: Row) => number;
  title: string;
  caption?: string;
  total?: number;
  rows: Row[];
  empty?: string;
  // 줄을 끌어 놓을 수 있는 묶음(입금 반기).
  drop?: DropZone;
  item?: (row: Row) => ReactNode;
}) {
  const className = [
    "nut-panel nut-proj-group",
    item && "nut-proj-group--dnd",
    drop?.active && "nut-proj-group--droppable",
    drop?.over && "nut-proj-group--over",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <section className={className} aria-label={title} data-drop-period={drop?.target}>
      <header className="nut-proj-group__head">
        <h2>
          {title}
          {caption && <small>{caption}</small>}
        </h2>
        {total !== undefined && <strong><LiveNumber>{money(total)}</LiveNumber></strong>}
      </header>
      {rows.length === 0 ? (
        <p className="nut-empty">{empty}</p>
      ) : kinds ? (
        (["vacation", "regular"] as const).map((kind) => {
          const list = rows.filter((row) => quarterKind(row) === kind);
          if (!list.length) return null;
          const quarters = [...new Set(list.map((row) => row.quarter.replace(/ Side$/i, "")))].sort().join(", ");
          return (
            <details key={kind} className="nut-proj-kind" open>
              <summary>
                <span>
                  {kind === "vacation" ? "방학 분기" : "정규 학기 분기"}
                  <small>{quarters}</small>
                </span>
                {amountOf && <strong><LiveNumber>{money(list.reduce((sum, row) => sum + amountOf(row), 0))}</LiveNumber></strong>}
              </summary>
              <ProjectTable title={title} rows={list} item={item} />
            </details>
          );
        })
      ) : (
        <ProjectTable title={title} rows={rows} item={item} />
      )}
    </section>
  );
}

// 줄의 분기가 방학(1·3Q)인지 정규 학기(2·4Q)인지. 사이드도 분기로 가른다.
function quarterKind(row: Row): "vacation" | "regular" {
  const quarter = row.contract?.quarter.quarter ?? row.project?.quarter ?? Number(/-(\d)Q/.exec(row.quarter)?.[1] ?? 2);
  return quarter % 2 === 1 ? "vacation" : "regular";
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

// status: 입금 칸에 넣을 조작(ReceiptControl). 없으면 상태 칩만.
export function ProjectRow({ row, status }: { row: Row; status?: ReactNode }) {
  const { data } = useNut();
  const { contract, team, project } = row;
  const canEdit = data.viewer.canEdit;
  const periodId = data.period.id;
  const state = receiptState(contract, periodId);
  const personal = contract ? contract.personal : Boolean(project?.draft?.personal);
  const type = contract?.type ?? project?.draft?.type;
  const cells = (
    <>
      <span className="nut-proj-row__name" role="cell">
        <strong>{row.company}</strong>
        <span className="nut-proj-row__chips">
          <span className="nut-card-chip">{row.quarter.replace(/ Side$/i, "")}</span>
          {type && <span className="nut-card-chip">{typeChip[type]}</span>}
          {personal && !contract?.internal && <span className="nut-card-chip nut-card-chip--personal">개인 계약</span>}
          {contract && contract.periodId !== periodId && <span className="nut-card-chip">지난 반기</span>}
        </span>
        {row.subtitle && <small>{row.subtitle}</small>}
      </span>
      <span className="nut-proj-row__amount" role="cell">
        {contract && contract.supply > 0 ? (
          <>
            <b><LiveNumber>{money(contract.total)}</LiveNumber></b>
            <small>
              {contract.personal
                ? `계약 ${money(contract.supply)}의 학회 몫`
                : `공급가액 ${money(contract.supply)} + 부가세`}
            </small>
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
      </span>
      <span className="nut-proj-row__team" role="cell">
        {team ? (
          <>
            {([
              ["팀", team.supportSpent, team.supportBudget, "팀 지원비"],
              ["기술", team.technicalSpent, team.technicalBudget, "기술 지원비"],
            ] as const).map(([short, used, total, label]) => (
              <span key={short} className="nut-proj-row__fund">
                <span>
                  <small className="nut-proj-row__fund-label">{short}</small> <LiveNumber>{money(used)}</LiveNumber>
                  <small> / {money(total)}</small>
                </span>
                <Meter used={used} total={total} label={`${row.company} ${label}`} />
              </span>
            ))}
          </>
        ) : (
          <span className="nut-hint">—</span>
        )}
      </span>
    </>
  );
  const className = ["nut-proj-row", contract?.status === "cancelled" && "nut-contracts__cancelled"]
    .filter(Boolean)
    .join(" ");
  // 줄 어디를 눌러도 편집기가 열린다(모바일에서 옆으로 밀어 버튼을 찾지 않게).
  // <button>이 아니라 div다: 버튼 안에서는 Safari·Firefox가 끌기를 시작하지 않고, 입금 칸(버튼)을 안에 둘 수 없다.
  return canEdit ? (
    <div
      role="row"
      tabIndex={0}
      className={`${className} nut-proj-row--editable`}
      aria-label={`${row.company} 편집`}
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

// 편집기. 모바일은 아래에서 올라오는 시트, 넓은 화면은 오른쪽 패널. 금액·입금 상태와 팀 지원비를 한곳에서 적는다.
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
  const { data } = useNut();
  const mobile = useIsMobile();
  const finance = project ? shown(data.contracts.find((row) => row.pastProjectId === project.id)) : contract;
  const team = project && data.accountingSummaries.find((row) => row.pastProjectId === project.id);
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side={mobile ? "bottom" : "right"}
        className={cn("nut-editor overflow-y-auto", mobile ? "h-[88%]" : "w-[560px] max-w-full sm:max-w-[560px]")}
        aria-describedby={undefined}
      >
        <SheetHeader>
          <SheetTitle>{project ? projectName(project) : contract && companyOf(contract)}</SheetTitle>
        </SheetHeader>
        <div className="flex flex-col gap-4 px-4 pb-4">
          {project && (
            <p className="nut-editor__meta">
              <ProjectMeta project={project} />
              {projectSubtitle(project) && <small>{projectSubtitle(project)}</small>}
            </p>
          )}
          <section className="nut-editor__section" aria-label="금액">
            <h3>금액 · 입금</h3>
            <FinanceForm
              key={finance?.id ?? project?.id}
              contract={finance}
              draft={project?.draft}
              onDone={onClose}
              onReceipt={onReceipt}
            />
          </section>
          {project && (
            <section className="nut-editor__section" aria-label="팀 지원비">
              <h3>팀 지원비</h3>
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
        </div>
      </SheetContent>
    </Sheet>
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
        <small>예산과 쓴 내역이 이미 있는 팀이면 새로 만들지 말고 이으세요.</small>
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
              `${team.name}을 ${project.company}에 이었습니다.`,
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
  const free = projects.filter((project) => !project.contractId);
  return (
    <section className="nut-panel nut-accounts__table-wrap" aria-labelledby="unlinked-contracts">
      <header className="nut-panel__head">
        <div>
          <h2 id="unlinked-contracts">프로젝트 연결 필요</h2>
          <p className="nut-panel__sub">
            프로젝트 없이 적었거나 이 반기 분기 밖 프로젝트에 이은 금액입니다.
            계산에는 그대로 들어갑니다. 프로젝트를 고르면 위 목록으로 옮겨집니다.
          </p>
        </div>
      </header>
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
                {row.pastProjectId && <small>이 반기 분기 밖 프로젝트</small>}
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
                        `'${row.name}'을 프로젝트에 이었습니다.`,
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
    </section>
  );
}

// 학회 몫(%)과 원천징수율. 반기와 상관없이 하나다.
function Rules() {
  const { data, run } = useNut();
  const rules = data.contractRules;
  const save = (key: string, current: number) => (value: number | null) => {
    if (value !== current)
      void run(() => contractApi.setRule(data.period.id, key, value), "규칙을 바꿨습니다.");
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
          <p className="nut-panel__sub">
            학회 몫을 뺀 나머지는 팀원 용역비(사업소득)로 주고 원천징수합니다.
            원천징수율은 소득세 3% + 지방소득세 0.3%이고, 2027년 지급분부터
            2.2%로 내리는 세법 개정안이 있습니다 — 통과되면 고치세요.
            법인화 전(26-3Q까지) 개인 계약은 기업이 팀원마다 3.3%를 떼고 줬고,
            학회는 남은 돈의 절반을 받았습니다(부가세·원천세 없음).
          </p>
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
// 위에는 자주 쓰는 칸만(내부 프로젝트·개인 계약·금액·인원·입금 상태), 유형·상태·이은 거래·메모는 '자세히'에 접는다.
// 계약일·용역비 지급 달·청구 일정은 뺐다: 부가세 날짜는 입금일(없으면 입금 반기 말), 용역비는 입금 반기 말 달로 정해진다.
function FinanceForm({
  contract,
  draft,
  onDone,
  onReceipt,
}: {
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
  const personal = Boolean(value.personal);
  const internal = Boolean(value.internal);
  const share = data.contractRules.share[value.type];
  const payout = value.supplyAmount - Math.round((value.supplyAmount * share) / 100);
  // 새 금액은 금액을 꼭 적는다(개인 계약은 인당 금액과 인원).
  const needsSupply = !contract && !internal && !out.supplyAmount;
  // 이 금액에 이을 수 있는 거래: 보고 있는 반기의, 다른 금액에 안 이은 것. 수입은 선입금·잔금, 지출은 용역비·원천세·부가세.
  const linkable = data.ledger.filter(
    (entry) => !entry.contractId || entry.contractId === contract?.id,
  );
  const periodId = data.period.id;
  const periodName = (id: string) => data.periods.find((item) => item.id === id)?.label ?? shortPeriod(id);
  // 부가세가 잡히는 과세기간: 서버가 계산한 공급시기(입금일 → 입금 반기 말). 새 금액은 규칙 반기 말.
  const landing = contract?.receiptPeriodId ?? rulePeriod(value.type, periodId);
  const vatDate = contract?.installments[0]?.date ?? periodEndOf(landing);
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
      />
    </label>
  );

  return (
    <div className="nut-inline-form">
      {contract && !contract.pastProjectId && (
        <label>
          이름
          <Input value={value.name} onChange={(event) => set({ name: event.target.value })} />
        </label>
      )}
      <label className="nut-inline-form__wide nut-inline-form__switch">
        <span>
          내부 프로젝트 · 받는 돈 없음
          <small>학회 자체 프로젝트라 기업에서 받는 돈이 없습니다. 수입·부가세 계산에서 뺍니다.</small>
        </span>
        <Switch checked={internal} onCheckedChange={(next) => set({ internal: next })} />
      </label>
      {!internal && (
        <label className="nut-inline-form__wide nut-inline-form__switch">
          <span>
            {PERSONAL_CHIP}
            <small>기업이 팀원 개인마다 계약하고 3.3%를 떼서 줬습니다. 부가세·원천세가 없습니다.</small>
          </span>
          <Switch checked={personal} onCheckedChange={(next) => set({ personal: next })} />
        </label>
      )}
      {internal ? null : personal ? (
        <>
          <label>
            인당 금액
            <NumberInput {...amountProps} value={perPerson} onChange={(next) => setPerPerson(next ?? 0)} />
          </label>
          {members}
          <p className="nut-inline-form__wide nut-hint">
            계약 금액 {money(out.supplyAmount)} · 학회 몫 {money(personalClubShare(out.supplyAmount))}
            {" "}(3.3%를 뗀 나머지의 절반)
          </p>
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
            />
            {needsSupply && <small className="nut-negative">공급가액을 입력하세요.</small>}
            <small>
              부가세 {money(Math.round(value.supplyAmount * 0.1))} · 입금액{" "}
              {money(value.supplyAmount + Math.round(value.supplyAmount * 0.1))}
              {payout > 0 && ` · 용역비 ${money(payout)}`}
            </small>
          </label>
          {members}
        </>
      )}

      {!internal && (
        <div className="nut-inline-form__wide nut-receipt" role="group" aria-label="입금">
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
                <small>입금일 {dateLabel(paidOn)} (이은 거래)</small>
              )
            )}
          </div>
          {!personal && value.supplyAmount > 0 && (
            <small>
              부가세 {money(Math.round(value.supplyAmount * 0.1))}은 {vatTerm(vatDate)} 부가세에 잡힙니다
              {contract?.receivedOnInput || contract?.receiptSource === "received" ? "(입금일 기준)" : `(${periodName(landing)} 입금 기준)`}.
            </small>
          )}
        </div>
      )}

      <details className="nut-inline-form__wide nut-editor__more">
        <summary>자세히 — 유형 · 상태 · 이은 거래 · 메모</summary>
        <div className="nut-inline-form">
          {!internal && !personal && (
            <label>
              유형
              <PlainSelect
                value={value.type}
                options={options(contractTypeLabel).map((option) => ({
                  ...option,
                  label: `${option.label} (학회 ${data.contractRules.share[option.value]}%)`,
                }))}
                onChange={(type) => set({ type })}
              />
              <small>분기로 정해집니다(2·4Q 정규, 1·3Q 방학, Side 사이드).</small>
            </label>
          )}
          <label>
            상태
            <PlainSelect value={value.status} options={options(statusLabel)} onChange={(status) => set({ status })} />
            {value.status === "cancelled" && <small>계산에서 뺍니다.</small>}
          </label>
          <label className="nut-inline-form__wide">
            이은 거래 ({data.period.label})
            <LabelSelect
              multiple
              placeholder={personal ? "학회 몫으로 들어온 거래를 고르세요" : "입금, 용역비·원천세 지급 거래를 고르세요"}
              value={value.ledgerIds ?? []}
              options={linkable.map((entry) => ({
                value: entry.id,
                label: `${entry.type === "income" ? "입금" : "지급"} ${shortDate(entry.date)} ${entry.detail} ${money(entry.income || entry.expense)}`,
              }))}
              onChange={(ledgerIds) => set({ ledgerIds })}
            />
            <small>입금을 이으면 받은 돈·입금 반기·부가세 날짜가 그 거래로 정해집니다.</small>
          </label>
          <label className="nut-inline-form__wide">
            메모
            <Input value={value.note ?? ""} onChange={(event) => set({ note: event.target.value || null })} />
          </label>
        </div>
      </details>

      <div className="nut-form-actions">
        {contract && (
          <ConfirmDialog danger cancelText="그대로 두기"
            title="이 프로젝트 금액을 삭제할까요?"
            description="프로젝트는 그대로 남습니다. 이은 거래도 남고 연결만 풀립니다."
            okText="삭제"
            onConfirm={async () => {
              if (await run(() => contractApi.remove(contract.id), "금액을 삭제했습니다.")) onDone();
            }}
          >
            <Button type="text" danger icon={<Trash2 size={14} aria-hidden />}>
              금액 삭제
            </Button>
          </ConfirmDialog>
        )}
        <span className="nut-spacer" />
        <Button onClick={onDone}>닫기</Button>
        <Button
          type="primary"
          disabled={!out.name || needsSupply || (!contract && !value.pastProjectId)}
          onClick={async () => {
            if (await run(() => contractApi.save(data.period.id, out), "금액을 저장했습니다.")) onDone();
          }}
        >
          저장
        </Button>
      </div>
    </div>
  );
}
