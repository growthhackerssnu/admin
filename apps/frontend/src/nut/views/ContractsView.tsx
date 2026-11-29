import { Drawer, Dropdown, Input, InputNumber, Popconfirm, Select, Switch } from "antd";
import { Ellipsis, GripVertical } from "lucide-react";
import { Fragment, useState, type DragEvent, type FocusEvent, type ReactNode } from "react";
import { AppButton as Button } from "@/components/ui/app-button";
import { useIsMobile } from "@/hooks/use-mobile";
import { accountingApi, contractApi, type ContractInput } from "../api";
import { Meter, ProjectMeta, money, projectName, projectSubtitle, shortDate, today, useNut, usePeriodProjects } from "../shared";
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

const amountProps = {
  min: 0,
  addonAfter: "원",
  formatter: (amount: number | string | undefined) =>
    amount ? Number(amount).toLocaleString("ko-KR") : "",
  parser: (amount: string | undefined) =>
    Number((amount ?? "").replace(/[^\d]/g, "")),
};

const PERSONAL_CHIP = "개인 계약 · 법인화 전";
// 개인 계약(법인화 전): 기본 인당 금액과 학회 몫 — 기업이 뗀 3.3%를 빼고 남은 돈의 절반.
// 서버(src/nut/lib/contracts.ts personalClubShare)와 같은 식이다. 여기 것은 폼 미리보기용.
export const PERSONAL_PER_PERSON = 800_000;
export const personalClubShare = (amount: number) => Math.round((amount * (100 - 3.3)) / 100 / 2);

// 저장된 금액을 폼 값으로. 연결·수정 모두 이걸 고쳐서 보낸다.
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
  receiptPeriodId: contract.receiptPeriodInput ?? null,
  receivedOn: contract.receivedOnInput ?? null,
  note: contract.note ?? null,
  ledgerIds: ledger.filter((entry) => entry.contractId === contract.id).map((entry) => entry.id),
});

// 폼 값 → 보낼 값. 개인 계약은 금액 = 인당 금액 × 인원이고 청구 일정·지급 달이 없다.
// 금액이 아직 없는 프로젝트는 id 없이 보내고, 서버가 그 프로젝트(pastProjectId)에 붙여 만든다.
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
// 부가세 과세기간(1기 1–6월, 2기 7–12월).
const vatTerm = (date: string) => `${date.slice(0, 4)}년 ${Number(date.slice(5, 7)) <= 6 ? 1 : 2}기`;
// "2027-1h" → "2027-1"(반기 이름이 없을 때).
const shortPeriod = (periodId: string) => periodId.replace("h", "");

export type ReceiptState = "none" | "draft" | "internal" | "done" | "now" | "next" | "late" | "cancelled";

// 줄의 입금 상태: 금액 없음 → 내부 프로젝트 → 입금 완료 → 이번 반기 예정 / 다음 반기 / 지난 반기 미입금.
// 입금 완료는 이은 입금 거래로 다 받았거나, 끝났고 입금일만 적은 것(receivedWithoutRecord — '기록 없음').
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

