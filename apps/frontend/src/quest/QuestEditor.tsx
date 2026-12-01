import {
  BoldIcon,
  CheckIcon,
  CircleAlertIcon,
  CloudUploadIcon,
  CodeIcon,
  DownloadIcon,
  HistoryIcon,
  ListIcon,
  ListOrderedIcon,
  PaperclipIcon,
  TableIcon,
  Trash2,
  TriangleAlertIcon,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { WorkspaceCombobox } from "@/components/ui/workspace-combobox";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { AppButton as Button } from "@/components/ui/app-button";
import {
  ApiClientError,
  deleteQuestDraft,
  updateQuestDraft,
  uploadQuestAttachment,
  uploadQuestDriveFile,
  type QuestAttachment,
  type QuestDraft,
  type QuestDraftPatch,
  type QuestDraftSummary,
} from "../hr/lib/api";
import { importCandidates, resolveAttachment, type BoardGroup } from "./drafts";
import { QuestMarkdownView } from "./QuestMarkdownView";
import { TRACK_COLOR } from "./QuestBrowser";

// 화면 편집기(ProseMirror)는 열 때 따로 불러온다 — 퀘스트를 읽기만 하는 번들은 그대로.
const QuestBodyEditor = lazy(() => import("./QuestBodyEditor"));

function Tip({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  );
}

// 앱에서 작성하는 퀘스트 편집 화면. 기본은 보이는 그대로 고치는 편집기(저장은 그대로 마크다운 — markdownDoc.ts),
// "마크다운"으로 바꾸면 예전처럼 왼쪽 마크다운, 오른쪽 미리 보기. 고치면 1.5초 뒤 자동 저장하고,
// 다른 사람이 그사이 고쳤으면(409) 덮어쓰지 않고 알린다. 그림·파일은 붙여넣기·끌어 놓기·첨부 버튼으로
// 비공개 버킷에 올리고 본문에는 att:<id>만 넣는다(미리 보기에서 서명 URL로 바뀐다).
// 내려받기: .docx(미리 보기 그대로), .md, 인쇄·PDF. 드라이브 올리기는 서비스 계정에 편집 권한이 있을 때만 된다.
// "이전 기수 참고"를 켜면 오른쪽에 이전 기수의 같은 단계·트랙·유형 퀘스트를 마크다운으로 띄운다(QuestMarkdownView).

type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict";
const AUTOSAVE_MS = 1500;

type Props = {
  draft: QuestDraft;
  token: string;
  canEdit: boolean;
  /** 이전 기수 참고 목록을 고를 전체 목록. */
  board?: BoardGroup[];
  onSaved: (summary: QuestDraftSummary) => void;
  onDeleted: () => void;
  /** 충돌 뒤 새로 불러오기. */
  onReload: () => void;
};

const SAVE_LABEL: Record<SaveState, string> = {
  saved: "저장됨",
  dirty: "고치는 중…",
  saving: "저장 중…",
  error: "저장 실패",
  conflict: "충돌",
};

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").trim() || "퀘스트";

export function QuestEditor({ draft, token, canEdit, board = [], onSaved, onDeleted, onReload }: Props) {
  const [title, setTitle] = useState(draft.title);
  const [body, setBody] = useState(draft.body);
  const [status, setStatus] = useState(draft.status);
  const [attachments, setAttachments] = useState<QuestAttachment[]>(draft.attachments);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState<string>();
  const [savedAt, setSavedAt] = useState(draft.updatedAt);
  const [uploading, setUploading] = useState(0);
  const [busy, setBusy] = useState<"docx" | "drive">();

  const base = useRef(draft.updatedAt);
  const latest = useRef({ title, body });
  latest.current = { title, body };
  const editSeq = useRef(0);
  const inFlight = useRef<Promise<void> | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<"editor" | "markdown">("editor");
  // 마크다운 탭에서 고친 뒤 편집기로 돌아오면 편집기를 새 본문으로 다시 연다.
  const [editorVersion, setEditorVersion] = useState(0);
  const preview = useRef<HTMLDivElement>(null);

  // 이전 기수 참고: 같은 트랙·유형 최종본(없으면 같은 단계 전체, 맞는 것부터).
  const [refOpen, setRefOpen] = useState(false);
  const refAll = useMemo(
    () => importCandidates(board, { cohort: draft.cohort, stage: draft.stage, track: draft.track, type: draft.type }),
    [board, draft.cohort, draft.stage, draft.track, draft.type],
  );
  const refSame = refAll.filter((c) => c.track === draft.track && c.type === draft.type);
  const refList = refSame.length ? refSame : refAll;
  const [refId, setRefId] = useState<string>();
  const refItem = refList.find((c) => c.id === refId) ?? refList[0];

  const urls = useMemo(() => new Map(attachments.map((a) => [a.id, a.url])), [attachments]);
  const urlTransform = (url: string) => resolveAttachment(url, urls) ?? (url.startsWith("data:image/") ? url : defaultUrlTransform(url));

  async function save(extra: Omit<QuestDraftPatch, "baseUpdatedAt"> = {}) {
    if (inFlight.current) await inFlight.current.catch(() => undefined);
    const seq = editSeq.current;
    const t = latest.current.title.trim();
    const run = updateQuestDraft(draft.id, { baseUpdatedAt: base.current, body: latest.current.body, ...(t ? { title: t } : {}), ...extra }, token)
      .then((s) => {
        base.current = s.updatedAt;
        setSavedAt(s.updatedAt);
        setStatus(s.status);
        setSaveState(editSeq.current === seq ? "saved" : "dirty");
        onSaved(s);
      })
      .catch((e: unknown) => {
        const conflict = e instanceof ApiClientError && e.code === "CONFLICT";
        setSaveState(conflict ? "conflict" : "error");
        setSaveError(e instanceof ApiClientError ? e.message : "저장하지 못했습니다.");
        throw e;
      })
      .finally(() => {
        inFlight.current = null;
      });
    inFlight.current = run;
    setSaveState("saving");
    return run;
  }

  // 자동 저장. 충돌 상태에서는 멈춘다(새로 불러오기 전까지).
  useEffect(() => {
    if (saveState !== "dirty") return;
    const timer = setTimeout(() => void save().catch(() => undefined), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [title, body, saveState]);

  // 저장 안 된 채로 창을 닫으려 하면 묻는다.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saveState === "dirty" || saveState === "saving" || saveState === "error") e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveState]);

  function edit(next: { title?: string; body?: string }) {
    if (next.title !== undefined) setTitle(next.title);
    if (next.body !== undefined) setBody(next.body);
    editSeq.current += 1;
    if (saveState !== "conflict") setSaveState("dirty");
  }

  // 선택 영역을 앞뒤 표시로 감싸거나, 줄 앞에 표시를 붙이거나, 블록을 넣는다.
  function apply(fn: (sel: string) => { text: string; select?: [number, number] }) {
    const ta = textarea.current;
    if (!ta) return;
    const { selectionStart: s, selectionEnd: e } = ta;
    const cur = latest.current.body; // 첨부를 여러 개 올릴 때 앞 것이 넣은 내용까지 본다
    const { text, select } = fn(cur.slice(s, e));
    const next = cur.slice(0, s) + text + cur.slice(e);
    latest.current = { ...latest.current, body: next };
    edit({ body: next });
    requestAnimationFrame(() => {
      ta.focus();
      const [a, b] = select ?? [text.length, text.length];
      ta.setSelectionRange(s + a, s + b);
    });
  }
  const wrapWith = (mark: string, placeholder: string) =>
    apply((sel) => {
      const inner = sel || placeholder;
      return { text: `${mark}${inner}${mark}`, select: [mark.length, mark.length + inner.length] };
    });
  const linePrefix = (prefix: (i: number) => string) =>
    apply((sel) => ({ text: (sel || "항목").split("\n").map((l, i) => `${prefix(i)}${l}`).join("\n") }));
  const insertBlock = (block: string) => apply(() => ({ text: `\n\n${block}\n\n` }));

  async function attach(files: File[]) {
    if (!canEdit || files.length === 0) return;
    setUploading((n) => n + files.length);
    for (const file of files) {
      try {
        const att = await uploadQuestAttachment(draft.id, file, token);
        setAttachments((list) => [...list, att]);
        const link = att.contentType.startsWith("image/") ? `![${att.name}](att:${att.id})` : `[${att.name}](att:${att.id})`;
        apply(() => ({ text: `${link}\n` }));
      } catch (e) {
        toast.error(e instanceof ApiClientError ? e.message : `${file.name}을 올리지 못했습니다.`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  // 화면 편집기용: 올리고 att:<id>를 돌려준다(본문에 넣는 건 편집기가 한다).
  async function uploadAttachment(file: File) {
    setUploading((n) => n + 1);
    try {
      const att = await uploadQuestAttachment(draft.id, file, token);
      setAttachments((list) => [...list, att]);
      return att;
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : `${file.name}을 올리지 못했습니다.`);
      return null;
    } finally {
      setUploading((n) => n - 1);
    }
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = [...e.clipboardData.files];
    if (files.length === 0) return;
    e.preventDefault();
    void attach(files);
  }
  function onDrop(e: DragEvent<HTMLTextAreaElement>) {
    const files = [...e.dataTransfer.files];
    if (files.length === 0) return;
    e.preventDefault();
    void attach(files);
  }

  // 내려받은 .md에서도 그림이 보이게 att:를 서명 URL(1시간)로 바꿔 넣는다.
  const portableMarkdown = () => `# ${title}\n\n${body.replace(/att:([\w-]+)/g, (m, id: string) => urls.get(id) ?? m)}\n`;
  const filename = safeName(`${draft.cohort}기_${draft.stage}_${draft.track}_${title}`);

  async function exportDocx() {
    if (!preview.current) return;
    setBusy("docx");
    try {
      const { previewToDocx } = await import("./exportDocx");
      download(await previewToDocx(title, preview.current), `${filename}.docx`);
    } catch (e) {
      console.error(e);
      toast.error(".docx를 만들지 못했습니다. .md나 인쇄로 받아 주세요.");
    } finally {
      setBusy(undefined);
    }
  }

  // 미리 보기만 새 창에 옮겨 인쇄한다(브라우저 인쇄에서 "PDF로 저장").
  function printPreview() {
    const w = window.open("", "_blank");
    if (!w || !preview.current) return;
    w.document.title = filename;
    const style = w.document.createElement("style");
    style.textContent = `body{font-family:"Pretendard","Malgun Gothic",sans-serif;line-height:1.7;max-width:760px;margin:32px auto;padding:0 16px;color:#111}
      img{max-width:100%}table{border-collapse:collapse}th,td{border:1px solid #ccc;padding:4px 8px;vertical-align:top}
      pre{background:#f3f4f6;padding:12px;white-space:pre-wrap}code{font-family:Consolas,monospace}`;
    w.document.head.appendChild(style);
    const h1 = w.document.createElement("h1");
    h1.textContent = title;
    w.document.body.append(h1, preview.current.cloneNode(true));
    // 그림이 다 뜬 뒤 인쇄한다.
    const imgs = [...w.document.images];
    void Promise.all(imgs.map((img) => (img.complete ? null : new Promise((r) => (img.onload = img.onerror = r))))).then(() => w.print());
  }

  async function toDrive() {
    setBusy("drive");
    try {
      if (saveState !== "saved") await save();
      const { webViewLink } = await uploadQuestDriveFile(draft.id, token);
      toast.success(
        <span>
          드라이브에 올렸습니다.{" "}
          <a href={webViewLink} target="_blank" rel="noreferrer">
            열기
          </a>
        </span>,
        { duration: 6000 },
      );
    } catch (e) {
      // 403이면 서버가 "드라이브 편집 권한이 없어 내려받아 직접 올려 주세요."를 준다.
      toast.warning(e instanceof ApiClientError ? e.message : "드라이브에 올리지 못했습니다. 내려받아 직접 올려 주세요.", { duration: 6000 });
    } finally {
      setBusy(undefined);
    }
  }

  async function remove() {
    try {
      await deleteQuestDraft(draft.id, token);
      onDeleted();
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "지우지 못했습니다.");
    }
  }

  const done = status === "done";
  const modeSwitch = (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={mode}
      onValueChange={(v) => {
        if (!v) return;
        if (v === "editor") setEditorVersion((n) => n + 1);
        setMode(v as "editor" | "markdown");
      }}
    >
      <ToggleGroupItem value="editor">편집기</ToggleGroupItem>
      <ToggleGroupItem value="markdown">마크다운</ToggleGroupItem>
    </ToggleGroup>
  );

  return (
    <TooltipProvider>
      <div className="quest-editor">
        <header className="quest-editor-head">
          <div className="quest-editor-meta">
            <Tag>{draft.cohort}기</Tag>
            <Tag>{draft.stage}</Tag>
            <Tag color={TRACK_COLOR[draft.track]}>{draft.track}</Tag>
            <Tag>{draft.type}</Tag>
            <Tag color={done ? "green" : "gold"}>
              {done ? "완료(배포본)" : "작성 중"}
            </Tag>
            {canEdit && (
              <span className={`quest-save is-${saveState}`} role="status">
                {SAVE_LABEL[saveState]}
                {saveState === "saved" && ` · ${new Date(savedAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}`}
                {uploading > 0 && ` · 첨부 올리는 중 ${uploading}개`}
              </span>
            )}
          </div>
          {canEdit ? (
            <Input
              className="quest-editor-title h-auto border-0 shadow-none"
              value={title}
              placeholder="제목"
              aria-label="제목"
              onChange={(e) => edit({ title: e.target.value })}
            />
          ) : (
            <h2 className="quest-editor-title">{title}</h2>
          )}
          <div className="quest-editor-actions">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button icon={<DownloadIcon size="1em" />} loading={busy === "docx"}>
                  내려받기
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => void exportDocx()}>Word (.docx)</DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => download(new Blob([portableMarkdown()], { type: "text/markdown;charset=utf-8" }), `${filename}.md`)}
                >
                  마크다운 (.md)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={printPreview}>인쇄 · PDF로 저장</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {canEdit && (
              <>
                <Tip title="서비스 계정에 HR 폴더 편집 권한이 있을 때만 됩니다. 없으면 내려받아 직접 올려 주세요.">
                  <Button icon={<CloudUploadIcon size="1em" />} loading={busy === "drive"} onClick={() => void toDrive()}>
                    {draft.driveFileId ? "드라이브 다시 올리기" : "드라이브에 올리기"}
                  </Button>
                </Tip>
                <Button icon={<HistoryIcon size="1em" />} type={refOpen ? "primary" : "default"} ghost={refOpen} onClick={() => setRefOpen((o) => !o)}>
                  이전 기수 참고
                </Button>
                <Button
                  type={done ? "default" : "primary"}
                  icon={done ? undefined : <CheckIcon size="1em" />}
                  onClick={() => void save({ status: done ? "draft" : "done" }).catch(() => undefined)}
                >
                  {done ? "작성 중으로 되돌리기" : "완료로 표시"}
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button danger type="text" icon={<Trash2 size={14} aria-hidden />} aria-label="삭제" title="삭제" />
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>이 퀘스트를 삭제할까요?</AlertDialogTitle>
                      <AlertDialogDescription>첨부 파일도 같이 삭제합니다.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>취소</AlertDialogCancel>
                      <AlertDialogAction variant="destructive" onClick={() => void remove()}>
                        삭제
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            )}
          </div>
        </header>

        {(saveState === "conflict" || saveState === "error") && (
          <Alert variant={saveState === "conflict" ? "default" : "destructive"} className="quest-editor-alert">
            {saveState === "conflict" ? <TriangleAlertIcon /> : <CircleAlertIcon />}
            <AlertTitle>{saveError}</AlertTitle>
            <AlertDescription>
              {saveState === "conflict" ? (
                <Button size="small" onClick={onReload}>
                  새로 불러오기
                </Button>
              ) : (
                <Button size="small" onClick={() => void save().catch(() => undefined)}>
                  다시 저장
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}

        <div
          className={`quest-editor-body${canEdit ? "" : " is-readonly"}${canEdit && refOpen ? " has-ref" : ""}${canEdit && mode === "editor" ? " is-wysiwyg" : ""}`}
        >
          {canEdit && mode === "editor" && (
            <section className="quest-editor-pane" aria-label="본문">
              <div className="quest-editor-toolbar" role="toolbar" aria-label="편집 방식">
                {modeSwitch}
                <span className="quest-editor-hint">
                  <kbd>/</kbd> 블록 메뉴 · <kbd>Tab</kbd> 들여쓰기 · 그림은 붙여넣기·끌어 놓기로도 올라갑니다
                </span>
              </div>
              <div className="quest-editor-preview">
                <Suspense fallback={<Spinner />}>
                  <QuestBodyEditor
                    body={body}
                    version={editorVersion}
                    onChange={(md) => {
                      latest.current = { ...latest.current, body: md };
                      if (md !== body) edit({ body: md });
                    }}
                    resolveUrl={(u) => resolveAttachment(u, urls) ?? u}
                    uploadImage={async (file) => {
                      const att = await uploadAttachment(file);
                      return att ? `att:${att.id}` : null;
                    }}
                    uploadFile={async (file) => {
                      const att = await uploadAttachment(file);
                      return att ? { url: `att:${att.id}`, name: att.name } : null;
                    }}
                  />
                </Suspense>
                {uploading > 0 && <Spinner className="quest-editor-uploading" />}
              </div>
            </section>
          )}
          {canEdit && mode === "markdown" && (
            <section className="quest-editor-pane" aria-label="마크다운">
              <div className="quest-editor-toolbar" role="toolbar" aria-label="서식">
                {modeSwitch}
                <Tip title="굵게">
                  <Button aria-label="굵게" size="small" type="text" icon={<BoldIcon size="1em" />} onClick={() => wrapWith("**", "굵게")} />
                </Tip>
                <Button size="small" type="text" onClick={() => linePrefix(() => "## ")}>
                  제목
                </Button>
                <Tip title="글머리 목록">
                  <Button aria-label="글머리 목록" size="small" type="text" icon={<ListIcon size="1em" />} onClick={() => linePrefix(() => "- ")} />
                </Tip>
                <Tip title="번호 목록">
                  <Button aria-label="번호 목록" size="small" type="text" icon={<ListOrderedIcon size="1em" />} onClick={() => linePrefix((i) => `${i + 1}. `)} />
                </Tip>
                <Tip title="표">
                  <Button aria-label="표" size="small" type="text" icon={<TableIcon size="1em" />} onClick={() => insertBlock("| 항목 | 내용 |\n| --- | --- |\n|  |  |")} />
                </Tip>
                <Tip title="코드 블록">
                  <Button aria-label="코드 블록" size="small" type="text" icon={<CodeIcon size="1em" />} onClick={() => insertBlock("```python\n\n```")} />
                </Tip>
                <label className="quest-editor-attach">
                  <PaperclipIcon size="1em" /> 첨부
                  <input
                    type="file"
                    multiple
                    hidden
                    onChange={(e) => {
                      void attach([...(e.target.files ?? [])]);
                      e.target.value = "";
                    }}
                  />
                </label>
                <span className="quest-editor-hint">그림은 붙여넣기·끌어 놓기로도 올라갑니다</span>
              </div>
              <textarea
                ref={textarea}
                className="quest-editor-input"
                value={body}
                spellCheck={false}
                placeholder="마크다운으로 씁니다. # 제목, **굵게**, - 목록, | 표 |, ```코드```"
                onChange={(e) => edit({ body: e.target.value })}
                onPaste={onPaste}
                onDrop={onDrop}
                onDragOver={(e) => e.preventDefault()}
              />
            </section>
          )}
          {/* 편집기 모드에서도 숨겨 두고 그린다 — .docx·인쇄가 이 미리 보기를 쓴다. */}
          <section className="quest-editor-pane is-preview" aria-label="미리 보기" hidden={canEdit && mode === "editor"}>
            {canEdit && <div className="quest-editor-toolbar is-label">미리 보기</div>}
            <div className="quest-editor-preview">
              <div ref={preview} className="quest-markdown">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  urlTransform={urlTransform}
                  components={{ a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" /> }}
                >
                  {body || (canEdit ? "_왼쪽에 쓰면 여기에 보입니다._" : "_아직 내용이 없습니다._")}
                </ReactMarkdown>
              </div>
              {uploading > 0 && <Spinner className="quest-editor-uploading" />}
            </div>
          </section>
          {canEdit && refOpen && (
            <section className="quest-editor-pane" aria-label="이전 기수 참고">
              <div className="quest-editor-toolbar">
                <div className="quest-ref-select">
                  <WorkspaceCombobox
                    value={refItem?.id ?? ""}
                    onChange={setRefId}
                    placeholder="이전 기수 자료가 없습니다"
                    options={refList.map((c) => ({ value: c.id, label: `${c.cohort}기 · ${c.track} · ${c.type} · ${c.title}` }))}
                  />
                </div>
              </div>
              <div className="quest-editor-preview">
                {!refSame.length && refAll.length > 0 && (
                  <p className="quest-ref-hint">같은 트랙·유형 자료가 없어 같은 단계의 이전 기수 자료를 보여 줍니다.</p>
                )}
                {refItem ? <QuestMarkdownView item={refItem} token={token} /> : <p className="quest-ref-hint">{draft.stage} 단계의 이전 기수 최종본이 없습니다.</p>}
              </div>
            </section>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}
