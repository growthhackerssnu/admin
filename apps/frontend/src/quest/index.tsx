import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { CircleAlertIcon, DownloadIcon } from "lucide-react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import DOMPurify from "dompurify";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { LoadingScreen } from "../lib/LoadingScreen";
import { useSession } from "../lib/useSession";
import {
  ApiClientError,
  deleteQuestCohort,
  getQuestContent,
  getQuestDraft,
  getQuestFile,
  getQuests,
  type QuestBoard,
  type QuestContent,
  type QuestDraft,
  type QuestFile,
} from "../hr/lib/api";
import { QuestBrowser, TRACK_COLOR } from "./QuestBrowser";
import { QuestEditor } from "./QuestEditor";
import { NewQuestModal } from "./NewQuestModal";
import { QuestMarkdownView } from "./QuestMarkdownView";
import { mergeBoard, type QuestItem, type QuestSlot } from "./drafts";
import { PageHeader } from "@/components/ui/page-header";
import "./quest.css";

// /hr/quests — HR 과거 퀘스트(리크루팅 과제) 보관함. 원본은 official 계정 드라이브에 있고,
// 운영 서버 서비스 계정(admin-backend-run)으로 읽어 온다. 지원자 제출물·채점 결과는 서버가
// 걸러서 보내지 않는다(apps/backend/src/hr/lib/quests.ts). 목록 캐시가 10분이라 드라이브
// 변경은 최대 10분 늦게 보인다.
//
// 기수를 먼저 고르고, 그 기수의 서류·면접을 공통 / DA | DS로 나눠 보여준다(QuestBrowser). 기본은
// 서버가 고른 최종본만 보인다(quests.ts markFinal). 파일을 누르면 내려받지 않고 옆 창에서
// 바로 읽는다 — 서버가 문서는 마크다운(docx는 HTML), ipynb는 셀로 미리 바꿔 두고, PDF 등은 Storage 서명
// URL을 준다(apps/backend/src/hr/lib/questContent.ts). 목록에서 마우스를 올리면 미리 받아 둔다.
// 읽기 화면은 기본으로 "마크다운" 보기다(이전 기수 참고용 — PDF도 글자를 뽑아 바꾼다, questMarkdown.ts). "원본"으로 바꿔 볼 수 있다.
//
// 새 기수 퀘스트는 앱에서 쓴다(hr.quest_drafts, apps/backend/src/hr/lib/questDrafts.ts). admin과 HR팀은
// "새 기수 추가"로 기수를 더한 뒤 칸마다 "새 퀘스트"로 만들고(지난 기수에는 못 더한다)(이전 기수 최종본을 가져와 시작할 수 있다), 편집 화면(QuestEditor)은
// 주소의 ?draft=<id>로 열린다 — 새로 고쳐도 같은 퀘스트가 열리게. 다른 사람은 읽기만 한다.

// react-markdown은 기본으로 data: 주소를 지운다. 문서에 박힌 그림(data:image/…)만 살린다.
function urlTransform(url: string) {
  return url.startsWith("data:image/") ? url : defaultUrlTransform(url);
}

function Markdown({ children }: { children: string }) {
  return (
    <div className="quest-markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={urlTransform}>
        {children}
      </ReactMarkdown>
    </div>
  );
}

// docx를 서버가 바꾼 HTML. 링크·그림 정도만 있는 문서지만 DOMPurify로 스크립트·이벤트 속성을 걸러 그린다.
function SafeHtml({ html }: { html: string }) {
  const clean = useMemo(() => DOMPurify.sanitize(html), [html]);
  return <div className="quest-markdown" dangerouslySetInnerHTML={{ __html: clean }} />;
}

