import { useCallback, useEffect, useState } from "react";
import { LiveNumber } from "@/components/ui/live-number";
import { toast } from "sonner";
import {
  ArrowRight,
  CalendarDays,
  ExternalLink,
  GitMerge,
  Mail,
  Pencil,
  Phone,
  Plus,
  NotebookPen,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { PersonSelect } from "@/components/ui/person-select";
import { PersonName } from "@/components/ui/person-avatar";
import { CompanyName } from "@/components/ui/company-logo";
import { WorkspaceStatus, type WorkspaceTone } from "@/components/ui/workspace-status";
import { useConfirmation } from "@/components/ui/confirmation-dialog";
import { LoadingScreen } from "@/lib/LoadingScreen";
import type { Actor } from "./contracts";
import { pipelineStageLabel } from "./historyContracts";
import {
  activityLabels,
  dateTimeLabel,
  dayLabel,
  engagementStages,
  localDateTime,
  manualActivityTypes,
  manualSources,
  overdue,
  parseAliases,
  parseDomains,
  priorities,
  priorityLabels,
  sourceLabels,
  type Activity,
  type ActivityInput,
  type CompanyCrm,
  type CrmApi,
  type Engagement,
  type EngagementPatch,
  type EngagementStage,
  type ManualActivityType,
  type ManualSource,
  type Priority,
} from "./crm";
import { EngagementDialog, MergeDialog, type SearchCompanies } from "./CrmDialogs";
import "./crm.css";

const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const stageTone = (stage: string): WorkspaceTone =>
  stage === "won" || stage === "completed" ? "success" : stage === "closed" ? "danger" : stage === "discussing" ? "info" : "neutral";
const activityIcons = { note: NotebookPen, meeting: CalendarDays, call: Phone, email: Mail, stage_change: ArrowRight };
const engagementLabel = (e: Engagement) => `${sourceLabels[e.source]} · ${dayLabel(e.startedAt.slice(0, 10))}`;

/**
 * 기업 관리 상세(드로어)의 기업 정보·컨택·활동 기록. 기업명·별칭 수정과 기업 합치기(팀장·관리자),
 * 컨택 추가·단계 변경·다음 할 일, 메모·미팅·통화·메일 기록을 한곳에서 한다.
 */
export function CompanyCrmPanel({
  api,
  companyId,
  actor,
  members,
  canManage,
  searchCompanies,
  onChanged,
  onCreateProject,
}: {
  api: CrmApi;
  companyId: string;
  actor: Actor;
  members: Actor[];
  /** 관리자·대외협력 팀장. 기업 합치기와 남의 활동 기록 수정·삭제를 할 수 있다. */
  canManage: boolean;
  searchCompanies: SearchCompanies;
  /** 기업명·단계 등이 바뀌어 목록·보드를 다시 불러와야 할 때. */
  onChanged: () => void;
  /** 수주한 컨택에서 기존 프로젝트 등록 화면을 연다(이 기업이 골라진 상태). 권한이 없으면 비운다. */
  onCreateProject?: () => void;
}) {
  const [crm, setCrm] = useState<CompanyCrm>();
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [merging, setMerging] = useState(false);
  const [editingCompany, setEditingCompany] = useState(false);
  const [writing, setWriting] = useState(false);
  const reload = useCallback(async () => {
    try {
      setCrm(await api.loadCompany(companyId));
      setError("");
    } catch (e) {
      setError(message(e, "컨택 기록을 불러오지 못했어요."));
    }
  }, [api, companyId]);
  useEffect(() => {
    setCrm(undefined);
    setEditingCompany(false);
    setWriting(false);
    void reload();
  }, [reload]);
  const changed = async () => {
    await reload();
    onChanged();
  };

  if (error && !crm) return <WorkspaceError message={error} onRetry={() => void reload()} />;
  if (!crm)
    return (
      <LoadingScreen inline />
    );
  // 미팅 참석자 후보는 나도 넣는다. 담당자 후보(members)는 지금 대외협력 팀원(팀장 포함)만이다.
  const team = members.some((m) => m.id === actor.id) ? members : [actor, ...members];
  return (
    <>
      <section className="crm-company" aria-label="기업 정보">
        <div className="hw-section-head">
          <h3>기업 정보</h3>
          <div className="crm-actions">
            {!editingCompany && (
              <Button variant="ghost" size="icon" aria-label="기업 정보 수정" title="수정" onClick={() => setEditingCompany(true)}>
                <Pencil size={14} aria-hidden />
              </Button>
            )}
            {canManage && (
              <Button variant="ghost" size="sm" onClick={() => setMerging(true)}>
                <GitMerge size={14} />
                기업 합치기
              </Button>
            )}
          </div>
        </div>
        {editingCompany ? (
          <CompanyForm
            crm={crm}
            onCancel={() => setEditingCompany(false)}
            onSave={async (patch) => {
              const { sameName } = await api.updateCompany(companyId, patch);
              toast.success("기업 정보를 저장했어요.");
              if (sameName.length)
                toast.info(`같은 이름의 기업이 ${sameName.length}곳 더 있어요. 같은 기업이면 "기업 합치기"로 합쳐주세요.`);
              setEditingCompany(false);
              await changed();
            }}
          />
        ) : (
          <dl className="crm-facts">
            <dt>기업명</dt>
            <dd>
              <CompanyName name={crm.company.name} domain={crm.company.domain} />
            </dd>
            <dt>별칭</dt>
            <dd>{crm.company.aliases.length ? crm.company.aliases.join(", ") : <span className="hw-muted">없음</span>}</dd>
            <dt>메일 도메인</dt>
            <dd>{crm.company.emailDomains?.length ? crm.company.emailDomains.join(", ") : <span className="hw-muted">없음</span>}</dd>
            <dt>설명</dt>
            <dd>{crm.company.description || <span className="hw-muted">없음</span>}</dd>
          </dl>
        )}
      </section>

      <section aria-label="컨택">
        <div className="hw-section-head">
          <h3>컨택 <LiveNumber value={crm.engagements.length} unit="건" /></h3>
          <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>
            <Plus size={15} />
            컨택 추가
          </Button>
        </div>
        {error && <WorkspaceError message={error} onRetry={() => void reload()} />}
        {!crm.engagements.length && (
          <p className="hw-muted">아직 컨택이 없어요.</p>
        )}
        <ol className="crm-engagements">
          {crm.engagements.map((e) => (
            <li key={e.id}>
              <EngagementCard
                engagement={e}
                crm={crm}
                members={members}
                onCreateProject={onCreateProject}
                onSave={async (patch) => {
                  await api.updateEngagement(e.id, patch);
                  await changed();
                }}
                onRetryNotion={async () => {
                  await api.retryNotionSync(e.id);
                  await changed();
                }}
              />
            </li>
          ))}
        </ol>
      </section>

      <section aria-label="활동 기록">
        <div className="hw-section-head">
          <h3>활동 기록 <LiveNumber value={crm.activities.length} unit="건" /></h3>
          {crm.engagements.length > 0 && !writing && (
            <Button variant="ghost" size="sm" onClick={() => setWriting(true)}>
              <Plus size={15} />
              기록 추가
            </Button>
          )}
        </div>
        {writing && (
          <ActivityForm
            crm={crm}
            members={team}
            onCancel={() => setWriting(false)}
            onSave={async (engagementId, input) => {
              await api.addActivity(engagementId, input);
              toast.success(`${activityLabels[input.type]} 기록을 남겼어요.`);
              setWriting(false);
              await changed();
            }}
          />
        )}
        {!crm.activities.length && !writing && (
          <p className="hw-muted">
            {crm.engagements.length ? "메모·미팅·통화·메일을 기록해 두면 다음 담당자도 흐름을 알 수 있어요." : "컨택을 추가하면 활동을 기록할 수 있어요."}
          </p>
        )}
        <ol className="crm-activities">
          {crm.activities.map((a) => (
            <li key={a.id} data-type={a.type}>
              <ActivityItem
                activity={a}
                crm={crm}
                members={team}
                canEdit={a.type !== "stage_change" && (canManage || a.author.id === actor.id)}
                onSave={async (input) => {
                  await api.updateActivity(a.id, input);
                  toast.success("기록을 고쳤어요.");
                  await reload();
                }}
                onDelete={async () => {
                  await api.deleteActivity(a.id);
                  toast.success("기록을 삭제했어요.");
                  await reload();
                }}
              />
            </li>
          ))}
        </ol>
      </section>

      <EngagementDialog
        open={adding}
        onOpenChange={setAdding}
        api={api}
        members={members}
        actor={actor}
        company={{ id: crm.company.id, name: crm.company.name }}
        contacts={crm.contacts}
        onCreated={() => void changed()}
      />
      {canManage && (
        <MergeDialog
          open={merging}
          onOpenChange={setMerging}
          api={api}
          target={{ id: crm.company.id, name: crm.company.name, domain: crm.company.domain }}
          searchCompanies={searchCompanies}
          onMerged={() => void changed()}
        />
      )}
    </>
  );
}

export function CompanyForm({
  crm,
  onSave,
  onCancel,
}: {
  crm: CompanyCrm;
  onSave: (patch: { name: string; aliases: string[]; emailDomains: string[]; description: string | null }) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(crm.company.name);
  const [aliases, setAliases] = useState(crm.company.aliases.join(", "));
  const [domains, setDomains] = useState((crm.company.emailDomains ?? []).join(", "));
  const [description, setDescription] = useState(crm.company.description ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="crm-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim() || pending) return;
        setPending(true);
        setError("");
        try {
          await onSave({ name: name.trim(), aliases: parseAliases(aliases), emailDomains: parseDomains(domains), description: description.trim() || null });
        } catch (err) {
          setError(message(err, "기업 정보를 저장하지 못했어요."));
        } finally {
          setPending(false);
        }
      }}
    >
      {error && <WorkspaceError message={error} />}
      <Field>
        <FieldLabel htmlFor="crm-company-name" required>
          기업명
        </FieldLabel>
        <Input id="crm-company-name" required maxLength={200} disabled={pending} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="crm-company-aliases">별칭</FieldLabel>
        <Input
          id="crm-company-aliases"
          placeholder="쉼표로 구분"
          disabled={pending}
          value={aliases}
          onChange={(e) => setAliases(e.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="crm-company-domains">메일 도메인</FieldLabel>
        <Input
          id="crm-company-domains"
          placeholder="쉼표로 구분"
          disabled={pending}
          value={domains}
          onChange={(e) => setDomains(e.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="crm-company-desc">한 줄 설명</FieldLabel>
        <Input id="crm-company-desc" maxLength={1000} disabled={pending} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="hw-inline-actions">
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={onCancel}>
          취소
        </Button>
        <Button type="submit" size="sm" disabled={!name.trim() || pending}>
          저장
        </Button>
      </div>
    </form>
  );
}

function EngagementCard({
  engagement: e,
  crm,
  members,
  onSave,
  onRetryNotion,
  onCreateProject,
}: {
  engagement: Engagement;
  crm: CompanyCrm;
  members: Actor[];
  onSave: (patch: EngagementPatch) => Promise<void>;
  /** 노션 쓰기가 실패한 컨택을 바로 다시 맞춘다. */
  onRetryNotion: () => Promise<void>;
  onCreateProject?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState(() => ({
    source: e.source,
    ownerId: e.owner.id,
    counterpartContactId: e.counterpart?.id ?? "none",
    nextAction: e.nextAction ?? "",
    nextActionDueDate: e.nextActionDueDate ?? "",
  }));
  const save = async (patch: EngagementPatch) => {
    setPending(true);
    setError("");
    try {
      await onSave(patch);
      return true;
    } catch (err) {
      setError(message(err, "컨택을 저장하지 못했어요."));
      return false;
    } finally {
      setPending(false);
    }
  };
  const retryNotion = async () => {
    setPending(true);
    setError("");
    try {
      await onRetryNotion();
    } catch (err) {
      setError(message(err, "노션에 다시 쓰지 못했어요."));
    } finally {
      setPending(false);
    }
  };
  // 담당자 후보: 지금 대외협력 팀원(팀장 포함). 예전 팀원이 맡고 있으면 그 사람도 보이게 둔다(새로 고를 수는 없다 — 서버가 막는다).
  const owners = members.some((m) => m.id === e.owner.id) ? members : [e.owner, ...members];
  const late = overdue(e.nextActionDueDate) && e.stage !== "completed" && e.stage !== "closed";
  return (
    <article className="crm-engagement">
      <div className="hw-section-head">
        <span className="crm-engagement-title">
          <WorkspaceStatus tone={e.source === "outbound_bot" ? "neutral" : "info"}>{sourceLabels[e.source]}</WorkspaceStatus>
          <span className="hw-muted">
            {dayLabel(e.startedAt.slice(0, 10))} 시작{e.targetQuarter ? ` · ${e.targetQuarter.replace("-Q", "년 ")}분기` : ""}
          </span>
        </span>
        <Select
          disabled={pending}
          value={e.stage === "candidate" ? "contacted" : e.stage}
          onValueChange={(stage) => void save({ stage: stage as EngagementStage })}
        >
          <SelectTrigger size="sm" aria-label="컨택 단계" className="crm-stage-trigger" data-tone={stageTone(e.stage)}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="dw-select-content">
            {engagementStages.map((s) => (
              <SelectItem key={s} value={s}>
                {pipelineStageLabel(s)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {error && <WorkspaceError message={error} />}
      {editing ? (
        <form
          className="crm-form"
          onSubmit={async (ev) => {
            ev.preventDefault();
            const ok = await save({
              ...(e.source !== "outbound_bot" && form.source !== e.source ? { source: form.source as ManualSource } : {}),
              // 담당자는 바꿨을 때만 보낸다(서버가 지금 대외협력 팀원인지 본다. 예전 팀원이 맡던 컨택도 다른 칸은 고칠 수 있게).
              ...(form.ownerId && form.ownerId !== e.owner.id ? { ownerId: form.ownerId } : {}),
              counterpartContactId: form.counterpartContactId === "none" ? null : form.counterpartContactId,
              nextAction: form.nextAction.trim() || null,
              nextActionDueDate: form.nextActionDueDate || null,
            });
            if (ok) setEditing(false);
          }}
        >
          <div className="hw-field-grid">
            {e.source !== "outbound_bot" && (
              <Field>
                <FieldLabel htmlFor={`crm-src-${e.id}`}>출처</FieldLabel>
                <Select disabled={pending} value={form.source} onValueChange={(source) => setForm({ ...form, source: source as ManualSource })}>
                  <SelectTrigger id={`crm-src-${e.id}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="dw-select-content">
                    {manualSources.map((s) => (
                      <SelectItem key={s} value={s}>
                        {sourceLabels[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor={`crm-owner-${e.id}`}>담당자</FieldLabel>
              <PersonSelect
                id={`crm-owner-${e.id}`}
                disabled={pending}
                value={form.ownerId || null}
                onChange={(ownerId) => setForm({ ...form, ownerId: ownerId ?? "" })}
                people={owners}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`crm-cp-${e.id}`}>상대 담당자</FieldLabel>
              <Select
                disabled={pending}
                value={form.counterpartContactId}
                onValueChange={(counterpartContactId) => setForm({ ...form, counterpartContactId })}
              >
                <SelectTrigger id={`crm-cp-${e.id}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="dw-select-content">
                  <SelectItem value="none">미정</SelectItem>
                  {crm.contacts.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                      {c.title ? ` · ${c.title}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`crm-due-${e.id}`}>다음 할 일 기한</FieldLabel>
              <Input
                id={`crm-due-${e.id}`}
                type="date"
                disabled={pending}
                value={form.nextActionDueDate}
                onChange={(ev) => setForm({ ...form, nextActionDueDate: ev.target.value })}
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor={`crm-next-${e.id}`}>다음 할 일</FieldLabel>
            <Input
              id={`crm-next-${e.id}`}
              maxLength={500}
              disabled={pending}
              value={form.nextAction}
              onChange={(ev) => setForm({ ...form, nextAction: ev.target.value })}
            />
          </Field>
          <div className="hw-inline-actions">
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => setEditing(false)}>
              취소
            </Button>
            <Button type="submit" size="sm" disabled={pending || !form.ownerId}>
              저장
            </Button>
          </div>
        </form>
      ) : (
        <>
          <dl className="crm-facts">
            <dt>우선순위</dt>
            <dd>
              <Select
                disabled={pending}
                value={e.priority ?? "none"}
                onValueChange={(v) => void save({ priority: v === "none" ? null : (v as Priority) })}
              >
                <SelectTrigger size="sm" aria-label="우선순위" className="crm-priority-trigger">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="dw-select-content">
                  <SelectItem value="none">미정</SelectItem>
                  {priorities.map((p) => (
                    <SelectItem key={p} value={p}>
                      {priorityLabels[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </dd>
            <dt>담당</dt>
            <dd><PersonName name={e.owner.name} photo={crm.photos?.[e.owner.id] ?? members.find((m) => m.id === e.owner.id)?.photo} /></dd>
            <dt>상대 담당자</dt>
            <dd>
              {e.counterpart ? (
                `${e.counterpart.name}${e.counterpart.title ? ` · ${e.counterpart.title}` : ""}`
              ) : (
                <span className="hw-muted">미정</span>
              )}
            </dd>
            <dt>다음 할 일</dt>
            <dd data-overdue={late || undefined}>
              {e.nextAction ? (
                <>
                  {e.nextAction}
                  {e.nextActionDueDate && (
                    <span className="crm-due">
                      {" "}
                      · {dayLabel(e.nextActionDueDate)}
                      {late ? " (기한 지남)" : "까지"}
                    </span>
                  )}
                </>
              ) : (
                <span className="hw-muted">없음</span>
              )}
            </dd>
            {e.latestStatus && (
              <>
                <dt>최근 상태</dt>
                <dd className="crm-multiline">{e.latestStatus}</dd>
              </>
            )}
            {(e.notes || e.projectKinds.length > 0) && (
              <>
                <dt>주제·특이사항</dt>
                <dd className="crm-multiline">
                  {e.projectKinds.length > 0 && <span className="crm-due">[{e.projectKinds.join(", ")}] </span>}
                  {e.notes}
                </dd>
              </>
            )}
          </dl>
          {e.notionSyncError && (
            <p className="crm-notion-error" role="alert">
              <WorkspaceStatus tone="danger">노션 동기화 실패</WorkspaceStatus>
              <span className="hw-muted">{e.notionSyncError}</span>
              <Button variant="ghost" size="sm" disabled={pending} onClick={() => void retryNotion()}>
                다시 시도
              </Button>
            </p>
          )}
          <div className="crm-actions">
            {e.notionUrl && (
              <Button variant="ghost" size="sm" asChild>
                <a href={e.notionUrl} target="_blank" rel="noreferrer">
                  <ExternalLink size={14} />
                  노션에서 열기
                </a>
              </Button>
            )}
            <Button variant="ghost" size="icon" aria-label="편집" title="편집" onClick={() => setEditing(true)}>
              <Pencil size={14} aria-hidden />
            </Button>
            {e.stage === "won" && onCreateProject && (
              <Button size="sm" onClick={onCreateProject}>
                프로젝트 만들기
              </Button>
            )}
          </div>
        </>
      )}
    </article>
  );
}

const toInput = (a: Activity): ActivityInput => ({
  type: a.type === "stage_change" ? "note" : a.type,
  body: a.body,
  occurredAt: a.occurredAt,
  location: a.location,
  ourAttendeeIds: a.ourAttendees.map((p) => p.id),
  theirAttendeeIds: a.theirAttendees.map((p) => p.id),
});

export function ActivityForm({
  crm,
  members,
  activity,
  onSave,
  onCancel,
  onDelete,
}: {
  crm: CompanyCrm;
  members: Actor[];
  activity?: Activity;
  onDelete?: () => void;
  onSave: (engagementId: string, input: ActivityInput) => Promise<void>;
  onCancel: () => void;
}) {
  const initial = activity ? toInput(activity) : null;
  const [engagementId, setEngagementId] = useState(activity?.engagementId ?? crm.engagements[0]?.id ?? "");
  const [type, setType] = useState<ManualActivityType>(initial?.type ?? "note");
  const [occurredAt, setOccurredAt] = useState(localDateTime(initial ? new Date(initial.occurredAt) : new Date()));
  const [body, setBody] = useState(initial?.body ?? "");
  const [location, setLocation] = useState(initial?.location ?? "");
  const [ours, setOurs] = useState<string[]>(initial?.ourAttendeeIds ?? []);
  const [theirs, setTheirs] = useState<string[]>(initial?.theirAttendeeIds ?? []);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const valid = engagementId && occurredAt && (type !== "note" || body.trim());
  const people = (type === "meeting" || type === "call") as boolean;
  return (
    <form
      className="crm-form crm-activity-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid || pending) return;
        setPending(true);
        setError("");
        try {
          await onSave(engagementId, {
            type,
            body: body.trim() || null,
            occurredAt: new Date(occurredAt).toISOString(),
            location: type === "meeting" ? location.trim() || null : null,
            ourAttendeeIds: people ? ours : [],
            theirAttendeeIds: people ? theirs : [],
          });
        } catch (err) {
          setError(message(err, "기록을 저장하지 못했어요."));
        } finally {
          setPending(false);
        }
      }}
    >
      {error && <WorkspaceError message={error} />}
      <div className="crm-type-toggle" role="group" aria-label="기록 종류">
        {manualActivityTypes.map((t) => (
          <button key={t} type="button" aria-pressed={type === t} disabled={pending} onClick={() => setType(t)}>
            {activityLabels[t]}
          </button>
        ))}
      </div>
      <div className="hw-field-grid">
        {crm.engagements.length > 1 && (
          <Field>
            <FieldLabel htmlFor="crm-act-eng">컨택</FieldLabel>
            <Select disabled={pending || Boolean(activity)} value={engagementId} onValueChange={setEngagementId}>
              <SelectTrigger id="crm-act-eng">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="dw-select-content">
                {crm.engagements.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {engagementLabel(e)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="crm-act-at" required>
            {type === "meeting" ? "미팅 일시" : "일시"}
          </FieldLabel>
          <Input id="crm-act-at" type="datetime-local" required disabled={pending} value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} />
        </Field>
        {type === "meeting" && (
          <Field>
            <FieldLabel htmlFor="crm-act-loc">장소·링크</FieldLabel>
            <Input id="crm-act-loc" maxLength={500} disabled={pending} value={location} onChange={(e) => setLocation(e.target.value)} />
          </Field>
        )}
      </div>
      {people && (
        <>
          <Field>
            <FieldLabel>우리 쪽 참석자</FieldLabel>
            <div className="crm-chips">
              {members.map((m) => (
                <button key={m.id} type="button" aria-pressed={ours.includes(m.id)} disabled={pending} onClick={() => setOurs(toggle(ours, m.id))}>
                  <PersonName name={m.name} photo={m.photo} size={16} />
                </button>
              ))}
            </div>
          </Field>
          <Field>
            <FieldLabel>상대 쪽 참석자</FieldLabel>
            {crm.contacts.length ? (
              <div className="crm-chips">
                {crm.contacts.map((c) => (
                  <button key={c.id} type="button" aria-pressed={theirs.includes(c.id)} disabled={pending} onClick={() => setTheirs(toggle(theirs, c.id))}>
                    {c.name}
                  </button>
                ))}
              </div>
            ) : (
              <p className="hw-muted">저장된 상대 담당자가 없어요.</p>
            )}
          </Field>
        </>
      )}
      <Field>
        <FieldLabel htmlFor="crm-act-body" required={type === "note"}>
          {type === "note" ? "메모" : "내용"}
        </FieldLabel>
        <Textarea id="crm-act-body" rows={3} disabled={pending} value={body} onChange={(e) => setBody(e.target.value)} />
      </Field>
      <div className="hw-inline-actions">
        {onDelete && (
          <Button type="button" variant="ghost" size="sm" className="crm-delete" disabled={pending} onClick={onDelete}>
            <Trash2 /> 삭제
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={onCancel}>
          취소
        </Button>
        <Button type="submit" size="sm" disabled={!valid || pending}>
          저장
        </Button>
      </div>
    </form>
  );
}

function ActivityItem({
  activity: a,
  crm,
  members,
  canEdit,
  onSave,
  onDelete,
}: {
  activity: Activity;
  crm: CompanyCrm;
  members: Actor[];
  canEdit: boolean;
  onSave: (input: ActivityInput) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const { confirm, dialog } = useConfirmation();
  const Icon = activityIcons[a.type];
  const engagement = crm.engagements.find((e) => e.id === a.engagementId);
  if (editing)
    return (
      <ActivityForm
        crm={crm}
        members={members}
        activity={a}
        onCancel={() => setEditing(false)}
        onSave={async (_id, input) => {
          await onSave(input);
          setEditing(false);
        }}
      />
    );
  const upcoming = a.type === "meeting" && Date.parse(a.occurredAt) > Date.now();
  return (
    <article className="crm-activity">
      {dialog}
      <Icon size={15} aria-hidden className="crm-activity-icon" />
      <div>
        <div className="hw-section-head">
          <span className="hw-timeline-kind">
            {activityLabels[a.type]} · {dateTimeLabel(a.occurredAt)}
            {upcoming && " · 예정"}
          </span>
          {canEdit && (
            <span className="crm-actions">
              <Button variant="ghost" size="icon-xs" aria-label="기록 고치기" onClick={() => setEditing(true)}>
                <Pencil />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="기록 삭제" title="삭제"
                onClick={async () => {
                  if (!(await confirm("이 기록을 삭제해요. 되돌릴 수 없어요.", "기록 삭제", "삭제"))) return;
                  try {
                    await onDelete();
                  } catch (e) {
                    setError(message(e, "지우지 못했어요."));
                  }
                }}
              >
                <Trash2 />
              </Button>
            </span>
          )}
        </div>
        {a.type === "stage_change" && a.toStage && (
          <p>
            {a.fromStage ? pipelineStageLabel(a.fromStage) : "—"} → <strong>{pipelineStageLabel(a.toStage)}</strong>
          </p>
        )}
        {a.body && <p className="crm-activity-body">{a.body}</p>}
        {a.location && <p className="hw-muted">장소 {a.location}</p>}
        {(a.ourAttendees.length > 0 || a.theirAttendees.length > 0) && (
          <p className="hw-muted">
            참석 {[...a.ourAttendees, ...a.theirAttendees].map((p) => p.name).join(", ")}
          </p>
        )}
        <p className="hw-muted crm-activity-meta">
          <PersonName name={a.author.name} photo={crm.photos?.[a.author.id] ?? members.find((m) => m.id === a.author.id)?.photo} size={16} />
          {crm.engagements.length > 1 && engagement ? ` · ${engagementLabel(engagement)}` : ""}
        </p>
        {error && <WorkspaceError message={error} />}
      </div>
    </article>
  );
}
