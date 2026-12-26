import { ConfirmDialog } from "@/components/ui/confirmation-dialog";
import { LiveNumber } from "@/components/ui/live-number";
import { ArrowDownLeft, ArrowUpRight, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { RoundAvatar } from "@/components/ui/person-avatar";
import { loadDirectory } from "@/lib/PersonLink";
import { PersonSelect, type PersonOption } from "@/components/ui/person-select";
import { AppButton as Button } from "@/components/ui/app-button";
import { Input } from "@/components/ui/input";
import { claimApi, ledgerApi, type LedgerInput } from "../api";
import {
  BucketName,
  dateLabel,
  budgetPeriodOptions,
  today,
  usePeriodOverview,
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
  contractOptions,
  contractsFor,
  isPayroll,
  useNut, Choice, LabelSelect, NumberInput, PlainSelect, SearchInput, byOpsTeamOrder } from "../shared";
import { rankedCategories, suggestCategories, withSuggested } from "../suggest";
import { SuggestedCategories, UNLINKED_PROJECT, projectLineKey, projectLineOf } from "../shared";
import type { FinanceOverview, LedgerEntry, PayMethod, TaxClass } from "../types";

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
    claimantPersonId: null,
    note: "",
    teamId: null,
    contractId: null,
  };
}

// 거래 내역: 가계부처럼 날짜별로 묶어서 보여주고, 맨 위에서 바로 기록한다.
export default function LedgerView() {
  const { data, run } = useNut();
  const canEdit = data.viewer.canEdit;
  const [draft, setDraft] = useState<Draft>(() =>
    emptyDraft(today()),
  );
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  // 예산 탭에서 항목을 눌러 왔을 때(?node=): 그 항목과 하위 항목으로 기록된 거래. 항목 칸에 그 이름으로 보인다.
  const [node, setNode] = useState<string | null>(() => {
    const id = new URLSearchParams(window.location.search).get("node");
    return id && data.budgetTree.some((item) => item.id === id) ? id : null;
  });
  // 예산의 프로젝트 하위 줄(?line=)이나 인건비 묶음(?group=)을 눌러 왔으면 그 항목 거래 중 그 프로젝트 것만.
  const [linePick] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return { line: params.get("line"), group: params.get("group") };
  });
  // 수입 계획에서 눌러 왔으면(?income=이름…&label=, ?contract=) 그 수입 거래만. 들어온 돈과 같은 규칙(같은 이름의 수입),
  // 프로젝트 줄은 그 계약에 이은 입금 거래.
  const [incomePick, setIncomePick] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const names = params.getAll("income");
    const contract = params.get("contract");
    if (!names.length && !contract) return null;
    const label = params.get("label") ?? names[0] ?? "";
    return { names: new Set(names), contract, label };
  });
  const clearNode = () => {
    setNode(null);
    setIncomePick(null);
    const params = new URLSearchParams(window.location.search);
    ["node", "line", "group", "income", "contract", "label"].forEach((key) => params.delete(key));
    window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
  };
  const nodeScope = useMemo(() => {
    if (!node) return null;
    const ids = new Set([node]);
    // 트리는 부모가 자식보다 앞에 온다는 보장이 없어서 더 늘지 않을 때까지 돈다.
    for (let size = 0; size !== ids.size; ) {
      size = ids.size;
      data.budgetTree.forEach((item) => item.parentId && ids.has(item.parentId) && ids.add(item.id));
    }
    const names = new Set(data.budgetTree.filter((item) => ids.has(item.id)).map((item) => item.name));
    const picked = data.budgetTree.find((item) => item.id === node)!;
    // 프로젝트 하위 줄로 좁히기: 미연결 줄은 후보에서 빼고 서버와 같은 규칙으로 거래의 줄을 찾는다.
    const all = picked.projectLines ?? [];
    const lines = all.filter((line) => line.contractId || line.name !== UNLINKED_PROJECT);
    const line = linePick.line ? all.find((item) => projectLineKey(item) === linePick.line) : undefined;
    const group = linePick.group && all.some((item) => item.group === linePick.group) ? linePick.group : null;
    const inLine =
      line || group
        ? (entry: { contractId?: string; detail: string }) => {
            const own = projectLineOf(entry, lines);
            if (group) return own?.group === group;
            return line!.contractId || line!.name !== UNLINKED_PROJECT ? own === line : own === null;
          }
        : null;
    return { ids, names, name: line ? line.name : group ?? picked.name, inLine };
  }, [data.budgetTree, node, linePick]);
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
        // 예산 항목의 쓴 돈과 같은 규칙: 항목을 이은 거래는 그 항목으로, 잇지 않은 거래는 같은 이름으로 센다.
        (!nodeScope ||
          ((entry.budgetNodeId ? nodeScope.ids.has(entry.budgetNodeId) : nodeScope.names.has(entry.bucket)) &&
            (!nodeScope.inLine || nodeScope.inLine(entry)))) &&
        (!incomePick ||
          (entry.type === "income" &&
            (incomePick.contract ? entry.contractId === incomePick.contract : incomePick.names.has(entry.bucket)))) &&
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
  }, [data, query, category, nodeScope, incomePick, month, type, team]);
  // 팀 고르기: 이 반기 거래가 있는 팀만, 프로젝트 팀과 운영팀으로 나눠서.
  const teamOptions = useMemo(() => {
    const used = new Set(data.ledger.map((entry) => entry.teamId).filter(Boolean));
    const count = (id: string) => data.ledger.filter((entry) => entry.teamId === id).length;
    const option = (scope: "project" | "team") =>
      data.accountingSummaries
        .filter((row) => row.scope === scope && used.has(row.id))
        .sort((a, b) => (scope === "team" ? byOpsTeamOrder(a, b) : 0))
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
  const filtering = Boolean(query || category || node || incomePick || month || team || type !== "all");
  // 팀지원비·기술지원비·운영팀 지원비면 팀까지 골라야 프로젝트 화면의 팀 지원비와 맞는다.
  const needsTeam = teamsFor(data, draft.bucket).length > 0;
  const draftContracts = contractsFor(data, draft.type, draft.bucket, draft.budgetNodeId);
  // 인건비 지출은 팀 지원비처럼 프로젝트를 꼭 고른다.
  const needsContract = draft.type === "expense" && draftContracts.length > 0 && isPayroll(data, draft.bucket, draft.budgetNodeId);
  const canSave =
    (!needsTeam || Boolean(draft.teamId)) &&
    (!needsContract || Boolean(draft.contractId)) &&
    (draft.type !== "expense" || Boolean(draft.payMethod)) &&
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
          payMethod: draft.type === "expense" ? draft.payMethod : undefined,
        }),
      `${draft.detail} ${money(draft.amount!)}을 기록했어요.`,
    );
    setSaving(false);
    if (ok)
      setDraft({
        ...emptyDraft(draft.date),
        type: draft.type,
        bucket: draft.bucket,
        budgetNodeId: draft.budgetNodeId,
        payMethod: draft.payMethod,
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
          <Choice<Draft["type"]>
            value={draft.type}
            options={[
              { value: "expense", label: "지출" },
              { value: "income", label: "수입" },
            ]}
            onChange={(value) =>
              setDraft({
                ...draft,
                type: value,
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
            onChange={(event) =>
              setDraft({ ...draft, date: event.target.value })
            }
          />
          <LabelSelect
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
            <PlainSelect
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
            <PlainSelect
              aria-label="프로젝트"
              className="nut-quick-add__team"
              placeholder={draft.type === "income" ? "어느 프로젝트 돈?" : "어느 프로젝트 용역비?"}
              value={draft.contractId ?? undefined}
              options={contractOptions(draftContracts, draft.type)}
              onChange={(contractId) => setDraft({ ...draft, contractId })}
              onClear={needsContract ? undefined : () => setDraft({ ...draft, contractId: null })}
            />
          )}
          {draft.type === "expense" && (
            <PlainSelect
              aria-label="결제 수단"
              className="nut-quick-add__team"
              placeholder="결제 수단"
              value={draft.payMethod}
              options={payMethodOptions}
              onChange={(payMethod) => setDraft({ ...draft, payMethod: payMethod as PayMethod })}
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
          <NumberInput
            integer
            min={0}
            aria-label="금액"
            className="nut-quick-add__amount"
            placeholder="금액"
            step={1000}
            value={draft.amount}
            suffix="원"
            onChange={(value) => setDraft({ ...draft, amount: value })}
          />
          <span className="nut-quick-add__claimant">
            <ClaimantSelect
              placeholder="청구인 (선택)"
              value={{ personId: draft.claimantPersonId, name: draft.claimant }}
              onChange={(picked) => setDraft({ ...draft, ...picked })}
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
        <SearchInput
          className="nut-toolbar__search"
          placeholder="내용, 항목, 청구인, 팀으로 찾기"
          value={query}
          onChange={setQuery}
        />
        <Choice<typeof type>
          value={type}
          options={[
            { value: "all", label: "전체" },
            { value: "expense", label: "지출" },
            { value: "income", label: "수입" },
          ]}
          onChange={setType}
        />
        <PlainSelect
          className="nut-toolbar__select"
          aria-label="달"
          placeholder="모든 달"
          value={month === null ? undefined : String(month)}
          options={months.map((value) => ({ value: String(value), label: `${value}월` }))}
          onChange={(value) => setMonth(Number(value))}
          onClear={() => setMonth(null)}
        />
        <LabelSelect
          className="nut-toolbar__select nut-toolbar__select--wide"
          aria-label="항목"
          placeholder="모든 항목"
          value={nodeScope ? `node:${node}` : incomePick ? "node:income" : (category ?? undefined)}
          options={[
            ...(nodeScope ? [{ value: `node:${node}`, label: nodeScope.name }] : []),
            ...(incomePick ? [{ value: "node:income", label: incomePick.label }] : []),
            ...[...new Set(data.ledger.map((entry) => entry.bucket))]
              .filter((value) => (!nodeScope || value !== nodeScope.name) && (!incomePick || value !== incomePick.label))
              .map((value) => ({ value, label: value })),
          ]}
          onChange={(value) => {
            if (value.startsWith("node:")) return;
            clearNode();
            setCategory(value);
          }}
          onClear={() => {
            clearNode();
            setCategory(null);
          }}
        />
        {teamOptions.length > 0 && (
          <LabelSelect
            aria-label="팀"
            className="nut-toolbar__select nut-toolbar__select--wide"
            placeholder="모든 팀"
            value={team ?? undefined}
            options={teamOptions}
            onChange={setTeam}
            onClear={() => setTeam(null)}
          />
        )}
      </div>

      <p className="nut-summary-line" aria-live="polite">
        {filtering && <>찾은 거래 <LiveNumber value={filtered.length} unit="건" /> · </>}
        수입 <b><LiveNumber>{money(totals.income)}</LiveNumber></b> · 지출{" "}
        <b><LiveNumber>{money(totals.expense)}</LiveNumber></b>
        {filtering && (
          <Button
            type="link"
            onClick={() => {
              setQuery("");
              setCategory(null);
              clearNode();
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
        empty={filtering ? "조건에 맞는 거래가 없어요." : "이 반기에는 아직 거래가 없어요."}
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
  return (
    <li>
      <EntryShell canEdit={canEdit} onEdit={onEdit} label={`${entry.detail} 수정`}>
        <span className="nut-entry__thumb">
          {entry.claimant ? (
            <RoundAvatar src={entry.claimantPhoto} size={32} name={entry.claimant} />
          ) : (
            <span className={`nut-entry__kind nut-entry__kind--${entry.type}`} aria-hidden>
              {entry.type === "income" ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
            </span>
          )}
        </span>
        <span className="nut-entry__main">
          <span className="nut-entry__title">
            <strong>{entry.detail}</strong>
            <CardChip payMethod={entry.payMethod} />
            {entry.overseas !== undefined && (
              <span className="nut-card-chip">{entry.overseas ? "해외" : "국내"}</span>
            )}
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
          <span className="nut-entry__balance">잔액 <LiveNumber>{money(entry.balance)}</LiveNumber></span>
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
  const { data: viewing, run } = useNut();
  // 어느 반기 예산에서 나간 돈인지. 바꾸면 항목·팀·프로젝트를 그 반기 것에서 고른다.
  const [periodId, setPeriodId] = useState(viewing.period.id);
  const target = usePeriodOverview(periodId);
  const data = target ?? viewing;
  const periodOptions = budgetPeriodOptions(viewing, viewing.period.id);
  const [value, setValue] = useState({
    date: entry.date,
    bucket: entry.bucket,
    budgetNodeId: entry.budgetNodeId ?? null,
    detail: entry.detail,
    amount: entry.amount,
    claimant: entry.claimant ?? "",
    claimantPersonId: entry.claimantPersonId ?? null,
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
  // 지출의 결제 수단(법인카드/개인카드/법인계좌이체). 청구서에서 온 행은 청구서 값을, 직접 적은 행은 거래 값을 고친다.
  const claim = viewing.claims.find((item) => item.id === entry.claimId);
  const [payMethod, setPayMethod] = useState(claim?.payMethod ?? entry.payMethod);
  const [overseas, setOverseas] = useState(entry.overseas);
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
        {periodOptions.length > 1 && (
          <label>
            예산
            <PlainSelect
              value={periodId}
              options={periodOptions}
              onChange={(next) => {
                setPeriodId(next);
                setValue({
                  ...value,
                  ...(next === viewing.period.id
                    ? { bucket: entry.bucket, budgetNodeId: entry.budgetNodeId ?? null, teamId: entry.teamId ?? null, contractId: entry.contractId ?? null }
                    : { bucket: "", budgetNodeId: null, teamId: null, contractId: null }),
                });
              }}
            />
          </label>
        )}
        <label>
          항목
          <LabelSelect
            placeholder={entry.type === "expense" ? "어느 예산에서?" : "어떤 수입?"}
            disabled={!target}
            value={value.budgetNodeId ?? (value.bucket || undefined)}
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
          <NumberInput
            integer
            min={0}
            value={value.amount}
            suffix="원"
            onChange={(amount) => setValue({ ...value, amount: amount ?? 0 })}
          />
        </label>
        {teams.length > 0 && (
          <label>
            팀
            <PlainSelect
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
            <PlainSelect
              placeholder="어느 프로젝트?"
              value={value.contractId ?? undefined}
              options={contractOptions(
                contracts.length
                  ? contracts
                  : [...data.contracts, ...(data.incomingContracts ?? [])].filter((c) => c.id === value.contractId),
                entry.type,
              )}
              onChange={(contractId) => setValue({ ...value, contractId })}
              onClear={() => setValue({ ...value, contractId: null })}
            />
          </label>
        )}
        <label>
          세금 분류
          <PlainSelect<TaxClass>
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
        {(claim || entry.type === "expense") && (
          <label>
            결제 수단
            <Choice<PayMethod>
              block
              value={payMethod}
              options={payMethodOptions}
              onChange={setPayMethod}
            />
          </label>
        )}
        {entry.overseas !== undefined && (
          <label>
            서비스
            <Choice<"domestic" | "overseas">
              block
              value={overseas ? "overseas" : "domestic"}
              options={[
                { value: "domestic", label: "국내" },
                { value: "overseas", label: "해외", title: "해외 서비스는 부가세 매입세액 공제가 안 돼요" },
              ]}
              onChange={(next) => setOverseas(next === "overseas")}
            />
          </label>
        )}
        <label>
          청구인
          <ClaimantSelect
            value={{ personId: value.claimantPersonId, name: value.claimant }}
            onChange={(picked) => setValue({ ...value, ...picked })}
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
        <ConfirmDialog danger okText="삭제" cancelText="그대로 두기"
          title="이 거래를 삭제할까요?"
          description={
            entry.claimId
              ? "청구서로 지급한 거래예요. 지우면 청구서는 '승인'으로 돌아가요."
              : "지운 거래는 되돌릴 수 없어요."
          }
          onConfirm={async () => {
            if (
              await run(() => ledgerApi.remove(entry.id), "거래를 삭제했어요.")
            )
              onDone();
          }}
        >
          <Button type="text" danger icon={<Trash2 size={14} aria-hidden />} aria-label="삭제" title="삭제" />
        </ConfirmDialog>
        <span className="nut-spacer" />
        <Button onClick={onDone}>취소</Button>
        <Button
          type="primary"
          disabled={!target || !value.detail.trim() || !value.bucket || (periodId !== viewing.period.id && teams.length > 0 && !value.teamId)}
          onClick={async () => {
            if (
              await run(async () => {
                if (claim && payMethod && payMethod !== claim.payMethod)
                  await claimApi.setCard(viewing.period.id, claim.id, payMethod);
                return ledgerApi.update(entry.id, {
                  ...value,
                  ...(periodId !== viewing.period.id && { periodId }),
                  ...(!claim && payMethod && payMethod !== entry.payMethod && { payMethod }),
                  ...(overseas !== undefined && overseas !== entry.overseas && { overseas }),
                });
              }, periodId === viewing.period.id ? "거래를 고쳤어요." : `${data.period.operatingCohort}기 예산으로 옮겼어요.`)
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

// 지출의 결제 수단 칩. 청구서에서 온 행은 청구서 값, 직접 적은 행은 거래 값(예전에 적어 결제 수단이 없는 행은 칩이 없다).
function CardChip({ payMethod }: { payMethod?: PayMethod }) {
  if (!payMethod) return null;
  return <span className={payMethodChipClass(payMethod)}>{payMethodLabel[payMethod]}</span>;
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
// 거래에는 그핵드인 명단 ID를 저장한다(동명이인도 구별). 명단에 없는 이름(외부인)으로 적힌 거래는 그 이름이 보인다.
type ClaimantValue = { personId?: string | null; name?: string | null };
const UNLISTED = "name:";

function ClaimantSelect({
  value,
  onChange,
  placeholder = "이름으로 검색",
}: {
  value: ClaimantValue;
  onChange: (picked: { claimantPersonId: string | null; claimant: string }) => void;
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
          .filter((person) => cohorts.includes(person.cohort))
          .sort((a, b) => a.cohort - b.cohort || a.name.localeCompare(b.name, "ko"))
          .map((person) => ({
            id: person.notionPageId,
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
  // 지금 값이 목록 밖(지난 기수·명단에 없는 사람)이면 맨 위에 그대로 보인다.
  const current = value.personId || (value.name ? `${UNLISTED}${value.name}` : "");
  const options =
    current && !list.some((person) => person.id === current)
      ? [{ id: current, name: value.name || "이름 없음" }, ...list]
      : list;
  return (
    <PersonSelect
      people={options}
      loading={people === null}
      value={current || null}
      placeholder={placeholder}
      onChange={(id) => {
        const picked = options.find((person) => person.id === id);
        if (!id || !picked) onChange({ claimantPersonId: null, claimant: "" });
        else if (id.startsWith(UNLISTED)) onChange({ claimantPersonId: null, claimant: picked.name });
        else onChange({ claimantPersonId: id, claimant: picked.name });
      }}
    />
  );
}