// 줄을 끌어 입금 반기를 옮길 수 있는지. 이은 입금 거래가 있으면 그 거래의 반기가 이겨서 잠근다(locked).
// 이 반기 계약만 옮긴다(지난 반기에서 넘어온 돈은 그 반기 계약이라 여기서 못 옮긴다).
export function movable(contract: ProjectContract | undefined, periodId: string): "yes" | "locked" | "no" {
  if (!contract || contract.periodId !== periodId || contract.status === "cancelled" || contract.internal) return "no";
  if (contract.supply === 0 || contract.receivedWithoutRecord) return "no";
  return contract.receiptSource === "received" ? "locked" : "yes";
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

// 프로젝트: 프로젝트(기업)마다 금액·입금 반기·팀 지원비를 한 줄에 보고, 입금 반기로 묶는다.
// 프로젝트 수입은 여기 금액이 원천이다 — 수입 계획의 프로젝트 줄('26-2 정규 프로젝트')은 이 금액에서 계산된다.
// 4Q 정규·사이드는 보통 다음 반기(다음 총무 예산)에 들어오고, 미리 받으면 편집기에서 '이번 반기에 미리 입금됨'을 켠다.
// 줄을 누르면 편집기(모바일은 아래 시트)가 열린다. 계산은 서버(src/nut/lib/contracts.ts).
export default function ContractsView({ initialOpen }: { initialOpen?: string } = {}) {
  const { data, run } = useNut();
  const [editing, setEditing] = useState<Editing>(initialOpen ? { projectId: initialOpen } : null);
  // 끌어 놓기: 서버 응답 전까지 옮긴 반기를 먼저 보여준다(실패하면 되돌린다).
  const [moved, setMoved] = useState<Record<string, string>>({});
  // 이번 반기로 미리 옮길 때 입금일을 묻는 줄.
  const [pending, setPending] = useState<{ id: string; date: string } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const projects = usePeriodProjects();
  const periodId = data.period.id;
  const incoming = data.incomingContracts ?? [];
  const projectTeams = data.accountingSummaries.filter((team) => team.pastProjectId);
  // 팀 지원비와 기술 지원비는 따로 쓰고 따로 본다.
  const supportBudget = projectTeams.reduce((total, team) => total + team.supportBudget, 0);
  const supportSpent = projectTeams.reduce((total, team) => total + team.supportSpent, 0);
  const technicalBudget = projectTeams.reduce((total, team) => total + team.technicalBudget, 0);
  const technicalSpent = projectTeams.reduce((total, team) => total + team.technicalSpent, 0);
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
  const openProject =
    editing && "projectId" in editing
      ? projects.list?.find((project) => project.id === editing.projectId)
      : undefined;
  const openContract =
    editing && "contractId" in editing
      ? [...data.contracts, ...incoming].find((row) => row.id === editing.contractId)
      : undefined;

  const nextId = nextPeriodId(periodId);
  // 옮기는 중인 계약은 옮긴 반기로 보여준다.
  const shown = (contract: ProjectContract | undefined): ProjectContract | undefined => {
    const target = contract && moved[contract.id];
    if (!contract || !target) return contract;
    return {
      ...contract,
      receiptPeriodId: target,
      receiptSource: target === rulePeriod(contract.type, contract.periodId) ? "rule" : "override",
      landingHere: target === periodId ? contract.total : 0,
    };
  };
  const unmove = (id: string) =>
    setMoved((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)));
  // 입금 반기 옮기기. 성공하면 '되돌리기'가 있는 안내를 띄운다(되돌리기는 원래 반기·입금일로 다시 옮긴다).
  const move = async (contract: ProjectContract, target: string, receivedOn: string | null, undo = false) => {
    const company = contract.name.split(" · ")[0]!;
    const before = contract.receiptPeriodId;
    setMoved((current) => ({ ...current, [contract.id]: target }));
    await run(
      () => contractApi.moveReceipt(periodId, contract.id, target, receivedOn),
      undo ? (
        `${company}${objectParticle(company)} 원래 반기로 되돌렸습니다.`
      ) : (
        <span className="nut-move-toast">
          {company}
          {objectParticle(company)} {target === periodId ? "이번 반기 입금" : "다음 반기"}으로 옮겼습니다 ·{" "}
          <button
            type="button"
            className="nut-move-toast__undo"
            onClick={() => void move(contract, before, contract.receivedOnInput ?? null, true)}
          >
            되돌리기
          </button>
        </span>
      ),
    );
    unmove(contract.id);
  };
  // 줄을 어느 묶음에 놓았을 때: 같은 반기면 그대로, 계약 반기로 미리 옮기면 입금일을 묻고, 나머지는 바로 옮긴다.
  const dropTo = (target: string, id: string) => {
    setDragging(null);
    setOver(null);
    const contract = data.contracts.find((row) => row.id === id);
    if (!contract || movable(contract, periodId) !== "yes" || shown(contract)!.receiptPeriodId === target) return;
    if (target === contract.periodId && rulePeriod(contract.type, contract.periodId) !== target) {
      setMoved((current) => ({ ...current, [id]: target }));
      setPending({ id, date: today() });
      return;
    }
    void move(contract, target, null);
  };
  const cancelPending = () => {
    if (pending) unmove(pending.id);
    setPending(null);
  };
  const confirmPending = () => {
    const contract = pending && data.contracts.find((row) => row.id === pending.id);
    if (!pending || !contract) return;
    setPending(null);
    void move(contract, periodId, pending.date || null);
  };
  const dropZone = (target: string): DropZone | undefined =>
    data.viewer.canEdit
      ? {
          active: Boolean(dragging),
          over: over === target,
          onDragOver: (event) => {
            if (!dragging) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            if (over !== target) setOver(target);
          },
          onDragLeave: (event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
          },
          onDrop: (event) => {
            event.preventDefault();
            dropTo(target, event.dataTransfer.getData("text/plain") || dragging || "");
          },
        }
      : undefined;
  // 줄 하나: 옮길 수 있으면 끌 수 있고, 오른쪽 ⋯ 메뉴(휴대폰·키보드용)로도 옮긴다.
  const item = (row: Row) => {
    const contract = row.contract;
    if (!contract) return <ProjectRow key={row.key} row={row} />;
    const can = data.viewer.canEdit ? movable(contract, periodId) : "no";
    return (
      <Fragment key={row.key}>
        <div
          className={["nut-proj-item", can === "yes" && "nut-proj-item--movable", dragging === contract.id && "nut-proj-item--dragging"]
            .filter(Boolean)
            .join(" ")}
          draggable={can === "yes"}
          title={can === "locked" ? "이은 입금 거래가 있어 옮길 수 없습니다. 거래 연결을 풀면 옮길 수 있습니다." : undefined}
          onDragStart={(event) => {
            event.dataTransfer.setData("text/plain", contract.id);
            event.dataTransfer.effectAllowed = "move";
            setDragging(contract.id);
          }}
          onDragEnd={() => {
            setDragging(null);
            setOver(null);
          }}
        >
          {can === "yes" && <GripVertical className="nut-proj-item__grip" aria-hidden size={14} />}
          <ProjectRow row={row} />
          {can !== "no" && (
            <Dropdown
              trigger={["click"]}
              menu={{
                items:
                  can === "locked"
                    ? [{ key: "locked", disabled: true, label: "이은 입금 거래가 있어 옮길 수 없습니다" }]
                    : [
                        contract.receiptPeriodId === periodId
                          ? { key: nextId, label: "다음 반기로 옮기기" }
                          : { key: periodId, label: "이번 반기로 옮기기" },
                      ],
                onClick: ({ key }) => dropTo(key, contract.id),
              }}
            >
              <button type="button" className="nut-proj-item__menu" aria-label={`${row.company} 입금 반기 옮기기`}>
                <Ellipsis size={16} aria-hidden />
              </button>
            </Dropdown>
          )}
        </div>
        {pending?.id === contract.id && (
          <div className="nut-proj-pending" role="group" aria-label={`${row.company} 입금일`}>
            <label>
              입금일
              <Input
                type="date"
                size="small"
                autoFocus
                value={pending.date}
                onChange={(event) => setPending({ ...pending, date: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === "Enter") confirmPending();
                  if (event.key === "Escape") cancelPending();
                }}
              />
            </label>
            <small>모르면 비워 두세요. 나중에 편집기에서 고칩니다.</small>
            <span className="nut-spacer" />
            <Button size="small" onClick={cancelPending}>
              취소
            </Button>
            <Button size="small" type="primary" onClick={confirmPending}>
              이번 반기로 옮기기
            </Button>
          </div>
        )}
      </Fragment>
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
      company: contract.name.split(" · ")[0],
      quarter: quarterOf(contract),
      contract,
      open: () => setEditing({ contractId: contract.id }),
    })),
  ];
  const state = (row: Row) => receiptState(row.contract, periodId);
  // 이번 반기 입금: 이 반기에 들어오는(들어온) 돈이 있거나, 이 반기에 받았는데 거래 기록이 없는 것.
  const here = rows.filter(
    (row) =>
      ["done", "now", "late"].includes(state(row)) &&
      (row.contract!.landingHere > 0 ||
        (row.contract!.receivedWithoutRecord && row.contract!.receiptPeriodId === periodId)),
  );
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
  const canDrag = data.viewer.canEdit && rows.some((row) => movable(row.contract, periodId) === "yes");
  const sum = (list: Row[], pick: (contract: ProjectContract) => number) =>
    list.reduce((total, row) => total + (row.contract ? pick(row.contract) : 0), 0);
  const nextLabel = data.periods.find((item) => item.id === nextPeriodId(periodId))?.label ?? shortPeriod(nextPeriodId(periodId));

  return (
    <div className="nut-contracts">
      <section className="nut-panel nut-proj-summary" aria-label="프로젝트 돈 요약">
        <dl className="nut-balance__facts">
          <div>
            <dt>이번 반기에 들어올 돈</dt>
            <dd className="nut-proj-summary__income">{money(sum(here, (c) => c.landingHere))}</dd>
            <small>받음 {money(sum(here, (c) => Math.min(c.received, c.landingHere)))}</small>
          </div>
          <div>
            <dt>다음 반기로 넘어갈 돈</dt>
            <dd>{money(sum(later, (c) => c.toReceive))}</dd>
            <small>{nextLabel} 수입 계획으로</small>
          </div>
          <div>
            <dt>팀 지원비</dt>
            <dd>
              {money(supportSpent)} <small>/ {money(supportBudget)}</small>
            </dd>
            <small>사용 / 예산</small>
          </div>
          <div>
            <dt>기술 지원비</dt>
            <dd>
              {money(technicalSpent)} <small>/ {money(technicalBudget)}</small>
            </dd>
            <small>사용 / 예산</small>
          </div>
        </dl>
        <p className="nut-hint">
          금액은 부가세를 포함한 입금액입니다(개인 계약은 학회 몫). 수입 계획의 프로젝트 줄은 이 금액으로 계산되니
          거기서 따로 적지 않습니다.
          {data.viewer.canEdit && " 줄을 누르면 금액·입금 반기·팀 지원비를 고칩니다."}
        </p>
      </section>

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
              줄을 끌어 다른 반기로 옮기면 입금 반기가 바뀝니다. 휴대폰에서는 줄 오른쪽 ⋯을 누르세요.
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
            />
          )}
          {rest.length > 0 && <ProjectGroup title={restTitle} rows={rest} />}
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
        contract={openContract}
        unlinkedTeams={unlinkedTeams}
        open={Boolean(openProject || openContract)}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}

