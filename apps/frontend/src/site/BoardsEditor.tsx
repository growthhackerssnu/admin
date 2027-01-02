import { lazy, Suspense, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, CircleAlertIcon, FileText, ImagePlus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { AppButton as Button } from "@/components/ui/app-button";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import { ConfirmDialog } from "@/components/ui/confirmation-dialog";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { LoadingScreen } from "@/lib/LoadingScreen";
import { uploadSiteFile } from "./api";
import type { Announcement, FaqItem, SiteContent, SiteFile } from "./content";
import { useFilePicker, useImageUpload } from "./ProjectsEditor";

// /pr/edit 탭: JOIN US의 공지(ANNOUNCEMENT)·FAQ 글과 PROCESS의 내려받기 파일.
// 모두 content(boards·files)에 들어가 '저장'하면 초안, 미리보기·공개에서 공개하면 홈페이지에 보인다.
// 본문 편집기(ProseMirror)는 글을 열 때 따로 불러온다.
const BoardBodyEditor = lazy(() => import("./BoardBodyEditor"));

type Boards = NonNullable<SiteContent["boards"]>;
const EMPTY_BOARDS: Boards = { announcements: [], faq: [] };
const today = () => new Date().toISOString().slice(0, 10);
const newId = () => `pr-${Date.now().toString(36)}`;

// PROCESS의 설명회 자료 버튼(site.js가 data-ghs-file="briefing"인 링크에 넣는다). 저장한 적이 없으면 이 값.
export const FILE_SLOTS: { key: string; title: string; fallback: SiteFile }[] = [
  {
    key: "briefing",
    title: "PROCESS · 설명회 자료 버튼",
    fallback: {
      label: "20기 리크루팅 설명회 자료",
      url: "https://ugqvukgzyokugpdssmlu.supabase.co/storage/v1/object/public/site-files/gh20-recruiting-briefing.pdf?v=2",
    },
  },
];

function BodyField({ html, version, onChange }: { html: string; version: string; onChange: (html: string) => void }) {
  const image = useImageUpload("body");
  return (
    <>
      <Suspense fallback={<LoadingScreen inline />}>
        <BoardBodyEditor html={html} version={version} onChange={onChange} uploadImage={image.upload} ariaLabel="본문" />
      </Suspense>
      {image.error && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>{image.error}</AlertTitle>
        </Alert>
      )}
    </>
  );
}

