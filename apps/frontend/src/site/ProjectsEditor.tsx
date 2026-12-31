import { Check, ChevronsUpDown, CircleAlertIcon, Plus, Trash2, TriangleAlertIcon, XIcon } from "lucide-react";
import { createContext, Fragment, lazy, Suspense, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { Button as PlainButton } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import "@/components/ui/workspace-data.css";
import type { PublicProject } from "./content";
import { fetchThumbnailCandidates, uploadSiteImage, type ImageUploader } from "./api";
import { PublicBlocks } from "../projects/components/PublicBlocks";
import {
  EXTRA_SECTIONS,
  TEMPLATE,
  fromSections,
  guideFor,
  introProblems,
  joinLabel,
  pickThumbnails,
  addSubItem,
  hasSubItems,
  processFollowsGoals,
  syncProcess,
  itemNumbers,
  fixPm,
  joinSection,
  moveItem,
  pmCompany,
  pmQuestions,
  quarterOptions,
  removeItem,
  SECTION_ITEMS,
  splitLabel,
  splitSection,
  stripNumber,
  textToBody,
  toSections,
  withTemplate,
  type IntroSection,
  type SectionItem,
  type SectionShape,
} from "./publicIntro";
import "./editor.css";

// 구역 본문 편집기(ProseMirror)는 처음 그릴 때 따로 불러온다 — 홈페이지 편집·프로젝트 상세를 보기만 하는 번들은 그대로.
const IntroBodyEditor = lazy(() => import("./IntroBodyEditor"));

// 프로젝트 공개 소개 편집. 여기서 고친 내용은 홈페이지(/site)와 프로젝트 앱의 "공개 소개"에 같이 쓰인다.
// 백서(Notion) 내용은 여기에 불러오지도 보여주지도 않는다 — 연결은 제목으로 고르기만 한다.
// 한 건 양식(PublicProjectFields)은 프로젝트 상세의 공개 소개 탭 왼쪽에 펼쳐 쓴다(오른쪽은 IntroPreview, projects/pages/ProjectDetail.tsx).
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
              <CommandEmpty>검색 결과가 없어요.</CommandEmpty>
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

// 어디에 올리나: 기본은 /pr 편집기(바로 공개 버킷). 프로젝트 상세 공개 소개 탭은 승인 전 임시 버킷(introImageUploader).
const UploaderContext = createContext<ImageUploader>(uploadSiteImage);

/** 이미지 파일 하나 올리기(진행률·오류 포함). 올린 주소를 돌려주고, 실패하면 null. */
export function useImageUpload(kind: "thumbnail" | "body") {
  const uploadTo = useContext(UploaderContext);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const upload = async (file: File | undefined) => {
    if (!file) return null;
    setError(null);
    setProgress(0);
    try {
      return await uploadTo(file, kind, setProgress);
    } catch (e) {
      setError(e instanceof Error ? e.message : "이미지를 올리지 못했어요.");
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
// canUpload: 올릴 곳이 있을 때(PR팀 편집기는 공개 버킷, 프로젝트 상세 공개 소개 탭은 승인 전 임시 버킷 — UploaderContext).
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
            placeholder="예: https://…/thevc-logo.png"
            value={record.thumbnailUrl ?? ""}
            onChange={(e) => setUrl(e.target.value.trim() || null)}
          />
        )}
      </div>
    </div>
  );
}

/** 본문 칸 하나: 블록 편집기 + 이미지 넣기(파일·주소). 비었으면 아래에 "예:" 한 줄. */
function BodyField({
  body,
  onChange,
  canUpload,
  ariaLabel,
}: {
  body: string;
  onChange: (body: string) => void;
  canUpload: boolean;
  ariaLabel: string;
}) {
  const latest = useRef(onChange);
  latest.current = onChange;
  // 이미지는 본문에서 "/"(이미지 올리기·주소), 붙여넣기, 끌어 놓기로 넣는다.
  const { upload, progress, error } = useImageUpload("body");
  return (
    <div className="pi-card__write">
      {progress !== null && <Progress value={progress} aria-label={`${progress}%`} />}
      {error && <ErrorAlert message={error} />}
      <Suspense
        fallback={
          <div className="notion-body pi-editor-surface">
            <PublicBlocks blocks={textToBody(body)} />
          </div>
        }
      >
        <IntroBodyEditor
          body={body}
          ariaLabel={ariaLabel}
          uploadImage={canUpload ? upload : undefined}
          onChange={(next) => latest.current(next)}
        />
      </Suspense>
    </div>
  );
}

