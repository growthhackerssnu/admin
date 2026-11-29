import { Drawer, Input, InputNumber, Popconfirm, Select, Switch } from "antd";
import { useState, type FocusEvent } from "react";
import { AppButton as Button } from "@/components/ui/app-button";
import { useIsMobile } from "@/hooks/use-mobile";
import { contractApi, type ContractInput } from "../api";
import { ProjectMeta, money, projectName, shortDate, useNut, usePeriodProjects } from "../shared";
import type { ContractStatus, ContractType, LedgerEntry, ProjectContract, ProjectSuggestion } from "../types";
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
  contractDate: contract.contractDate ?? null,
  schedule: contract.schedule,
  payoutMonth: contract.payoutMonthInput ?? null,
  memberCount: contract.memberCount ?? null,
  incomeLineId: contract.incomeLineId ?? null,
  note: contract.note ?? null,
  ledgerIds: ledger.filter((entry) => entry.contractId === contract.id).map((entry) => entry.id),
});

// 폼 값 → 보낼 값. 개인 계약은 금액 = 인당 금액 × 인원이고 청구 일정·지급 달이 없다.
// 금액이 아직 없는 프로젝트는 id 없이 보내고, 서버가 그 프로젝트(pastProjectId)에 붙여 만든다.
export function financeSave(value: ContractInput, perPerson: number): ContractInput {
  const name = value.name.trim();
  if (!value.personal) return { ...value, name };
  return {
    ...value,
    name,
    supplyAmount: perPerson * (value.memberCount ?? 0),
    schedule: [],
    payoutMonth: null,
  };
}

// 열린 편집기: 이 반기 프로젝트(projectId) 또는 프로젝트에 안 이은 예전 금액(contractId).
type Editing = { projectId: string } | { contractId: string } | null;

