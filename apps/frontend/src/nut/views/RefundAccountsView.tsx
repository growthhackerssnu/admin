import { ConfirmDialog } from "@/components/ui/confirmation-dialog";
import { EMAIL_ERROR, isEmailOrEmpty } from "@/lib/email";
import { Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import { PersonLink } from "../../lib/PersonLink";
import { toast } from "sonner";
import { useEffect, useMemo, useState } from "react";
import { AppButton as Button } from "@/components/ui/app-button";
import { Input } from "@/components/ui/input";
import { refundApi, type RefundAccountInput } from "../api";
import {
  buildRefundGroups,
  cohortLabel,
  cohortsNewestFirst,
  UNKNOWN_COHORT,
  type RefundCandidate,
  type RefundCohortGroup,
} from "../refundAccounts";
import { PlainSelect, SearchInput, useNut } from "../shared";
import type { RefundAccount } from "../types";

type Placeholder = RefundCohortGroup["placeholders"][number];

// 환급 계좌: Slack으로 들어온 청구서에 계좌가 없으면 여기서 청구인의 이메일(없으면 이름)로 찾아 채운다.
// 총무·admin만 이 탭을 본다.
// 활동 회원 중 계좌가 없는 사람은 빈 칸으로 미리 보여 준다(화면에만 있고, 계좌를 넣고 저장해야 행이 생긴다).
// '새 기수 불러오기'는 그핵드인 명단에서 고른 기수 사람들의 빈 칸을 더한다.
export default function RefundAccountsView() {
  const { data, run } = useNut();
  // 기수 전체 삭제를 묻는 중인 기수.
  const [removing, setRemoving] = useState<RefundCohortGroup | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [roster, setRoster] = useState<{
    members: RefundCandidate[];
    people: RefundCandidate[];
  }>({ members: [], people: [] });
  const [loaded, setLoaded] = useState<string[]>([]);
  const [picked, setPicked] = useState<string>();
  // 빈 칸에 입력 중인 계좌(placeholder key → 계좌).
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    refundApi
      .candidates()
      .then(setRoster)
      .catch((err) =>
        toast.error(
          err instanceof Error ? err.message : "회원 명단을 불러오지 못했습니다.",
        ),
      );
  }, []);

  const cohorts = useMemo(
    () => cohortsNewestFirst(roster.people),
    [roster.people],
  );
  const groups = useMemo(
    () =>
      buildRefundGroups(data.refundAccounts, [
        ...roster.members,
        ...roster.people.filter((p) => loaded.includes(cohortLabel(p.cohort))),
      ]),
    [data.refundAccounts, roster, loaded],
  );
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    const match = (values: (string | undefined | null)[]) =>
      !term || values.some((value) => value?.toLowerCase().includes(term));
    return groups
      .map((group) => ({
        group,
        accounts: group.accounts.filter((a) =>
          match([a.name, group.cohort, a.email]),
        ),
        placeholders: group.placeholders.filter((p) =>
          match([p.name, group.cohort, p.email]),
        ),
      }))
      .filter((g) => g.accounts.length + g.placeholders.length > 0);
  }, [groups, query]);

  function loadCohort() {
    const cohort = picked ?? cohorts[0];
    if (!cohort) return;
    setLoaded((prev) => (prev.includes(cohort) ? prev : [...prev, cohort]));
    const missing = buildRefundGroups(
      data.refundAccounts,
      roster.people.filter((p) => cohortLabel(p.cohort) === cohort),
    ).reduce((sum, g) => sum + g.placeholders.length, 0);
    if (missing === 0)
      toast.info(`${cohort}는 모두 계좌가 등록돼 있습니다.`);
  }

  async function saveDrafts(placeholders: Placeholder[]) {
    const ready = placeholders.filter((p) => drafts[p.key]?.trim());
    if (ready.length === 0) return;
    const inputs: RefundAccountInput[] = ready.map((p) => ({
      name: p.name,
      cohort: p.cohort === UNKNOWN_COHORT ? null : p.cohort,
      email: p.email ?? null,
      bankAccount: drafts[p.key]!.trim(),
    }));
    const ok = await run(
      () =>
        inputs.length === 1
          ? refundApi.save(data.period.id, inputs[0]!)
          : refundApi.createMany(data.period.id, inputs),
      inputs.length === 1
        ? `${inputs[0]!.name} 계좌를 저장했습니다.`
        : `계좌 ${inputs.length}개를 저장했습니다.`,
    );
    if (ok)
      setDrafts((prev) => {
        const next = { ...prev };
        ready.forEach((p) => delete next[p.key]);
        return next;
      });
  }

  const removingIds = removing?.accounts.map((account) => account.id) ?? [];

  return (
    <div className="nut-accounts">
      <p className="nut-claims__intro">
        Slack 청구서에 계좌가 없으면 청구인의 Slack 이메일로, 그것도 없으면
        이름으로 여기서 찾아 채웁니다. 총무·관리자만 볼 수 있습니다. 활동 중인
        회원은 계좌가 없어도 빈 칸으로 보이니 계좌만 넣으면 됩니다.
      </p>
      <div className="nut-toolbar">
        <SearchInput
          className="nut-toolbar__search"
          placeholder="이름, 기수, 이메일로 찾기"
          value={query}
          onChange={setQuery}
        />
        <span className="nut-spacer" />
        {cohorts.length > 0 && (
          <>
            <PlainSelect
              aria-label="불러올 기수"
              value={picked ?? cohorts[0]}
              onChange={setPicked}
              options={cohorts.map((cohort) => ({
                value: cohort,
                label: cohort,
              }))}
              triggerClassName="min-w-24"
            />
            <Button icon={<UserPlus size={14} aria-hidden />} onClick={loadCohort}>새 기수 불러오기</Button>
          </>
        )}
        <Button icon={<Plus size={14} aria-hidden />} onClick={() => setAdding(true)}>계좌</Button>
      </div>
      {adding && <AccountForm cohorts={cohorts} onDone={() => setAdding(false)} />}
      {visible.length === 0 ? (
        <p className="nut-empty">
          {query ? "찾는 사람이 없습니다." : "등록된 환급 계좌가 없습니다."}
        </p>
      ) : (
        // 기수별로 접고 편다(출석체크 표와 같은 모양).
        visible.map(({ group, accounts, placeholders }) => {
          const filled = placeholders.filter((p) => drafts[p.key]?.trim());
          return (
            <details
              key={group.cohort}
              className="nut-attendance__cohort"
              open
            >
              <summary>
                <strong>{group.cohort}</strong>
                <span>
                  계좌 {group.accounts.length}명
                  {group.placeholders.length > 0 &&
                    ` · 미입력 ${group.placeholders.length}명`}
                </span>
                <span className="nut-spacer" />
                {filled.length > 0 && (
                  <Button
                    size="small"
                    type="primary"
                    onClick={(event) => {
                      event.preventDefault();
                      void saveDrafts(filled);
                    }}
                  >
                    입력한 {filled.length}명 모두 저장
                  </Button>
                )}
                {group.accounts.length > 0 && (
                  <Button
                    size="small"
                    type="text"
                    danger
                    onClick={(event) => {
                      event.preventDefault();
                      setRemoving(group);
                      setRemoveOpen(true);
                    }}
                  >
                    이 기수 전체 삭제
                  </Button>
                )}
              </summary>
              <div className="nut-panel nut-accounts__table-wrap">
                <table className="nut-accounts__table">
                  <thead>
                    <tr>
                      <th scope="col">이름</th>
                      <th scope="col">기수</th>
                      <th scope="col">Slack 이메일</th>
                      <th scope="col">환급 계좌</th>
                      <th scope="col">
                        <span className="nut-visually-hidden">관리</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.map((account) => (
                      <AccountRow key={account.id} account={account} cohorts={cohorts} />
                    ))}
                    {placeholders.map((placeholder) => (
                      <PlaceholderRow
                        key={placeholder.key}
                        placeholder={placeholder}
                        value={drafts[placeholder.key] ?? ""}
                        onChange={(value) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [placeholder.key]: value,
                          }))
                        }
                        onSave={() => void saveDrafts([placeholder])}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          );
        })
      )}
      <ConfirmDialog danger cancelText="그대로 두기"
        open={removeOpen}
        onOpenChange={setRemoveOpen}
        title={`${removing?.cohort} 환급 계좌 ${removingIds.length}개를 모두 삭제할까요?`}
        description="지운 계좌는 되돌릴 수 없습니다. 활동 중인 회원은 빈 칸으로 다시 보입니다."
        okText={`${removingIds.length}개 모두 삭제`}
        onConfirm={() =>
          run(
            () => refundApi.removeMany(data.period.id, removingIds),
            `${removing?.cohort} 계좌 ${removingIds.length}개를 삭제했습니다.`,
          )
        }
      />
    </div>
  );
}

