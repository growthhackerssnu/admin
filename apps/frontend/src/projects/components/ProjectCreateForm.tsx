import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { CompanyLogo } from "@/components/ui/company-logo";
import { getCompanyIndustry, getCompanyNameEn, searchCompanies as searchCompanyOptions, uploadProjectImage, type CompanyOption } from "../api";
import { quarterChoices } from "../lib/quarters";
import {
  autoPageName,
  emptyProjectForm,
  NEW_COMPANY,
  projectFormProblems,
  toCreateProjectPayload,
  type CreateProjectPayload,
  type ProjectFormValues,
} from "../lib/projectForm";
import { ChipPicker, forgetProjectOptions, PeoplePicker, TagPicker, usePeople, useProjectOptions } from "./ChipPicker";
import { pickImage, ThumbnailField } from "./ThumbnailField";
import "./ProjectCreateForm.css";

// 프로젝트 만들기 폼 하나. 프로젝트 탭 "프로젝트 만들기"(antd 모달)와 기업 관리 "협업 추가"·"프로젝트 추가"
// (오른쪽 패널)가 같은 칸·순서·이름·검사로 같은 본문(CreateProjectPayload)을 보낸다. 기업 관리에서
// 특정 기업으로 들어오면 기업이 고정되고, 아니면 검색해서 고르거나 새로 만든다.

export interface WonSource {
  outreachId: string;
  version: number;
  /** "2026-Q4" */
  quarter: string | null;
}

// Radix Select는 빈 문자열 값을 못 쓴다.
const MANUAL_SOURCE = "manual";

const sourceQuarter = (source?: WonSource) => {
  const match = source?.quarter?.match(/^(\d{4})-Q([1-4])$/);
  return match ? `${match[1]}-${match[2]}` : undefined;
};

