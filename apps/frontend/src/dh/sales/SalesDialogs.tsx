import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PersonSelect } from "@/components/ui/person-select";
import { RoundAvatar } from "@/components/ui/person-avatar";
import { ChipPicker } from "../../projects/components/ChipPicker";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { ProjectCreateForm } from "../../projects/components/ProjectCreateForm";
import { createProject } from "../../projects/api";
import type { Actor } from "../listup/review/contracts";
import { localDate, localDateTime } from "../listup/review/crm";
import { columnLabels, lostReasonLabels, type LostReason, type MoveInput, type SalesColumn } from "./salesApi";

const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

const monthsLater = (months: number) => {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return localDate(d);
};

/** 재연락 알림: 날짜(1·3·6개월 뒤 빠른 선택). 그날 1주 전부터 담당자 대협 팀 홈에 뜬다. */
export function RecontactDialog({ open, company, initial, onClose, onSubmit }: {
  open: boolean;
  company: string;
  initial: string | null;
  onClose: () => void;
  onSubmit: (date: string) => Promise<void>;
}) {
  const [date, setDate] = useState(initial ?? monthsLater(3));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (open) {
      setDate(initial ?? monthsLater(3));
      setError("");
    }
  }, [open, initial]);
  const submit = async () => {
    if (pending || !date) return;
    setPending(true);
    try {
      await onSubmit(date);
      onClose();
    } catch (e) {
      setError(message(e, "저장하지 못했습니다."));
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="ds-workspace crm-dialog">
        <DialogHeader>
          <DialogTitle>{company} 재연락 알림</DialogTitle>
          <DialogDescription>그날 담당자의 대협 팀 홈에 "{company} 재연락" 업무로 올라가고, 1주 전부터 사이드바에 숫자가 떠요.</DialogDescription>
        </DialogHeader>
        <form className="crm-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {error && <WorkspaceError message={error} />}
          <Field>
            <FieldLabel htmlFor="sales-recontact-on" required>날짜</FieldLabel>
            <div className="sales-recontact-presets">
              {[1, 3, 6].map((m) => (
                <Button key={m} type="button" size="sm" variant={date === monthsLater(m) ? "default" : "outline"} onClick={() => setDate(monthsLater(m))}>
                  {m}개월 뒤
                </Button>
              ))}
            </div>
            <Input id="sales-recontact-on" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>취소</Button>
            <Button type="submit" disabled={pending || !date}>알림 걸기</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** 다음 할 일 + 날짜. 완료(지금 할 일을 기록으로 남김)와 다음 할 일 정하기가 같이 쓴다. */
export function NextActionDialog({
  open,
  title,
  description,
  initial,
  withNote,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  description?: string;
  initial: { action: string; dueDate: string };
  withNote?: boolean;
  onClose: () => void;
  onSubmit: (value: { action: string; dueDate: string; note: string }) => Promise<void>;
}) {
  const [form, setForm] = useState({ ...initial, note: "" });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (open) {
      setForm({ ...initial, note: "" });
      setError("");
    }
  }, [open, initial.action, initial.dueDate]);
  const submit = async () => {
    if (pending || !form.action.trim() || !form.dueDate) return;
    setPending(true);
    try {
      await onSubmit({ action: form.action.trim(), dueDate: form.dueDate, note: form.note.trim() });
      onClose();
    } catch (e) {
      setError(message(e, "저장하지 못했습니다."));
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="ds-workspace crm-dialog">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form className="crm-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {error && <WorkspaceError message={error} />}
          {withNote && (
            <Field>
              <FieldLabel htmlFor="sales-note">한 일 메모</FieldLabel>
              <Textarea id="sales-note" rows={2} maxLength={2000} placeholder="예: 2차 메일 보냄, 다음 주 재확인" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="sales-next" required>다음 할 일</FieldLabel>
            <Input id="sales-next" maxLength={500} value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="sales-due" required>날짜</FieldLabel>
            <Input id="sales-due" type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>취소</Button>
            <Button type="submit" disabled={pending || !form.action.trim() || !form.dueDate}>저장</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** 단계 옮기기(카드 끌어 놓기·무산 처리). 칸에 따라 다음 할 일, 미팅 일시, 무산 사유·재연락 시점을 묻는다. */
export function MoveDialog({
  open,
  company,
  column,
  initial,
  hasFutureMeeting,
  onClose,
  onSubmit,
}: {
  open: boolean;
  company: string;
  column: SalesColumn | null;
  initial: { action: string; dueDate: string };
  hasFutureMeeting?: boolean;
  onClose: () => void;
  onSubmit: (value: MoveInput) => Promise<void>;
}) {
  const blank = () => ({ ...initial, meetingAt: "", lostReason: "" as LostReason | "", recontactOn: "" });
  const [form, setForm] = useState(blank);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (open) {
      setForm(blank());
      setError("");
    }
  }, [open, column]);
  if (!column) return null;
  const lost = column === "lost";
  const needsMeeting = column === "meeting" && !hasFutureMeeting;
  const valid = lost ? Boolean(form.lostReason) : !needsMeeting || Boolean(form.meetingAt);
  const submit = async () => {
    if (pending || !valid) return;
    setPending(true);
    try {
      await onSubmit(
        lost
          ? { column, lostReason: form.lostReason as LostReason, recontactOn: form.recontactOn || null }
          : { column, ...(form.meetingAt ? { meetingAt: new Date(form.meetingAt).toISOString() } : {}) },
      );
      onClose();
    } catch (e) {
      setError(message(e, "단계를 옮기지 못했습니다."));
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="ds-workspace crm-dialog">
        <DialogHeader>
          <DialogTitle>{company} → {columnLabels[column]}</DialogTitle>
          <DialogDescription>
            {lost
              ? "사유와 재연락 시점을 남기면 다음 기수의 재연락 목록으로 넘어가요. 노션 최근 상태에도 사유가 붙어요."
              : column === "after" && hasFutureMeeting
                ? "남아 있던 미팅은 지금 끝난 것으로 기록해요."
                : column === "meeting"
                  ? "미팅 일시를 적어 주세요."
                  : "이 단계로 옮겨요."}
          </DialogDescription>
        </DialogHeader>
        <form className="crm-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {error && <WorkspaceError message={error} />}
          {lost ? (
            <>
              <Field>
                <FieldLabel htmlFor="sales-lost" required>무산 사유</FieldLabel>
                <Select value={form.lostReason} onValueChange={(v) => setForm({ ...form, lostReason: v as LostReason })}>
                  <SelectTrigger id="sales-lost"><SelectValue placeholder="사유 고르기" /></SelectTrigger>
                  <SelectContent className="dw-select-content">
                    {(Object.keys(lostReasonLabels) as LostReason[]).map((r) => (
                      <SelectItem key={r} value={r}>{lostReasonLabels[r]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="sales-recontact">재연락 시점</FieldLabel>
                <Input id="sales-recontact" type="date" value={form.recontactOn} onChange={(e) => setForm({ ...form, recontactOn: e.target.value })} />
              </Field>
            </>
          ) : (
            <>
              {column === "meeting" && (
                <Field>
                  <FieldLabel htmlFor="sales-meeting" required={needsMeeting}>미팅 일시</FieldLabel>
                  <Input id="sales-meeting" type="datetime-local" min={localDateTime()} value={form.meetingAt} onChange={(e) => setForm({ ...form, meetingAt: e.target.value })} />
                </Field>
              )}
            </>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>취소</Button>
            <Button type="submit" variant={lost ? "destructive" : "default"} disabled={pending || !valid}>
              {lost ? "무산 처리" : "옮기기"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** 담당자·사전조사 담당자 배정. 후보는 지금 대외협력 팀원(팀장 포함)이고, 서버도 같은 조건으로 막는다. */
export function AssignDialog({
  open,
  kind,
  company,
  members,
  current,
  onClose,
  onSubmit,
}: {
  open: boolean;
  kind: "owner" | "researcher";
  company: string;
  members: Actor[];
  /** 지금 배정된 사람(담당자는 여러 명, 첫 사람이 대표). */
  current: Actor[];
  onClose: () => void;
  onSubmit: (memberIds: string[]) => Promise<void>;
}) {
  const currentIds = current.map((c) => c.id).join();
  const [ids, setIds] = useState<string[]>(current.map((c) => c.id));
  const [pending, setPending] = useState(false);
  useEffect(() => { if (open) setIds(currentIds ? currentIds.split(",") : []); }, [open, currentIds]);
  const label = kind === "owner" ? "담당자" : "사전조사 담당자";
  // 예전 팀원이 맡고 있으면 이름은 보이게 둔다(다시 고를 수는 없다).
  const people = [...current.filter((c) => !members.some((m) => m.id === c.id)), ...members];
  const value = ids[0] ?? null;
  const changed = ids.length > 0 && ids.join() !== currentIds;
  return (
    <Dialog open={open} onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="ds-workspace crm-dialog">
        <DialogHeader>
          <DialogTitle>{company} {label}</DialogTitle>
          <DialogDescription>
            {kind === "owner" ? "이 컨택을 끝까지 챙길 사람들이에요. 여러 명이면 첫 사람이 대표예요." : "미팅 전에 사전조사 템플릿을 채울 사람이에요."} 지금 대외협력 팀원(팀장 포함) 중에서 골라요.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="sales-assignee" required>{label}</FieldLabel>
          {kind === "owner" ? (
            <ChipPicker
              id="sales-assignee"
              options={people.map((p) => ({ value: p.id, label: p.name, avatar: <RoundAvatar src={p.photo} name={p.name} size={20} /> }))}
              value={ids}
              onChange={setIds}
              max={10}
              placeholder="이름으로 검색"
              emptyText="고를 수 있는 대외협력 팀원이 없어요"
            />
          ) : (
            <PersonSelect id="sales-assignee" value={value} onChange={(v) => setIds(v ? [v] : [])} people={people} emptyText="고를 수 있는 대외협력 팀원이 없어요" />
          )}
        </Field>
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={onClose}>취소</Button>
          <Button
            disabled={pending || !changed}
            onClick={async () => {
              setPending(true);
              try {
                await onSubmit(ids);
                onClose();
              } catch (e) {
                toast.error(message(e, "배정하지 못했습니다."));
              } finally {
                setPending(false);
              }
            }}
          >
            배정
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 확정 뒤 "프로젝트 만들기": 프로젝트 탭과 같은 폼, 기업 고정, 진행 분기는 컨택의 시즌. */
export function ProjectDialog({
  company,
  quarter,
  onClose,
  onCreated,
}: {
  company: { id: string; name: string } | null;
  /** "27-1Q" */
  quarter: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const m = /^(\d{2})-([1-4])Q$/.exec(quarter);
  return (
    <Dialog open={Boolean(company)} onOpenChange={(v) => !v && !saving && onClose()}>
      <DialogContent className="ds-workspace crm-dialog sales-project-dialog">
        <DialogHeader>
          <DialogTitle>프로젝트 만들기</DialogTitle>
          <DialogDescription>Notion 백서 페이지와 대협 프로젝트가 함께 생겨요. 만든 뒤 PM에게 인계해 주세요.</DialogDescription>
        </DialogHeader>
        {company && (
          <ProjectCreateForm
            lockedCompany={company}
            defaultQuarter={m ? `20${m[1]}-${m[2]}` : undefined}
            submitting={saving}
            onCancel={onClose}
            onSubmit={async (payload) => {
              setSaving(true);
              try {
                const result = await createProject(payload);
                toast.success(result.templateCopied ? "프로젝트를 만들었습니다." : "프로젝트를 만들었지만 백서 템플릿 본문은 복사하지 못했습니다.");
                onCreated();
                onClose();
              } catch (e) {
                toast.error(message(e, "프로젝트를 만들지 못했습니다."));
              } finally {
                setSaving(false);
              }
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** 문구를 클립보드에 복사한다. 못 쓰면 알림으로 알려 준다. */
export async function copyText(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} 문구를 복사했어요.`);
  } catch {
    toast.error("복사하지 못했어요. 브라우저 권한을 확인해 주세요.");
  }
}
