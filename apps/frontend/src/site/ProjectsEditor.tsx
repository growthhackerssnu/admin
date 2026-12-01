import { Check, ChevronsUpDown, CircleAlertIcon, Plus, TriangleAlertIcon, XIcon } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { Button as PlainButton } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import "@/components/ui/workspace-data.css";
import type { BlockEditorHandle } from "../components/editor/BlockEditor";
import type { PublicProject, WhitepaperOption } from "./content";
import { fetchThumbnailCandidates, uploadSiteImage } from "./api";
import { PublicBlocks } from "../projects/components/PublicBlocks";
import {
  EXTRA_SECTIONS,
  TEMPLATE,
  fromSections,
  guideFor,
  introProblems,
  joinLabel,
  pickThumbnails,
  quarterOptions,
  splitLabel,
  textToBody,
  toSections,
  withTemplate,
  type IntroSection,
} from "./publicIntro";
import "./editor.css";

// 구역 본문 편집기(ProseMirror)는 처음 그릴 때 따로 불러온다 — 홈페이지 편집·프로젝트 상세를 보기만 하는 번들은 그대로.
const IntroBodyEditor = lazy(() => import("./IntroBodyEditor"));

// 프로젝트 공개 소개 편집. 여기서 고친 내용은 홈페이지(/site)와 프로젝트 앱의 "공개 소개"에 같이 쓰인다.
// 백서(Notion) 내용은 여기에 불러오지도 보여주지도 않는다 — 연결은 제목으로 고르기만 한다.
// 한 건 양식(PublicProjectFields)은 프로젝트 앱의 수정 요청 창에서도 같이 쓴다(projects/pages/ProjectDetail.tsx).
// 양식(구역·안내·본문 문법)과 저장 형식(blocks) 변환은 publicIntro.ts.

type EditSection = IntroSection & { key: string };
const QUARTERS = quarterOptions().map((q) => ({ value: q, label: q }));

function ErrorAlert({ message }: { message: string }) {
  return (
    <Alert variant="destructive">
      <CircleAlertIcon />
      <AlertTitle>{message}</AlertTitle>
    </Alert>
  );
}

