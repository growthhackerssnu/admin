import { useState, type ClipboardEvent } from "react";
import { CircleAlertIcon, PlusIcon, Trash2Icon, UsersIcon } from "lucide-react";
import { AppButton as Button } from "@/components/ui/app-button";
import { Alert, AlertTitle } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { WorkspaceStatus, type WorkspaceTone } from "@/components/ui/workspace-status";
import { isEmail } from "@/lib/email";
import { useSession } from "../../lib/useSession";
import { ApiClientError, inviteMembers, type InviteResult, type Invitee } from "../lib/api";
import "./invite-members.css";

// 회원 일괄 초대(관리자 회원 관리·HR 팀장 회원 디렉토리). 한 기수씩 초대한다 — 기수는 위에 한 번,
// 한 사람 = 한 행(이메일·이름). 스프레드시트에서 여러 줄을 복사해 이메일 칸에 붙여넣으면 행으로 나눠 채운다(쉼표나 탭 구분).
// 서버가 사람마다 프로필과 회원을 만들고 초대 메일을 보낸다(backend portal/lib/registerMember.ts).

type Row = { id: number; email: string; name: string };
type RowErrors = { email?: boolean; name?: boolean };

let nextId = 1;
const blankRow = (): Row => ({ id: nextId++, email: "", name: "" });
const isBlank = (r: Row) => !r.email.trim() && !r.name.trim();

export function validateRow(r: Row): RowErrors | null {
  if (isBlank(r)) return null;
  const errors: RowErrors = { email: !isEmail(r.email.trim()), name: !r.name.trim() };
  return errors.email || errors.name ? errors : {};
}

/** "21", "21기" → 21. 아니면 null. */
export function parseCohort(text: string): number | null {
  const n = Number(text.trim().replace(/기$/, ""));
  return Number.isInteger(n) && n >= 1 ? n : null;
}

const STATUS: Record<InviteResult["status"], { label: string; tone: WorkspaceTone }> = {
  invited: { label: "초대 메일 보냄", tone: "success" },
  registered: { label: "등록됨(메일 안 보냄)", tone: "info" },
  exists: { label: "이미 회원", tone: "neutral" },
  failed: { label: "실패", tone: "danger" },
};