// 팀 지원비도 여기 한곳뿐이다: 프로젝트 팀은 프로젝트 줄 편집기, 운영팀·연결 안 된 팀은 아래 칸.
// 프로젝트: 이 반기 프로젝트마다 금액(공급가액·부가세·받은 돈·남은 돈)·팀 지원비·원천세 예상을 한 줄에 본다.
// 프로젝트는 DH 프로젝트 하나뿐이고 줄은 늘 다 보인다. 줄을 누르면 편집기(모바일은 아래에서 올라오는 시트)가 열리고,
// 금액·팀 지원비를 적어 저장하면 처음 저장할 때 서버가 그 프로젝트에 붙여 만든다 — 따로 '만들기' 단계는 없다.
// 공급가액을 적으면 부가세·학회 몫·용역비·원천세가 계산되어 예상 잔액(예산 탭)·부가세·원천징수세 탭에 들어간다.
// 계산은 서버(src/nut/lib/contracts.ts).
export default function ContractsView({ initialOpen }: { initialOpen?: string } = {}) {
  const { data } = useNut();
  const [editing, setEditing] = useState<Editing>(initialOpen ? { projectId: initialOpen } : null);
  const projects = usePeriodProjects();
  const live = data.contracts.filter((row) => row.status !== "cancelled");
  const sum = (pick: (row: ProjectContract) => number) =>
    live.reduce((total, row) => total + pick(row), 0);
  const projectTeams = data.accountingSummaries.filter((team) => team.pastProjectId);
  const teamBudget = projectTeams.reduce((total, team) => total + team.supportBudget + team.technicalBudget, 0);
  const teamSpent = projectTeams.reduce((total, team) => total + team.supportSpent + team.technicalSpent, 0);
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
    editing && "contractId" in editing ? data.contracts.find((row) => row.id === editing.contractId) : undefined;

  return (
    <div className="nut-contracts">
      <div className="nut-toolbar">
        <p className="nut-summary-line">
          공급가액 {money(sum((row) => row.supply))} · 받은 돈{" "}
          {money(sum((row) => row.received))} · 남은 돈{" "}
          <b>{money(sum((row) => row.toReceive))}</b> · 팀 지원비{" "}
          {money(teamSpent)} / {money(teamBudget)} · 원천세 예상{" "}
          {money(sum((row) => row.withholding))}
        </p>
      </div>
      <p className="nut-claims__intro">
        {data.period.label}에 속한 분기의 프로젝트입니다(DH 프로젝트 · 백서).
        {data.viewer.canEdit && " 줄을 누르면 금액과 팀 지원비를 적을 수 있습니다."}{" "}
        거래 내역은 들어온 돈만 알아서, 공급가액과 청구 일정을 적으면 아직 안
        들어온 돈까지 예상 잔액·부가세·원천세에 넣습니다.
      </p>

      <section className="nut-panel nut-accounts__table-wrap" aria-label="이 반기 프로젝트">
        {projects.error ? (
          <p className="nut-negative">{projects.error}</p>
        ) : !projects.list ? (
          <p className="nut-hint">불러오는 중…</p>
        ) : projects.list.length === 0 ? (
          <p className="nut-empty">이 반기 분기에 등록된 프로젝트가 없습니다. 프로젝트 탭에서 만드세요.</p>
        ) : (
          <table className="nut-accounts__table nut-contracts__table">
            <thead>
              <tr>
                <th>프로젝트</th>
                <th>공급가액</th>
                <th>부가세</th>
                <th>받은 돈</th>
                <th>남은 돈</th>
                <th>팀 지원비</th>
                <th>원천세 (예상)</th>
              </tr>
            </thead>
            <tbody>
              {projects.list.map((project) => (
                <ProjectRow
                  key={project.id}
                  project={project}
                  onOpen={() => setEditing({ projectId: project.id })}
                />
              ))}
            </tbody>
          </table>
        )}
      </section>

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
        open={Boolean(openProject || openContract)}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}

// 편집기. 모바일은 아래에서 올라오는 시트, 넓은 화면은 오른쪽 패널. 금액과 팀 지원비를 한곳에서 적는다.
function Editor({
  project,
  contract,
  open,
  onClose,
}: {
  project?: ProjectSuggestion;
  contract?: ProjectContract;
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
      title={project ? projectName(project) : contract?.name}
      className="nut-editor"
    >
      {open && (
        <>
          <section className="nut-editor__section" aria-label="금액">
            <h3>금액</h3>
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

export function ProjectRow({ project, onOpen }: { project: ProjectSuggestion; onOpen: () => void }) {
  const { data } = useNut();
  const contract = data.contracts.find((row) => row.pastProjectId === project.id);
  const team = data.accountingSummaries.find((row) => row.pastProjectId === project.id);
  const canEdit = data.viewer.canEdit;
  const personal = contract ? contract.personal : Boolean(project.draft?.personal);
  const blank = <span className="nut-hint">—</span>;
  const className = [
    canEdit && "nut-contracts__row--editable",
    contract?.status === "cancelled" && "nut-contracts__cancelled",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    // 줄 어디를 눌러도 편집기가 열린다(모바일에서 옆으로 밀어 버튼을 찾지 않게). 키보드는 이름 버튼으로.
    <tr className={className || undefined} onClick={canEdit ? onOpen : undefined}>
      <th>
        {canEdit ? (
          <button
            type="button"
            className="nut-contracts__open"
            onClick={(event) => {
              event.stopPropagation();
              onOpen();
            }}
          >
            {projectName(project)}
          </button>
        ) : (
          projectName(project)
        )}
        <ProjectMeta project={project} />
        {(contract || personal) && (
          <small>
            {personal ? (
              <span className="nut-card-chip nut-card-chip--personal">{PERSONAL_CHIP}</span>
            ) : (
              contract && (
                <span className="nut-card-chip nut-card-chip--biz">
                  {contractTypeLabel[contract.type]} {contract.share}%
                </span>
              )
            )}
            {contract && ` ${statusLabel[contract.status]}`}
            {contract?.contractDate && ` · ${shortDate(contract.contractDate)}`}
          </small>
        )}
      </th>
      <td>
        {!contract ? (
          <span className="nut-hint">{canEdit ? "눌러서 입력" : "금액 없음"}</span>
        ) : contract.supply === 0 && contract.status !== "cancelled" ? (
          <span className="nut-negative">{contract.personal ? "인원 입력 필요" : "공급가액 입력 필요"}</span>
        ) : (
          <>
            {money(contract.supply)}
            {contract.personal && contract.memberCount ? (
              <small>
                인당 {money(Math.round(contract.supply / contract.memberCount))} × {contract.memberCount}명
              </small>
            ) : null}
          </>
        )}
      </td>
      <td>{contract ? contract.personal ? <span className="nut-hint">없음</span> : money(contract.vat) : blank}</td>
      <td>{contract ? money(contract.received) : blank}</td>
      <td className={contract?.toReceive ? undefined : "nut-hint"}>
        {contract ? money(contract.toReceive) : blank}
        {contract?.personal && <small>학회 몫</small>}
      </td>
      <td>
        {team ? (
          <>
            {money(team.supportSpent + team.technicalSpent)} /{" "}
            {money(team.supportBudget + team.technicalBudget)}
            <small>사용 / 예산</small>
          </>
        ) : (
          blank
        )}
      </td>
      <td>
        {contract?.personal ? (
          <span className="nut-hint">기업이 뗌</span>
        ) : contract ? (
          money(contract.withholding)
        ) : (
          blank
        )}
        {contract && contract.payout > 0 && <small>{contract.payoutMonth.replace("-", ".")} 지급</small>}
      </td>
    </tr>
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
          incomeLineId: null,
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
  const scheduled = value.schedule.reduce((total, row) => total + row.supply, 0);
  const share = data.contractRules.share[value.type];
  const payout = value.supplyAmount - Math.round((value.supplyAmount * share) / 100);
  // 새 금액은 금액을 꼭 적는다(개인 계약은 인당 금액과 인원).
  const needsSupply = !contract && !out.supplyAmount;
  // 이 금액에 이을 수 있는 거래: 다른 금액에 안 이은 것. 수입은 선입금·잔금, 지출은 용역비·원천세·부가세.
  const linkable = data.ledger.filter(
    (entry) => !entry.contractId || entry.contractId === contract?.id,
  );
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
          {PERSONAL_CHIP}
          <small>기업이 팀원 개인마다 계약하고 3.3%를 떼서 줬습니다. 부가세·원천세가 없습니다.</small>
        </span>
        <Switch checked={personal} onChange={(next) => set({ personal: next })} />
      </label>
      {personal ? (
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
              부가세 {money(Math.round(value.supplyAmount * 0.1))} · 합계{" "}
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
            <small>분기로 정해집니다(2·4Q 정규, 1·3Q 방학, Side 사이드). 다르면 고르세요.</small>
          </label>
        </>
      )}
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
        <>
          <label>
            용역비 지급 달
            <Input
              type="month"
              value={value.payoutMonth ?? ""}
              onChange={(event) => set({ payoutMonth: event.target.value || null })}
            />
            <small>비우면 반기 말 달. 원천세는 이 달 지급분으로 잡힙니다.</small>
          </label>
          {members}
        </>
      )}
      <label>
        수입 계획 줄
        <Select
          allowClear
          placeholder="없음"
          value={value.incomeLineId ?? undefined}
          options={data.incomeLines.map((line) => ({ value: line.id, label: line.name }))}
          onChange={(incomeLineId) => set({ incomeLineId: incomeLineId ?? null })}
        />
        <small>고르면 예상 잔액에서 그 줄 대신 이 프로젝트 금액으로 셉니다.</small>
      </label>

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
                    date: value.contractDate ?? data.period.end,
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
              : "비우면 계약일(없으면 반기 말)에 전액 청구한다고 봅니다. 선입금·잔금으로 나눠 받으면 나눠 적으세요."}
          </small>
        </fieldset>
      )}

      <label className="nut-inline-form__wide">
        이은 거래
        <Select
          mode="multiple"
          optionFilterProp="label"
          placeholder={personal ? "학회 몫으로 들어온 거래를 고르세요" : "선입금·잔금, 용역비·원천세 지급 거래를 고르세요"}
          value={value.ledgerIds}
          options={linkable.map((entry) => ({
            value: entry.id,
            label: `${entry.type === "income" ? "입금" : "지급"} ${shortDate(entry.date)} ${entry.detail} ${money(entry.income || entry.expense)}`,
          }))}
          onChange={(ledgerIds) => set({ ledgerIds })}
        />
        <small>입금은 받은 돈, 지급은 이 프로젝트로 이미 나간 돈(용역비·원천세·부가세)으로 셉니다.</small>
      </label>
      <label className="nut-inline-form__wide">
        메모
        <Input value={value.note ?? ""} onChange={(event) => set({ note: event.target.value || null })} />
      </label>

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
