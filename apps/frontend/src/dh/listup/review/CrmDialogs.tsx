import { EMAIL_ERROR, isEmailOrEmpty } from "@/lib/email";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { WorkspaceCombobox } from "@/components/ui/workspace-combobox";
import { CompanyLogo, CompanyName } from "@/components/ui/company-logo";
import { PersonSelect } from "@/components/ui/person-select";
import { WorkspaceError } from "@/components/ui/workspace-error";
import type { Actor } from "./contracts";
import { pipelineStageLabel } from "./historyContracts";
import {
  engagementStages,
  localDate,
  manualSources,
  mergeCountLabels,
  sourceLabels,
  type CrmApi,
  type CrmContact,
  type Engagement,
  type EngagementStage,
  type ManualSource,
  type MergePreview,
  type Quarter,
} from "./crm";

export type CompanyOption = { id: string; name: string; description?: string; domain?: string | null };
export type SearchCompanies = (query: string) => Promise<CompanyOption[]>;
const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** 기업 검색 콤보박스. allowNew면 "새 기업 등록"을 고를 수 있다(value "new"). */
function CompanyPicker({
  id,
  value,
  onChange,
  search,
  exclude,
  allowNew,
  disabled,
}: {
  id: string;
  value: CompanyOption | "new" | null;
  onChange: (value: CompanyOption | "new") => void;
  search: SearchCompanies;
  exclude?: string;
  allowNew?: boolean;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<CompanyOption[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!query.trim()) return setOptions([]);
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      void search(query)
        .then((rows) => active && setOptions(rows.filter((r) => r.id !== exclude)))
        .catch(() => active && setOptions([]))
        .finally(() => active && setLoading(false));
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, search, exclude]);
  const picked = value && value !== "new" ? [value] : [];
  return (
    <WorkspaceCombobox
      id={id}
      disabled={disabled}
      value={value === "new" ? "new" : (value?.id ?? "")}
      onSearch={setQuery}
      loading={loading}
      placeholder="기업 검색"
      searchLabel="기업명 검색"
      onChange={(v) => {
        if (v === "new") return onChange("new");
        const option = [...options, ...picked].find((o) => o.id === v);
        if (option) onChange(option);
      }}
      options={[
        ...[...new Map([...picked, ...options].map((o) => [o.id, o])).values()].map((o) => ({
          value: o.id,
          label: o.name,
          keywords: o.description ? [o.description] : [],
          icon: <CompanyLogo name={o.name} domain={o.domain} size={20} />,
        })),
        ...(allowNew ? [{ value: "new", label: "새 기업 등록" }] : []),
      ]}
    />
  );
}

/**
 * 컨택 추가 — 인바운드·소개·재수주 등 대협봇 밖에서 시작한 컨택을 등록한다.
 * company를 주면(기업 상세에서 열 때) 그 기업으로 고정한다.
 */