type DropZone = {
  active: boolean;
  over: boolean;
  onDragOver: (event: DragEvent) => void;
  onDragLeave: (event: DragEvent) => void;
  onDrop: (event: DragEvent) => void;
};

function ProjectGroup({
  title,
  caption,
  total,
  rows,
  empty,
  drop,
  item,
}: {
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
    <section
      className={className}
      aria-label={title}
      onDragOver={drop?.onDragOver}
      onDragLeave={drop?.onDragLeave}
      onDrop={drop?.onDrop}
    >
      <header className="nut-proj-group__head">
        <h2>
          {title}
          {caption && <small>{caption}</small>}
        </h2>
        {total !== undefined && <strong>{money(total)}</strong>}
      </header>
      {rows.length === 0 ? (
        <p className="nut-empty">{empty}</p>
      ) : (
        <div className="nut-proj-table" role="table" aria-label={title}>
          <div className="nut-proj-row nut-proj-row--head" role="row">
            <span role="columnheader">프로젝트</span>
            <span role="columnheader">입금액</span>
            <span role="columnheader">입금</span>
            <span role="columnheader">팀 지원비 · 기술 지원비</span>
            <span role="columnheader">남은 일</span>
          </div>
          {rows.map((row) => (item ? item(row) : <ProjectRow key={row.key} row={row} />))}
        </div>
      )}
    </section>
  );
}