export function ProjectCreateForm({
  lockedCompany,
  sources,
  defaultQuarter,
  searchCompanies = searchCompanyOptions,
  submitting: saving,
  onSubmit,
  onCancel,
  bodyClassName = "project-create-form__body",
  footerClassName = "project-create-form__footer",
}: {
  /** 기업 관리에서 고른 기업. 주면 기업 칸이 고정된다. */
  lockedCompany?: { id: string; name: string; domain?: string | null };
  /** 이 기업의 수주 완료 기록. 고르면 진행 분기가 그 회차로 고정된다. */
  sources?: WonSource[];
  /** "2026-4" */
  defaultQuarter?: string;
  searchCompanies?: (query: string) => Promise<Pick<CompanyOption, "id" | "name" | "description" | "domain">[]>;
  submitting: boolean;
  /** 보내고 닫는 건 부르는 쪽(실패 알림도). */
  onSubmit: (payload: CreateProjectPayload) => Promise<unknown>;
  onCancel: () => void;
  bodyClassName?: string;
  footerClassName?: string;
}) {
  const quarters = useMemo(() => quarterChoices(), []);
  const people = usePeople();
  const options = useProjectOptions();
  const [values, setValues] = useState<ProjectFormValues>(() => {
    const source = sources?.find((s) => s.quarter);
    const base = emptyProjectForm(lockedCompany?.id ?? "", sourceQuarter(source) ?? defaultQuarter ?? quarters[1]?.value);
    return source ? { ...base, sourceOutreachId: source.outreachId, expectedSourceOutreachVersion: source.version } : base;
  });
  const set = <K extends keyof ProjectFormValues>(key: K, value: ProjectFormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }));
  const [tried, setTried] = useState(false);
  const [image, setImage] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const submitting = saving || uploading;
  const [dragging, setDragging] = useState(false);
  const chooseImage = (file: File | undefined) => {
    const picked = submitting ? null : pickImage(file);
    if (picked) setImage(picked);
  };
  // Ctrl+V: 창 안 어디에 커서가 있든 받는다. 글도 같이 복사된 것(워드 등)을 입력 칸에 붙일 때는 글로 둔다.
  const paste = useRef(chooseImage);
  paste.current = chooseImage;
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (!file || (typing && e.clipboardData?.types.includes("text/plain"))) return;
      e.preventDefault();
      paste.current(file);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);
  // 만들기가 실패해 다시 누를 때 같은 파일을 또 올리지 않는다(같은 본문이라 멱등 키도 맞는다). Notion은 안 붙인 파일을 한 시간 뒤 지운다.
  const uploaded = useRef<{ file: File; id: string; at: number } | null>(null);
  const uploadImage = async (file: File) => {
    const last = uploaded.current;
    if (last?.file === file && Date.now() - last.at < 50 * 60 * 1000) return last.id;
    setUploading(true);
    try {
      const id = await uploadProjectImage(file);
      uploaded.current = { file, id, at: Date.now() };
      return id;
    } finally {
      setUploading(false);
    }
  };

  // 기업 검색(서버). 고른 기업 이름은 칩이 기억한다.
  const [companyQuery, setCompanyQuery] = useState("");
  const [companies, setCompanies] = useState<Pick<CompanyOption, "id" | "name" | "description" | "domain">[]>([]);
  const [searching, setSearching] = useState(false);
  const [companyLabel, setCompanyLabel] = useState("");
  useEffect(() => {
    if (lockedCompany) return;
    const query = companyQuery.trim();
    let alive = true;
    setSearching(true);
    const timer = setTimeout(() => {
      searchCompanies(query)
        .then((rows) => alive && setCompanies(rows))
        .catch(() => alive && setCompanies([]))
        .finally(() => alive && setSearching(false));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [companyQuery, lockedCompany, searchCompanies]);
  const companyOptions = useMemo(
    () => companies.map((c) => ({ value: c.id, label: c.name, hint: c.description ?? undefined, avatar: <CompanyLogo name={c.name} domain={c.domain} size={20} /> })),
    [companies],
  );
  // 산업 분류는 기업의 값이다: 기존 기업을 고르면 그 기업 것을 기본으로 채우고, 새 기업이면 비워 두고 적는다.
  const [loadingIndustry, setLoadingIndustry] = useState(false);
  useEffect(() => {
    const fill = (industry: string[]) => setValues((prev) => ({ ...prev, industry, companyIndustry: industry }));
    fill([]);
    if (!values.company || values.company.startsWith(NEW_COMPANY)) return;
    let alive = true;
    setLoadingIndustry(true);
    getCompanyIndustry(values.company)
      .then((industry) => alive && fill(industry))
      .catch(() => alive && toast.error("기업의 산업 분류를 불러오지 못했어요."))
      .finally(() => alive && setLoadingIndustry(false));
    return () => {
      alive = false;
      setLoadingIndustry(false);
    };
  }, [values.company]);
  // 영문명도 기업의 값이다: 이미 있으면(재수주) 보여만 주고, 없을 때만 적는다. 고치기는 프로젝트 상세에서 한다.
  const [nameEnLocked, setNameEnLocked] = useState(false);
  useEffect(() => {
    set("nameEn", "");
    setNameEnLocked(false);
    if (!values.company || values.company.startsWith(NEW_COMPANY)) return;
    let alive = true;
    setNameEnLocked(true); // 불러오는 동안에도 적지 못하게
    getCompanyNameEn(values.company)
      .then((nameEn) => {
        if (!alive) return;
        set("nameEn", nameEn ?? "");
        setNameEnLocked(Boolean(nameEn));
      })
      .catch(() => alive && setNameEnLocked(false)); // 못 불러오면 적게 둔다. 이미 있으면 서버가 지킨다
    return () => {
      alive = false;
    };
  }, [values.company]);
  const isNewCompany = values.company.startsWith(NEW_COMPANY);
  const companyName = lockedCompany?.name ?? (isNewCompany ? values.company.slice(NEW_COMPANY.length) : companyLabel);

  const problems = projectFormProblems(values);
  const sourceLocked = Boolean(values.sourceOutreachId);
  const quarterOptions = quarters.some((q) => q.value === values.quarter)
    ? quarters
    : [...quarters, ...(values.quarter ? [{ value: values.quarter, label: values.quarter }] : [])];

  async function submit() {
    setTried(true);
    if (problems.length || submitting) {
      document.getElementById(`pcf-${problems[0]?.field}`)?.focus();
      return;
    }
    const payload = toCreateProjectPayload(values);
    if (image) {
      try {
        payload.imageId = await uploadImage(image);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "이미지를 올리지 못했어요.");
        return;
      }
    }
    await onSubmit(payload);
    // 새 분류 이름은 Notion이 옵션으로 만든다 — 다음 폼에서 보이게.
    if ([...payload.industry, ...payload.technology].some((n) => !options.industry.includes(n) && !options.technology.includes(n)))
      forgetProjectOptions();
  }

  return (
    <form
      className="project-create-form"
      noValidate
      // 이미지는 폼 아무 데나 끌어 놓아도 된다.
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragging(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(false);
        chooseImage(e.dataTransfer.files[0]);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className={bodyClassName}>
        <Field>
          <FieldLabel htmlFor="pcf-company" required>
            기업
          </FieldLabel>
          {lockedCompany ? (
            <InputGroup data-disabled="true">
              <InputGroupAddon>
                <CompanyLogo name={lockedCompany.name} domain={lockedCompany.domain} size={20} />
              </InputGroupAddon>
              <InputGroupInput id="pcf-company" value={lockedCompany.name} disabled readOnly />
            </InputGroup>
          ) : (
            <ChipPicker
              id="pcf-company"
              options={companyOptions}
              value={values.company ? [values.company] : []}
              onChange={(next) => {
                setCompanyLabel(companyOptions.find((o) => o.value === next[0])?.label ?? "");
                setValues((prev) => ({ ...prev, company: next[0] ?? "", sourceOutreachId: undefined, expectedSourceOutreachVersion: undefined }));
              }}
              max={1}
              filter={false}
              onQueryChange={setCompanyQuery}
              loading={searching}
              placeholder="기업 이름으로 검색"
              createLabel={(q) => `+ 새 기업 "${q}" 만들기`}
              createValue={(q) => `${NEW_COMPANY}${q.slice(0, 200)}`}
              emptyText="기업 이름을 입력하세요"
            />
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor="pcf-nameEn" required>
            기업 영문명
          </FieldLabel>
          <Input
            id="pcf-nameEn"
            maxLength={80}
            disabled={!values.company || nameEnLocked}
            aria-invalid={tried && problems.some((p) => p.field === "nameEn")}
            value={values.nameEn}
            onChange={(e) => set("nameEn", e.target.value)}
            placeholder="Theta One"
          />
        </Field>
        {isNewCompany && (
          <Field>
            <FieldLabel htmlFor="pcf-companyDescription">기업 한 줄 소개</FieldLabel>
            <Input
              id="pcf-companyDescription"
              maxLength={1000}
              value={values.companyDescription}
              onChange={(e) => set("companyDescription", e.target.value)}
            />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="pcf-industry">산업 분류</FieldLabel>
          <TagPicker
            id="pcf-industry"
            options={options.industry}
            value={values.industry}
            onChange={(v) => set("industry", v)}
            disabled={!values.company || loadingIndustry}
          />
        </Field>
        {sources && sources.some((s) => s.quarter) && (
          <Field>
            <FieldLabel htmlFor="pcf-source">연결할 수주 기록</FieldLabel>
            <Select
              value={values.sourceOutreachId ?? MANUAL_SOURCE}
              onValueChange={(id) => {
                const source = sources.find((s) => s.outreachId === id);
                setValues((prev) => ({
                  ...prev,
                  sourceOutreachId: source?.outreachId,
                  expectedSourceOutreachVersion: source?.version,
                  quarter: sourceQuarter(source) ?? prev.quarter,
                }));
              }}
            >
              <SelectTrigger id="pcf-source" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={MANUAL_SOURCE}>수동 등록</SelectItem>
                {sources
                  .filter((s) => s.quarter)
                  .map((s) => (
                    <SelectItem key={s.outreachId} value={s.outreachId}>
                      {s.quarter} · {s.outreachId.slice(-6)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        <div className="project-create-form__row">
          <Field>
            <FieldLabel htmlFor="pcf-quarter" required>
              분기
            </FieldLabel>
            <Select disabled={sourceLocked} value={values.quarter} onValueChange={(v) => set("quarter", v)}>
              <SelectTrigger id="pcf-quarter" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {quarterOptions.map((q) => (
                  <SelectItem key={q.value} value={q.value}>
                    {q.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <label className="project-create-form__check">
            <Checkbox checked={values.side} onCheckedChange={(checked) => set("side", checked === true)} />
            Side 프로젝트
          </label>
        </div>
        <Field>
          <FieldLabel htmlFor="pcf-title" required>
            한줄설명
          </FieldLabel>
          <Input
            id="pcf-title"
            maxLength={300}
            aria-invalid={tried && !values.title.trim()}
            value={values.title}
            onChange={(e) => set("title", e.target.value)}
            placeholder="어떤 프로젝트인지 한 줄로"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="pcf-pageName">노션 제목</FieldLabel>
          <Input
            id="pcf-pageName"
            maxLength={200}
            value={values.pageName}
            onChange={(e) => set("pageName", e.target.value)}
            placeholder={autoPageName(companyName, values.quarter, values.side)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="pcf-image">썸네일</FieldLabel>
          <ThumbnailField id="pcf-image" file={image} dragging={dragging} onPick={chooseImage} onRemove={() => setImage(null)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="pcf-technology">기술 분류</FieldLabel>
          <TagPicker id="pcf-technology" options={options.technology} value={values.technology} onChange={(v) => set("technology", v)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="pcf-pm">PM</FieldLabel>
          <PeoplePicker id="pcf-pm" people={people} value={values.pmIds} onChange={(v) => set("pmIds", v)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="pcf-members">참여인원</FieldLabel>
          <PeoplePicker id="pcf-members" people={people} value={values.memberIds} onChange={(v) => set("memberIds", v)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="pcf-summary">프로젝트 요약</FieldLabel>
          <Textarea id="pcf-summary" rows={3} maxLength={5000} value={values.summary} onChange={(e) => set("summary", e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="pcf-resultUrl">결과 자료 링크</FieldLabel>
          <Input
            id="pcf-resultUrl"
            type="url"
            maxLength={2000}
            aria-invalid={tried && problems.some((p) => p.field === "resultUrl")}
            value={values.resultUrl}
            onChange={(e) => set("resultUrl", e.target.value)}
            placeholder="https://"
          />
        </Field>
      </div>
      <footer className={footerClassName}>
        {tried && problems.length > 0 && (
          <p className="project-create-form__problems" role="status">
            {problems.map((p) => p.label).join(" · ")} 확인
          </p>
        )}
        <Button type="button" variant="ghost" disabled={submitting} onClick={onCancel}>
          취소
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting ? "만드는 중…" : "프로젝트 만들기"}
        </Button>
      </footer>
    </form>
  );
}