export default function Quests() {
  const role = useAppRole();
  const session = useSession();
  const navigate = useNavigate();
  const [board, setBoard] = useState<QuestBoard>();
  const [params, setParams] = useSearchParams();
  const draftId = params.get("draft");
  const [draft, setDraft] = useState<QuestDraft>();
  const [draftError, setDraftError] = useState<string>();
  const [newSlot, setNewSlot] = useState<QuestSlot>();
  const [error, setError] = useState<string>();
  const [reading, setReading] = useState<QuestItem>();
  const [content, setContent] = useState<QuestContent>();
  const [blobUrl, setBlobUrl] = useState<string>();
  const [downloading, setDownloading] = useState(false);
  // 읽기 화면: 이전 기수 참고에 쓰기 좋게 기본은 마크다운, 원본으로 바꿔 볼 수 있다.
  const [view, setView] = useState<"markdown" | "original">("markdown");
  // 한 번 받은 내용은 다시 열 때 바로 보이게 들고 있는다(마우스를 올릴 때 미리 받기도 한다).
  const contents = useRef(new Map<string, Promise<QuestContent>>());
  // 받는 사이 다른 파일을 누르면 늦게 온 앞 파일 내용을 버린다.
  const openId = useRef<string>();

  useEffect(() => {
    if (session === undefined) return;
    if (session === null) {
      navigate("/login", { replace: true });
      return;
    }
    getQuests(session.access_token)
      .then(setBoard)
      .catch((e) => setError(e instanceof ApiClientError ? e.message : "퀘스트 목록을 불러오지 못했습니다."));
  }, [session]);

  // ?draft=<id>가 있으면 그 퀘스트를 받아 편집 화면을 연다.
  function loadDraft(id: string) {
    if (!session) return;
    setDraft(undefined);
    setDraftError(undefined);
    getQuestDraft(id, session.access_token)
      .then((d) => setDraft(d))
      .catch((e) => setDraftError(e instanceof ApiClientError ? e.message : "퀘스트를 열지 못했습니다."));
  }
  useEffect(() => {
    if (draftId && session) loadDraft(draftId);
    else setDraft(undefined);
  }, [draftId, session]);

  const merged = useMemo(() => (board ? mergeBoard(board.quests, board.drafts) : []), [board]);
  const canEdit = board?.canEdit ?? false;
  const hasFiles = canEdit || merged.some((g) => g.files.length > 0);

  function openDraft(id: string) {
    closeReader();
    setParams((p) => {
      p.set("draft", id);
      return p;
    });
  }
  function closeDraft() {
    setParams((p) => {
      p.delete("draft");
      return p;
    });
  }
  async function deleteCohort(cohort: number) {
    if (!session) return;
    const { deleted, uploadedToDrive } = await deleteQuestCohort(cohort, session.access_token);
    patchBoard((list) => list.filter((d) => d.cohort !== cohort));
    // 드라이브에 올린 파일이 있으면 이제 드라이브 목록에 보여야 한다.
    if (uploadedToDrive > 0) getQuests(session.access_token).then(setBoard, () => undefined);
    toast.success(`${cohort}기를 삭제했습니다${deleted ? ` (퀘스트 ${deleted}개)` : ""}.`);
  }

  // 편집 화면에서 저장·완료·삭제하면 목록의 그 줄도 바로 바꾼다.
  function patchBoard(update: (drafts: QuestBoard["drafts"]) => QuestBoard["drafts"]) {
    setBoard((b) => (b ? { ...b, drafts: update(b.drafts) } : b));
  }

  function load(file: QuestFile): Promise<QuestContent> {
    let p = contents.current.get(file.id);
    if (!p && session) {
      p = getQuestContent(file.id, session.access_token);
      contents.current.set(file.id, p);
      p.catch(() => contents.current.delete(file.id)); // 실패는 기억하지 않는다
    }
    return p ?? Promise.reject(new Error("no session"));
  }

  async function open(item: QuestItem) {
    if (item.draft) {
      openDraft(item.draft.id);
      return;
    }
    closeReader();
    setReading(item);
    openId.current = item.id;
    try {
      const c = await load(item);
      if (openId.current !== item.id) return;
      setContent(c);
      // 서명 URL이 없으면(Storage 미설정·복사 실패) 예전처럼 서버 프록시로 받아 띄운다.
      if ((c.format === "pdf" || c.format === "image") && !c.url && session) {
        const blob = await getQuestFile(item.id, session.access_token);
        if (openId.current === item.id) setBlobUrl(URL.createObjectURL(blob));
      }
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "파일을 열지 못했습니다.");
      setReading(undefined);
    }
  }

  function closeReader() {
    openId.current = undefined;
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    setBlobUrl(undefined);
    setContent(undefined);
    setReading(undefined);
  }

  // 원본 받기. 서명 URL이 있으면 바로, 없으면 프록시로(구글 문서는 PDF로) 받는다.
  async function download(item: QuestFile) {
    if (content && "url" in content && content.url && content.format === "download") {
      window.location.href = content.url;
      return;
    }
    if (!session) return;
    setDownloading(true);
    try {
      const blob = await getQuestFile(item.id, session.access_token);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = blob.type === "application/pdf" && !item.name.endsWith(".pdf") ? `${item.name}.pdf` : item.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "파일을 받지 못했습니다.");
    } finally {
      setDownloading(false);
    }
  }

  if (!board && !error) return <LoadingScreen />;

  const viewUrl = content && "url" in content ? (content.url ?? blobUrl) : undefined;

  return (
    <AppShell role={role} current="quest">
      <main className="quest-page">
        <PageHeader
          eyebrow="HR"
          title="리크루팅 퀘스트"
          subtitle={
            canEdit
              ? "기수를 고르면 그 기수에 낸 서류·면접 퀘스트와 모범답안을 최종본만 모아 보여 줍니다. 새 기수를 추가해 그 기수 퀘스트를 여기서 만들고, 이전 기수 것을 가져와 고칠 수 있습니다. 지난 기수에는 퀘스트를 추가할 수 없습니다."
              : "기수를 고르면 그 기수에 낸 서류·면접 퀘스트와 모범답안을 최종본만 모아 보여 줍니다. 공식 드라이브에서 읽어 오며, 지원자 제출물과 채점 결과는 보이지 않습니다."
          }
        />

        {error ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>{error}</AlertTitle>
          </Alert>
        ) : !hasFiles ? (
          <Empty style={{ marginTop: 48 }}>
            <EmptyHeader>
              <EmptyTitle>드라이브에서 찾은 퀘스트가 없습니다.</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <QuestBrowser
            groups={merged}
            activeId={reading?.id ?? (draftId ? `draft:${draftId}` : undefined)}
            canEdit={canEdit}
            onOpen={(item) => void open(item)}
            onPrefetch={(item) => void (item.draft ? undefined : load(item).catch(() => undefined))}
            onNew={setNewSlot}
            onDeleteCohort={deleteCohort}
          />
        )}

        {newSlot && session && (
          <NewQuestModal
            slot={newSlot}
            board={merged}
            token={session.access_token}
            onClose={() => setNewSlot(undefined)}
            onCreated={(d) => {
              setNewSlot(undefined);
              patchBoard((list) => [...list, d]);
              setDraft(d);
              openDraft(d.id);
            }}
          />
        )}

        <Sheet open={!!draftId} onOpenChange={(open) => !open && closeDraft()}>
          <SheetContent side="right" className="quest-editor-drawer w-screen sm:max-w-none" aria-describedby={undefined}>
            <SheetTitle className="sr-only">퀘스트 편집</SheetTitle>
            <div className="quest-editor-drawer-body">
              {draftError ? (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle>{draftError}</AlertTitle>
                </Alert>
              ) : !draft || !session ? (
                <div className="quest-reader-loading">
                  <Spinner className="size-6" />
                </div>
              ) : (
                <QuestEditor
                  key={`${draft.id}:${draft.updatedAt}`}
                  draft={draft}
                  token={session.access_token}
                  canEdit={canEdit}
                  board={merged}
                  onSaved={(s) => patchBoard((list) => list.map((d) => (d.id === s.id ? s : d)))}
                  onDeleted={() => {
                    patchBoard((list) => list.filter((d) => d.id !== draft.id));
                    closeDraft();
                    toast.success("삭제했습니다.");
                  }}
                  onReload={() => loadDraft(draft.id)}
                />
              )}
            </div>
          </SheetContent>
        </Sheet>

        <Sheet open={!!reading} onOpenChange={(open) => !open && closeReader()}>
          <SheetContent side="right" className="quest-reader-drawer w-screen sm:max-w-[min(960px,100vw)]" aria-describedby={undefined}>
            <SheetHeader className="quest-reader-head">
              <SheetTitle>
                {reading && (
                  <span className="quest-reader-title">
                    {reading.title}
                    <Tag color={TRACK_COLOR[reading.track]}>{reading.track}</Tag>
                    <Tag>{reading.cohort}기</Tag>
                  </span>
                )}
              </SheetTitle>
              {reading && (
                <span className="quest-reader-actions">
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    value={view}
                    onValueChange={(v) => v && setView(v as typeof view)}
                  >
                    <ToggleGroupItem value="markdown">마크다운</ToggleGroupItem>
                    <ToggleGroupItem value="original">원본</ToggleGroupItem>
                  </ToggleGroup>
                  <Button icon={<DownloadIcon size="1em" />} loading={downloading} onClick={() => void download(reading)}>
                    원본 받기
                  </Button>
                </span>
              )}
            </SheetHeader>
            <div className="quest-reader-body">
              {reading && (
                <>
                  <p className="quest-reader-source text-muted-foreground">
                    {[reading.path, reading.name].filter(Boolean).join(" / ")} · {reading.modifiedTime.slice(0, 10)} 수정
                  </p>
                  {view === "markdown" && session ? (
                    <QuestMarkdownView item={reading} token={session.access_token} onShowOriginal={() => setView("original")} />
                  ) : !content ? (
                    <div className="quest-reader-loading">
                      <Spinner className="size-6" />
                    </div>
                  ) : content.format === "markdown" ? (
                    <Markdown>{content.markdown}</Markdown>
                  ) : content.format === "html" ? (
                    <SafeHtml html={content.html} />
                  ) : content.format === "notebook" ? (
                    <div className="quest-notebook">
                      {content.cells.map((cell, i) =>
                        cell.kind === "markdown" ? (
                          <Markdown key={i}>{cell.source}</Markdown>
                        ) : (
                          <div key={i} className="quest-cell">
                            <pre className="quest-cell-code">{cell.source}</pre>
                            {cell.output && <pre className="quest-cell-output">{cell.output}</pre>}
                          </div>
                        ),
                      )}
                    </div>
                  ) : content.format === "download" ? (
                    <Empty>
                      <EmptyHeader>
                        <EmptyTitle>앱에서 미리 볼 수 없는 형식입니다(hwp·zip 등).</EmptyTitle>
                      </EmptyHeader>
                      <EmptyContent>
                        <Button type="primary" icon={<DownloadIcon size="1em" />} loading={downloading} onClick={() => void download(reading)}>
                          내려받기
                        </Button>
                      </EmptyContent>
                    </Empty>
                  ) : !viewUrl ? (
                    <div className="quest-reader-loading">
                      <Spinner className="size-6" />
                    </div>
                  ) : content.format === "image" ? (
                    <img src={viewUrl} alt={reading.title} style={{ maxWidth: "100%" }} />
                  ) : (
                    <iframe src={viewUrl} title={reading.title} className="quest-reader-pdf" />
                  )}
                </>
              )}
            </div>
          </SheetContent>
        </Sheet>
      </main>
    </AppShell>
  );
}