// 공지·FAQ 글쓰기 화면: 블로그 글쓰기처럼 화면 전체를 쓰고, 가운데 한 줄(읽기 좋은 폭)에 커버 · 큰 제목 · 날짜 · 본문만 둔다.
// 상자·취소/적용 버튼 없이, 쓰는 그대로 목록에 들어간다(닫을 때 반영. 제목이 비어 있으면 새 글은 버린다).
// 위 줄은 ← 돌아가기, 휴지통, 발행. 발행은 관리자·PR 팀장이면 바로 ghsnu.com에 공개하고,
// 다른 PR팀은 '승인 요청'(저장 → PR 팀장이 페이지 변경 승인에서 공개).
function Writer({
  open,
  backLabel,
  onClose,
  onDelete,
  publish,
  children,
}: {
  open: boolean;
  backLabel: string;
  onClose: () => void;
  onDelete?: () => void;
  publish: { label: string; disabled: boolean; run: () => Promise<void> };
  children: ReactNode;
}) {
  const [publishing, setPublishing] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="pr-writer" showCloseButton={false} aria-describedby={undefined}>
        <DialogTitle className="sr-only">{backLabel} 쓰기</DialogTitle>
        <header className="pr-writer__bar">
          <Button type="text" icon={<ArrowLeft size={16} />} onClick={onClose}>
            {backLabel}
          </Button>
          <span className="pr-writer__spacer" />
          {onDelete && (
            <ConfirmDialog title="이 글을 지울까요? 저장해야 반영돼요." okText="삭제" danger onConfirm={onDelete}>
              <Button type="text" danger aria-label="삭제" title="삭제" icon={<Trash2 size={16} />} />
            </ConfirmDialog>
          )}
          <Button
            type="primary"
            disabled={publish.disabled}
            loading={publishing}
            onClick={() => {
              setPublishing(true);
              void publish.run().finally(() => setPublishing(false));
            }}
          >
            {publish.label}
          </Button>
        </header>
        <div className="pr-writer__scroll">
          <article className="pr-writer__page">{children}</article>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 큰 제목 칸: 줄이 넘치면 아래로 늘어난다. Enter는 본문으로 넘기지 않고 막기만 한다(제목은 한 줄 글). */
function TitleField({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (value: string) => void }) {
  return (
    <textarea
      className="pr-writer__title"
      rows={1}
      aria-label={placeholder}
      placeholder={placeholder}
      value={value}
      ref={(el) => {
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${el.scrollHeight}px`;
      }}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
      onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
    />
  );
}

function AnnouncementWriter({ item, setItem }: { item: Announcement; setItem: Dispatch<SetStateAction<Announcement | null>> }) {
  const thumb = useImageUpload("thumbnail");
  // 올리는 동안 제목을 고쳐도 덮지 않게 그때의 값에 썸네일만 넣는다.
  const picker = useFilePicker((file) => void thumb.upload(file).then((url) => url && setItem((cur) => cur && { ...cur, thumbnail: url })));
  const onChange = (next: Announcement) => setItem(next);
  return (
    <>
      {/* 커버(목록 썸네일): 있으면 넓게, 없으면 제목 위에 마우스를 올릴 때만 '커버 추가'. */}
      {item.thumbnail ? (
        <figure className="pr-writer__cover">
          <img src={item.thumbnail} alt="" />
          <div className="pr-writer__cover-tools">
            <Button size="small" onClick={picker.pick} loading={thumb.progress !== null}>
              바꾸기
            </Button>
            <Button size="small" onClick={() => onChange({ ...item, thumbnail: null })}>
              빼기
            </Button>
          </div>
        </figure>
      ) : (
        <div className="pr-writer__add-cover">
          <Button type="text" size="small" icon={<ImagePlus size={14} />} onClick={picker.pick} loading={thumb.progress !== null}>
            커버 추가
          </Button>
        </div>
      )}
      {picker.input}
      {thumb.error && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>{thumb.error}</AlertTitle>
        </Alert>
      )}
      <TitleField value={item.title} placeholder="제목" onChange={(title) => onChange({ ...item, title })} />
      <div className="pr-writer__meta">
        <input
          type="date"
          aria-label="날짜"
          className="pr-writer__date"
          value={item.date}
          onChange={(e) => e.target.value && onChange({ ...item, date: e.target.value })}
        />
      </div>
      <BodyField html={item.html} version={item.id} onChange={(html) => onChange({ ...item, html })} />
    </>
  );
}

type PublishProps = {
  /** 지금 ghsnu.com에 공개된 내용. 목록에서 '공개 전' 표시에 쓴다. */
  published: SiteContent | null;
  canPublish: boolean;
  /** 이 내용을 저장(+ 권한이 있으면 공개)한다. 성공하면 true. label은 이 글 제목(확인 창에서 이 글을 뺀 변경만 보이려고). */
  onPublish: (next: SiteContent, label: string) => Promise<boolean>;
};

/** 공개본과 다른 글(새 글·고친 글)에 붙는 작은 표시. */
function Unpublished({ show }: { show: boolean }) {
  return show ? <span className="pr-post__state">공개 전</span> : null;
}
const sameItem = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// 공지 목록: 블로그 글 목록처럼 썸네일 · 제목 · 날짜. 줄을 누르면 글쓰기 화면, 휴지통은 마우스를 올릴 때만.
export function AnnouncementsEditor({
  content,
  onChange,
  published,
  canPublish,
  onPublish,
}: { content: SiteContent; onChange: (content: SiteContent) => void } & PublishProps) {
  const boards = content.boards ?? EMPTY_BOARDS;
  const live = new Map((published?.boards?.announcements ?? []).map((a) => [a.id, a]));
  const withEditing = (item: Announcement) =>
    [...boards.announcements.filter((a) => a.id !== item.id), item].sort((a, b) => b.date.localeCompare(a.date));
  const [editing, setEditing] = useState<Announcement | null>(null);
  const set = (announcements: Announcement[]) => onChange({ ...content, boards: { ...boards, announcements } });
  const remove = (id: string) => set(boards.announcements.filter((x) => x.id !== id));
  const close = () => {
    if (!editing) return;
    const rest = boards.announcements.filter((a) => a.id !== editing.id);
    const before = boards.announcements.find((a) => a.id === editing.id);
    setEditing(null);
    if (!editing.title.trim()) {
      // 제목 없는 새 글은 버린다. 이미 있던 글은 고치기 전 그대로 둔다.
      if (!before) return;
      return toast.error("제목이 비어 있어 고친 내용을 반영하지 않았어요.");
    }
    if (JSON.stringify(before) === JSON.stringify(editing)) return;
    // 날짜 최신순으로 둔다(홈페이지 목록 순서).
    set([...rest, editing].sort((a, b) => b.date.localeCompare(a.date)));
  };
  const existing = editing && boards.announcements.some((a) => a.id === editing.id);
  return (
    <div className="pr-posts">
      <div className="pr-posts__head">
        <HeaderIconButton primary icon={Plus} label="공지 추가" onClick={() => setEditing({ id: newId(), title: "", date: today(), thumbnail: null, html: "" })} />
      </div>
      {!boards.announcements.length ? (
        <p className="pr-hint">공지가 없어요.</p>
      ) : (
        <ul className="pr-posts__list">
          {boards.announcements.map((a) => (
            <li key={a.id} className="pr-post">
              <button type="button" className="pr-post__open" onClick={() => setEditing(a)}>
                <span className="pr-post__thumb">{a.thumbnail ? <img src={a.thumbnail} alt="" /> : <FileText size={18} aria-hidden />}</span>
                <span className="pr-post__text">
                  <strong>{a.title || "(제목 없음)"}</strong>
                  <small>
                    {a.date.replaceAll("-", ".")}
                    <Unpublished show={!!published && !sameItem(live.get(a.id), a)} />
                  </small>
                </span>
              </button>
              <ConfirmDialog title="이 공지를 지울까요? 저장해야 반영돼요." okText="삭제" danger onConfirm={() => remove(a.id)}>
                <Button className="pr-post__action" type="text" danger aria-label={`${a.title} 삭제`} title="삭제" icon={<Trash2 size={14} />} />
              </ConfirmDialog>
            </li>
          ))}
        </ul>
      )}
      <Writer
        open={!!editing}
        backLabel="공지"
        onClose={close}
        publish={{
          label: canPublish ? "발행" : "승인 요청",
          disabled: !editing?.title.trim() || !editing?.date,
          run: async () => {
            if (!editing) return;
            if (await onPublish({ ...content, boards: { ...boards, announcements: withEditing(editing) } }, editing.title)) setEditing(null);
          },
        }}
        onDelete={
          existing
            ? () => {
                remove(editing!.id);
                setEditing(null);
              }
            : undefined
        }
      >
        {editing && <AnnouncementWriter item={editing} setItem={setEditing} />}
      </Writer>
    </div>
  );
}

// FAQ 목록: 질문 줄. 줄을 누르면 글쓰기 화면, 순서 바꾸기·휴지통은 마우스를 올릴 때만.
export function FaqEditor({
  content,
  onChange,
  published,
  canPublish,
  onPublish,
}: { content: SiteContent; onChange: (content: SiteContent) => void } & PublishProps) {
  const boards = content.boards ?? EMPTY_BOARDS;
  const live = new Map((published?.boards?.faq ?? []).map((f) => [f.id, f]));
  const withEditing = (item: FaqItem) =>
    boards.faq.some((f) => f.id === item.id) ? boards.faq.map((f) => (f.id === item.id ? item : f)) : [...boards.faq, item];
  const [editing, setEditing] = useState<FaqItem | null>(null);
  const set = (faq: FaqItem[]) => onChange({ ...content, boards: { ...boards, faq } });
  const remove = (id: string) => set(boards.faq.filter((x) => x.id !== id));
  const move = (index: number, dir: -1 | 1) => {
    const next = [...boards.faq];
    [next[index], next[index + dir]] = [next[index + dir]!, next[index]!];
    set(next);
  };
  const close = () => {
    if (!editing) return;
    const index = boards.faq.findIndex((f) => f.id === editing.id);
    setEditing(null);
    if (!editing.question.trim()) {
      if (index === -1) return;
      return toast.error("질문이 비어 있어 고친 내용을 반영하지 않았어요.");
    }
    if (index !== -1 && JSON.stringify(boards.faq[index]) === JSON.stringify(editing)) return;
    set(index === -1 ? [...boards.faq, editing] : boards.faq.map((f) => (f.id === editing.id ? editing : f)));
  };
  const existing = editing && boards.faq.some((f) => f.id === editing.id);
  return (
    <div className="pr-posts">
      <div className="pr-posts__head">
        <HeaderIconButton primary icon={Plus} label="질문 추가" onClick={() => setEditing({ id: newId(), question: "", html: "" })} />
      </div>
      {!boards.faq.length ? (
        <p className="pr-hint">질문이 없어요.</p>
      ) : (
        <ul className="pr-posts__list">
          {boards.faq.map((f, i) => (
            <li key={f.id} className="pr-post pr-post--faq">
              <button type="button" className="pr-post__open" onClick={() => setEditing(f)}>
                <span className="pr-post__text">
                  <strong>{f.question || "(질문 없음)"}</strong>
                  {published && !sameItem(live.get(f.id), f) && (
                    <small>
                      <Unpublished show />
                    </small>
                  )}
                </span>
              </button>
              <Button className="pr-post__action" type="text" aria-label="위로" title="위로" disabled={i === 0} icon={<ArrowUp size={14} />} onClick={() => move(i, -1)} />
              <Button className="pr-post__action" type="text" aria-label="아래로" title="아래로" disabled={i === boards.faq.length - 1} icon={<ArrowDown size={14} />} onClick={() => move(i, 1)} />
              <ConfirmDialog title="이 질문을 지울까요? 저장해야 반영돼요." okText="삭제" danger onConfirm={() => remove(f.id)}>
                <Button className="pr-post__action" type="text" danger aria-label={`${f.question} 삭제`} title="삭제" icon={<Trash2 size={14} />} />
              </ConfirmDialog>
            </li>
          ))}
        </ul>
      )}
      <Writer
        open={!!editing}
        backLabel="FAQ"
        onClose={close}
        publish={{
          label: canPublish ? "발행" : "승인 요청",
          disabled: !editing?.question.trim(),
          run: async () => {
            if (!editing) return;
            if (await onPublish({ ...content, boards: { ...boards, faq: withEditing(editing) } }, editing.question)) setEditing(null);
          },
        }}
        onDelete={
          existing
            ? () => {
                remove(editing!.id);
                setEditing(null);
              }
            : undefined
        }
      >
        {editing && (
          <>
            <TitleField value={editing.question} placeholder="질문" onChange={(question) => setEditing({ ...editing, question })} />
            <BodyField html={editing.html} version={editing.id} onChange={(html) => setEditing({ ...editing, html })} />
          </>
        )}
      </Writer>
    </div>
  );
}

export function FilesEditor({ content, onChange }: { content: SiteContent; onChange: (content: SiteContent) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const files = content.files ?? {};
  const value = (key: string) => files[key] ?? FILE_SLOTS.find((s) => s.key === key)!.fallback;
  const set = (key: string, file: SiteFile) => onChange({ ...content, files: { ...files, [key]: file } });
  return (
    <div className="pr-group">
      {FILE_SLOTS.map((s) => (
        <div key={s.key} className="pr-group">
          <strong>{s.title}</strong>
          <label className="pr-field">
            <span>버튼 글자</span>
            <Input value={value(s.key).label} onChange={(e) => set(s.key, { ...value(s.key), label: e.target.value })} />
          </label>
          <div className="pi-row">
            <a href={value(s.key).url} target="_blank" rel="noreferrer">
              지금 파일 열기
            </a>
            <Button
              size="small"
              loading={uploading && slot === s.key}
              onClick={() => {
                setSlot(s.key);
                input.current?.click();
              }}
            >
              PDF 바꾸기
            </Button>
          </div>
        </div>
      ))}
      <input
        ref={input}
        type="file"
        accept="application/pdf"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file || !slot) return;
          setUploading(true);
          uploadSiteFile(file)
            .then((url) => {
              set(slot, { ...value(slot), url });
              toast.success("파일을 올렸어요. 저장하면 초안에 들어가요.");
            })
            .catch((err: Error) => toast.error(err.message))
            .finally(() => setUploading(false));
        }}
      />
    </div>
  );
}