// 계좌가 아직 없는 사람: 이름·기수·이메일은 채워져 있고 계좌만 넣는다.
function PlaceholderRow({
  placeholder,
  value,
  onChange,
  onSave,
}: {
  placeholder: Placeholder;
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
}) {
  const cohort =
    placeholder.cohort === UNKNOWN_COHORT ? null : placeholder.cohort;
  return (
    <tr className="nut-accounts__placeholder">
      <th scope="row">
        <PersonLink avatar name={placeholder.name} cohort={cohort} />
      </th>
      <td>{cohort ?? "−"}</td>
      <td className="nut-accounts__email">
        {placeholder.email ?? <span className="nut-hint">이메일 없음</span>}
      </td>
      <td className="nut-accounts__bank">
        <Input
          className="h-8"
          aria-label={`${placeholder.name} 환급 계좌`}
          placeholder="예: 토스뱅크 1000-0000-0000"
          maxLength={100}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && onSave()}
        />
      </td>
      <td className="nut-accounts__actions">
        <Button size="small" disabled={!value.trim()} onClick={onSave}>
          저장
        </Button>
      </td>
    </tr>
  );
}

function AccountRow({ account, cohorts }: { account: RefundAccount; cohorts: string[] }) {
  const { data, run } = useNut();
  const [editing, setEditing] = useState(false);
  if (editing)
    return (
      <tr>
        <td colSpan={5}>
          <AccountForm account={account} cohorts={cohorts} onDone={() => setEditing(false)} />
        </td>
      </tr>
    );
  return (
    <tr>
      <th scope="row">
        <PersonLink avatar name={account.name} cohort={account.cohort} />
      </th>
      <td>{account.cohort ?? "−"}</td>
      <td className="nut-accounts__email">
        {account.email ?? <span className="nut-hint">이메일 없음</span>}
      </td>
      <td className="nut-accounts__bank">{account.bankAccount}</td>
      <td className="nut-accounts__actions">
        <Button
          type="text"
          size="small"
          aria-label={`${account.name} 계좌 수정`}
          title="수정"
          icon={<Pencil size={14} aria-hidden />}
          onClick={() => setEditing(true)}
        />
        <ConfirmDialog danger okText="삭제" cancelText="그대로 두기"
          title={`${account.name} 계좌를 삭제할까요?`}
          onConfirm={() =>
            void run(
              () => refundApi.remove(data.period.id, account.id),
              `${account.name} 계좌를 삭제했습니다.`,
            )
          }
        >
          <Button type="text" size="small" danger icon={<Trash2 size={14} aria-hidden />} aria-label="삭제" title="삭제" />
        </ConfirmDialog>
      </td>
    </tr>
  );
}