export function EngagementDialog({
  open,
  onOpenChange,
  api,
  members,
  actor,
  company,
  contacts: presetContacts,
  searchCompanies,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: CrmApi;
  members: Actor[];
  actor: Actor;
  company?: CompanyOption;
  contacts?: CrmContact[];
  searchCompanies?: SearchCompanies;
  onCreated: (engagement: Engagement) => void;
}) {
  const blank = () => ({
    company: (company ?? null) as CompanyOption | "new" | null,
    newName: "",
    newDescription: "",
    source: "inbound" as ManualSource,
    // 담당자는 지금 대외협력 팀원(팀장 포함)만. 내가 팀원이면 나로 시작한다.
    ownerId: members.some((m) => m.id === actor.id) ? actor.id : "",
    counterpart: "none",
    person: { name: "", title: "", email: "", phone: "" },
    startedAt: localDate(),
    stage: "contacted" as EngagementStage,
    targetQuarterId: "none",
    nextAction: "",
    nextActionDueDate: "",
    memo: "",
  });
  const [form, setForm] = useState(blank);
  const [contacts, setContacts] = useState<CrmContact[]>(presetContacts ?? []);
  const [quarters, setQuarters] = useState<Quarter[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const patch = (value: Partial<ReturnType<typeof blank>>) => setForm((old) => ({ ...old, ...value }));
  useEffect(() => {
    if (!open) return;
    setForm(blank());
    setError("");
    void api.loadQuarters().then(setQuarters).catch(() => setQuarters([]));
  }, [open]);
  // 기존 기업을 고르면 그 기업의 상대 담당자를 불러온다.
  const chosen = form.company && form.company !== "new" ? form.company.id : null;
  useEffect(() => {
    if (!chosen) return setContacts([]);
    if (company?.id === chosen && presetContacts) return setContacts(presetContacts);
    let active = true;
    void api
      .loadCompany(chosen)
      .then((c) => active && setContacts(c.contacts))
      .catch(() => active && setContacts([]));
    return () => {
      active = false;
    };
  }, [api, chosen, company?.id, presetContacts]);
  const newPerson = form.counterpart === "new";
  const valid =
    (form.company === "new" ? form.newName.trim() : form.company) &&
    form.ownerId &&
    form.startedAt &&
    (!newPerson || (form.person.name.trim() && isEmailOrEmpty(form.person.email)));
  const submit = async () => {
    if (!valid || pending) return;
    setPending(true);
    setError("");
    try {
      const created = await api.createEngagement({
        company:
          form.company === "new"
            ? { name: form.newName.trim(), description: form.newDescription.trim() || undefined }
            : { id: (form.company as CompanyOption).id },
        source: form.source,
        ownerId: form.ownerId,
        counterpart: newPerson
          ? {
              name: form.person.name.trim(),
              title: form.person.title.trim() || null,
              email: form.person.email.trim() || null,
              phone: form.person.phone.trim() || null,
            }
          : form.counterpart === "none"
            ? null
            : { contactId: form.counterpart },
        startedAt: form.startedAt,
        stage: form.stage,
        targetQuarterId: form.targetQuarterId === "none" ? null : form.targetQuarterId,
        nextAction: form.nextAction.trim() || null,
        nextActionDueDate: form.nextActionDueDate || null,
        memo: form.memo.trim() || null,
      });
      toast.success("컨택을 등록했어요.");
      onCreated(created);
      onOpenChange(false);
    } catch (e) {
      setError(message(e, "컨택을 등록하지 못했어요."));
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !pending && onOpenChange(v)}>
      <DialogContent className="ds-workspace crm-dialog" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>컨택 추가</DialogTitle>
        </DialogHeader>
        <form
          className="crm-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {error && <WorkspaceError message={error} />}
          {!company && searchCompanies && (
            <Field>
              <FieldLabel htmlFor="crm-company" required>
                기업
              </FieldLabel>
              <CompanyPicker
                id="crm-company"
                value={form.company}
                allowNew
                disabled={pending}
                search={searchCompanies}
                onChange={(value) => patch({ company: value, counterpart: "none" })}
              />
            </Field>
          )}
          {form.company === "new" && (
            <div className="hw-field-grid">
              <Field>
                <FieldLabel htmlFor="crm-new-name" required>
                  기업명
                </FieldLabel>
                <Input id="crm-new-name" maxLength={200} disabled={pending} value={form.newName} onChange={(e) => patch({ newName: e.target.value })} />
              </Field>
              <Field>
                <FieldLabel htmlFor="crm-new-desc">한 줄 설명</FieldLabel>
                <Input id="crm-new-desc" maxLength={1000} disabled={pending} value={form.newDescription} onChange={(e) => patch({ newDescription: e.target.value })} />
              </Field>
            </div>
          )}
          <div className="hw-field-grid">
            <Field>
              <FieldLabel htmlFor="crm-source" required>
                출처
              </FieldLabel>
              <Select
                disabled={pending}
                value={form.source}
                onValueChange={(v) =>
                  // 재수주는 처음 컨택한 사람이 누구든 대외협력팀장의 몫이다 — 담당자 기본값을 팀장으로.
                  patch({ source: v as ManualSource, ...(v === "repeat" && members.find((m) => m.lead) ? { ownerId: members.find((m) => m.lead)!.id } : {}) })
                }
              >
                <SelectTrigger id="crm-source">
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
            <Field>
              <FieldLabel htmlFor="crm-owner" required>
                담당자
              </FieldLabel>
              <PersonSelect
                id="crm-owner"
                disabled={pending}
                value={form.ownerId || null}
                onChange={(ownerId) => patch({ ownerId: ownerId ?? "" })}
                people={members}
                emptyText="고를 수 있는 대외협력 팀원이 없어요"
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="crm-counterpart">상대 담당자</FieldLabel>
            <Select disabled={pending || !form.company} value={form.counterpart} onValueChange={(counterpart) => patch({ counterpart })}>
              <SelectTrigger id="crm-counterpart">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="dw-select-content">
                <SelectItem value="none">나중에 정하기</SelectItem>
                {contacts.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                    {c.title ? ` · ${c.title}` : ""}
                  </SelectItem>
                ))}
                <SelectItem value="new">새로 추가</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {newPerson && (
            <div className="hw-field-grid">
              <Field>
                <FieldLabel htmlFor="crm-person-name" required>
                  이름
                </FieldLabel>
                <Input id="crm-person-name" maxLength={100} disabled={pending} value={form.person.name} onChange={(e) => patch({ person: { ...form.person, name: e.target.value } })} />
              </Field>
              <Field>
                <FieldLabel htmlFor="crm-person-title">직함</FieldLabel>
                <Input id="crm-person-title" maxLength={100} disabled={pending} value={form.person.title} onChange={(e) => patch({ person: { ...form.person, title: e.target.value } })} />
              </Field>
              <Field>
                <FieldLabel htmlFor="crm-person-email">이메일</FieldLabel>
                <Input id="crm-person-email" type="email" disabled={pending} aria-invalid={!isEmailOrEmpty(form.person.email)} value={form.person.email} onChange={(e) => patch({ person: { ...form.person, email: e.target.value } })} />
                {!isEmailOrEmpty(form.person.email) && <p className="text-destructive text-sm">{EMAIL_ERROR}</p>}
              </Field>
              <Field>
                <FieldLabel htmlFor="crm-person-phone">전화</FieldLabel>
                <Input id="crm-person-phone" type="tel" maxLength={50} disabled={pending} value={form.person.phone} onChange={(e) => patch({ person: { ...form.person, phone: e.target.value } })} />
              </Field>
            </div>
          )}
          <div className="hw-field-grid">
            <Field>
              <FieldLabel htmlFor="crm-started" required>
                첫 연락일
              </FieldLabel>
              <Input id="crm-started" type="date" required disabled={pending} value={form.startedAt} onChange={(e) => patch({ startedAt: e.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="crm-stage">단계</FieldLabel>
              <Select disabled={pending} value={form.stage} onValueChange={(v) => patch({ stage: v as EngagementStage })}>
                <SelectTrigger id="crm-stage">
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
            </Field>
            <Field>
              <FieldLabel htmlFor="crm-quarter">목표 분기</FieldLabel>
              <Select disabled={pending} value={form.targetQuarterId} onValueChange={(targetQuarterId) => patch({ targetQuarterId })}>
                <SelectTrigger id="crm-quarter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="dw-select-content">
                  <SelectItem value="none">미정</SelectItem>
                  {quarters.map((q) => (
                    <SelectItem key={q.id} value={q.id}>
                      {q.year}년 {q.quarter}분기
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="crm-due">다음 할 일 기한</FieldLabel>
              <Input id="crm-due" type="date" disabled={pending} value={form.nextActionDueDate} onChange={(e) => patch({ nextActionDueDate: e.target.value })} />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="crm-next">다음 할 일</FieldLabel>
            <Input id="crm-next" maxLength={500} disabled={pending} value={form.nextAction} onChange={(e) => patch({ nextAction: e.target.value })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="crm-memo">메모</FieldLabel>
            <Textarea id="crm-memo" rows={3} placeholder="어떻게 연락이 왔는지, 무엇을 원하는지" disabled={pending} value={form.memo} onChange={(e) => patch({ memo: e.target.value })} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
              취소
            </Button>
            <Button type="submit" disabled={!valid || pending}>
              {pending ? "등록 중" : "등록"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** 기업 합치기 — 고른 기업(없어질 기업)의 기록을 지금 기업으로 옮기고, 그 이름을 별칭으로 남긴다. */
export function MergeDialog({
  open,
  onOpenChange,
  api,
  target,
  searchCompanies,
  onMerged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: CrmApi;
  target: CompanyOption;
  searchCompanies: SearchCompanies;
  onMerged: () => void;
}) {
  const [source, setSource] = useState<CompanyOption | null>(null);
  const [preview, setPreview] = useState<MergePreview>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) {
      setSource(null);
      setPreview(undefined);
      setError("");
    }
  }, [open]);
  useEffect(() => {
    if (!source) return;
    let active = true;
    setPreview(undefined);
    setError("");
    void api
      .previewMerge(target.id, source.id)
      .then((p) => active && setPreview(p))
      .catch((e) => active && setError(message(e, "합칠 내용을 불러오지 못했어요.")));
    return () => {
      active = false;
    };
  }, [api, target.id, source]);
  const moved = preview ? Object.entries(preview.counts).filter(([, n]) => n > 0) : [];
  const merge = async () => {
    if (!preview || preview.blockers.length || pending) return;
    setPending(true);
    setError("");
    try {
      await api.merge(target.id, preview.source.id);
      toast.success(`${preview.source.name}을(를) ${target.name}에 합쳤어요.`);
      onMerged();
      onOpenChange(false);
    } catch (e) {
      setError(message(e, "합치지 못했어요."));
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !pending && onOpenChange(v)}>
      <DialogContent className="ds-workspace crm-dialog">
        <DialogHeader>
          <DialogTitle>기업 합치기</DialogTitle>
          <DialogDescription>
            같은 기업이 둘로 나뉘어 있을 때 쓰세요. 고른 기업의 연락·컨택·프로젝트·상대 담당자 기록이 모두 <strong>{target.name}</strong>
            (으)로 옮겨지고, 고른 기업은 삭제돼요.
          </DialogDescription>
        </DialogHeader>
        <div className="crm-form">
          {error && <WorkspaceError message={error} />}
          <Field>
            <FieldLabel htmlFor="crm-merge-source" required>
              합칠 기업(없어질 기업)
            </FieldLabel>
            <CompanyPicker id="crm-merge-source" value={source} exclude={target.id} disabled={pending} search={searchCompanies} onChange={(v) => v !== "new" && setSource(v)} />
          </Field>
          {source && !preview && !error && <p className="hw-muted">옮겨질 기록을 확인하는 중…</p>}
          {preview && (
            <div className="crm-merge-preview" aria-live="polite">
              <p>
                <strong><CompanyName name={preview.source.name} domain={source?.domain} /></strong> → <strong><CompanyName name={preview.target.name} domain={target.domain} /></strong>
              </p>
              {moved.length ? (
                <ul>
                  {moved.map(([key, n]) => (
                    <li key={key}>
                      {mergeCountLabels[key] ?? key} <strong>{n}건</strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="hw-muted">옮길 기록이 없어요.</p>
              )}
              <p className="hw-muted">합친 뒤 별칭: {preview.aliases.length ? preview.aliases.join(", ") : "없음"}</p>
              {preview.blockers.map((b) => (
                <p key={b} className="crm-blocker" role="alert">
                  {b}
                </p>
              ))}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button type="button" variant="destructive" disabled={!preview || preview.blockers.length > 0 || pending} onClick={() => void merge()}>
            {pending ? "합치는 중" : "합치기"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
