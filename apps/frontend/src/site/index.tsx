import { LoadingScreen } from "@/lib/LoadingScreen";
import {
  CircleAlertIcon,
  InfoIcon,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  Smartphone,
} from "lucide-react";
import { toast } from "sonner";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { AppButton as Button } from "@/components/ui/app-button";
import { Checkbox } from "@/components/ui/checkbox";
import { useConfirmation } from "@/components/ui/confirmation-dialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { useSession } from "../lib/useSession";
import {
  fetchProjectRequests,
  fetchSite,
  saveSite,
  type ProjectRequest,
} from "./api";
import {
  EMPTY_CONTENT,
  projectsFromRecords,
  SITE_PAGES,
  stamp,
  visibleLists,
  type PublicProject,
  type SiteContent,
  type SiteLists,
  type WhitepaperOption,
} from "./content";
import { AnnouncementsEditor, FaqEditor, FilesEditor } from "./BoardsEditor";
import { ProjectRequests } from "./ProjectRequests";
import {
  ProjectsEditor,
  useFilePicker,
  useImageUpload,
} from "./ProjectsEditor";
import "./editor.css";
import { PageHeader } from "@/components/ui/page-header";

// /pr — PR팀이 홈페이지(ghsnu.com 복제본, /site/index.html)를 고치는 탭.
// 오른쪽에 실제 페이지를 편집 모드(?edit=1)로 띄우고, 그 안에서 글자를 바로 고치거나 이미지를 눌러 바꾼다.
// 페이지 안 스크립트(public/site/assets/site.js)와는 postMessage로 주고받는다:
//   페이지 → 여기: ghs-ready(떴음) · ghs-edit(블록 HTML이 바뀜) · ghs-image(이 이미지 바꿔 줘)
//   여기 → 페이지: ghs-data(고친 내용·연동 목록, 저장 전 상태) · ghs-image-set(새 이미지 주소)
// 프로젝트(공개 소개)·멤버 목록은 왼쪽 패널에서 고친다. '저장'하면 공개 소개는 바로 공개되고(DB 내용이라
// staging을 거칠 필요가 없다), 페이지 글·사진은 초안에 들어가 관리자·PR 팀장이 /pr/publish에서 공개해야 보인다.