export function InviteMembersButton({ onDone }: { onDone?: () => void }) {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>(() => [blankRow()]);
  const [cohortText, setCohortText] = useState("");
  const cohort = parseCohort(cohortText);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [results, setResults] = useState<InviteResult[]>();

  const checked = rows.map((r) => ({ row: r, errors: validateRow(r) }));
  const filled = checked.filter((c) => c.errors);
  const invalid = filled.filter((c) => Object.keys(c.errors!).length > 0);
  const people: Invitee[] = filled
    .filter((c) => Object.keys(c.errors!).length === 0)
    .map(({ row }) => ({
      email: row.email.trim(),
      name: row.name.trim(),
      cohort: cohort ?? 0,
    }));

  const close = () => {
    setOpen(false);
    setRows([blankRow()]);
    setCohortText("");
    setTouched(false);
    setResults(undefined);
    setError(undefined);
  };

  const update = (id: number, patch: Partial<Row>) =>
    setRows((rs) => {
      const next = rs.map((r) => (r.id === id ? { ...r, ...patch } : r));
      // 마지막 행을 채우기 시작하면 빈 행을 하나 더 둬서 계속 입력할 수 있게 한다.
      const last = next[next.length - 1];
      return isBlank(last) ? next : [...next, blankRow()];
    });

  const remove = (id: number) =>
    setRows((rs) => {
      const next = rs.filter((r) => r.id !== id);
      return next.length ? next : [blankRow()];
    });

  // 여러 줄을 붙여넣으면 줄마다 행으로 나눈다. 한 줄짜리는 평소처럼 칸에 들어간다.
  const onPaste = (id: number) => (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    if (!/[\n\t,]/.test(text.trim())) return;
    e.preventDefault();
    const pasted = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [email = "", name = ""] = l.split(/\s*[,\t]\s*/);
        return { ...blankRow(), email, name };
      });
    setRows((rs) => {
      const at = rs.findIndex((r) => r.id === id);
      const filled = (list: Row[]) => list.filter((r) => !isBlank(r));
      const next = [...filled(rs.slice(0, at + 1)), ...pasted, ...filled(rs.slice(at + 1))];
      return [...next, blankRow()];
    });
  };

  async function submit() {
    setTouched(true);
    if (!people.length || invalid.length || !cohort) return;
    setBusy(true);
    setError(undefined);
    try {
      setResults((await inviteMembers(session!.access_token, people)).results);
      onDone?.();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "초대하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="primary" icon={<PlusIcon className="size-3.5" aria-hidden />} onClick={() => setOpen(true)}>
        회원 초대
      </Button>
      <Dialog open={open} onOpenChange={(o) => !o && !busy && close()}>
        <DialogContent className="invite-dialog sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>회원 일괄 초대</DialogTitle>
            <DialogDescription>
              {results
                ? `${results.length}명 처리 결과`
                : "한 기수씩 초대합니다. 받은 사람이 메일 링크로 로그인해 프로필을 채우고 PR팀이 승인하면 홈페이지에 보입니다. 가장 최근 기수는 acting, 그보다 옛 기수는 alumni로 들어갑니다."}
            </DialogDescription>
          </DialogHeader>

          {results ? (
            <ul className="invite-results">
              {results.map((r) => (
                <li key={r.email}>
                  <span className="invite-results-who">
                    <strong>{r.name}</strong>
                    <span>
                      {r.cohort}기 · {r.email}
                    </span>
                    {r.message && <span className="text-muted-foreground">{r.message}</span>}
                  </span>
                  <WorkspaceStatus tone={STATUS[r.status].tone}>{STATUS[r.status].label}</WorkspaceStatus>
                </li>
              ))}
            </ul>
          ) : (
            <form
              id="invite-form"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <label className="invite-cohort">
                <span>기수</span>
                <Input
                  inputMode="numeric"
                  aria-label="기수"
                  placeholder="21"
                  value={cohortText}
                  aria-invalid={touched && !cohort}
                  onChange={(e) => setCohortText(e.target.value.replace(/[^\d]/g, ""))}
                  autoFocus
                />
                <span>기</span>
              </label>
              <div className="invite-grid" role="table" aria-label="초대할 사람">
                <div className="invite-grid-head" role="row">
                  <span role="columnheader">이메일</span>
                  <span role="columnheader">이름</span>
                  <span aria-hidden />
                </div>
                {checked.map(({ row, errors }, i) => {
                  const show = touched || (errors && i < rows.length - 1);
                  return (
                    <div className="invite-grid-row" role="row" key={row.id}>
                      <Input
                        type="email"
                        aria-label={`${i + 1}번째 이메일`}
                        placeholder="hong@gmail.com"
                        value={row.email}
                        aria-invalid={Boolean(show && errors?.email)}
                        onChange={(e) => update(row.id, { email: e.target.value })}
                        onPaste={onPaste(row.id)}
                      />
                      <Input
                        aria-label={`${i + 1}번째 이름`}
                        placeholder="홍길동"
                        value={row.name}
                        aria-invalid={Boolean(show && errors?.name)}
                        onChange={(e) => update(row.id, { name: e.target.value })}
                        onPaste={onPaste(row.id)}
                      />
                      <button
                        type="button"
                        className="invite-remove"
                        aria-label={`${i + 1}번째 행 삭제`}
                        disabled={isBlank(row) && rows.length === 1}
                        onClick={() => remove(row.id)}
                      >
                        <Trash2Icon className="size-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
              <p className="invite-hint">
                <UsersIcon className="size-3.5" aria-hidden />
                스프레드시트에서 <strong>이메일 · 이름</strong> 두 열을 복사해 이메일 칸에 붙여넣으면 한 번에 채워집니다.
              </p>
              {touched && !cohort && (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle>기수를 적으세요.</AlertTitle>
                </Alert>
              )}
              {touched && invalid.length > 0 && (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle>빨간 칸 {invalid.length}개 행을 확인하세요.</AlertTitle>
                </Alert>
              )}
              {error && (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle>{error}</AlertTitle>
                </Alert>
              )}
            </form>
          )}

          <DialogFooter>
            {results ? (
              <Button type="primary" onClick={close}>
                닫기
              </Button>
            ) : (
              <>
                <Button onClick={close} disabled={busy}>
                  취소
                </Button>
                <Button type="primary" htmlType="submit" form="invite-form" loading={busy} disabled={!people.length}>
                  {people.length ? `${cohort ? `${cohort}기 ` : ""}${people.length}명 초대` : "초대"}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
