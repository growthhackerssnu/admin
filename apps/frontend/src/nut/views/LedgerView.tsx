import { Input, InputNumber, Popconfirm, Segmented, Select } from "antd";
import { ArrowDownLeft, ArrowUpRight, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { RoundAvatar } from "@/components/ui/person-avatar";
import { loadDirectory, usePersonPhoto } from "@/lib/PersonLink";
import { PersonSelect, type PersonOption } from "@/components/ui/person-select";
import { AppButton as Button } from "@/components/ui/app-button";
import { claimApi, ledgerApi, type LedgerInput } from "../api";
import {
  BucketName,
  dateLabel,
  defaultDate,
  money,
  payMethodChipClass,
  payMethodLabel,
  payMethodOptions,
  pickCategory,
  defaultTeamId,
  signed,
  taxClassLabel,
  taxClassFor,
  teamsFor,
  teamTarget,
  contractsFor,
  useNut, labelSearch } from "../shared";
import { rankedCategories, suggestCategories, withSuggested } from "../suggest";
import { SuggestedCategories } from "../shared";
import type { FinanceOverview, LedgerEntry, PayMethod, ProjectContract, TaxClass } from "../types";

type Draft = Omit<LedgerInput, "taxClass" | "amount"> & {
  amount: number | null;
};

function emptyDraft(date: string): Draft {
  return {
    date,
    type: "expense",
    bucket: "",
    budgetNodeId: null,
    detail: "",
    amount: null,
    claimant: "",
    note: "",
    teamId: null,
    contractId: null,
  };
}

// 프로젝트 금액 고르기 칸: "볼라 · 5,500,000원 (남은 돈 …)".
function contractOptions(contracts: ProjectContract[], type: "income" | "expense") {
  return contracts.map((contract) => ({
    value: contract.id,
    label: `${contract.name.split(" · ")[0]} · ${
      type === "income"
        ? `받을 돈 ${money(contract.toReceive)}`
        : `용역비 ${money(Math.max(0, contract.payout - contract.paidOut))} 남음`
    }`,
  }));
}

// 거래 내역: 가계부처럼 날짜별로 묶어서 보여주고, 맨 위에서 바로 기록한다.
export default function LedgerView() {
  const { data, run } = useNut();
  const canEdit = data.viewer.canEdit;
  const [draft, setDraft] = useState<Draft>(() =>
    emptyDraft(defaultDate(data.period)),
  );
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  // 팀 지원비·기술 지원비·운영팀 지원비를 팀별로 본다. "none" = 팀을 안 고른 지원비 거래.
  const [team, setTeam] = useState<string | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const [type, setType] = useState<"all" | "income" | "expense">("all");

  const months = [...new Set(data.ledger.map((entry) => entry.month))].sort(
    (a, b) => a - b,
  );

  // 내용을 보고 고른 추천 항목(suggest.ts). 항목 칸 맨 위와 내용 아래 칩으로 보여 준다.
  const suggested = useMemo(
    () => suggestCategories(data, draft.type, draft.detail),
    [data, draft.type, draft.detail],
  );
  const pickDraft = (value: string) => {
    const picked = pickCategory(data, value);
    setDraft((current) => ({
      ...current,
      ...picked,
      teamId: defaultTeamId(data, picked.bucket) ?? null,
      contractId: null,
    }));
  };

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return data.ledger.filter(
      (entry) =>
        (type === "all" || entry.type === type) &&
        (!category || entry.bucket === category) &&
        (!month || entry.month === month) &&
        (!team ||
          (team === "none"
            ? !entry.teamId && Boolean(teamTarget(entry.bucket))
            : entry.teamId === team)) &&
        (!term ||
          [entry.detail, entry.bucket, entry.claimant, entry.note, teamName(data, entry)].some(
            (value) => value?.toLowerCase().includes(term),
          )),
    );
  }, [data, query, category, month, type, team]);
  // 팀 고르기: 이 반기 거래가 있는 팀만, 프로젝트 팀과 운영팀으로 나눠서.
  const teamOptions = useMemo(() => {
    const used = new Set(data.ledger.map((entry) => entry.teamId).filter(Boolean));
    const count = (id: string) => data.ledger.filter((entry) => entry.teamId === id).length;
    const option = (scope: "project" | "team") =>
      data.accountingSummaries
        .filter((row) => row.scope === scope && used.has(row.id))
        .map((row) => ({ value: row.id, label: `${row.name} (${count(row.id)})` }));
    const unassigned = data.ledger.filter((entry) => !entry.teamId && teamTarget(entry.bucket)).length;
    return [
      { label: "프로젝트 팀 (팀 지원비·기술 지원비)", options: option("project") },
      { label: "운영팀 지원비", options: option("team") },
      ...(unassigned ? [{ label: "그 밖", options: [{ value: "none", label: `팀 미지정 (${unassigned})` }] }] : []),
    ].filter((group) => group.options.length);
  }, [data]);

  const totals = filtered.reduce(
    (sum, entry) => ({
      income: sum.income + entry.income,
      expense: sum.expense + entry.expense,
    }),
    { income: 0, expense: 0 },
  );
  const filtering = Boolean(query || category || month || team || type !== "all");
  // 팀지원비·기술지원비·운영팀 지원비면 팀까지 골라야 프로젝트 화면의 팀 지원비와 맞는다.
  const needsTeam = teamsFor(data, draft.bucket).length > 0;
  const draftContracts = contractsFor(data, draft.type, draft.bucket, draft.budgetNodeId);
  const canSave =
    (!needsTeam || Boolean(draft.teamId)) &&
    draft.bucket &&
    draft.detail.trim() &&
    draft.amount &&
    draft.amount > 0 &&
    draft.date;

  async function add() {
    if (!canSave) return;
    setSaving(true);
    const ok = await run(
      () =>
        ledgerApi.create(data.period.id, {
          ...draft,
          amount: draft.amount!,
          taxClass: taxClassFor(draft.type),
        }),
      `${draft.detail} ${money(draft.amount!)}을 기록했습니다.`,
    );
    setSaving(false);
    if (ok)
      setDraft({
        ...emptyDraft(draft.date),
        type: draft.type,
        bucket: draft.bucket,
        budgetNodeId: draft.budgetNodeId,
      });
  }

  return (
    <div className="nut-ledger">
      {canEdit && (
        <form
          className="nut-quick-add"
          aria-label="거래 기록"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <Segmented
            value={draft.type}
            options={[
              { value: "expense", label: "지출" },
              { value: "income", label: "수입" },
            ]}
            onChange={(value) =>
              setDraft({
                ...draft,
                type: value as Draft["type"],
                bucket: "",
                budgetNodeId: null,
              })
            }
          />
          <Input
            type="date"
            aria-label="날짜"
            className="nut-quick-add__date"
            value={draft.date}
            min={data.period.start}
            max={data.period.end}
            onChange={(event) =>
              setDraft({ ...draft, date: event.target.value })
            }
          />
          <Select
            {...labelSearch}
            aria-label="항목"
            className="nut-quick-add__category"
            placeholder={
              draft.type === "expense" ? "어느 예산에서?" : "어떤 수입?"
            }
            value={draft.budgetNodeId ?? (draft.bucket || undefined)}
            options={withSuggested(rankedCategories(data, draft.type), suggested)}
            onChange={pickDraft}
          />
          {teamsFor(data, draft.bucket).length > 0 && (
            <Select
              aria-label="팀"
              className="nut-quick-add__team"
              placeholder="어느 팀?"
              value={draft.teamId ?? undefined}
              options={teamsFor(data, draft.bucket).map((team) => ({
                value: team.id,
                label: team.name,
              }))}
              onChange={(teamId) => setDraft({ ...draft, teamId })}
            />
          )}
          {draftContracts.length > 0 && (
            <Select
              allowClear
              aria-label="프로젝트"
              className="nut-quick-add__team"
              placeholder={draft.type === "income" ? "어느 프로젝트 돈?" : "어느 프로젝트 용역비?"}
              value={draft.contractId ?? undefined}
              options={contractOptions(draftContracts, draft.type)}
              onChange={(contractId) => setDraft({ ...draft, contractId: contractId ?? null })}
            />
          )}
          <Input
            aria-label="내용"
            className="nut-quick-add__detail"
            placeholder="내용 (예: 9월 MT 숙소 예약금)"
            value={draft.detail}
            onChange={(event) =>
              setDraft({ ...draft, detail: event.target.value })
            }
          />
          <SuggestedCategories
            options={suggested}
            current={draft.budgetNodeId ?? draft.bucket}
            onPick={pickDraft}
          />
          <InputNumber
            aria-label="금액"
            className="nut-quick-add__amount"
            placeholder="금액"
            min={0}
            step={1000}
            value={draft.amount}
            formatter={(value) =>
              value ? Number(value).toLocaleString("ko-KR") : ""
            }
            parser={(value) => Number((value ?? "").replace(/[^\d]/g, ""))}
            addonAfter="원"
            onChange={(value) => setDraft({ ...draft, amount: value })}
          />
          <span className="nut-quick-add__claimant">
            <ClaimantSelect
              placeholder="청구인 (선택)"
              value={draft.claimant ?? ""}
              onChange={(claimant) => setDraft({ ...draft, claimant })}
            />
          </span>
          <Button
            type="primary"
            htmlType="submit"
            disabled={!canSave}
            loading={saving}
          >
            기록
          </Button>
        </form>
      )}

      <div className="nut-toolbar">
        <Input.Search
          allowClear
          className="nut-toolbar__search"
          placeholder="내용, 항목, 청구인, 팀으로 찾기"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Segmented
          value={type}
          options={[
            { value: "all", label: "전체" },
            { value: "expense", label: "지출" },
            { value: "income", label: "수입" },
          ]}
          onChange={(value) => setType(value as typeof type)}
        />
        <Select
          allowClear
          className="nut-toolbar__select"
          placeholder="모든 달"
          value={month ?? undefined}
          options={months.map((value) => ({ value, label: `${value}월` }))}
          onChange={(value) => setMonth(value ?? null)}
        />
        <Select
          allowClear
          {...labelSearch}
          className="nut-toolbar__select nut-toolbar__select--wide"
          placeholder="모든 항목"
          value={category ?? undefined}
          options={[...new Set(data.ledger.map((entry) => entry.bucket))].map(
            (value) => ({ value, label: value }),
          )}
          onChange={(value) => setCategory(value ?? null)}
        />
        {teamOptions.length > 0 && (
          <Select
            allowClear
            {...labelSearch}
            aria-label="팀"
            className="nut-toolbar__select nut-toolbar__select--wide"
            placeholder="모든 팀"
            value={team ?? undefined}
            options={teamOptions}
            onChange={(value) => setTeam(value ?? null)}
          />
        )}
      </div>

      <p className="nut-summary-line" aria-live="polite">
        {filtering
          ? `찾은 거래 ${filtered.length}건`
          : `이번 반기 거래 ${filtered.length}건`}{" "}
        · 수입 <b>{money(totals.income)}</b> · 지출{" "}
        <b>{money(totals.expense)}</b>
        {filtering && (
          <Button
            type="link"
            onClick={() => {
              setQuery("");
              setCategory(null);
              setTeam(null);
              setMonth(null);
              setType("all");
            }}
          >
            조건 지우기
          </Button>
        )}
      </p>

      <LedgerDays
        entries={filtered}
        empty={filtering ? "조건에 맞는 거래가 없습니다." : "이 반기에는 아직 거래가 없습니다."}
      />
    </div>
  );
}

