import { lazy, Suspense, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { ArrowDown, ArrowUp, CircleAlertIcon, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { AppButton as Button } from "@/components/ui/app-button";
import { ConfirmDialog } from "@/components/ui/confirmation-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { uploadSiteFile } from "./api";
import type { Announcement, FaqItem, SiteContent, SiteFile } from "./content";
import { useFilePicker, useImageUpload } from "./ProjectsEditor";

// /pr 왼쪽 패널: JOIN US의 공지(ANNOUNCEMENT)·FAQ 글과 PROCESS의 내려받기 파일.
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
      url: "https://ugqvukgzyokugpdssmlu.supabase.co/storage/v1/object/public/site-files/gh20-recruiting-briefing.pdf",
    },
  },
];

function BodyField({ html, version, onChange }: { html: string; version: string; onChange: (html: string) => void }) {
  const image = useImageUpload("body");
  return (
    <>
      <Suspense fallback={<div className="pr-hint">편집기를 불러오는 중…</div>}>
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

function AnnouncementForm({ item, setItem }: { item: Announcement; setItem: Dispatch<SetStateAction<Announcement | null>> }) {
  const onChange = (next: Announcement) => setItem(next);
  const thumb = useImageUpload("thumbnail");
  // 올리는 동안 제목을 고쳐도 덮지 않게 그때의 값에 썸네일만 넣는다.
  const picker = useFilePicker((file) => void thumb.upload(file).then((url) => url && setItem((cur) => cur && { ...cur, thumbnail: url })));
  return (
    <div className="pr-group">
      <label className="pr-field">
        <span>제목</span>
        <Input value={item.title} onChange={(e) => onChange({ ...item, title: e.target.value })} />
      </label>
      <label className="pr-field">
        <span>날짜</span>
        <Input type="date" value={item.date} onChange={(e) => onChange({ ...item, date: e.target.value })} />
      </label>
      <div className="pr-field">
        <span>목록 썸네일</span>
        <div className="pi-row">
          {item.thumbnail && <img className="pr-image-preview" src={item.thumbnail} alt="" style={{ maxHeight: 80 }} />}
          <Button size="small" onClick={picker.pick} loading={thumb.progress !== null}>
            {item.thumbnail ? "바꾸기" : "올리기"}
          </Button>
          {item.thumbnail && (
            <Button size="small" type="text" onClick={() => onChange({ ...item, thumbnail: null })}>
              빼기
            </Button>
          )}
          {picker.input}
        </div>
        {thumb.error && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>{thumb.error}</AlertTitle>
        </Alert>
      )}
      </div>
      <BodyField html={item.html} version={item.id} onChange={(html) => onChange({ ...item, html })} />
    </div>
  );
}

export function AnnouncementsEditor({ content, onChange }: { content: SiteContent; onChange: (content: SiteContent) => void }) {
  const boards = content.boards ?? EMPTY_BOARDS;
  const [editing, setEditing] = useState<Announcement | null>(null);
  const set = (announcements: Announcement[]) => onChange({ ...content, boards: { ...boards, announcements } });
  const save = () => {
    if (!editing) return;
    const rest = boards.announcements.filter((a) => a.id !== editing.id);
    // 날짜 최신순으로 둔다(홈페이지 목록 순서).
    set([...rest, editing].sort((a, b) => b.date.localeCompare(a.date)));
    setEditing(null);
  };
  return (
    <div className="pr-group">
      <Button size="small" icon={<Plus size={14} />} onClick={() => setEditing({ id: newId(), title: "", date: today(), thumbnail: null, html: "" })}>
        새 공지
      </Button>
      <ul className="pr-board-list">
        {boards.announcements.map((a) => (
          <li key={a.id}>
            <small>{a.date}</small> <span>{a.title}</span>
            <Button size="small" type="text" aria-label="고치기" icon={<Pencil size={14} />} onClick={() => setEditing(a)} />
            <ConfirmDialog title="이 공지를 지울까요? 저장해야 반영됩니다." okText="삭제" danger onConfirm={() => set(boards.announcements.filter((x) => x.id !== a.id))}>
              <Button size="small" type="text" danger aria-label="삭제" icon={<Trash2 size={14} />} />
            </ConfirmDialog>
          </li>
        ))}
      </ul>
      {!boards.announcements.length && <p className="pr-hint">공지가 없습니다.</p>}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-none" style={{ width: "min(960px, 96vw)" }}>
          <DialogHeader>
            <DialogTitle>{editing && boards.announcements.some((a) => a.id === editing.id) ? "공지 고치기" : "새 공지"}</DialogTitle>
          </DialogHeader>
        {editing && <AnnouncementForm item={editing} setItem={setEditing} />}
        <p className="pr-hint">적용한 뒤 위의 '저장'을 눌러야 초안에 들어갑니다.</p>
          <DialogFooter>
            <Button onClick={() => setEditing(null)}>취소</Button>
            <Button type="primary" disabled={!editing?.title.trim() || !editing?.date} onClick={save}>
              적용
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function FaqEditor({ content, onChange }: { content: SiteContent; onChange: (content: SiteContent) => void }) {
  const boards = content.boards ?? EMPTY_BOARDS;
  const [editing, setEditing] = useState<FaqItem | null>(null);
  const set = (faq: FaqItem[]) => onChange({ ...content, boards: { ...boards, faq } });
  const move = (index: number, dir: -1 | 1) => {
    const next = [...boards.faq];
    [next[index], next[index + dir]] = [next[index + dir]!, next[index]!];
    set(next);
  };
  const save = () => {
    if (!editing) return;
    const index = boards.faq.findIndex((f) => f.id === editing.id);
    set(index === -1 ? [...boards.faq, editing] : boards.faq.map((f) => (f.id === editing.id ? editing : f)));
    setEditing(null);
  };
  return (
    <div className="pr-group">
      <p className="pr-hint">홈페이지에 이 순서대로 10개씩 보입니다. 질문 앞 [지원]·[서류] 같은 분류는 글자로 씁니다.</p>
      <Button size="small" icon={<Plus size={14} />} onClick={() => setEditing({ id: newId(), question: "", html: "" })}>
        새 질문
      </Button>
      <ul className="pr-board-list">
        {boards.faq.map((f, i) => (
          <li key={f.id}>
            <span>{f.question}</span>
            <Button size="small" type="text" aria-label="위로" disabled={i === 0} icon={<ArrowUp size={14} />} onClick={() => move(i, -1)} />
            <Button size="small" type="text" aria-label="아래로" disabled={i === boards.faq.length - 1} icon={<ArrowDown size={14} />} onClick={() => move(i, 1)} />
            <Button size="small" type="text" aria-label="고치기" icon={<Pencil size={14} />} onClick={() => setEditing(f)} />
            <ConfirmDialog title="이 질문을 지울까요? 저장해야 반영됩니다." okText="삭제" danger onConfirm={() => set(boards.faq.filter((x) => x.id !== f.id))}>
              <Button size="small" type="text" danger aria-label="삭제" icon={<Trash2 size={14} />} />
            </ConfirmDialog>
          </li>
        ))}
      </ul>
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-none" style={{ width: "min(880px, 96vw)" }}>
          <DialogHeader>
            <DialogTitle>{editing && boards.faq.some((f) => f.id === editing.id) ? "질문 고치기" : "새 질문"}</DialogTitle>
          </DialogHeader>
        {editing && (
          <div className="pr-group">
            <label className="pr-field">
              <span>질문</span>
              <Input value={editing.question} onChange={(e) => setEditing({ ...editing, question: e.target.value })} />
            </label>
            <BodyField html={editing.html} version={editing.id} onChange={(html) => setEditing({ ...editing, html })} />
          </div>
        )}
        <p className="pr-hint">적용한 뒤 위의 '저장'을 눌러야 초안에 들어갑니다.</p>
          <DialogFooter>
            <Button onClick={() => setEditing(null)}>취소</Button>
            <Button type="primary" disabled={!editing?.question.trim()} onClick={save}>
              적용
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
      <p className="pr-hint">PDF만, 50MB까지. 바꾼 뒤 '저장'하고 공개해야 홈페이지 버튼이 새 파일을 엽니다.</p>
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
              toast.success("파일을 올렸습니다. 저장하면 초안에 들어갑니다.");
            })
            .catch((err: Error) => toast.error(err.message))
            .finally(() => setUploading(false));
        }}
      />
    </div>
  );
}
