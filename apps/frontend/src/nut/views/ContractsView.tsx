import { Input, InputNumber, Popconfirm, Select } from "antd";
import { Fragment, useEffect, useState, type FocusEvent } from "react";
import { AppButton as Button } from "@/components/ui/app-button";
import { contractApi, type ContractInput } from "../api";
import { money, shortDate, useNut } from "../shared";
import type { ContractStatus, ContractType, ProjectContract, ProjectSuggestion } from "../types";

export const contractTypeLabel: Record<ContractType, string> = {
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

// 프로젝트 계약: 공급가액만 적으면 부가세·학회 몫·용역비·원천세가 계산되고,
// 예상 잔액(예산 탭)·부가세·원천징수세 탭에 자동으로 들어간다. 계산은 서버(src/nut/lib/contracts.ts).
export default function ContractsView() {
  const { data } = useNut();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  // '계약으로 추가'로 연 새 계약 폼의 초안.
  const [draft, setDraft] = useState<ProjectSuggestion["draft"]>(null);
  const projects = usePeriodProjects();
  const projectOf = (row: ProjectContract) =>
    projects.list?.find((project) => project.id === row.pastProjectId);
  const live = data.contracts.filter((row) => row.status !== "cancelled");
  const sum = (pick: (row: ProjectContract) => number) =>
    live.reduce((total, row) => total + pick(row), 0);
  const columns = 11;

  return (
    <div className="nut-contracts">
      <div className="nut-toolbar">
        <p className="nut-summary-line">
          공급가액 {money(sum((row) => row.supply))} · 받은 돈{" "}
          {money(sum((row) => row.received))} · 남은 돈{" "}
          <b>{money(sum((row) => row.toReceive))}</b> · 학회 몫{" "}
          {money(sum((row) => row.clubShare))}
        </p>
        <span className="nut-spacer" />
        {data.viewer.canEdit && (
          <Button
            onClick={() => {
              setDraft(null);
              setEditing("new");
            }}
          >
            계약 추가
          </Button>
        )}
      </div>
      <p className="nut-claims__intro">
        거래 내역은 들어온 돈(현금)만 압니다. 계약에 공급가액과 청구 일정을
        적으면 아직 안 들어온 돈까지 계산해서 예상 잔액·부가세·원천세에
        넣습니다. 선입금·잔금이 들어오면 계약의 '수정'에서 그 거래를 이으세요.
      </p>

      <PeriodProjects
        projects={projects}
        onAdd={(next) => {
          setDraft(next);
          setEditing("new");
        }}
      />

      <Rules />

      {editing === "new" && (
        <ContractForm
          key={draft?.pastProjectId ?? "new"}
          draft={draft}
          projects={projects.list ?? []}
          onDone={() => setEditing(null)}
        />
      )}

      <section className="nut-panel nut-accounts__table-wrap" aria-label="프로젝트 계약">
        {data.contracts.length === 0 ? (
          <p className="nut-empty">이 반기에 적은 계약이 없습니다.</p>
        ) : (
          <table className="nut-accounts__table nut-contracts__table">
            <thead>
              <tr>
                <th>프로젝트</th>
                <th>유형</th>
                <th>공급가액</th>
                <th>부가세</th>
                <th>합계</th>
                <th>받은 돈</th>
                <th>남은 돈</th>
                <th>학회 몫</th>
                <th>용역비</th>
                <th>원천세 (예상)</th>
                <th className="nut-accounts__actions">
                  <span className="nut-visually-hidden">관리</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.contracts.map((row) => (
                <Fragment key={row.id}>
                  <tr className={row.status === "cancelled" ? "nut-contracts__cancelled" : undefined}>
                    <th>
                      {row.name}
                      <small>
                        {statusLabel[row.status]}
                        {row.contractDate && ` · ${shortDate(row.contractDate)}`}
                        {row.memberCount ? ` · ${row.memberCount}명` : ""}
                      </small>
                      <ProjectLink project={projectOf(row)} />
                    </th>
                    <td>
                      <span className="nut-card-chip nut-card-chip--biz">
                        {contractTypeLabel[row.type]} {row.share}%
                      </span>
                    </td>
                    <td>
                      {row.supply === 0 && row.status !== "cancelled" ? (
                        <span className="nut-negative">공급가액 입력 필요</span>
                      ) : (
                        money(row.supply)
                      )}
                    </td>
                    <td>{money(row.vat)}</td>
                    <td>{money(row.total)}</td>
                    <td>{money(row.received)}</td>
                    <td className={row.toReceive ? undefined : "nut-hint"}>{money(row.toReceive)}</td>
                    <td>{money(row.clubShare)}</td>
                    <td>
                      {money(row.payout)}
                      {row.payout > 0 && <small>{row.payoutMonth.replace("-", ".")} 지급</small>}
                    </td>
                    <td>{money(row.withholding)}</td>
                    <td className="nut-accounts__actions">
                      {data.viewer.canEdit && (
                        <Button
                          type="text"
                          size="small"
                          onClick={() => setEditing(editing === row.id ? null : row.id)}
                        >
                          수정
                        </Button>
                      )}
                    </td>
                  </tr>
                  {editing === row.id && (
                    <tr>
                      <td colSpan={columns}>
                        <ContractForm
                          contract={row}
                          projects={projects.list ?? []}
                          onDone={() => setEditing(null)}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

// 이 반기 분기(하반기면 3Q·4Q)의 DH 프로젝트. 계약 연결 상태는 계약이 바뀔 때마다 다시 읽는다.
function usePeriodProjects() {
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
  }, [data.period.id, data.contracts]);
  return { list, error };
}

function ProjectLink({ project }: { project?: ProjectSuggestion }) {
  if (!project) return null;
  return (
    <small>
      <span className="nut-card-chip">{project.label}</span> {project.company}
      {project.notionPageId && (
        <>
          {" · "}
          <a href={`/projects/${project.notionPageId}`}>백서</a>
        </>
      )}
    </small>
  );
}

// 계약을 자동으로 만들지 않는다 — 공급가액은 사람이 적어야 해서 제안만 하고, 누르면 만든다.
function PeriodProjects({
  projects,
  onAdd,
}: {
  projects: ReturnType<typeof usePeriodProjects>;
  onAdd: (draft: NonNullable<ProjectSuggestion["draft"]>) => void;
}) {
  const { data, run } = useNut();
  const missing = (projects.list ?? []).filter((project) => project.draft);
  const contractName = (id: string) => data.contracts.find((row) => row.id === id)?.name;
  return (
    <section className="nut-panel" aria-labelledby="period-projects">
      <header className="nut-panel__head">
        <div>
          <h2 id="period-projects">이 반기 프로젝트</h2>
          <p className="nut-panel__sub">
            {data.period.label}에 속한 분기의 프로젝트입니다(DH 프로젝트 · 백서).
            계약이 없는 프로젝트는 이름·유형·상태·인원을 채워 추가합니다 —
            공급가액은 직접 적으세요.
          </p>
        </div>
        {data.viewer.canEdit && missing.length > 1 && (
          <Popconfirm
            title={`계약 없는 프로젝트 ${missing.length}개를 계약으로 추가할까요?`}
            description="공급가액은 비워 두고 만듭니다. 만든 뒤 '수정'에서 적으세요."
            okText="모두 추가"
            cancelText="그대로 두기"
            onConfirm={() =>
              run(
                () => contractApi.addProjects(data.period.id, missing.map((project) => project.id)),
                `계약 ${missing.length}건을 추가했습니다. 공급가액을 적으세요.`,
              )
            }
          >
            <Button>모두 추가</Button>
          </Popconfirm>
        )}
      </header>
      {projects.error ? (
        <p className="nut-negative">{projects.error}</p>
      ) : !projects.list ? (
        <p className="nut-hint">불러오는 중…</p>
      ) : projects.list.length === 0 ? (
        <p className="nut-empty">이 반기 분기에 등록된 프로젝트가 없습니다.</p>
      ) : (
        <table className="nut-accounts__table nut-contracts__table">
          <thead>
            <tr>
              <th>분기</th>
              <th>프로젝트</th>
              <th>계약</th>
            </tr>
          </thead>
          <tbody>
            {projects.list.map((project) => (
              <tr key={project.id}>
                <td>
                  <span className="nut-card-chip">{project.label}</span>
                </td>
                <th>
                  {project.company} · {project.title}
                  <small>
                    {project.memberCount ? `${project.memberCount}명` : "인원 미상"}
                    {project.notionPageId && (
                      <>
                        {" · "}
                        <a href={`/projects/${project.notionPageId}`}>백서</a>
                      </>
                    )}
                  </small>
                </th>
                <td>
                  {project.draft ? (
                    data.viewer.canEdit ? (
                      <Button size="small" onClick={() => onAdd(project.draft!)}>
                        계약으로 추가
                      </Button>
                    ) : (
                      <span className="nut-hint">계약 없음</span>
                    )
                  ) : (
                    <>
                      계약 있음
                      <small>{contractName(project.contractId!) ?? "다른 반기 계약"}</small>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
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

function ContractForm({
  contract,
  draft,
  projects,
  onDone,
}: {
  contract?: ProjectContract;
  draft?: ProjectSuggestion["draft"];
  projects: ProjectSuggestion[];
  onDone: () => void;
}) {
  const { data, run } = useNut();
  const [value, setValue] = useState<ContractInput>({
    id: contract?.id,
    name: contract?.name ?? draft?.name ?? "",
    type: contract?.type ?? draft?.type ?? "regular",
    status: contract?.status ?? draft?.status ?? "planned",
    supplyAmount: contract?.supply ?? 0,
    contractDate: contract?.contractDate ?? null,
    schedule: contract?.schedule ?? [],
    payoutMonth: contract?.payoutMonthInput ?? null,
    memberCount: contract?.memberCount ?? draft?.memberCount ?? null,
    incomeLineId: contract?.incomeLineId ?? null,
    note: contract?.note ?? null,
    pastProjectId: contract?.pastProjectId ?? draft?.pastProjectId ?? null,
    ledgerIds: data.ledger
      .filter((entry) => contract && entry.contractId === contract.id)
      .map((entry) => entry.id),
  });
  const set = (patch: Partial<ContractInput>) => setValue({ ...value, ...patch });
  const scheduled = value.schedule.reduce((total, row) => total + row.supply, 0);
  const share = data.contractRules.share[value.type];
  const payout = value.supplyAmount - Math.round((value.supplyAmount * share) / 100);
  // 이 계약에 이을 수 있는 거래: 다른 계약에 안 이은 것. 수입은 선입금·잔금, 지출은 용역비·원천세·부가세.
  // 이을 수 있는 프로젝트: 계약이 없는 것과 이 계약에 이은 것.
  const linkableProjects = projects.filter(
    (project) => !project.contractId || project.contractId === contract?.id,
  );
  // 프로젝트에서 만든 새 계약은 공급가액을 꼭 적는다.
  const needsSupply = !contract && Boolean(draft) && !value.supplyAmount;
  const linkable = data.ledger.filter(
    (entry) => !entry.contractId || entry.contractId === contract?.id,
  );

  return (
    <div className="nut-inline-form">
      <label>
        프로젝트 (회사)
        <Input value={value.name} onChange={(event) => set({ name: event.target.value })} />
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
      </label>
      <label>
        상태
        <Select value={value.status} options={options(statusLabel)} onChange={(status) => set({ status })} />
        {value.status === "cancelled" && <small>계산에서 뺍니다.</small>}
      </label>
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
        계약일
        <Input
          type="date"
          value={value.contractDate ?? ""}
          onChange={(event) => set({ contractDate: event.target.value || null })}
        />
      </label>
      <label>
        용역비 지급 달
        <Input
          type="month"
          value={value.payoutMonth ?? ""}
          onChange={(event) => set({ payoutMonth: event.target.value || null })}
        />
        <small>비우면 반기 말 달. 원천세는 이 달 지급분으로 잡힙니다.</small>
      </label>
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
      <label>
        DH 프로젝트
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="연결 안 함"
          value={value.pastProjectId ?? undefined}
          options={linkableProjects.map((project) => ({
            value: project.id,
            label: `${project.label} ${project.company} · ${project.title}`,
          }))}
          onChange={(pastProjectId) => set({ pastProjectId: pastProjectId ?? null })}
        />
        <small>비우면 연결을 풉니다. 이 반기 분기의 프로젝트만 고를 수 있습니다.</small>
      </label>
      <label>
        수입 계획 줄
        <Select
          allowClear
          placeholder="없음"
          value={value.incomeLineId ?? undefined}
          options={data.incomeLines.map((line) => ({ value: line.id, label: line.name }))}
          onChange={(incomeLineId) => set({ incomeLineId: incomeLineId ?? null })}
        />
        <small>고르면 예상 잔액에서 그 줄 대신 이 계약으로 셉니다.</small>
      </label>

      <fieldset className="nut-inline-form__wide nut-projection-fields">
        <legend>청구 일정 (세금계산서 발행일 · 공급가액)</legend>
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

      <label className="nut-inline-form__wide">
        이은 거래
        <Select
          mode="multiple"
          optionFilterProp="label"
          placeholder="선입금·잔금, 용역비·원천세 지급 거래를 고르세요"
          value={value.ledgerIds}
          options={linkable.map((entry) => ({
            value: entry.id,
            label: `${entry.type === "income" ? "입금" : "지급"} ${shortDate(entry.date)} ${entry.detail} ${money(entry.income || entry.expense)}`,
          }))}
          onChange={(ledgerIds) => set({ ledgerIds })}
        />
        <small>입금은 받은 돈, 지급은 이 계약으로 이미 나간 돈(용역비·원천세·부가세)으로 셉니다.</small>
      </label>
      <label className="nut-inline-form__wide">
        메모
        <Input value={value.note ?? ""} onChange={(event) => set({ note: event.target.value || null })} />
      </label>

      <div className="nut-form-actions">
        {contract && (
          <Popconfirm
            title={`'${contract.name}' 계약을 지울까요?`}
            description="이은 거래는 그대로 남고 연결만 풀립니다."
            okText="지우기"
            cancelText="그대로 두기"
            okButtonProps={{ danger: true }}
            onConfirm={async () => {
              if (await run(() => contractApi.remove(contract.id), "계약을 지웠습니다.")) onDone();
            }}
          >
            <Button type="text" danger>
              지우기
            </Button>
          </Popconfirm>
        )}
        <span className="nut-spacer" />
        <Button onClick={onDone}>취소</Button>
        <Button
          type="primary"
          disabled={!value.name.trim() || needsSupply}
          onClick={async () => {
            if (
              await run(
                () => contractApi.save(data.period.id, { ...value, name: value.name.trim() }),
                contract ? "계약을 고쳤습니다." : "계약을 추가했습니다.",
              )
            )
              onDone();
          }}
        >
          저장
        </Button>
      </div>
    </div>
  );
}
