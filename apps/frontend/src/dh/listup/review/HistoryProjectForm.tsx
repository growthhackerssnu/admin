import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { CompanyLogo } from "@/components/ui/company-logo";
import { Textarea } from "@/components/ui/textarea";
import { PersonSelect } from "@/components/ui/person-select";
import type { Actor } from "./contracts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  projectLabels,
  type HistoryCompany,
  type HistoryProject,
  type ProjectStatus,
} from "./historyContracts";

export interface ProjectFormMemory {
  companyId: string;
  newName: string;
  newDescription: string;
  project: HistoryProject;
}
// 등록된 프로젝트 고치기(대협 기록: 진행 상태·요약·담당자·관계자·결과 링크). 새로 만들기는
// 프로젝트 탭과 같은 ProjectCreateForm(projects/components)이 한다.
export function HistoryProjectForm({
  company,
  project,
  memory,
  pending,
  onSave,
  onCancel,
  members,
}: {
  company?: HistoryCompany;
  project: HistoryProject;
  memory: Record<string, ProjectFormMemory>;
  pending: boolean;
  onSave: (companyId: string, project: HistoryProject) => Promise<boolean>;
  onCancel: () => void;
  members?: Actor[];
}) {
  const key = project.id;
  const [form, setForm] = useState<ProjectFormMemory>(
    () =>
      memory[key] ?? {
        companyId: company?.id ?? "",
        newName: "",
        newDescription: "",
        project: { ...project },
      },
  );
  const patch = (value: Partial<ProjectFormMemory>) =>
    setForm((old) => {
      const next = { ...old, ...value };
      memory[key] = next;
      return next;
    });
  const patchProject = (value: Partial<HistoryProject>) =>
    patch({ project: { ...form.project, ...value } });
  const contacts = [
    ...new Map(
      (company?.contacts ?? []).map((c) => [
        members ? c.contactId : c.name,
        c,
      ]),
    ).values(),
  ];
  const p = form.project;
  const sourceLocked = Boolean(p.sourceOutreachId);
  const missing = [
    ...(!p.title.trim() ? [{ label: "한줄설명", id: "hp-title" }] : []),
    ...(!p.year || !Number.isInteger(p.year) || p.year < 2000 || p.year > 2100
      ? [{ label: "진행 연도", id: "hp-year" }]
      : []),
    ...(!p.quarter ? [{ label: "진행 분기", id: "hp-quarter" }] : []),
    ...(!p.status ? [{ label: "진행 상태", id: "hp-status" }] : []),
  ];
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (memory[key]) event.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [memory, key]);
  const valid =
    form.companyId &&
    p.title.trim() &&
    p.year &&
    Number.isInteger(p.year) &&
    p.year >= 2000 &&
    p.year <= 2100 &&
    p.quarter &&
    p.status;
  return (
    <form
      className="hw-project-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid || pending) return;
        if (await onSave(form.companyId, p)) {
          delete memory[key];
          onCancel();
        }
      }}
    >
      <div className="hw-drawer-scroll">
        <Field>
          <FieldLabel htmlFor="hp-company">기업</FieldLabel>
          <InputGroup data-disabled="true">
            {company?.name && (
              <InputGroupAddon>
                <CompanyLogo name={company.name} domain={company.domain} size={20} />
              </InputGroupAddon>
            )}
            <InputGroupInput id="hp-company" disabled readOnly value={company?.name ?? ""} />
          </InputGroup>
        </Field>
        <Field>
          <FieldLabel htmlFor="hp-title" required>
            한줄설명
          </FieldLabel>
          <Input
            id="hp-title"
            required
            maxLength={300}
            disabled={pending}
            value={p.title}
            onChange={(e) => patchProject({ title: e.target.value })}
          />
        </Field>
        <div className="hw-field-grid">
          <Field>
            <FieldLabel htmlFor="hp-year" required>
              진행 연도
            </FieldLabel>
            <Input
              id="hp-year"
              type="number"
              min={2000}
              max={2100}
              required
              disabled={pending || sourceLocked}
              value={p.year ?? ""}
              onChange={(e) =>
                patchProject({
                  year: e.target.value ? Number(e.target.value) : null,
                })
              }
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="hp-quarter" required>
              진행 분기
            </FieldLabel>
            <Select
              disabled={pending || sourceLocked}
              value={p.quarter ? String(p.quarter) : ""}
              onValueChange={(value) =>
                patchProject({ quarter: Number(value) })
              }
            >
              <SelectTrigger id="hp-quarter">
                <SelectValue placeholder="분기 선택" />
              </SelectTrigger>
              <SelectContent className="dw-select-content">
                {[1, 2, 3, 4].map((q) => (
                  <SelectItem key={q} value={String(q)}>
                    {q}분기
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        {sourceLocked && <p className="hw-muted">수주 기록의 진행 분기</p>}
        <Field>
          <FieldLabel htmlFor="hp-status" required>
            진행 상태
          </FieldLabel>
          <Select
            disabled={pending}
            value={p.status ?? ""}
            onValueChange={(value) =>
              patchProject({ status: value as ProjectStatus })
            }
          >
            <SelectTrigger id="hp-status">
              <SelectValue placeholder="상태 선택" />
            </SelectTrigger>
            <SelectContent className="dw-select-content">
              {Object.entries(projectLabels).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="hp-summary">프로젝트 요약</FieldLabel>
          <Textarea
            id="hp-summary"
            rows={4}
            disabled={pending}
            value={p.summary}
            onChange={(e) => patchProject({ summary: e.target.value })}
          />
        </Field>
        <div className="hw-field-grid">
          <Field>
            <FieldLabel htmlFor="hp-owner">담당자</FieldLabel>
            {members ? (
              <PersonSelect
                id="hp-owner"
                disabled={pending}
                value={p.ownerId ?? null}
                onChange={(value) =>
                  patchProject({
                    ownerId: value,
                    ownerName: members.find((m) => m.id === value)?.name ?? "",
                  })
                }
                placeholder="미지정"
                people={[
                  ...members,
                  // 명단에 없는 예전 담당자도 이름이 보이게 둔다.
                  ...(p.ownerId && !members.some((m) => m.id === p.ownerId)
                    ? [{ id: p.ownerId, name: p.ownerName || "기존 담당자" }]
                    : []),
                ]}
              />
            ) : (
              <Input
                id="hp-owner"
                disabled={pending}
                value={p.ownerName}
                onChange={(e) => patchProject({ ownerName: e.target.value })}
              />
            )}
          </Field>
          <Field>
            <FieldLabel htmlFor="hp-contact">관계자</FieldLabel>
            <Select
              disabled={pending || !contacts.length}
              value={(members ? p.contactId : p.contactName) || "none"}
              onValueChange={(value) =>
                patchProject(
                  members
                    ? {
                        contactId: value === "none" ? null : value,
                        contactName:
                          contacts.find((c) => c.contactId === value)?.name ??
                          "",
                      }
                    : { contactName: value === "none" ? "" : value },
                )
              }
            >
              <SelectTrigger id="hp-contact">
                <SelectValue placeholder="관계자 선택" />
              </SelectTrigger>
              <SelectContent className="dw-select-content">
                <SelectItem value="none">미지정</SelectItem>
                {contacts.map((c, i) => (
                  <SelectItem
                    key={`${c.name}-${i}`}
                    value={members ? c.contactId! : c.name}
                  >
                    {c.name}
                  </SelectItem>
                ))}
                {(members ? p.contactId : p.contactName) &&
                  !contacts.some((c) =>
                    members
                      ? c.contactId === p.contactId
                      : c.name === p.contactName,
                  ) && (
                    <SelectItem
                      value={(members ? p.contactId : p.contactName)!}
                    >
                      {p.contactName}
                    </SelectItem>
                  )}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="hp-url">결과 자료 링크</FieldLabel>
          <Input
            id="hp-url"
            type="url"
            disabled={pending}
            value={p.resultUrl}
            onChange={(e) => patchProject({ resultUrl: e.target.value })}
          />
        </Field>
      </div>
      <footer className="hw-composer-footer">
        {missing.length > 0 && (
          <div className="hw-block-reason" role="status">
            <span>{missing.map((field) => field.label).join(" · ")} 입력</span>
            <Button
              variant="link"
              size="sm"
              type="button"
              onClick={() => document.getElementById(missing[0].id)?.focus()}
            >
              입력 확인
            </Button>
          </div>
        )}
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            delete memory[key];
            onCancel();
          }}
        >
          취소
        </Button>
        <Button
          type="submit"
          disabled={!valid || pending}
        >
          프로젝트 저장
        </Button>
      </footer>
    </form>
  );
}