type KeyedShape = Omit<SectionShape, "items"> & {
  items: (SectionItem & { key: string })[];
};
const keyed = (shape: SectionShape | null): KeyedShape | null =>
  shape && {
    ...shape,
    items: shape.items.map((i) => ({ ...i, key: crypto.randomUUID() })),
  };

function SectionCard({
  section,
  index,
  count,
  onChange,
  onMove,
  onRemove,
  canUpload,
  linked = false,
  onLink,
}: {
  /** 진행 프로세스가 세부 목표를 따라간다: 제목·순서는 세부 목표에서 오고, 설명만 쓴다. */
  linked?: boolean;
  /** 세부 목표대로 맞추기(따라가지 않는 옛 진행 프로세스에만) */
  onLink?: () => void;
  canUpload: boolean;
  section: EditSection;
  index: number;
  count: number;
  onChange: (next: EditSection) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const guide = guideFor(section.title);
  const required = !!guide?.required;
  // 로드맵처럼 늘 있는 기본 구역은 비워 둘 수 있지만 빼지 않는다.
  const removable = !required && !guide?.basic;
  const spec = guide ? SECTION_ITEMS[section.title] : undefined;
  const latest = useRef({ section, onChange });
  latest.current = { section, onChange };
  // 항목 블록으로 나눠 쓰는 구역(SECTION_ITEMS)이면 줄글 + 항목. 열 때 한 번 나누고, 고칠 때마다 본문으로 다시 합친다.
  // 나눌 수 없는 옛 글이면 null — 본문 칸 하나로 고친다.
  const [shape, setShapeState] = useState(() => (guide ? keyed(splitSection(section.title, section.body)) : null));
  const shapeRef = useRef(shape);
  const updateShape = (change: (prev: KeyedShape) => KeyedShape) => {
    if (!shapeRef.current) return;
    const next = change(shapeRef.current);
    shapeRef.current = next;
    setShapeState(next);
    latest.current.onChange({
      ...latest.current.section,
      body: joinSection(latest.current.section.title, next),
    });
  };
  const setBody = (body: string) => latest.current.onChange({ ...latest.current.section, body });
  const numbers = shape?.numbering ? itemNumbers(shape.numbering, shape.items) : [];
  // 번호 붙는 구역은 하위 항목을 묶음째 옮긴다. 번호 없이 쓴 옛 구역은 한 칸씩.
  const moveIn = <T extends SectionItem>(items: T[], i: number, dir: -1 | 1) =>
    shape?.numbering ? moveItem(items, i, dir) : items[i + dir] ? move(items, i, i + dir) : null;

  const shown = (item: SectionItem) => !linked || item.level === 0 || !!item.title.trim();
  // 진행 프로세스가 세부 목표를 따라가거나(linked) 질문이 정해진 구역(PM 소회)은 항목을 고치지 않는다.
  const fixedItems = linked || !!spec?.fixed;
  // 번호 없는 카드는 세부 목표를 따라갈 때도 고치고 뺄 수 있다(옮기기는 따라가지 않을 때만 — 따라가면 늘 맨 뒤).
  const editable = (item: SectionItem) => !spec?.fixed && (!linked || item.level === 0);
  // 항목 하나. 번호 붙는 구역은 위 항목 블록 안에 하위 항목과 "하위 … 추가" 칸을 넣는다(children).
  const nested = !!shape?.numbering && !!spec?.subNoun;
  // 방금 더한 항목의 제목 칸으로 커서를 옮긴다(그려진 다음에).
  const cardRef = useRef<HTMLElement>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  useEffect(() => {
    if (!focusKey) return;
    cardRef.current?.parentElement?.querySelector<HTMLInputElement>(`[data-item-key="${focusKey}"]`)?.focus();
    setFocusKey(null);
  }, [focusKey]);
  const renderItem = (item: SectionItem & { key: string }, i: number, children?: ReactNode) =>
    spec &&
    shape && (
      <div key={item.key} className={cn("pi-item", nested && item.level === 2 && "pi-item--sub")}>
        <div className="pi-item__head">
          <span className={cn(spec.fixed && "pi-item__question")}>
            {shape.numbering && item.level === 0
              ? "번호 없음"
              : linked
              ? [numbers[i], item.title.trim()].filter(Boolean).join(" ")
              : spec.fixed
                ? item.title
                : shape.numbering
                ? (numbers[i] ?? "")
                : `${spec.noun} ${i + 1}`}
          </span>
          <span className="pi-spacer" />
          {editable(item) && (
            <>
              {!linked && (
              <>
              <Button
                size="small"
                type="text"
                disabled={!moveIn(shape.items, i, -1)}
                aria-label={`${spec.noun} 위로`}
                onClick={() =>
                  updateShape((s) => ({
                    ...s,
                    items: moveIn(s.items, i, -1) ?? s.items,
                  }))
                }
              >
                ↑
              </Button>
              <Button
                size="small"
                type="text"
                disabled={!moveIn(shape.items, i, 1)}
                aria-label={`${spec.noun} 아래로`}
                onClick={() =>
                  updateShape((s) => ({
                    ...s,
                    items: moveIn(s.items, i, 1) ?? s.items,
                  }))
                }
              >
                ↓
              </Button>
              </>
              )}
              <Button
                size="small"
                type="text"
                aria-label={`${spec.noun} 빼기`}
                icon={<Trash2 size={14} aria-hidden />}
                onClick={() =>
                  updateShape((s) => {
                    const at = s.items.findIndex((x) => x.key === item.key);
                    return {
                      ...s,
                      items: s.numbering ? removeItem(s.items, at) : s.items.filter((x) => x.key !== item.key),
                    };
                  })
                }
              />
            </>
          )}
        </div>
        {editable(item) && (
          <Input
            data-item-key={item.key}
            aria-label={`${spec.noun} ${i + 1} ${spec.title === "quote" ? "질문" : "제목"}`}
            placeholder={
              shape.numbering && item.level === 0
                ? "예: [추가 분석]"
                : !shape.numbering
                ? spec.titlePlaceholder
                : item.level === 2 && spec.subPlaceholder
                  ? spec.subPlaceholder
                  : `예: ${stripNumber(spec.titlePlaceholder.replace(/^예: /, ""))}`
            }
            value={item.title}
            onChange={(e) => {
              const title = e.target.value;
              updateShape((s) => ({
                ...s,
                items: s.items.map((x) => (x.key === item.key ? { ...x, title } : x)),
              }));
            }}
          />
        )}
        {(!shape.numbering ||
          item.level !== 1 ||
          !!item.body.trim() ||
          (!spec.topTitleOnly && !hasSubItems(shape.items, i))) && (
          <BodyField
            body={item.body}
            ariaLabel={`${spec.noun} ${i + 1} ${spec.title === "quote" ? "답" : "설명"}`}
            canUpload={canUpload}
            onChange={(body) =>
              updateShape((s) => ({
                ...s,
                items: s.items.map((x) => (x.key === item.key ? { ...x, body } : x)),
              }))
            }
          />
        )}
        {children}
      </div>
    );

  const itemList = spec && shape && (
    <div className="pi-items">
      {!spec.itemsCard && (spec.lead || shape.lead.trim()) && (
        <div className="pr-field">
          <span>{spec.lead?.label ?? "줄글"}</span>
          <BodyField
            body={shape.lead}
            ariaLabel={`${section.title} ${spec.lead?.label ?? "줄글"}`}
            canUpload={canUpload}
            onChange={(lead) => updateShape((s) => ({ ...s, lead }))}
          />
        </div>
      )}
      {linked && !shape.items.some(shown) && <p className="pi-empty">세부 목표를 쓰면 여기에 주제가 생겨요.</p>}
      {groupsOf(shape.items, nested).map(({ start, end }) => {
        const parent = shape.items[start]!;
        const subs = shape.items.slice(start + 1, end).map((item, n) => (shown(item) ? renderItem(item, start + 1 + n) : null));
        // 따라가는 진행 프로세스에서 제목 없는 목표는 숨기되 그 하위 주제는 보인다.
        if (!shown(parent)) return <Fragment key={parent.key}>{subs}</Fragment>;
        if (!nested || parent.level !== 1) return renderItem(parent, start);
        return renderItem(
          parent,
          start,
          <>
            {subs}
            {!fixedItems && (
              <SubItemAdder
                label={`${spec.subNoun} 추가`}
                onAdd={() => {
                  const key = crypto.randomUUID();
                  updateShape((s) => ({
                    ...s,
                    items: addSubItem(
                      s.items,
                      s.items.findIndex((x) => x.key === parent.key),
                      { title: "", body: "", level: 2, key },
                    ),
                  }));
                  setFocusKey(key);
                }}
              />
            )}
          </>,
        );
      })}
      {!fixedItems && (
        <Button
          block
          type="dashed"
          className="border-dashed"
          icon={<Plus size={14} aria-hidden />}
          onClick={() => {
            const key = crypto.randomUUID();
            updateShape((s) => ({ ...s, items: [...s.items, { title: "", body: "", level: 1, key }] }));
            setFocusKey(key);
          }}
        >
          {spec.noun} 추가
        </Button>
      )}
      {spec.plainCards && (
        <Button
          block
          type="dashed"
          className="border-dashed"
          icon={<Plus size={14} aria-hidden />}
          onClick={() => {
            const key = crypto.randomUUID();
            updateShape((s) => ({ ...s, items: [...s.items, { title: "", body: "", level: 0, key }] }));
            setFocusKey(key);
          }}
        >
          번호 없는 카드 추가
        </Button>
      )}
    </div>
  );

  return (
    <>
      <section className="pi-card" ref={cardRef}>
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
          {onLink && (
            <Button size="small" type="link" onClick={onLink}>
              세부 목표대로 맞추기
            </Button>
          )}
          <Button size="small" type="text" disabled={index === 0} onClick={() => onMove(index - 1)} aria-label="위로">
            ↑
          </Button>
          <Button size="small" type="text" disabled={index === count - 1} onClick={() => onMove(index + 1)} aria-label="아래로">
            ↓
          </Button>
          {removable && (
            <Button size="small" type="text" danger onClick={onRemove}>
              구역 빼기
            </Button>
          )}
        </header>
        {guide && <p className="pi-card__guide">{guide.guide}</p>}
        {spec && shape ? (
          spec.itemsCard ? (
            // 줄글은 이 카드에, 항목은 아래 따로 된 필수 카드(세부 목표)에
            <BodyField
              body={shape.lead}
              ariaLabel={section.title}
              canUpload={canUpload}
              onChange={(lead) => updateShape((s) => ({ ...s, lead }))}
            />
          ) : (
            itemList
          )
        ) : (
          <BodyField
            body={section.body}
            ariaLabel={`${section.title || "구역"} 본문`}
            canUpload={canUpload}
            onChange={setBody}
          />
        )}
      </section>
      {spec?.itemsCard && shape && (
        <section className="pi-card">
          <header className="pi-card__head">
            <h3>{spec.itemsCard.title}</h3>
            <Tag color="red">필수</Tag>
          </header>
          <p className="pi-card__guide">{spec.itemsCard.guide}</p>
          {itemList}
        </section>
      )}
    </>
  );
}

// 진행 프로세스의 주제 제목 줄만(설명 빼고) — 구조가 바뀌었는지 보는 데 쓴다.
const processOutline = (body: string) =>
  splitSection("진행 프로세스", body)
    ?.items.filter((i) => i.level !== 0) // 번호 없는 카드는 빼야 그 제목을 쓰는 동안 카드가 새로 그려지지 않는다
    .map((i) => `${i.level}${i.title}`)
    .join("\n") ?? "";

// 번호 붙는 구역: 위 항목과 바로 뒤 하위 항목을 한 묶음으로(블록 안에 넣어 그린다). 아니면 한 칸씩.
function groupsOf(items: SectionItem[], nested: boolean): { start: number; end: number }[] {
  const groups: { start: number; end: number }[] = [];
  items.forEach((item, i) => {
    const last = groups[groups.length - 1];
    if (nested && item.level === 2 && last) last.end = i + 1;
    else groups.push({ start: i, end: i + 1 });
  });
  return groups;
}

/** 블록 맨 아래 점선 칸: 누르면 그 블록 안에 빈 하위 항목이 바로 생긴다(제목 칸으로 커서가 간다). */
function SubItemAdder({ label, onAdd }: { label: string; onAdd: () => void }) {
  return (
    <button type="button" className="pi-subadd" onClick={onAdd}>
      <Plus size={14} aria-hidden />
      {label}
    </button>
  );
}

function move<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** 공개 소개 한 건의 내용(기본 정보 + 양식 구역). 백서 연결·숨김은 /pr 목록에서만 고른다.
 *  열 때 한 번 blocks를 구역으로 나누고, 고칠 때마다 blocks로 다시 합쳐 onChange로 올린다
 *  (다른 소개를 열려면 key를 바꿔 새로 그린다). */
// 본문 칸 쓰는 법 범례: 누르거나 줄 맨 앞에 치는 것 → 되는 것
const SYNTAX: [string, string][] = [
  ["Enter", "새 문단"],
  ["- ", "목록"],
  ["> ", "인용"],
  ["⌘B", "줄 굵게"],
  ["/", "블록 고르기"],
  ["⌘V", "이미지 붙여넣기"],
];

export function PublicProjectFields({
  record,
  onChange,
  canUpload: canUploadProp = false,
  upload,
}: {
  record: PublicProject;
  onChange: (next: PublicProject) => void;
  // 이미지 파일 올리기(PR팀 편집기만 — 홈페이지 저장과 같은 권한).
  canUpload?: boolean;
  /** 이미지를 올릴 곳(주면 올리기가 켜진다). 프로젝트 상세는 승인 전 임시 버킷(introImageUploader). */
  upload?: ImageUploader;
}) {
  const canUpload = canUploadProp || !!upload;
  const bodyOf = (list: { title: string; body: string }[], title: string) => list.find((s) => s.title === title)?.body ?? "";
  // PM 소회 질문은 고정 넷. 첫 질문의 기업명은 기본 정보를 따른다.
  const companyOf = pmCompany;
  const withPm = <T extends { title: string; body: string }>(list: T[], rec: PublicProject): T[] =>
    list.map((s) => (s.title === "PM 소회" ? { ...s, body: fixPm(s.body, companyOf(rec)) } : s));
  const [sections, setSections] = useState<EditSection[]>(() => {
    const opened = withPm(withTemplate(toSections(record.blocks)), record);
    // 진행 프로세스가 비어 있고 세부 목표가 있으면 열 때부터 주제를 깔아 둔다(저장은 다음에 고칠 때).
    const intro = bodyOf(opened, "프로젝트 소개");
    const process = bodyOf(opened, "진행 프로세스");
    const synced = processFollowsGoals(intro, process) ? syncProcess(intro, process) : null;
    return opened.map((s) => ({
      ...s,
      ...(s.title === "진행 프로세스" && synced !== null ? { body: synced } : {}),
      key: crypto.randomUUID(),
    }));
  });
  // 진행 프로세스가 세부 목표를 따라가는가. 이미 같은 구조(또는 비어 있음)면 처음부터, 아니면 "세부 목표대로 맞추기"를 누를 때.
  const [linked, setLinked] = useState(() =>
    processFollowsGoals(bodyOf(sections, "프로젝트 소개"), bodyOf(sections, "진행 프로세스")),
  );
  const setAll = (next: EditSection[], follow = linked, rec = record) => {
    next = withPm(next, rec);
    // 세부 목표가 바뀌면 진행 프로세스 주제를 그 구조대로 다시 짠다(설명은 남긴다).
    if (follow) {
      const synced = syncProcess(bodyOf(next, "프로젝트 소개"), bodyOf(next, "진행 프로세스"));
      if (synced !== null) next = next.map((s) => (s.title === "진행 프로세스" ? { ...s, body: synced } : s));
    }
    setSections(next);
    onChange({ ...rec, blocks: fromSections(next) });
  };
  // 세부 목표를 하나라도 써야 맞출 수 있다(빈 목표에 맞추면 옛 진행 프로세스가 비어 버린다).
  const canLink =
    !linked &&
    !!splitSection("프로젝트 소개", bodyOf(sections, "프로젝트 소개"))?.items.some((i) => i.title.trim()) &&
    syncProcess(bodyOf(sections, "프로젝트 소개"), bodyOf(sections, "진행 프로세스")) !== null;
  const label = splitLabel(record.label);
  const setLabel = (quarter: string | undefined, side: boolean) => onChange({ ...record, label: joinLabel(quarter, side, label.name) });
  const present = new Set(sections.map((s) => s.title));
  const problems = introProblems(record.headline, sections);

  return (
    <UploaderContext.Provider value={upload ?? uploadSiteImage}>
    <div className="pi-editor">
      <section className="pi-card">
        <header className="pi-card__head">
          <h3>기본 정보</h3>
        </header>
        <div className="pi-basics">
          <label className="pr-field">
            <span>기업명 (한글)</span>
            <Input
              placeholder="예: 더브이씨"
              value={record.nameKo ?? ""}
              onChange={(e) => {
                const nameKo = e.target.value;
                const next = { ...record, nameKo: nameKo || null };
                // 목록 이름 뒤쪽이 기업명과 같았으면 같이 바꾼다(영문 이름을 쓰던 예전 소개는 그대로 둔다).
                if (!label.name || label.name === (record.nameKo ?? "")) next.label = joinLabel(label.quarter, label.side, nameKo);
                setAll(sections, linked, next);
              }}
            />
          </label>
          <label className="pr-field">
            <span>기업명 (영문)</span>
            <Input
              placeholder="예: THE VC"
              value={record.nameEn ?? ""}
              onChange={(e) => setAll(sections, linked, { ...record, nameEn: e.target.value || null })}
            />
          </label>
          <div className="pr-field">
            <span>분기</span>
            <div className="pi-row">
              <SearchSelect
                placeholder="예: 26-3Q"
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
            <span>목록 이름 (분기·기업명으로 자동으로 채워져요)</span>
            <Input
              placeholder="예: 26-2Q | 더브이씨"
              value={record.label}
              onChange={(e) => onChange({ ...record, label: e.target.value })}
            />
          </label>
          <label className="pr-field pi-basics__wide">
            <span>한 줄 제목 (필수 · 홈페이지 카드와 상세 맨 위에 크게 보여요 · 줄을 바꾸면 여러 줄 제목)</span>
            <Textarea
              rows={1}
              className="min-h-9"
              placeholder="예: LLM 기반 R&D 과제 및 기업 정보 요약 파이프라인 구축"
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

      <dl className="pi-syntax" aria-label="쓰는 법">
        {SYNTAX.map(([key, label]) => (
          <div key={label}>
            <dt>
              <kbd>{key}</kbd>
            </dt>
            <dd>{label}</dd>
          </div>
        ))}
      </dl>

      {sections.map((section, index) => (
        <SectionCard
          // 따라가는 진행 프로세스는 주제 구조가 바뀔 때마다 새로 연다(제목·순서가 세부 목표에서 온다).
          key={
            section.title === "진행 프로세스" && linked
              ? `${section.key}:${processOutline(section.body)}`
              : section.title === "PM 소회"
                ? `${section.key}:${pmQuestions(companyOf(record))[0]}`
                : section.key
          }
          linked={section.title === "진행 프로세스" && linked}
          onLink={
            section.title === "진행 프로세스" && canLink
              ? () => {
                  setLinked(true);
                  setAll(sections, true);
                }
              : undefined
          }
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
    </UploaderContext.Provider>
  );
}

/** 승인 요청 전 확인(빈 배열이면 통과). */
export const publicProjectProblems = (record: PublicProject) => introProblems(record.headline, toSections(record.blocks));