function AccountForm({
  account,
  cohorts,
  onDone,
}: {
  account?: RefundAccount;
  // 고를 수 있는 기수: 그핵드인 명단의 기수(새 기수가 등록되면 바로 생긴다).
  cohorts: string[];
  onDone: () => void;
}) {
  const { data, run } = useNut();
  const [value, setValue] = useState<RefundAccountInput>({
    id: account?.id,
    name: account?.name ?? "",
    cohort: account?.cohort ?? "",
    email: account?.email ?? "",
    bankAccount: account?.bankAccount ?? "",
  });
  const emailOk = isEmailOrEmpty(value.email);
  const ready = value.name.trim() && value.bankAccount.trim() && emailOk;
  return (
    <form
      className="nut-inline-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!ready) return;
        const ok = await run(
          () => refundApi.save(data.period.id, value),
          `${value.name} 계좌를 저장했습니다.`,
        );
        if (ok) onDone();
      }}
    >
      <label>
        이름
        <Input
          autoFocus
          value={value.name}
          onChange={(event) => setValue({ ...value, name: event.target.value })}
        />
      </label>
      <label>
        기수
        <PlainSelect
          placeholder="기수"
          value={value.cohort || undefined}
          onClear={() => setValue({ ...value, cohort: "" })}
          options={[...new Set([...cohorts, ...(value.cohort ? [value.cohort] : [])])].map((cohort) => ({
            value: cohort,
            label: cohort,
          }))}
          onChange={(cohort) => setValue({ ...value, cohort })}
        />
      </label>
      <label>
        Slack 이메일
        <Input
          placeholder="Slack에 쓰는 이메일"
          type="email"
          aria-invalid={emailOk ? undefined : true}
          value={value.email ?? ""}
          onChange={(event) =>
            setValue({ ...value, email: event.target.value })
          }
        />
        {!emailOk && <small className="nut-negative">{EMAIL_ERROR}</small>}
      </label>
      <label className="nut-inline-form__wide">
        환급 계좌
        <Input
          placeholder="예: 토스뱅크 1000-0000-0000"
          value={value.bankAccount}
          onChange={(event) =>
            setValue({ ...value, bankAccount: event.target.value })
          }
        />
      </label>
      <div className="nut-form-actions">
        {account && (
          <ConfirmDialog danger okText="삭제" cancelText="그대로 두기"
            title={`${account.name} 계좌를 삭제할까요?`}
            onConfirm={async () => {
              if (
                await run(
                  () => refundApi.remove(data.period.id, account.id),
                  "계좌를 삭제했습니다.",
                )
              )
                onDone();
            }}
          >
            <Button type="text" danger icon={<Trash2 size={14} aria-hidden />} aria-label="삭제" title="삭제" />
          </ConfirmDialog>
        )}
        <span className="nut-spacer" />
        <Button onClick={onDone}>취소</Button>
        <Button type="primary" htmlType="submit" disabled={!ready}>
          저장
        </Button>
      </div>
    </form>
  );
}
