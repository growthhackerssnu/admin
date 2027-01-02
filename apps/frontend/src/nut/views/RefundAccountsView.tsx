import { ConfirmDialog } from "@/components/ui/confirmation-dialog";
import { EMAIL_ERROR, isEmailOrEmpty } from "@/lib/email";
import { Trash2 } from "lucide-react";
import { loadDirectory, PersonLink } from "../../lib/PersonLink";
import { PersonSelect, type PersonOption } from "@/components/ui/person-select";
import { BankAccountInput } from "../BankAccountInput";
import { toast } from "sonner";
import { useEffect, useMemo, useState } from "react";
import { AppButton as Button } from "@/components/ui/app-button";
import { Input } from "@/components/ui/input";
import { refundApi, type RefundAccountInput } from "../api";
import {
  buildRefundGroups,
  UNKNOWN_COHORT,
  type RefundCandidate,
  type RefundCohortGroup,
} from "../refundAccounts";
import { CopyAccount, useNut } from "../shared";
import type { RefundAccount } from "../types";

// 그핵드인 명단에 없는 사람(이름만 적힌 계좌)의 고르기 값.
const UNLISTED = "unlisted";

type Placeholder = RefundCohortGroup["placeholders"][number];

// 환급 계좌: Slack으로 들어온 청구서에 계좌가 없으면 여기서 청구인의 이메일(없으면 이름)로 찾아 채운다.
// 총무·admin만 이 탭을 본다.
// 활동 회원 중 계좌가 없는 사람은 빈 칸으로 미리 보여 준다(화면에만 있고, 계좌를 넣고 저장해야 행이 생긴다).
export default function RefundAccountsView() {
  const { data, run } = useNut();
  const [roster, setRoster] = useState<{
    members: RefundCandidate[];
    people: RefundCandidate[];
  }>({ members: [], people: [] });
  // 빈 칸에 입력 중인 계좌(placeholder key → 계좌).
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    refundApi
      .candidates()
      .then(setRoster)
      .catch((err) =>
        toast.error(
          err instanceof Error ? err.message : "회원 명단을 불러오지 못했어요.",
        ),
      );
  }, []);

  const groups = useMemo(
    () =>
      buildRefundGroups(data.refundAccounts, roster.members),
    [data.refundAccounts, roster],
  );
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
        ? `${inputs[0]!.name} 계좌를 저장했어요.`
        : `계좌 ${inputs.length}개를 저장했어요.`,
    );
    if (ok)
      setDrafts((prev) => {
        const next = { ...prev };
        ready.forEach((p) => delete next[p.key]);
        return next;
      });
  }


  return (
    <div className="nut-accounts">
      {groups.length === 0 ? (
        <p className="nut-empty">
          등록된 환급 계좌가 없어요.
        </p>
      ) : (
        // 기수별로 접고 편다(출석체크 표와 같은 모양).
        groups.map((group) => {
          const { accounts, placeholders } = group;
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
              </summary>
              <div className="nut-panel nut-accounts__table-wrap">
                <table className="nut-accounts__table nut-accounts__table--people">
                  <thead>
                    <tr>
                      <th scope="col">이름</th>
                      <th scope="col">Slack 이메일</th>
                      <th scope="col">환급 계좌</th>
                      <th scope="col">
                        <span className="nut-visually-hidden">관리</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.map((account) => (
                      <AccountRow key={account.id} account={account} />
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
      <td className="nut-accounts__email">
        {placeholder.email ?? <span className="nut-hint">이메일 없음</span>}
      </td>
      <td className="nut-accounts__bank">
        <BankAccountInput initial={value} label={placeholder.name} onChange={onChange} onEnter={onSave} />
      </td>
      <td className="nut-accounts__actions">
        {value.trim() && (
          <Button size="small" onClick={onSave}>
            저장
          </Button>
        )}
      </td>
    </tr>
  );
}

function AccountRow({ account }: { account: RefundAccount }) {
  const [editing, setEditing] = useState(false);
  if (editing)
    return (
      <tr>
        <td colSpan={4}>
          <AccountForm account={account} onDone={() => setEditing(false)} />
        </td>
      </tr>
    );
  // 줄을 누르면 고치는 칸이 열리고 삭제는 그 안에 있다. 이름 링크·복사 버튼은 제 일을 한다.
  const open = () => setEditing(true);
  return (
    <tr
      className="nut-accounts__row"
      tabIndex={0}
      aria-label={`${account.name} 계좌 수정`}
      onClick={(event) => {
        if (!(event.target as HTMLElement).closest("a, button")) open();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target === event.currentTarget) open();
      }}
    >
      <th scope="row">
        <PersonLink avatar name={account.name} cohort={account.cohort} personId={account.personId} photo={account.photo} />
      </th>
      <td className="nut-accounts__email">
        {account.email ?? <span className="nut-hint">이메일 없음</span>}
      </td>
      <td className="nut-accounts__bank"><CopyAccount account={account.bankAccount} /></td>
      <td className="nut-accounts__actions" />
    </tr>
  );
}

function AccountForm({
  account,
  onDone,
}: {
  account?: RefundAccount;
  onDone: () => void;
}) {
  const { data, run } = useNut();
  const [value, setValue] = useState<RefundAccountInput>({
    id: account?.id,
    personId: account?.personId ?? null,
    name: account?.name ?? "",
    cohort: account?.cohort ?? "",
    email: account?.email ?? "",
    bankAccount: account?.bankAccount ?? "",
  });
  // 이름·기수를 따로 적지 않고 그핵드인 사람을 고른다. 명단에 없는 사람은 지금 이름 그대로 맨 위에 둔다.
  const [people, setPeople] = useState<PersonOption[] | null>(null);
  useEffect(() => {
    let alive = true;
    void loadDirectory().then((byName) => {
      if (!alive) return;
      setPeople(
        [...byName.values()]
          .flat()
          .sort((a, b) => b.cohort - a.cohort || a.name.localeCompare(b.name, "ko"))
          .map((person) => ({ id: person.notionPageId, name: person.name, photo: person.profileImageUrl, hint: `${person.cohort}기` })),
      );
    });
    return () => {
      alive = false;
    };
  }, []);
  const list = people ?? [];
  const current = value.personId || (value.name ? UNLISTED : "");
  const options =
    current && !list.some((person) => person.id === current)
      ? [{ id: current, name: value.name, photo: account?.photo, hint: value.cohort || undefined }, ...list]
      : list;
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
          `${value.name} 계좌를 저장했어요.`,
        );
        if (ok) onDone();
      }}
    >
      <label>
        이름
        <PersonSelect
          people={options}
          loading={people === null}
          value={current || null}
          onChange={(id) => {
            const picked = options.find((person) => person.id === id);
            setValue({ ...value, personId: id === UNLISTED ? null : id, name: picked?.name ?? "", cohort: picked?.hint ?? "" });
          }}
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
      <div className="nut-inline-form__wide nut-inline-form__field">
        환급 계좌
        <BankAccountInput initial={value.bankAccount} label={value.name} onChange={(bankAccount) => setValue({ ...value, bankAccount })} />
      </div>
      <div className="nut-form-actions">
        {account && (
          <ConfirmDialog danger okText="삭제" cancelText="그대로 두기"
            title={`${account.name} 계좌를 삭제할까요?`}
            onConfirm={async () => {
              if (
                await run(
                  () => refundApi.remove(data.period.id, account.id),
                  "계좌를 삭제했어요.",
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