/** 검색해서 하나 고르기. 지우면 undefined를 넘긴다. */
function SearchSelect({
  value,
  options,
  onChange,
  placeholder,
  className,
}: {
  value: string | undefined;
  options: { value: string; label: string; disabled?: boolean }[];
  onChange: (value: string | undefined) => void;
  placeholder: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);
  return (
    <div className={`relative ${className ?? ""}`}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <PlainButton type="button" variant="outline" role="combobox" aria-expanded={open} className="ds-combobox-trigger">
            <span className={selected ? undefined : "text-muted-foreground"}>{selected?.label ?? placeholder}</span>
            <ChevronsUpDown />
          </PlainButton>
        </PopoverTrigger>
        <PopoverContent align="start" className="ds-workspace ds-combobox-content min-w-60">
          <Command>
            <CommandInput aria-label="검색" placeholder="검색" />
            <CommandList>
              <CommandEmpty>검색 결과가 없습니다.</CommandEmpty>
              <CommandGroup>
                {options.map((o) => (
                  <CommandItem
                    key={o.value}
                    value={o.value}
                    keywords={[o.label]}
                    disabled={o.disabled}
                    onSelect={() => {
                      onChange(o.value);
                      setOpen(false);
                    }}
                  >
                    <span>{o.label}</span>
                    {o.value === value && <Check aria-label="선택됨" className="ml-auto" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selected && (
        <button
          type="button"
          aria-label="선택 지우기"
          className="absolute top-1/2 right-8 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
          onClick={() => onChange(undefined)}
        >
          <XIcon className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/** 이미지 파일 하나 올리기(진행률·오류 포함). 올린 공개 주소를 돌려주고, 실패하면 null. */
export function useImageUpload(kind: "thumbnail" | "body") {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const upload = async (file: File | undefined) => {
    if (!file) return null;
    setError(null);
    setProgress(0);
    try {
      return await uploadSiteImage(file, kind, setProgress);
    } catch (e) {
      setError(e instanceof Error ? e.message : "이미지를 올리지 못했습니다.");
      return null;
    } finally {
      setProgress(null);
    }
  };
  return { upload, progress, error };
}

/** 숨긴 파일 선택창. pick()으로 열고, 고른 파일을 onFile로 넘긴다. */
export function useFilePicker(onFile: (file: File) => void) {
  const ref = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={ref}
      type="file"
      accept="image/png,image/jpeg,image/webp,image/gif"
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) onFile(file);
      }}
    />
  );
  return { input, pick: () => ref.current?.click() };
}

type Mode = "candidates" | "url" | null;

// 썸네일: 왼쪽 미리보기(파일을 끌어다 놓아도 된다) + 파일 올리기 · 기존 썸네일 쓰기 · 주소 입력.
// canUpload는 PR팀 편집기만(올리기는 홈페이지 저장과 같은 권한). 프로젝트 앱 요청 창은 고르기·주소만.
function ThumbnailPicker({ record, onChange, canUpload }: { record: PublicProject; onChange: (next: PublicProject) => void; canUpload: boolean }) {
  // 올리는 사이 다른 칸을 고쳐도 덮어쓰지 않게 가장 최근 값을 쓴다.
  const latest = useRef({ record, onChange });
  latest.current = { record, onChange };
  const setUrl = (thumbnailUrl: string | null) => latest.current.onChange({ ...latest.current.record, thumbnailUrl });
  const { upload, progress, error } = useImageUpload("thumbnail");
  const uploadFile = async (file: File | undefined) => {
    const url = await upload(file);
    if (url) setUrl(url);
  };
  const { input, pick } = useFilePicker((file) => void uploadFile(file));
  const [all, setAll] = useState<Awaited<ReturnType<typeof fetchThumbnailCandidates>>>([]);
  useEffect(() => {
    fetchThumbnailCandidates().then(setAll, () => setAll([]));
  }, []);
  const choices = pickThumbnails(all, record);
  const [mode, setMode] = useState<Mode>(null);
  const [over, setOver] = useState(false);
  const toggle = (next: Mode) => setMode(mode === next ? null : next);
  return (
    <div className="pi-thumbpick">
      <div
        className={`pi-thumbpick__preview${over ? " is-over" : ""}`}
        onDragOver={(e) => {
          if (!canUpload) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          if (!canUpload) return;
          e.preventDefault();
          setOver(false);
          void uploadFile(e.dataTransfer.files[0]);
        }}
      >
        {record.thumbnailUrl ? <img src={record.thumbnailUrl} alt="썸네일 미리보기" /> : <span>{canUpload ? "이미지를 여기에 끌어다 놓기" : "썸네일 없음"}</span>}
      </div>
      <div className="pi-thumbpick__side">
        <div className="pi-toolbar">
          {canUpload && (
            <Button size="small" onClick={pick} loading={progress !== null}>
              파일 올리기
            </Button>
          )}
          {choices.length > 0 && (
            <Button size="small" type={mode === "candidates" ? "primary" : "default"} onClick={() => toggle("candidates")}>
              기존 썸네일 쓰기 ({choices.length})
            </Button>
          )}
          <Button size="small" type={mode === "url" ? "primary" : "default"} onClick={() => toggle("url")}>
            주소 입력
          </Button>
          {record.thumbnailUrl && (
            <Button size="small" type="text" danger onClick={() => setUrl(null)}>
              빼기
            </Button>
          )}
        </div>
        {input}
        {progress !== null && <Progress value={progress} aria-label={`${progress}%`} />}
        {error && <ErrorAlert message={error} />}
        {mode === "candidates" && (
          <div className="pi-thumbpick__tiles">
            {choices.map((c) => (
              <button
                type="button"
                key={c.url}
                title={c.label}
                className={`pi-thumbpick__tile${c.url === record.thumbnailUrl ? " is-current" : ""}`}
                onClick={() => setUrl(c.url)}
              >
                <img src={c.url} alt={c.label} loading="lazy" />
                <span>{c.label}</span>
              </button>
            ))}
          </div>
        )}
        {mode === "url" && (
          <Input
            placeholder="https://…/thevc-logo.png"
            value={record.thumbnailUrl ?? ""}
            onChange={(e) => setUrl(e.target.value.trim() || null)}
          />
        )}
        <span className="pr-hint">{canUpload ? "PNG·JPG·WEBP·GIF, 10MB까지 · 600px로 줄여 저장합니다." : "기존 썸네일을 고르거나 이미지 주소를 넣으세요."}</span>
      </div>
    </div>
  );
}

function SectionCard({
  section,
  index,
  count,
  onChange,
  onMove,
  onRemove,
  canUpload,
}: {
  canUpload: boolean;
  section: EditSection;
  index: number;
  count: number;
  onChange: (next: EditSection) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const editor = useRef<BlockEditorHandle>(null);
  const guide = guideFor(section.title);
  const required = !!guide?.required;
  // 밖에서 본문을 통째로 바꿀 때(예시로 시작하기) 편집기를 새로 연다.
  const [version, setVersion] = useState(0);
  const insertImage = (url: string) => editor.current?.insertImage(url);
  const latest = useRef({ section, onChange });
  latest.current = { section, onChange };
  const { upload, progress, error } = useImageUpload("body");
  const { input, pick } = useFilePicker((file) => void upload(file).then((url) => url && insertImage(url)));
  const [pasting, setPasting] = useState<string | null>(null);
  const blocks = textToBody(section.body);
  return (
    <section className="pi-card">
      <header className="pi-card__head">
        {guide ? (
          <h3>{section.title}</h3>
        ) : (
          <Input
            className="pi-card__title"
            placeholder="구역 이름 (예: 참고 자료)"
            value={section.title}
            onChange={(e) => onChange({ ...section, title: e.target.value })}
          />
        )}
        {required ? <Tag color="red">필수</Tag> : <Tag>선택</Tag>}
        <span className="pi-spacer" />
        <Button size="small" type="text" disabled={index === 0} onClick={() => onMove(index - 1)} aria-label="위로">
          ↑
        </Button>
        <Button size="small" type="text" disabled={index === count - 1} onClick={() => onMove(index + 1)} aria-label="아래로">
          ↓
        </Button>
        {!required && (
          <Button size="small" type="text" danger onClick={onRemove}>
            구역 빼기
          </Button>
        )}
      </header>
      {guide && <p className="pi-card__guide">{guide.guide}</p>}
      <div className="pi-card__body">
        <div className="pi-card__write">
          <div className="pi-toolbar">
            <span className="pi-hint">
              <kbd>/</kbd> 목록·인용·이미지 · <kbd>⌘B</kbd> 줄 전체 굵게
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="small" loading={progress !== null} icon={<Plus size={14} aria-hidden />}>
                  이미지
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {canUpload && <DropdownMenuItem onSelect={() => pick()}>파일 올리기</DropdownMenuItem>}
                <DropdownMenuItem onSelect={() => setPasting("")}>주소 붙여넣기</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {input}
            {guide && !section.body.trim() && !guide.placeholder.startsWith("http") && (
              <Button
                size="small"
                type="link"
                onClick={() => {
                  onChange({ ...section, body: guide.placeholder });
                  setVersion((v) => v + 1);
                }}
              >
                예시로 시작하기
              </Button>
            )}
          </div>
          {progress !== null && <Progress value={progress} aria-label={`${progress}%`} />}
          {error && <ErrorAlert message={error} />}
          <Dialog open={pasting !== null} onOpenChange={(open) => !open && setPasting(null)}>
            <DialogContent>
              <form
                className="grid gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!pasting?.trim()) return;
                  insertImage(pasting.trim());
                  setPasting(null);
                }}
              >
                <DialogHeader>
                  <DialogTitle>이미지 주소 붙여넣기</DialogTitle>
                </DialogHeader>
                <Input autoFocus placeholder="https://…/image.png" value={pasting ?? ""} onChange={(e) => setPasting(e.target.value)} />
                <DialogFooter>
                  <Button onClick={() => setPasting(null)}>취소</Button>
                  <Button type="primary" htmlType="submit" disabled={!pasting?.trim()}>
                    넣기
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
          <Suspense
            fallback={
              <div className="notion-body pi-editor-surface">
                <PublicBlocks blocks={blocks} />
              </div>
            }
          >
            <IntroBodyEditor
              ref={editor}
              body={section.body}
              version={version}
              ariaLabel={`${section.title || "구역"} 본문`}
              uploadImage={canUpload ? upload : undefined}
              onChange={(body) => latest.current.onChange({ ...latest.current.section, body })}
            />
          </Suspense>
          {!section.body.trim() && guide?.placeholder && !guide.placeholder.startsWith("http") && (
            <p className="pi-empty">예: {guide.placeholder.split("\n")[0]}</p>
          )}
        </div>
      </div>
    </section>
  );
}

/** 공개 소개 한 건의 내용(기본 정보 + 양식 구역). 백서 연결·숨김은 /pr 목록에서만 고른다.
 *  열 때 한 번 blocks를 구역으로 나누고, 고칠 때마다 blocks로 다시 합쳐 onChange로 올린다
 *  (다른 소개를 열려면 key를 바꿔 새로 그린다). */
export function PublicProjectFields({
  record,
  onChange,
  canUpload = false,
}: {
  record: PublicProject;
  onChange: (next: PublicProject) => void;
  // 이미지 파일 올리기(PR팀 편집기만 — 홈페이지 저장과 같은 권한).
  canUpload?: boolean;
}) {
  const [sections, setSections] = useState<EditSection[]>(() =>
    withTemplate(toSections(record.blocks)).map((s) => ({ ...s, key: crypto.randomUUID() })),
  );
  const setAll = (next: EditSection[]) => {
    setSections(next);
    onChange({ ...record, blocks: fromSections(next) });
  };
  const label = splitLabel(record.label);
  const setLabel = (quarter: string | undefined, side: boolean) => onChange({ ...record, label: joinLabel(quarter, side, label.name) });
  const present = new Set(sections.map((s) => s.title));
  const problems = introProblems(record.headline, sections);

  return (
    <div className="pi-editor">
      <section className="pi-card">
        <header className="pi-card__head">
          <h3>기본 정보</h3>
        </header>
        <div className="pi-basics">
          <label className="pr-field">
            <span>기업명 (한글)</span>
            <Input
              placeholder="더브이씨"
              value={record.nameKo ?? ""}
              onChange={(e) => {
                const nameKo = e.target.value;
                const next = { ...record, nameKo: nameKo || null };
                // 목록 이름 뒤쪽이 기업명과 같았으면 같이 바꾼다(영문 이름을 쓰던 예전 소개는 그대로 둔다).
                if (!label.name || label.name === (record.nameKo ?? "")) next.label = joinLabel(label.quarter, label.side, nameKo);
                onChange(next);
              }}
            />
          </label>
          <label className="pr-field">
            <span>기업명 (영문)</span>
            <Input placeholder="THE VC" value={record.nameEn ?? ""} onChange={(e) => onChange({ ...record, nameEn: e.target.value || null })} />
          </label>
          <div className="pr-field">
            <span>분기</span>
            <div className="pi-row">
              <SearchSelect
                placeholder="26-3Q"
                className="pi-quarter"
                options={QUARTERS}
                value={label.quarter}
                onChange={(q) => setLabel(q, label.side)}
              />
              <label className="inline-flex items-center gap-2">
                <Checkbox checked={label.side} disabled={!label.quarter} onCheckedChange={(checked) => setLabel(label.quarter, checked === true)} />
                Side 프로젝트
              </label>
            </div>
          </div>
          <label className="pr-field">
            <span>목록 이름 (분기·기업명으로 자동으로 채워집니다)</span>
            <Input placeholder="26-2Q | 더브이씨" value={record.label} onChange={(e) => onChange({ ...record, label: e.target.value })} />
          </label>
          <label className="pr-field pi-basics__wide">
            <span>한 줄 제목 (필수 · 홈페이지 카드와 상세 맨 위에 크게 보입니다 · 줄을 바꾸면 여러 줄 제목)</span>
            <Textarea
              rows={1}
              className="min-h-9"
              placeholder="LLM 기반 R&D 과제 및 기업 정보 요약 파이프라인 구축"
              value={record.headline.join("\n")}
              onChange={(e) => onChange({ ...record, headline: e.target.value.split("\n") })}
            />
          </label>
          <div className="pr-field pi-basics__wide">
            <span>썸네일 (기업 로고 · 예: 더브이씨 로고)</span>
            <ThumbnailPicker record={record} onChange={onChange} canUpload={canUpload} />
          </div>
        </div>
      </section>

      <p className="pi-syntax">
        <b>쓰는 법</b> 홈페이지에 보일 모습 그대로 씁니다 · Enter로 새 문단 · 줄 맨 앞에 <code>- </code>는 목록,{" "}
        <code>&gt; </code>는 인용 · <code>⌘B</code> 줄 전체 굵게 · <code>/</code>로 블록 고르기 · 이미지는 이미지 추가 또는 붙여넣기
      </p>

      {sections.map((section, index) => (
        <SectionCard
          key={section.key}
          section={section}
          index={index}
          count={sections.length}
          onChange={(next) => setAll(sections.map((s, i) => (i === index ? next : s)))}
          onMove={(to) => {
            const next = [...sections];
            next.splice(to, 0, ...next.splice(index, 1));
            setAll(next);
          }}
          onRemove={() => setAll(sections.filter((_, i) => i !== index))}
          canUpload={canUpload}
        />
      ))}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button block type="dashed" className="border-dashed">
            + 구역 추가 (주제별 세부 프로세스·프로젝트별 성과·참고문헌·직접 입력)
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {[
            ...[...TEMPLATE, ...EXTRA_SECTIONS].filter((g) => !present.has(g.title)).map((g) => ({ key: g.title, label: g.title })),
            { key: "", label: "직접 입력…" },
          ].map(({ key, label }) => (
            <DropdownMenuItem
              key={key}
              onSelect={() => {
                const add = { title: key, body: "", key: crypto.randomUUID() };
                // PM 소회를 맨 끝에 두는 게 양식이라 새 구역은 그 앞에 넣는다.
                const pm = sections.findIndex((s) => s.title === "PM 소회");
                const at = pm < 0 ? sections.length : pm;
                setAll([...sections.slice(0, at), add, ...sections.slice(at)]);
              }}
            >
              {label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      {problems.length > 0 && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>아직 채울 곳이 있어요</AlertTitle>
          <AlertDescription>
            <ul className="pi-problems">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}

/** 승인 요청 전 확인(빈 배열이면 통과). */
export const publicProjectProblems = (record: PublicProject) => introProblems(record.headline, toSections(record.blocks));

export function ProjectsEditor({
  records,
  whitepapers,
  hidden,
  onChange,
  onHiddenChange,
}: {
  records: PublicProject[];
  whitepapers: WhitepaperOption[];
  hidden: string[];
  onChange: (next: PublicProject[]) => void;
  onHiddenChange: (next: string[]) => void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const set = (index: number, next: PublicProject) => onChange(records.map((r, i) => (i === index ? next : r)));
  const norm = (id: string) => id.replace(/-/g, "");
  const linkedIds = new Set(records.map((r) => norm(r.notionPageId)));
  const current = editing === null ? undefined : records[editing];
  return (
    <fieldset className="pr-list">
      <legend>공개 소개 ({records.length}) · 프로젝트 앱에도 같이 보입니다</legend>
      {/* 프로젝트는 프로젝트 탭(관리자·대협 팀장)에서 만든다. 새 공개 소개는 참여자가 프로젝트 상세에서 요청하고 여기 승인 큐로 들어온다. */}
      <Accordion type="multiple" className="pr-projects">
        {records.map((record, index) => {
          const linked = whitepapers.find((w) => norm(w.id) === norm(record.notionPageId));
          return (
            <AccordionItem key={record.notionPageId} value={record.notionPageId}>
              <AccordionTrigger className="py-2">
                <span className={hidden.includes(record.notionPageId) ? "pr-projects__hidden" : undefined}>
                  {record.label || "(이름 없음)"}
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <div className="pr-group">
                  <div className="pr-list__tools">
                    <label className="inline-flex items-center gap-2">
                      <Checkbox
                        checked={!hidden.includes(record.notionPageId)}
                        onCheckedChange={(checked) =>
                          onHiddenChange(
                            checked === true ? hidden.filter((id) => id !== record.notionPageId) : [...hidden, record.notionPageId],
                          )
                        }
                      />
                      홈페이지에 보이기
                    </label>
                    <span />
                    <Button size="small" type="text" danger onClick={() => onChange(records.filter((_, i) => i !== index))}>
                      삭제
                    </Button>
                  </div>
                  <div className="pr-field">
                    <span>연결할 백서 (프로젝트 앱에서 이 소개를 보여줄 프로젝트)</span>
                    <SearchSelect
                      placeholder="연결 안 함"
                      value={linked?.id}
                      options={whitepapers.map((w) => ({
                        value: w.id,
                        label: `${w.quarter ?? ""} ${w.title}`.trim(),
                        disabled: w.id !== linked?.id && linkedIds.has(norm(w.id)),
                      }))}
                      onChange={(id) => {
                        const nextId = id ?? `pr-${crypto.randomUUID()}`;
                        // 숨김 표시도 새 ID로 옮긴다.
                        if (hidden.includes(record.notionPageId))
                          onHiddenChange(hidden.map((h) => (h === record.notionPageId ? nextId : h)));
                        set(index, { ...record, notionPageId: nextId });
                      }}
                    />
                  </div>
                  <p className="pr-hint">{record.headline.join(" ") || "(한 줄 제목 없음)"}</p>
                  <Button type="primary" onClick={() => setEditing(index)}>
                    소개 내용 편집
                  </Button>
                </div>
              </AccordionContent>
            </AccordionItem>
          );
        })}
      </Accordion>
      <Sheet open={!!current} onOpenChange={(open) => !open && setEditing(null)}>
        <SheetContent className="w-[min(1280px,100vw)] gap-0 sm:max-w-none">
          <SheetHeader className="border-b">
            <SheetTitle>{current?.label || "공개 소개"}</SheetTitle>
            <SheetDescription className="pr-hint">고친 내용은 위쪽 저장 버튼을 눌러야 반영됩니다.</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto p-6">
            {current && editing !== null && (
              <PublicProjectFields key={editing} record={current} onChange={(next) => set(editing, next)} canUpload />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </fieldset>
  );
}
