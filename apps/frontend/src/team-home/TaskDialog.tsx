import { useState } from "react";
import { AppButton as Button } from "@/components/ui/app-button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { ChipPicker } from "@/projects/components/ChipPicker";
import type { OpsTask, TaskInput, TaskKind } from "./api";
import { dayOf, timeOf } from "./dates";

/** 새로 만들기({}), 작년 것 가져오기(copy), 고치기(task). */
export type TaskDraft = { task?: OpsTask; copy?: { title: string; kind: TaskKind; date: string | null } };

const KINDS: { value: TaskKind; label: string }[] = [
  { value: "work", label: "할 일" },
  { value: "schedule", label: "일정" },
  { value: "meeting", label: "회의" },
];

export function TaskDialog({
  draft,
  people,
  groups,
  me,
  onClose,
  onSave,
  onDelete,
}: {
  draft: TaskDraft;
  people: { id: string; name: string; hint?: string; groups: string[] }[];
  groups: { key: string; label: string }[];
  me: string;
  onClose: () => void;
  onSave: (input: TaskInput) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const t = draft.task;
  const [form, setForm] = useState({
    title: t?.title ?? draft.copy?.title ?? "",
    kind: t?.kind ?? draft.copy?.kind ?? ("work" as TaskKind),
    date: t?.startsAt ? dayOf(t.startsAt) : (draft.copy?.date ?? ""),
    time: t?.startsAt ? (timeOf(t.startsAt) ?? "") : "",
    endDate: t?.endsAt ? dayOf(t.endsAt) : "",
    // 새 할 일은 나를 담당자로(관리자 계정은 담당자가 될 수 없어 비워 둔다).
    assigneeIds: t ? t.assignees.flatMap((a) => (a.id && people.some((p) => p.id === a.id) ? [a.id] : [])) : people.some((p) => p.id === me) ? [me] : [],
  });
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState(false);
  // "@"로 시작하면 묶음(@gh 액팅 전체, @dh 대협 전체 …)도 보인다. 고르면 그 사람들로 풀어 넣는다.
  const groupOptions = query.trim().startsWith("@")
    ? groups.map((g) => {
        const n = people.filter((p) => p.groups.includes(g.key)).length;
        return { value: `group:${g.key}`, label: `@${g.key}`, hint: `${g.label} ${n}명` };
      })
    : [];
  const pick = (ids: string[]) => {
    const expanded = ids.flatMap((id) => (id.startsWith("group:") ? people.filter((p) => p.groups.includes(id.slice(6))).map((p) => p.id) : [id]));
    setForm((f) => ({ ...f, assigneeIds: [...new Set(expanded)] }));
  };
  const [error, setError] = useState("");
  const run = async (action: () => Promise<void>) => {
    if (pending) return;
    setPending(true);
    try {
      await action();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장하지 못했어요.");
    } finally {
      setPending(false);
    }
  };
  const save = () =>
    run(() =>
      onSave({
        title: form.title.trim(),
        kind: form.kind,
        date: form.date || null,
        time: form.date && form.time ? form.time : null,
        endDate: form.date && form.endDate ? form.endDate : null,
        assigneeIds: form.assigneeIds,
      }),
    );
  const others = t?.assignees.filter((a) => !a.id).map((a) => a.name) ?? [];

  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="ds-workspace team-home-dialog">
        <DialogHeader>
          <DialogTitle>{t ? "할 일 고치기" : "할 일 추가"}</DialogTitle>
        </DialogHeader>
        <form className="team-home-form" onSubmit={(e) => { e.preventDefault(); if (form.title.trim()) void save(); }}>
          {error && <WorkspaceError message={error} />}
          <Field>
            <FieldLabel htmlFor="task-title" required>제목</FieldLabel>
            <Input id="task-title" autoFocus maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <ToggleGroup type="single" variant="outline" value={form.kind} onValueChange={(v) => v && setForm({ ...form, kind: v as TaskKind })} aria-label="종류">
            {KINDS.map((k) => <ToggleGroupItem key={k.value} value={k.value}>{k.label}</ToggleGroupItem>)}
          </ToggleGroup>
          <div className="team-home-form__row">
            <Field>
              <FieldLabel htmlFor="task-date">{form.kind === "work" ? "기한" : "날짜"}</FieldLabel>
              <Input id="task-date" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
            {form.kind !== "work" && (
              <Field>
                <FieldLabel htmlFor="task-time">시각</FieldLabel>
                <Input id="task-time" type="time" disabled={!form.date} value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="task-end">끝 날짜</FieldLabel>
              <Input id="task-end" type="date" disabled={!form.date} min={form.date} value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="task-people">담당자</FieldLabel>
            <ChipPicker
              needQuery
              id="task-people"
              options={[...groupOptions, ...people.map((p) => ({ value: p.id, label: p.name, hint: p.hint }))]}
              value={form.assigneeIds}
              onChange={pick}
              onQueryChange={setQuery}
              placeholder="이름, 또는 @gh·@dh·@hr·@pr·@nut"
            />
            {others.length > 0 && <span className="team-home__muted">노션에서 온 담당자: {others.join(", ")}</span>}
          </Field>
        </form>
        <DialogFooter className="team-home-form__footer">
          {onDelete && (
            <Button danger type="text" disabled={pending} onClick={() => void run(onDelete)}>
              지우기
            </Button>
          )}
          <span className="flex-1" />
          <Button disabled={pending} onClick={onClose}>취소</Button>
          <Button type="primary" loading={pending} disabled={!form.title.trim()} onClick={() => void save()}>
            저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