// 연동 목록 체크박스(멤버 숨기기).
function LinkedList({
  source,
  items,
  hidden,
  onChange,
}: {
  source: string;
  items: { id: string; label: string; sub?: string }[];
  hidden: string[];
  onChange: (hidden: string[]) => void;
}) {
  return (
    <fieldset className="pr-list">
      <legend>
        {source} (
        {items.length - items.filter((i) => hidden.includes(i.id)).length}/
        {items.length} 보임)
      </legend>
      <div className="pr-linked">
        {items.map((item) => (
          <label key={item.id} className="inline-flex items-center gap-2">
            <Checkbox
              checked={!hidden.includes(item.id)}
              onCheckedChange={(checked) =>
                onChange(
                  checked === true
                    ? hidden.filter((id) => id !== item.id)
                    : [...hidden, item.id],
                )
              }
            />
            <span>
              {item.label}
              {item.sub && <small> {item.sub}</small>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// 데스크톱 보기: 페이지를 이 폭으로 그린 뒤 칸에 맞게 줄인다(좁은 칸에 그대로 띄우면 홈페이지가 휴대폰 모양이 된다).
const DESKTOP_WIDTH = 1280;
const MOBILE_WIDTH = 390;

// 미리보기 칸 크기에 맞춰 iframe을 줄이는 배율. 칸보다 좁은 페이지(모바일)는 줄이지 않는다.
// 칸은 목록을 받은 뒤에야 그려지므로 callback ref로 붙는 순간부터 잰다.
function useFit(width: number) {
  const [el, stage] = useState<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setBox({ w: entry!.contentRect.width, h: entry!.contentRect.height }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  const scale = box.w ? Math.min(1, box.w / width) : 1;
  return { stage, scale, height: box.h ? box.h / scale : 0 };
}

export default function SiteEditor() {
  const role = useAppRole();
  const session = useSession();
  const navigate = useNavigate();
  const { confirm, dialog } = useConfirmation();
  const [content, setContent] = useState<SiteContent>(EMPTY_CONTENT);
  const [lists, setLists] = useState<SiteLists | null>(null);
  const [records, setRecords] = useState<PublicProject[]>([]);
  const [recordsDirty, setRecordsDirty] = useState(false);
  const [whitepapers, setWhitepapers] = useState<WhitepaperOption[]>([]);
  // null: 못 받았거나 승인 권한이 없음(관리자·PR팀만) — 그 구역을 안 보여준다.
  const [requests, setRequests] = useState<ProjectRequest[] | null>(null);
  const [canReviewRequests, setCanReviewRequests] = useState(false);
  const [savedAt, setSavedAt] = useState<string>();
  const [draftPending, setDraftPending] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // file: 지금 iframe에 떠 있는 페이지(안에서 메뉴로 옮겨 가도 따라온다). frameSrc는 고를 때만 바꾼다 —
  // 따라온 file로 src를 바꾸면 같은 페이지를 다시 불러오기 때문.
  const [file, setFile] = useState<string>(SITE_PAGES[0].file);
  const [frameSrc, setFrameSrc] = useState<string>(SITE_PAGES[0].file);
  const [frameKey, setFrameKey] = useState(0);
  const [image, setImage] = useState<{
    id: string;
    index: number;
    src: string;
  } | null>(null);
  // 이미지 바꾸기 창에서 파일을 바로 올리기(공개 소개 편집기와 같은 업로드).
  const imageUpload = useImageUpload("body");
  const imagePicker = useFilePicker(
    (file) =>
      void imageUpload
        .upload(file)
        .then(
          (src) => src && setImage((current) => current && { ...current, src }),
        ),
  );
  const frame = useRef<HTMLIFrameElement>(null);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [panelOpen, setPanelOpen] = useState(true);
  const fit = useFit(device === "desktop" ? DESKTOP_WIDTH : MOBILE_WIDTH);

  useEffect(() => {
    if (session === null) navigate("/login", { replace: true });
    if (!session) return;
    fetchSite(true).then(
      (saved) => {
        setContent(saved.content);
        setLists(saved);
        setRecords(saved.publicProjects);
        setWhitepapers(saved.whitepapers);
        setSavedAt(saved.updatedAt);
        setDraftPending(saved.draft.pending);
      },
      (err: Error) => setError(err.message),
    );
    fetchProjectRequests().then(
      (data) => {
        setRequests(data.requests);
        setCanReviewRequests(data.canReview);
      },
      () => setRequests(null),
    );
  }, [session, navigate]);

  // 페이지에 보낼 데이터(저장 전 상태 그대로).
  const sendData = useCallback(() => {
    if (!lists) return;
    const visible = visibleLists(content, {
      ...lists,
      projects: projectsFromRecords(records, content.projects.hidden),
    });
    frame.current?.contentWindow?.postMessage(
      {
        type: "ghs-data",
        content,
        projects: visible.projects,
        people: visible.people,
        leaders: visible.leaders,
      },
      window.location.origin,
    );
  }, [content, lists, records]);

  useEffect(() => {
    sendData();
  }, [sendData]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== frame.current?.contentWindow
      )
        return;
      const data = event.data as {
        type?: string;
        page?: string;
        id?: string;
        html?: string;
        index?: number;
        src?: string;
      };
      if (data.type === "ghs-ready") {
        const shown = SITE_PAGES.find((p) => p.page === data.page);
        if (shown) setFile(shown.file);
        sendData();
      } else if (
        data.type === "ghs-edit" &&
        data.page &&
        data.id &&
        typeof data.html === "string"
      ) {
        const { page, id, html } = data;
        setContent((current) => ({
          ...current,
          pages: {
            ...current.pages,
            [page]: { ...current.pages[page], [id]: html },
          },
        }));
        setDirty(true);
      } else if (
        data.type === "ghs-image" &&
        data.id &&
        typeof data.index === "number"
      )
        setImage({ id: data.id, index: data.index, src: data.src ?? "" });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [sendData]);

  async function save() {
    setSaving(true);
    try {
      const saved = await saveSite(content, recordsDirty ? records : undefined);
      setSavedAt(saved.updatedAt);
      setLists(saved);
      setRecords(saved.publicProjects);
      setRecordsDirty(false);
      setDirty(false);
      setDraftPending(saved.draft.pending);
      toast.success(
        !saved.draft.pending
          ? "저장했어요. 홈페이지에 바로 반영돼요."
          : recordsDirty
            ? "공개 소개는 바로 공개했고, 글·사진은 초안에 저장했어요."
            : "초안에 저장했어요. 페이지 변경 승인에서 공개하면 홈페이지에 반영돼요.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "저장하지 못했어요.");
    } finally {
      setSaving(false);
    }
  }

  const edit = (next: SiteContent) => {
    setContent(next);
    setDirty(true);
  };

  const current = SITE_PAGES.find((p) => p.file === file) ?? SITE_PAGES[0];
  const editedBlocks = Object.keys(content.pages[current.page] ?? {});
  const resetPage = () => {
    const pages = { ...content.pages };
    delete pages[current.page];
    setContent({ ...content, pages });
    setDirty(true);
    setFrameSrc(file);
    setFrameKey((key) => key + 1);
  };

  if (!session) return null;
  return (
    <AppShell role={role} current="site">
      <main className="pr-editor">
        <PageHeader
          eyebrow="PR"
          title="홈페이지"
          subtitle={
            <>{savedAt ? `마지막 저장 ${stamp(savedAt)}` : "아직 저장 안 함"}</>
          }
          actions={
            <>
              <Button href={`/site/${file}`} target="_blank">
                새 창에서 보기
              </Button>
              <Button
                type="primary"
                loading={saving}
                disabled={!dirty}
                onClick={() => void save()}
              >
                저장
              </Button>
            </>
          }
        />
        {error && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>{error}</AlertTitle>
          </Alert>
        )}
        {draftPending && (
          <Alert className="flex items-center gap-3">
            <InfoIcon />
            <AlertTitle className="line-clamp-none flex-1">
              아직 공개하지 않은 변경이 있어요. 관리자·PR 팀장이 '페이지 변경
              승인'에서 확인하고 공개해야 ghsnu.com에 보여요.
            </AlertTitle>
            <Button size="small" onClick={() => navigate("/pr/publish")}>
              페이지 변경 승인
            </Button>
          </Alert>
        )}
        {dialog}
        {!lists ? (
          !error && <LoadingScreen inline />
        ) : (
          <div className={`pr-editor__body${panelOpen ? "" : " is-wide"}`}>
            <Accordion
              type="multiple"
              className="pr-editor__form"
              hidden={!panelOpen}
            >
              {requests && (
                <AccordionItem value="requests">
                  <AccordionTrigger>{`공개 소개 승인 요청 (${requests.filter((r) => r.status === "pending").length})`}</AccordionTrigger>
                  <AccordionContent>
                    <ProjectRequests
                      requests={requests}
                      canReview={canReviewRequests}
                      onReviewed={(done) =>
                        setRequests(
                          requests.map((r) => (r.id === done.id ? done : r)),
                        )
                      }
                      onApproved={(record) => {
                        // 서버엔 이미 들어갔다. 편집 중인 목록에도 같은 프로젝트를 바꾸거나 붙인다(저장할 게 생긴 건 아님).
                        const norm = (id: string) => id.replace(/-/g, "");
                        setRecords((current) =>
                          current.some(
                            (r) =>
                              norm(r.notionPageId) ===
                              norm(record.notionPageId),
                          )
                            ? current.map((r) =>
                                norm(r.notionPageId) ===
                                norm(record.notionPageId)
                                  ? record
                                  : r,
                              )
                            : [...current, record],
                        );
                      }}
                    />
                  </AccordionContent>
                </AccordionItem>
              )}
              <AccordionItem value="projects">
                <AccordionTrigger>프로젝트 (공개 소개)</AccordionTrigger>
                <AccordionContent>
                  {!canReviewRequests ? (
                    <p className="text-sm text-muted-foreground">
                      공개 소개는 PR 팀장이 고쳐요. 바꿀 내용은 프로젝트
                      화면에서 승인 요청으로 보내 주세요.
                    </p>
                  ) : (
                    <ProjectsEditor
                      records={records}
                      whitepapers={whitepapers}
                      hidden={content.projects.hidden}
                      onChange={(next) => {
                        setRecords(next);
                        setRecordsDirty(true);
                        setDirty(true);
                      }}
                      onHiddenChange={(hidden) => {
                        setContent({ ...content, projects: { hidden } });
                        setDirty(true);
                      }}
                    />
                  )}
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="announcements">
                <AccordionTrigger>{`공지 (${content.boards?.announcements.length ?? 0})`}</AccordionTrigger>
                <AccordionContent>
                  <AnnouncementsEditor content={content} onChange={edit} />
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="faq">
                <AccordionTrigger>{`FAQ (${content.boards?.faq.length ?? 0})`}</AccordionTrigger>
                <AccordionContent>
                  <FaqEditor content={content} onChange={edit} />
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="files">
                <AccordionTrigger>내려받기 파일</AccordionTrigger>
                <AccordionContent>
                  <FilesEditor content={content} onChange={edit} />
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="members">
                <AccordionTrigger>멤버 (그핵드인)</AccordionTrigger>
                <AccordionContent>
                  <LinkedList
                    source="그핵드인 명단 — acting이 맨 앞"
                    items={lists.people.map((p) => ({
                      id: p.id,
                      label: p.name,
                      sub: `${p.cohort}기${p.position ? ` ${p.position}` : ""}${p.acting ? " · acting" : ""}`,
                    }))}
                    hidden={content.members.hidden}
                    onChange={(hidden) => {
                      setContent({ ...content, members: { hidden } });
                      setDirty(true);
                    }}
                  />
                </AccordionContent>
              </AccordionItem>
            </Accordion>
            <section className="pr-editor__preview-wrap">
              <div className="pr-editor__toolbar">
                <Button
                  type="text"
                  size="small"
                  aria-label={panelOpen ? "목록 숨기기" : "목록 보이기"}
                  title={
                    panelOpen ? "목록 숨기고 페이지 넓게 보기" : "목록 보이기"
                  }
                  icon={
                    panelOpen ? (
                      <PanelLeftClose size={16} />
                    ) : (
                      <PanelLeftOpen size={16} />
                    )
                  }
                  onClick={() => setPanelOpen((open) => !open)}
                />
                <Select
                  value={file}
                  onValueChange={(next) => {
                    setFile(next);
                    setFrameSrc(next);
                    setFrameKey((key) => key + 1);
                  }}
                >
                  <SelectTrigger
                    className="pr-editor__page"
                    aria-label="편집할 페이지"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SITE_PAGES.map((p) => (
                      <SelectItem key={p.file} value={p.file}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="pr-editor__edited">
                  {editedBlocks.length
                    ? `이 페이지에서 고친 블록 ${editedBlocks.length}개`
                    : "고친 곳 없음"}
                  {editedBlocks.length > 0 && (
                    <Button
                      size="small"
                      type="link"
                      onClick={async () => {
                        if (
                          await confirm(
                            "이 페이지에서 고친 내용을 모두 원본으로 되돌릴까요? 저장해야 반영돼요.",
                            "원본으로 되돌리기",
                            "확인",
                          )
                        )
                          resetPage();
                      }}
                    >
                      원본으로 되돌리기
                    </Button>
                  )}
                </span>
                <div
                  className="pr-editor__devices"
                  role="radiogroup"
                  aria-label="미리보기 크기"
                >
                  {(
                    [
                      ["desktop", "데스크톱", Monitor],
                      ["mobile", "모바일", Smartphone],
                    ] as const
                  ).map(([value, label, Icon]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={device === value}
                      title={`${label}로 보기`}
                      onClick={() => setDevice(value)}
                    >
                      <Icon size={14} aria-hidden />
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div ref={fit.stage} className={`pr-editor__stage is-${device}`}>
                <iframe
                  key={`${frameSrc}:${frameKey}`}
                  ref={frame}
                  className="pr-editor__preview"
                  title="홈페이지 편집"
                  src={`/site/${frameSrc}?edit=1`}
                  style={{
                    width: device === "desktop" ? DESKTOP_WIDTH : MOBILE_WIDTH,
                    height: fit.height || undefined,
                    transform:
                      fit.scale < 1 ? `scale(${fit.scale})` : undefined,
                  }}
                />
              </div>
            </section>
          </div>
        )}
        <Dialog open={!!image} onOpenChange={(open) => !open && setImage(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>이미지 바꾸기</DialogTitle>
            </DialogHeader>
            <div className="pi-row">
              <Input
                placeholder="https://…"
                value={image?.src ?? ""}
                onChange={(event) =>
                  setImage(
                    (current) =>
                      current && { ...current, src: event.target.value },
                  )
                }
              />
              <Button
                onClick={imagePicker.pick}
                loading={imageUpload.progress !== null}
              >
                파일 올리기
              </Button>
              {imagePicker.input}
            </div>
            {imageUpload.error && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>{imageUpload.error}</AlertTitle>
              </Alert>
            )}
            {image?.src && (
              <img className="pr-image-preview" src={image.src} alt="" />
            )}
            <DialogFooter>
              <Button onClick={() => setImage(null)}>취소</Button>
              <Button
                type="primary"
                onClick={() => {
                  if (image)
                    frame.current?.contentWindow?.postMessage(
                      {
                        type: "ghs-image-set",
                        id: image.id,
                        index: image.index,
                        src: image.src,
                      },
                      window.location.origin,
                    );
                  setImage(null);
                }}
              >
                바꾸기
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </main>
    </AppShell>
  );
}