const typeChip: Record<ContractType, string> = { regular: "정규", vacation: "방학", side: "사이드" };

export function ProjectRow({ row }: { row: Row }) {
  const { data } = useNut();
  const { contract, team, project } = row;
  const canEdit = data.viewer.canEdit;
  const periodId = data.period.id;
  const state = receiptState(contract, periodId);
  const personal = contract ? contract.personal : Boolean(project?.draft?.personal);
  const type = contract?.type ?? project?.draft?.type;
  const task = nextTask(contract, team, periodId);
  const chip: Record<ReceiptState, string> = {
    none: "금액 없음",
    draft: "금액 입력 전",
    internal: "내부 프로젝트 · 받는 돈 없음",
    done: contract?.receivedWithoutRecord ? "입금 완료 (기록 없음)" : "입금 완료",
    now: contract?.receiptSource === "override" ? "이번 반기 · 미리 입금" : "이번 반기 예정",
    next: `다음 반기 · ${contract ? shortPeriod(contract.receiptPeriodId) : ""}`,
    late: "입금 안 됨",
    cancelled: "취소",
  };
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
            <b>{money(contract.total)}</b>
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
        <span
          className={`nut-receipt-chip nut-receipt-chip--${state}`}
          title={contract?.receivedWithoutRecord ? "입금일만 적혀 있고 이은 입금 거래가 없습니다. 거래를 이으면 받은 돈이 수입에 잡힙니다." : undefined}
        >
          {chip[state]}
        </span>
        {contract && state === "now" && contract.received > 0 && (
          <small>{money(contract.received)} 받음</small>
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
                  <small className="nut-proj-row__fund-label">{short}</small> {money(used)}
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
      <span className="nut-proj-row__task" role="cell">
        {task ? <span className="nut-proj-row__todo">{task}</span> : <span className="nut-hint">없음</span>}
      </span>
    </>
  );
  const className = ["nut-proj-row", contract?.status === "cancelled" && "nut-contracts__cancelled"]
    .filter(Boolean)
    .join(" ");
  // 줄 어디를 눌러도 편집기가 열린다(모바일에서 옆으로 밀어 버튼을 찾지 않게).
  return canEdit ? (
    <button
      type="button"
      role="row"
      className={`${className} nut-proj-row--editable`}
      aria-label={`${row.company} 편집`}
      onClick={row.open}
    >
      {cells}
    </button>
  ) : (
    <div role="row" className={className}>
      {cells}
    </div>
  );
}

// 편집기. 모바일은 아래에서 올라오는 시트, 넓은 화면은 오른쪽 패널. 금액·입금 반기와 팀 지원비를 한곳에서 적는다.
function Editor({
  project,
  contract,
  unlinkedTeams,
  open,
  onClose,
}: {
  project?: ProjectSuggestion;
  contract?: ProjectContract;
  unlinkedTeams: AccountingSummary[];
  open: boolean;
  onClose: () => void;
}) {
  const { data } = useNut();
  const mobile = useIsMobile();
  const finance = project ? data.contracts.find((row) => row.pastProjectId === project.id) : contract;
  const team = project && data.accountingSummaries.find((row) => row.pastProjectId === project.id);
  return (
    <Drawer
      open={open}
      onClose={onClose}
      destroyOnHidden
      placement={mobile ? "bottom" : "right"}
      height="88%"
      width={560}
      title={
        project ? (
          projectName(project)
        ) : (
          contract?.name.split(" · ")[0]
        )
      }
      className="nut-editor"
    >
      {open && (
        <>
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
        </>
      )}
    </Drawer>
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
        <Select
          allowClear
          placeholder="프로젝트에 안 이은 팀 고르기"
          value={picked}
          onChange={setPicked}
          options={free.map((row) => ({
            value: row.id,
            label: `${row.name} · ${money(row.supportBudget + row.technicalBudget)} · 내역 ${row.entryCount}건`,
          }))}
        />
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
                  <Select
                    size="small"
                    showSearch
                    optionFilterProp="label"
                    placeholder="프로젝트 고르기"
                    aria-label={`${row.name} 프로젝트 연결`}
                    options={free.map((project) => ({
                      value: project.id,
                      label: `${project.label} ${projectName(project)}`,
                    }))}
                    onChange={(pastProjectId: string) =>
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
              <td>{money(row.received)}</td>
              <td>{money(row.toReceive)}</td>
              <td>{money(row.withholding)}</td>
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
  const save = (key: string, current: number) => (event: FocusEvent<HTMLInputElement>) => {
    const raw = event.target.value.replace(/[^\d.]/g, "");
    const value = raw === "" ? null : Number(raw);
    if (value !== current)
      void run(() => contractApi.setRule(data.period.id, key, value), "규칙을 바꿨습니다.");
  };
  const field = (key: string, label: string, value: number, step = 1) => (
    <label key={key}>
      {label}
      {data.viewer.canEdit ? (
        <InputNumber
          key={`${key}:${value}`}
          min={0}
          max={100}
          step={step}
          addonAfter="%"
          defaultValue={value}
          onBlur={save(key, value)}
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
// 자주 쓰는 칸(개인 계약·금액·유형·인원·입금 반기)만 위에 두고 나머지는 '자세히'에 접는다.
function FinanceForm({
  contract,
  draft,
  onDone,
}: {
  contract?: ProjectContract;
  draft?: ProjectSuggestion["draft"];
  onDone: () => void;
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
          receiptPeriodId: null,
          receivedOn: null,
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
  const scheduled = value.schedule.reduce((total, row) => total + row.supply, 0);
  const share = data.contractRules.share[value.type];
  const payout = value.supplyAmount - Math.round((value.supplyAmount * share) / 100);
  // 새 금액은 금액을 꼭 적는다(개인 계약은 인당 금액과 인원).
  const needsSupply = !contract && !internal && !out.supplyAmount;
  // 이 금액에 이을 수 있는 거래: 보고 있는 반기의, 다른 금액에 안 이은 것. 수입은 선입금·잔금, 지출은 용역비·원천세·부가세.
  const linkable = data.ledger.filter(
    (entry) => !entry.contractId || entry.contractId === contract?.id,
  );
  // 입금 반기: 이은 입금 거래가 있으면 그 반기(고칠 수 없음), 아니면 미리 입금됨 → 규칙.
  const ownPeriod = contract?.periodId ?? data.period.id;
  const rule = rulePeriod(value.type, ownPeriod);
  const byLedger = contract?.receiptSource === "received";
  const early = !byLedger && value.receiptPeriodId === ownPeriod && rule !== ownPeriod;
  const landing = byLedger ? contract.receiptPeriodId : (value.receiptPeriodId ?? rule);
  const periodName = (id: string) => data.periods.find((item) => item.id === id)?.label ?? shortPeriod(id);
  // 부가세가 잡히는 과세기간: 청구 일정 → 입금일 → 계약일 → 입금 반기 말(서버 installments와 같다).
  const vatDate =
    value.schedule[0]?.date ??
    value.receivedOn ??
    (byLedger ? contract.installments[0]?.date : undefined) ??
    value.contractDate ??
    periodEndOf(landing);
  const members = (
    <label>
      참여 인원
      <InputNumber
        min={1}
        precision={0}
        addonAfter="명"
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
        <Switch checked={internal} onChange={(next) => set({ internal: next })} />
      </label>
      {!internal && (
        <label className="nut-inline-form__wide nut-inline-form__switch">
          <span>
            {PERSONAL_CHIP}
            <small>기업이 팀원 개인마다 계약하고 3.3%를 떼서 줬습니다. 부가세·원천세가 없습니다.</small>
          </span>
          <Switch checked={personal} onChange={(next) => set({ personal: next })} />
        </label>
      )}
      {internal ? null : personal ? (
        <>
          <label>
            인당 금액
            <InputNumber {...amountProps} value={perPerson} onChange={(next) => setPerPerson(next ?? 0)} />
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
            <InputNumber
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
          <label>
            유형
            <Select
              value={value.type}
              options={options(contractTypeLabel).map((option) => ({
                ...option,
                label: `${option.label} (학회 ${data.contractRules.share[option.value]}%)`,
              }))}
              onChange={(type) => set({ type })}
            />
            <small>분기로 정해집니다(2·4Q 정규, 1·3Q 방학, Side 사이드).</small>
          </label>
          {members}
        </>
      )}

      <fieldset className="nut-inline-form__wide nut-receipt" hidden={internal}>
        <legend>입금 반기</legend>
        <p className="nut-receipt__now">
          <strong>{periodName(landing)}</strong>
          <small>
            {byLedger
              ? "이은 입금 거래 기준 — 거래 연결을 풀면 다시 고를 수 있습니다."
              : early
                ? "이번 반기에 미리 입금됨"
                : rule === ownPeriod
                  ? "방학 프로젝트는 같은 반기에 들어옵니다."
                  : "정규·사이드는 보통 다음 반기(다음 총무 예산)에 들어옵니다."}
          </small>
        </p>
        {!byLedger && rule !== ownPeriod && (
          <label className="nut-inline-form__switch">
            <span>
              이번 반기에 미리 입금됨
              <small>켜면 {periodName(ownPeriod)} 수입 계획으로 옮기고, 끄면 되돌립니다.</small>
            </span>
            <Switch
              checked={early}
              onChange={(next) =>
                set(next ? { receiptPeriodId: ownPeriod } : { receiptPeriodId: null, receivedOn: null })
              }
            />
          </label>
        )}
        {early && (
          <label>
            입금일
            <Input
              type="date"
              value={value.receivedOn ?? ""}
              onChange={(event) => set({ receivedOn: event.target.value || null })}
            />
          </label>
        )}
        {!personal && value.supplyAmount > 0 && (
          <small>
            부가세 {money(Math.round(value.supplyAmount * 0.1))}은 {vatTerm(vatDate)} 부가세(세금 탭)에 잡힙니다.
          </small>
        )}
      </fieldset>

      <details className="nut-inline-form__wide nut-editor__more">
        <summary>자세히 — 상태 · 계약일 · 청구 일정 · 이은 거래 · 메모</summary>
        <div className="nut-inline-form">
          <label>
            상태
            <Select value={value.status} options={options(statusLabel)} onChange={(status) => set({ status })} />
            {value.status === "cancelled" && <small>계산에서 뺍니다.</small>}
          </label>
          <label>
            계약일
            <Input
              type="date"
              value={value.contractDate ?? ""}
              onChange={(event) => set({ contractDate: event.target.value || null })}
            />
          </label>
          {!personal && (
            <label>
              용역비 지급 달
              <Input
                type="month"
                value={value.payoutMonth ?? ""}
                onChange={(event) => set({ payoutMonth: event.target.value || null })}
              />
              <small>비우면 입금 반기 말 달. 원천세는 이 달 지급분으로 잡힙니다.</small>
            </label>
          )}

          {!personal && (
            <fieldset className="nut-inline-form__wide nut-projection-fields">
              <legend>공급 일정 (세금계산서 발행일 · 공급가액)</legend>
              {value.schedule.map((row, index) => (
                <div key={index} className="nut-recurring">
                  <Input
                    type="date"
                    aria-label={`${index + 1}차 청구일`}
                    value={row.date}
                    onChange={(event) =>
                      set({
                        schedule: value.schedule.map((item, i) =>
                          i === index ? { ...item, date: event.target.value } : item,
                        ),
                      })
                    }
                  />
                  <InputNumber
                    {...amountProps}
                    aria-label={`${index + 1}차 공급가액`}
                    value={row.supply}
                    onChange={(supply) =>
                      set({
                        schedule: value.schedule.map((item, i) =>
                          i === index ? { ...item, supply: supply ?? 0 } : item,
                        ),
                      })
                    }
                  />
                  <Button
                    type="text"
                    size="small"
                    onClick={() => set({ schedule: value.schedule.filter((_, i) => i !== index) })}
                  >
                    빼기
                  </Button>
                </div>
              ))}
              <Button
                size="small"
                onClick={() =>
                  set({
                    schedule: [
                      ...value.schedule,
                      {
                        date: value.receivedOn ?? value.contractDate ?? periodEndOf(landing),
                        supply: Math.max(0, value.supplyAmount - scheduled),
                      },
                    ],
                  })
                }
              >
                청구 추가
              </Button>
              <small className={value.schedule.length && scheduled !== value.supplyAmount ? "nut-negative" : undefined}>
                {value.schedule.length
                  ? `일정 합계 ${money(scheduled)}${scheduled !== value.supplyAmount ? ` — 공급가액과 ${money(Math.abs(value.supplyAmount - scheduled))} 다릅니다` : ""}. 부가세는 청구일이 속한 과세기간에 잡힙니다.`
                  : "비우면 입금일(없으면 계약일, 그것도 없으면 입금 반기 말)에 전액 청구한다고 봅니다."}
              </small>
            </fieldset>
          )}

          <label className="nut-inline-form__wide">
            이은 거래 ({data.period.label})
            <Select
              mode="multiple"
              optionFilterProp="label"
              placeholder={personal ? "학회 몫으로 들어온 거래를 고르세요" : "입금, 용역비·원천세 지급 거래를 고르세요"}
              value={value.ledgerIds}
              options={linkable.map((entry) => ({
                value: entry.id,
                label: `${entry.type === "income" ? "입금" : "지급"} ${shortDate(entry.date)} ${entry.detail} ${money(entry.income || entry.expense)}`,
              }))}
              onChange={(ledgerIds) => set({ ledgerIds })}
            />
            <small>입금을 이으면 받은 돈·입금 반기·부가세 공급시기가 그 거래로 정해집니다.</small>
          </label>
          <label className="nut-inline-form__wide">
            메모
            <Input value={value.note ?? ""} onChange={(event) => set({ note: event.target.value || null })} />
          </label>
        </div>
      </details>

      <div className="nut-form-actions">
        {contract && (
          <Popconfirm
            title="이 프로젝트 금액을 지울까요?"
            description="프로젝트는 그대로 남습니다. 이은 거래도 남고 연결만 풀립니다."
            okText="지우기"
            cancelText="그대로 두기"
            okButtonProps={{ danger: true }}
            onConfirm={async () => {
              if (await run(() => contractApi.remove(contract.id), "금액을 지웠습니다.")) onDone();
            }}
          >
            <Button type="text" danger>
              금액 지우기
            </Button>
          </Popconfirm>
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