const teamName = (data: FinanceOverview, entry: LedgerEntry) =>
  entry.teamId ? data.accountingSummaries.find((team) => team.id === entry.teamId)?.name : undefined;

// 거래 목록: 날짜별로 묶고 최근 날짜가 위. 줄을 누르면 그 자리에서 고친다.
// 거래 내역 탭과 프로젝트 탭의 팀별 사용 내역이 같이 쓴다(같은 줄, 같은 모양).
export function LedgerDays({ entries, empty }: { entries: LedgerEntry[]; empty: string }) {
  const { data } = useNut();
  const [editing, setEditing] = useState<string | null>(null);
  const groups = useMemo(() => {
    const byDate = new Map<string, LedgerEntry[]>();
    [...entries]
      .reverse()
      .forEach((entry) =>
        byDate.set(entry.date, [...(byDate.get(entry.date) ?? []), entry]),
      );
    return [...byDate];
  }, [entries]);
  if (groups.length === 0) return <p className="nut-empty">{empty}</p>;
  return (
    <div className="nut-days">
      {groups.map(([date, rows]) => {
        const net = rows.reduce((sum, entry) => sum + entry.income - entry.expense, 0);
        return (
          <section key={date} className="nut-day">
            <header className="nut-day__head">
              <h3>{dateLabel(date)}</h3>
              <span>{signed(net)}</span>
            </header>
            <ul className="nut-list">
              {rows.map((entry) =>
                editing === entry.id ? (
                  <LedgerEditor key={entry.id} entry={entry} onDone={() => setEditing(null)} />
                ) : (
                  <LedgerRow key={entry.id} entry={entry} canEdit={data.viewer.canEdit} onEdit={() => setEditing(entry.id)} />
                ),
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

// 거래 한 줄: 청구인 사진(없으면 수입·지출 표시) · 내용 · 항목·팀·청구인 · 금액·잔액.
export function LedgerRow({ entry, canEdit, onEdit }: { entry: LedgerEntry; canEdit: boolean; onEdit: () => void }) {
  const { data } = useNut();
  const claim = data.claims.find((item) => item.id === entry.claimId);
  const photo = usePersonPhoto(entry.claimant || undefined, claim?.claimantPhoto);
  return (
    <li>
      <EntryShell canEdit={canEdit} onEdit={onEdit} label={`${entry.detail} 수정`}>
        <span className="nut-entry__thumb">
          {entry.claimant ? (
            <RoundAvatar src={photo} size={32} name={entry.claimant} />
          ) : (
            <span className={`nut-entry__kind nut-entry__kind--${entry.type}`} aria-hidden>
              {entry.type === "income" ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
            </span>
          )}
        </span>
        <span className="nut-entry__main">
          <span className="nut-entry__title">
            <strong>{entry.detail}</strong>
            <CardChip claimId={entry.claimId} />
          </span>
          <span>
            <BucketName row={entry} />
            {entry.teamId ? ` · ${teamName(data, entry) ?? ""}` : ""}
            {!entry.teamId && teamTarget(entry.bucket) ? <span className="nut-negative"> · 팀 미지정</span> : null}
            {entry.claimant ? ` · ${entry.claimant}` : ""}
            {entry.note ? ` · ${entry.note}` : ""}
          </span>
        </span>
        <span className="nut-entry__end">
          <span className={"nut-amount nut-amount--" + entry.type}>
            {signed(entry.type === "income" ? entry.amount : -entry.amount)}
          </span>
          <span className="nut-entry__balance">잔액 {money(entry.balance)}</span>
        </span>
      </EntryShell>
      <ClaimThreadLink claimId={entry.claimId} />
    </li>
  );
}

// 고칠 수 있으면 눌러서 여는 버튼, 아니면 그냥 줄.
export function EntryShell({
  canEdit,
  onEdit,
  label,
  children,
}: {
  canEdit: boolean;
  onEdit: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return canEdit ? (
    <button
      type="button"
      className="nut-entry"
      onClick={onEdit}
      aria-label={label}
    >
      {children}
    </button>
  ) : (
    <div className="nut-entry nut-entry--static">{children}</div>
  );
}

function LedgerEditor({
  entry,
  onDone,
}: {
  entry: LedgerEntry;
  onDone: () => void;
}) {
  const { data, run } = useNut();
  const [value, setValue] = useState({
    date: entry.date,
    bucket: entry.bucket,
    budgetNodeId: entry.budgetNodeId ?? null,
    detail: entry.detail,
    amount: entry.amount,
    claimant: entry.claimant ?? "",
    note: entry.note ?? "",
    teamId: entry.teamId ?? null,
    contractId: entry.contractId ?? null,
    taxClass: entry.taxClass,
  });
  const suggested = useMemo(
    () => suggestCategories(data, entry.type, value.detail),
    [data, entry.type, value.detail],
  );
  const pickValue = (picked: string) => {
    const next = pickCategory(data, picked);
    setValue((current) => ({
      ...current,
      ...next,
      teamId: defaultTeamId(data, next.bucket) ?? null,
      contractId: null,
    }));
  };
  // 청구서에서 온 행은 결제 수단(법인카드/개인카드/법인계좌이체)을 여기서 고친다. 값은 청구서에 있다.
  const claim = data.claims.find((item) => item.id === entry.claimId);
  const [payMethod, setPayMethod] = useState(claim?.payMethod);
  const teams = teamsFor(data, value.bucket);
  const contracts = contractsFor(data, entry.type, value.bucket, value.budgetNodeId);

  return (
    <li className="nut-entry-editor">
      <div className="nut-entry-editor__fields">
        <label>
          날짜
          <Input
            type="date"
            value={value.date}
            onChange={(event) =>
              setValue({ ...value, date: event.target.value })
            }
          />
        </label>
        <label>
          항목
          <Select
            {...labelSearch}
            value={value.budgetNodeId ?? value.bucket}
            options={withSuggested(rankedCategories(data, entry.type), suggested)}
            onChange={pickValue}
          />
          <SuggestedCategories
            options={suggested}
            current={value.budgetNodeId ?? value.bucket}
            onPick={pickValue}
          />
          {entry.bucketRecorded && (
            <small className="nut-hint">
              기록 당시 이름: {entry.bucketRecorded}
            </small>
          )}
        </label>
        <label className="nut-entry-editor__wide">
          내용
          <Input
            value={value.detail}
            onChange={(event) =>
              setValue({ ...value, detail: event.target.value })
            }
          />
        </label>
        <label>
          금액
          <InputNumber
            min={0}
            value={value.amount}
            addonAfter="원"
            formatter={(amount) =>
              amount ? Number(amount).toLocaleString("ko-KR") : ""
            }
            parser={(amount) => Number((amount ?? "").replace(/[^\d]/g, ""))}
            onChange={(amount) => setValue({ ...value, amount: amount ?? 0 })}
          />
        </label>
        {teams.length > 0 && (
          <label>
            팀
            <Select
              placeholder="어느 팀?"
              value={value.teamId ?? undefined}
              options={teams.map((team) => ({
                value: team.id,
                label: team.name,
              }))}
              onChange={(teamId) => setValue({ ...value, teamId })}
            />
          </label>
        )}
        {(contracts.length > 0 || value.contractId) && (
          <label>
            {entry.type === "income" ? "프로젝트 수입" : "프로젝트 용역비"}
            <Select
              allowClear
              placeholder="어느 프로젝트?"
              value={value.contractId ?? undefined}
              options={contractOptions(
                contracts.length
                  ? contracts
                  : [...data.contracts, ...(data.incomingContracts ?? [])].filter((c) => c.id === value.contractId),
                entry.type,
              )}
              onChange={(contractId) => setValue({ ...value, contractId: contractId ?? null })}
            />
          </label>
        )}
        <label>
          세금 분류
          <Select
            value={value.taxClass}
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
            onChange={(taxClass) => setValue({ ...value, taxClass })}
          />
        </label>
        {claim && (
          <label>
            결제 수단
            <Segmented
              block
              value={payMethod}
              options={payMethodOptions}
              onChange={(method) => setPayMethod(method as PayMethod)}
            />
          </label>
        )}
        <label>
          청구인
          <ClaimantSelect
            value={value.claimant}
            onChange={(claimant) => setValue({ ...value, claimant })}
          />
        </label>
        <label className="nut-entry-editor__wide">
          메모
          <Input
            value={value.note}
            onChange={(event) =>
              setValue({ ...value, note: event.target.value })
            }
          />
        </label>
      </div>
      <div className="nut-entry-editor__actions">
        <Popconfirm
          title="이 거래를 삭제할까요?"
          description={
            entry.claimId
              ? "청구서로 지급한 거래입니다. 지우면 청구서는 '승인'으로 돌아갑니다."
              : "지운 거래는 되돌릴 수 없습니다."
          }
          okText="삭제"
          cancelText="그대로 두기"
          okButtonProps={{ danger: true }}
          onConfirm={async () => {
            if (
              await run(() => ledgerApi.remove(entry.id), "거래를 삭제했습니다.")
            )
              onDone();
          }}
        >
          <Button type="text" danger icon={<Trash2 size={14} aria-hidden />} aria-label="삭제" title="삭제" />
        </Popconfirm>
        <span className="nut-spacer" />
        <Button onClick={onDone}>취소</Button>
        <Button
          type="primary"
          disabled={!value.detail.trim() || !value.bucket}
          onClick={async () => {
            if (
              await run(async () => {
                if (claim && payMethod && payMethod !== claim.payMethod)
                  await claimApi.setCard(claim.id, payMethod);
                return ledgerApi.update(entry.id, value);
              }, "거래를 고쳤습니다.")
            )
              onDone();
          }}
        >
          저장
        </Button>
      </div>
    </li>
  );
}

// 청구서에서 온 행이 법인카드인지 개인 카드인지(직접 적은 행은 모르니 칩이 없다).
function CardChip({ claimId }: { claimId?: string }) {
  const { data } = useNut();
  const claim = data.claims.find((item) => item.id === claimId);
  if (!claim) return null;
  return (
    <span className={payMethodChipClass(claim.payMethod)}>
      {payMethodLabel[claim.payMethod]}
    </span>
  );
}

function ClaimThreadLink({ claimId }: { claimId?: string }) {
  const { data } = useNut();
  const link = data.claims.find((item) => item.id === claimId)?.slackLink;
  return link ? (
    <a className="nut-entry__link" href={link} target="_blank" rel="noreferrer">
      Slack 스레드 (영수증)
    </a>
  ) : null;
}

// 청구인: 이 반기 acting 기수(운영 기수·신입 기수)에서 고른다(출석·담당자 칸과 같은 사진 칩).
// 거래에는 이름만 저장한다. 명단에 없는 이름(지난 기수·외부인)으로 적힌 거래도 그 이름이 보인다.
function ClaimantSelect({
  value,
  onChange,
  placeholder = "이름으로 검색",
}: {
  value: string;
  onChange: (name: string) => void;
  placeholder?: string;
}) {
  const { data } = useNut();
  const [people, setPeople] = useState<PersonOption[] | null>(null);
  const cohorts = [data.period.operatingCohort, data.period.operatingCohort + 1];
  useEffect(() => {
    let alive = true;
    void loadDirectory().then((byName) => {
      if (!alive) return;
      setPeople(
        [...byName.values()]
          .flat()
          .filter((person, i, all) => cohorts.includes(person.cohort) && all.findIndex((o) => o.name === person.name) === i)
          .sort((a, b) => a.cohort - b.cohort || a.name.localeCompare(b.name, "ko"))
          .map((person) => ({
            id: person.name,
            name: person.name,
            photo: person.profileImageUrl,
            hint: `${person.cohort}기`,
          })),
      );
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.period.operatingCohort]);
  const list = people ?? [];
  const options =
    value && !list.some((person) => person.id === value)
      ? [{ id: value, name: value }, ...list]
      : list;
  return (
    <PersonSelect
      people={options}
      loading={people === null}
      value={value || null}
      placeholder={placeholder}
      onChange={(name) => onChange(name ?? "")}
    />
  );
}
