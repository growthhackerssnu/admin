import {
  CircleAlertIcon,
  InfoIcon,
  LockIcon,
  PencilLineIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { Fragment, lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AppShell } from "@/components/ui/app-shell";
import { LoadingScreen } from "../../lib/LoadingScreen";
import { ApiClientError, getMe, peekCached, type Me } from "../../hr/lib/api";
import { useSession } from "../../lib/useSession";
import {
  getDhCompanyLink,
  getProject,
  peekProject,
  searchCompanies,
  updateProject,
  type CompanyOption,
  ProjectsApiError,
  saveIntroDraft,
  setProjectCancelled,
  submitPublicIntro,
  type Project,
  type DhCompanyLink,
  type ProjectDetail as Detail,
  type PublicInfo,
  type IntroDraft,
  type PublicRequest,
} from "../api";
import { PublicProjectFields, publicProjectProblems } from "../../site/ProjectsEditor";
import { joinLabel } from "../../site/publicIntro";
import { NotionBlocks } from "../components/NotionBlocks";
import { PublicBlocks } from "../components/PublicBlocks";
import { companyName, ProjectThumbnail } from "../components/ProjectThumbnail";
import { LinkMention } from "@/components/ui/link-mention";
import { salesPath } from "../../dh/sales/salesApi";
import "./ProjectDetail.css";
import { MemberChips } from "../components/MemberAvatars";
import { useProjectInlineItems } from "../components/ProjectForm";
import { ChipPicker } from "../components/ChipPicker";
import { CompanyLogo } from "@/components/ui/company-logo";
import { TabBar, TabBarItem } from "@/components/ui/tab-bar";
// 편집기(ProseMirror)는 [편집]을 누를 때만 불러온다 — 보기만 하는 사람의 번들은 그대로.
const WhitepaperEditor = lazy(() => import("../components/WhitepaperEditor"));
// 예산 현황(NUT)도 그 탭을 열 때만 불러온다.
const ProjectBudget = lazy(() => import("../../nut/ProjectBudget"));

type DetailTab = "whitepaper" | "intro" | "budget";

// 프로젝트 상세(/projects/:notionPageId) — 개요(분기·산업·기술·PM·참여인원)와 홈페이지
// 공개 소개는 누구나, 백서(내부 문서) 본문은 볼 수 있는 사람(canRead)에게만 보여준다. 못 보는 경우 서버가 본문을
// 아예 안 보내므로(blocks 없음) 여기선 안내만 한다. 참여인원은 각자의 그핵드인 프로필로 잇는다.
// 목록에서 들어오면 받아둔 개요로 머리 부분을 바로 그리고, 본문 자리는 받을 때까지 뼈대만 보인다.
// 공개 소개는 관리자·PR팀·참여자(canWriteIntro)가 여기서 작성·수정 요청을 올리고, PR팀이 /pr에서 승인하면 공개된다.
export function ProjectDetail() {
  const { notionPageId } = useParams<{ notionPageId: string }>();
  const session = useSession();
  const navigate = useNavigate();
  const userId = session?.user.id;
  const [me, setMe] = useState<Me | undefined>(() =>
    userId ? peekCached<Me>(userId, "me") : undefined,
  );
  const [summary, setSummary] = useState<Project | undefined>(() =>
    userId && notionPageId ? peekProject(userId, notionPageId) : undefined,
  );
  const [project, setProject] = useState<Detail>();
  const [error, setError] = useState<string>();
  // undefined: 대협 권한이 없거나 아직 못 받음. null: 받았는데 이어진 기업이 없음.
  const [dh, setDh] = useState<DhCompanyLink | null | undefined>(undefined);
  const [dhReload, setDhReload] = useState(0);
  const [editingBody, setEditingBody] = useState(false);
  const [reload, setReload] = useState(0);
  // 탭은 주소(?tab=)에 남긴다. NUT > 프로젝트에서 줄을 누르면 ?tab=budget으로 들어온다.
  const [params, setParams] = useSearchParams();
  // 예산 현황은 NUT를 볼 수 있는 사람에게만(서버가 거절하면 탭을 숨긴다).
  const [budgetDenied, setBudgetDenied] = useState(false);
  const denyBudget = useCallback(() => setBudgetDenied(true), []);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (session === undefined) return;
    if (session === null) {
      navigate("/login", { replace: true });
      return;
    }
    if (!notionPageId) return;
    const userId = session.user.id;
    // 세션이 늦게 확인된 경우를 위해 여기서도 받아둔 값을 먼저 채운다.
    setMe((prev) => prev ?? peekCached<Me>(userId, "me"));
    setSummary((prev) => prev ?? peekProject(userId, notionPageId));
    setProject(undefined);
    (async () => {
      try {
        const [meResult, detail] = await Promise.all([
          getMe(session.access_token, userId),
          getProject(notionPageId, userId),
        ]);
        setMe(meResult);
        setProject(detail);
      } catch (e) {
        setError(
          e instanceof ApiClientError || e instanceof ProjectsApiError
            ? e.message
            : "프로젝트를 불러오지 못했어요.",
        );
      }
    })();
  }, [session, notionPageId, reload]);

  // 대협봇 연락 이력은 대협 권한(admin·대협 팀원)만 받는다. alumni는 부르지도 않고,
  // 권한 없는 acting은 서버가 403을 주므로 조용히 안 보여준다.
  const canSeeDh = me !== undefined && me.role !== "alumni";
  useEffect(() => {
    if (!canSeeDh || !notionPageId) return;
    let alive = true;
    getDhCompanyLink(notionPageId)
      .then((link) => alive && setDh(link))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [canSeeDh, notionPageId, dhReload]);

  const view: Project | undefined = project ?? summary;
  if (session === undefined || session === null || (!error && (!view || !me))) {
    return <LoadingScreen />;
  }

  if (error || !view || !me) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>{error ?? "프로젝트를 불러오지 못했어요."}</AlertTitle>
            <AlertDescription>
              <Link to="/dh/projects">프로젝트 목록으로</Link>
            </AlertDescription>
          </Alert>
        </div>
      </div>
    );
  }

  const tabs: { key: DetailTab; label: string }[] = [
    { key: "whitepaper", label: "백서" },
    { key: "intro", label: "공개 소개" },
    ...(me.role !== "alumni" && !budgetDenied ? [{ key: "budget" as const, label: "예산 현황" }] : []),
  ];
  const asked = params.get("tab");
  const tab: DetailTab = tabs.find((t) => t.key === asked)?.key ?? "whitepaper";
  const openTab = (next: DetailTab) => setParams(next === "whitepaper" ? {} : { tab: next }, { replace: true });
  // 무산 처리·되돌리기. 되돌릴 수 있어 확인 창 없이 바로 하고, 안내에 '되돌리기'를 단다.
  const cancelled = Boolean(project?.cancelled ?? view.cancelled);
  const toggleCancelled = async (next: boolean) => {
    if (!project || !userId) return;
    setCancelling(true);
    try {
      await setProjectCancelled(project.notionPageId, userId, next);
      setProject((current) => current && { ...current, cancelled: next });
      toast.success(next ? "무산 처리했어요." : "무산을 취소했어요.", {
        action: { label: "되돌리기", onClick: () => void toggleCancelled(!next) },
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "무산 처리하지 못했어요.");
    } finally {
      setCancelling(false);
    }
  };

  const pms = view.members.filter((m) => m.isPm);
  const members = view.members.filter((m) => !m.isPm);
  const readBody = (
    <article className="project-body notion-body section-gap">
      {project?.blocks && project.blocks.length > 0 ? (
        <NotionBlocks blocks={project.blocks} />
      ) : (
        <span className="text-muted-foreground">아직 작성된 내용이 없어요.</span>
      )}
    </article>
  );

  return (
    <AppShell role={me.role} current="projects">
      <main>
        <div className="section-gap">
          <Link to="/dh/projects">← 프로젝트 목록으로</Link>
        </div>

        <div className="project-hero section-gap">
          <ProjectThumbnail project={view} className="project-hero-thumb" />
          <div>
            <h3 className="hr-page-title project-hero-title">
              {view.title}
              {cancelled && <Tag color="red">무산</Tag>}
            </h3>
            {(view.oneLiner ?? view.publicTitle) && (
              <span className="text-muted-foreground">
                {view.oneLiner ?? view.publicTitle}
              </span>
            )}
          </div>
          {project?.canCancel && (
            <Button className="project-hero-action" size="small" danger={!cancelled} disabled={cancelling} onClick={() => void toggleCancelled(!cancelled)}>
              {cancelled ? "무산 취소" : "무산 처리"}
            </Button>
          )}
        </div>
        {project?.canEdit ? (
          <InlineOverview
            project={project}
            userId={session.user.id}
            dh={dh}
            onCompanySaved={() => setDhReload((n) => n + 1)}
            onSaved={() => {
              // 화면을 비우지 않고 서버 값으로 다시 채운다.
              void getProject(project.notionPageId, session.user.id).then(setProject, () => {});
            }}
          />
        ) : (
          <Overview
            items={[
              !!view.quarter && { key: "quarter", label: "분기", children: view.quarter },
              view.industry.length > 0 && {
                key: "industry",
                label: "산업 분류",
                children: <TagList values={view.industry} />,
              },
              view.technology.length > 0 && {
                key: "technology",
                label: "기술분류",
                children: <TagList values={view.technology} color="blue" />,
              },
              pms.length > 0 && {
                key: "pm",
                label: "PM",
                children: <MemberChips members={pms} />,
              },
              members.length > 0 && {
                key: "members",
                label: "참여인원",
                children: <MemberChips members={members} />,
              },
              dh != null && {
                key: "dh",
                label: "연결된 기업",
                children: <DhCompanySummary link={dh} logo={view.thumbnailUrl} />,
              },
            ]}
          />
        )}

        <TabBar indicator={tab} label="프로젝트" className="section-gap">
          {tabs.map((t) => (
            <TabBarItem key={t.key} active={t.key === tab} onClick={() => openTab(t.key)}>
              {t.label}
            </TabBarItem>
          ))}
        </TabBar>

        {tab === "budget" ? (
          <Suspense fallback={<LoadingScreen inline />}>
            <ProjectBudget notionPageId={view.notionPageId} quarter={view.quarter} onDenied={denyBudget} />
          </Suspense>
        ) : project ? (
          tab === "intro" ? (
            <>
              {project.publicInfo ? (
                <PublicSection info={project.publicInfo} />
              ) : (
                <p className="text-muted-foreground section-gap">아직 홈페이지에 공개된 소개가 없어요.</p>
              )}
              {project.canWriteIntro && userId && (
                <PublicIntroRequest
                  project={project}
                  userId={userId}
                  companyKo={dh?.company.name ?? null}
                  onChange={(patch) => setProject({ ...project, ...patch })}
                />
              )}
            </>
          ) : (
            <>
              {project.canRead ? (
                <>
                  {editingBody ? (
                    <Suspense fallback={readBody}>
                      <WhitepaperEditor
                        notionPageId={project.notionPageId}
                        userId={session.user.id}
                        notionUrl={project.notionUrl}
                        readView={readBody}
                        onClose={(saved) => {
                          setEditingBody(false);
                          if (saved) setReload((n) => n + 1);
                        }}
                      />
                    </Suspense>
                  ) : project.canEdit ? (
                    // 탭 이름이 이미 "백서"라 제목·연필 없이, 본문을 누르면 그 자리에서 편집한다(링크·토글은 그대로).
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label="백서 편집"
                      title="눌러서 편집"
                      className="project-body-editable"
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("a, button, summary, input")) return;
                        if (window.getSelection()?.toString()) return; // 글을 긁어 복사하려는 중
                        setEditingBody(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
                        e.preventDefault();
                        setEditingBody(true);
                      }}
                    >
                      {readBody}
                    </div>
                  ) : (
                    readBody
                  )}
                  {project.notionUrl && (
                    <a href={project.notionUrl} target="_blank" rel="noreferrer">
                      Notion 원본에서 보기 ↗
                    </a>
                  )}
                </>
              ) : (
                <div className="project-locked section-gap">
                  <LockIcon size="1em" className="project-locked-icon" />
                  <div>
                    <div className="project-locked-title">
                      백서는 참여자만 볼 수 있어요
                    </div>
                    <span className="text-muted-foreground">
                      내가 참여한 프로젝트는 백서 전체를 볼 수 있어요.
                      {project.publicInfo
                        ? " 공개 소개 탭을 참고하거나 참여자에게 물어보세요."
                        : " 궁금한 점은 위 참여자에게 물어보세요."}
                    </span>
                  </div>
                </div>
              )}
            </>
          )
        ) : (
          // 개요는 목록에서 받아 둔 것으로 먼저 그리고, 탭 내용은 받을 때까지 뼈대.
          <LoadingScreen inline />
        )}
      </main>
    </AppShell>
  );
}

// 홈페이지(ghsnu.com/PROJECT)에 공개된 소개 — 누구나 본다. 서버에 저장된 복사본이라
// 홈페이지를 다시 읽지 않는다(이미지도 Storage 복사본).
function PublicSection({ info }: { info: PublicInfo }) {
  return (
    <>
      <section className="project-public notion-body section-gap">
        {info.headline.length > 0 && (
          <div className="project-public-headline">
            {info.headline.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        )}
        <PublicBlocks blocks={info.blocks} />
        {/* 프로젝트 앱에서 새로 쓴 소개는 원본 페이지가 없다. */}
        {info.sourceUrl && (
          <p className="project-public-source">
            출처:{" "}
            <a href={info.sourceUrl} target="_blank" rel="noreferrer">
              그로스해커스 홈페이지
            </a>
          </p>
        )}
      </section>
    </>
  );
}

// 공개 소개 작성·수정 요청. 내 임시저장이 있으면 그걸, 내가 올린 대기 요청이 있으면 그걸, 없으면 지금 공개 소개를,
// 그것도 없으면 빈 양식("프로젝트 소개" 소제목 + 문단)을 채워 연다. 새로 올리면 누가 올렸든 대기 중인 요청을 대신한다.
// 한 번에 다 못 쓰니 "임시저장"으로 서버에 두고(나만 보인다) 나중에 이어 쓴다. 요청을 올리면 임시저장은 지워진다.
// 상단 칸(기업 한글명·분기·사이드·한 줄 제목·썸네일)은 프로젝트 보고서에서 알아서 채운다. 이미 쓴 칸은 건드리지 않는다.
// 기업 한글명은 대협에 연결된 기업 이름, 없으면 프로젝트 제목에서 "(25.2Q)"를 뗀 것. 사이드는 제목 끝 "-S)".
function prefill(record: PublicInfo, project: Detail, companyKo: string | null): PublicInfo {
  const name = companyKo || companyName(project.title);
  const side = /-S\)\s*$/.test(project.title);
  return {
    ...record,
    nameKo: record.nameKo || name,
    label: !record.label.trim() ? joinLabel(project.quarter ?? undefined, side, name) : record.label,
    headline: record.headline.some((h) => h.trim()) ? record.headline : [project.oneLiner ?? project.publicTitle ?? ""],
    thumbnailUrl: record.thumbnailUrl ?? project.thumbnailUrl,
  };
}

function PublicIntroRequest({
  project,
  userId,
  companyKo,
  onChange,
}: {
  project: Detail;
  userId: string;
  companyKo: string | null;
  onChange: (patch: { publicRequest?: PublicRequest; publicDraft?: IntroDraft | null }) => void;
}) {
  const [confirmClose, setConfirmClose] = useState(false);
  const [draft, setDraft] = useState<PublicInfo | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState<"draft" | "submit" | null>(null);
  const pending = project.publicRequest;
  const saved = project.publicDraft;

  const open = () => {
    setDirty(false);
    const base =
      saved?.record ??
        pending?.record ??
        project.publicInfo ?? {
          notionPageId: project.notionPageId,
          sourceUrl: "",
          label: "",
          nameKo: null,
          nameEn: null,
          headline: [project.publicTitle ?? ""],
          thumbnailUrl: null,
          blocks: [], // 편집기가 빈 소개는 기본 양식 구역으로 연다
        };
    setDraft(prefill(base, project, companyKo));
  };

  async function saveDraft(close = false) {
    if (!draft) return;
    setSaving("draft");
    try {
      onChange({ publicDraft: await saveIntroDraft(project.notionPageId, userId, draft) });
      setDirty(false);
      if (close) setDraft(null);
      toast.success("임시저장했어요. 나만 보이고, 나중에 이어 쓸 수 있어요.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "임시저장하지 못했어요.");
    } finally {
      setSaving(null);
    }
  }

  async function discardDraft() {
    try {
      onChange({ publicDraft: await saveIntroDraft(project.notionPageId, userId, null) });
      toast.success("임시저장을 지웠어요.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "지우지 못했어요.");
    }
  }

  async function submit() {
    if (!draft) return;
    const problems = publicProjectProblems(draft);
    if (problems.length) {
      toast.warning(problems[0]);
      return;
    }
    setSaving("submit");
    try {
      onChange({ publicRequest: await submitPublicIntro(project.notionPageId, userId, draft), publicDraft: null });
      setDraft(null);
      toast.success("요청했어요. PR팀(@prm)에 Slack으로 알렸고, 승인되면 공개돼요.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "요청하지 못했어요.");
    } finally {
      setSaving(null);
    }
  }

  // 저장 안 한 채 닫으면 날아가지 않게 묻는다.
  const close = () => {
    if (!dirty) return setDraft(null);
    setConfirmClose(true);
  };

  const savedAt = (at: string) => new Date(at).toLocaleString("ko-KR");

  return (
    <div className="section-gap">
      {pending && (
        <Alert className="section-gap">
          <InfoIcon />
          <AlertTitle>공개 소개 PR팀 승인 대기 중</AlertTitle>
          <AlertDescription>
            {`${pending.mine ? "내가" : `${pending.requestedBy} 님이`} ${savedAt(pending.requestedAt)}에 요청했어요. 승인되면 홈페이지와 이 화면에 보여요.`}
          </AlertDescription>
        </Alert>
      )}
      {saved && (
        <Alert variant="warning" className="section-gap">
          <TriangleAlertIcon />
          <AlertTitle>쓰다 만 공개 소개가 있어요</AlertTitle>
          <AlertDescription>
            {`${savedAt(saved.savedAt)}에 임시저장했어요. 아직 PR팀에 요청하지 않았어요.`}
            <Button size="small" type="text" onClick={() => void discardDraft()}>
              임시저장 지우기
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <Button icon={<PencilLineIcon className="size-3.5" />} onClick={open}>
        {saved
          ? "이어 쓰기"
          : pending?.mine
            ? "대기 중인 요청 고치기"
            : project.publicInfo
              ? "공개 소개 수정 요청"
              : "공개 소개 작성"}
      </Button>
      <Dialog open={!!draft} onOpenChange={(next) => !next && close()}>
        <DialogContent
          className="top-6 max-h-[calc(100vh-48px)] translate-y-0 overflow-y-auto sm:max-w-[min(1280px,96vw)]"
        >
          <DialogHeader>
            <DialogTitle>{project.publicInfo ? "공개 소개 수정 요청" : "공개 소개 작성"}</DialogTitle>
          </DialogHeader>
          <p className="text-muted-foreground">
            홈페이지(그로스해커스 PROJECT)와 프로젝트 앱에 누구나 보는 소개예요. 백서 내부 내용은 빼고 써 주세요.
            한 번에 다 못 쓰면 임시저장해 두고 이어 쓰세요. 요청하면 PR팀(@prm)에 Slack 알림이 가고, 승인되면 공개돼요.
            {pending && !pending.mine && ` 지금 ${pending.requestedBy} 님의 요청이 대기 중이고, 새로 올리면 그 요청을 대신해요.`}
          </p>
          {draft && (
            <PublicProjectFields
              record={draft}
              onChange={(next) => {
                setDraft(next);
                setDirty(true);
              }}
            />
          )}
          <DialogFooter>
            <Button onClick={close}>닫기</Button>
            <Button loading={saving === "draft"} disabled={saving === "submit"} onClick={() => void saveDraft()}>
              임시저장
            </Button>
            <Button type="primary" loading={saving === "submit"} disabled={saving === "draft"} onClick={() => void submit()}>
              PR팀에 승인 요청
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={confirmClose} onOpenChange={(next) => !next && saving !== "draft" && setConfirmClose(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>쓰던 내용을 임시저장할까요?</AlertDialogTitle>
            <AlertDialogDescription>저장하지 않으면 이번에 고친 내용은 사라져요.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              disabled={saving === "draft"}
              onClick={() => {
                setConfirmClose(false);
                setDraft(null);
              }}
            >
              저장 안 하고 닫기
            </Button>
            <Button
              type="primary"
              loading={saving === "draft"}
              onClick={async () => {
                await saveDraft(true);
                setConfirmClose(false);
              }}
            >
              임시저장하고 닫기
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function TagList({ values, color }: { values: string[]; color?: string }) {
  return (
    <span className="project-tags">
      {values.map((v) => (
        <Tag key={v} color={color}>
          {v}
        </Tag>
      ))}
    </span>
  );
}


// 이 백서의 기업이 대협봇에서 어떻게 연락됐는지 한 줄로 보여주고 기업 관리(프로젝트 있음)로 잇는다.
// 연결된 기업: 파이프라인에서 여는 것과 같은 기업(컨택) 페이지로 가는 링크 한 줄.
// 링크 멘션 모양(기업 로고 + 이름)이라 글자만 있을 때보다 눌러서 가는 곳으로 보인다.
function DhCompanySummary({ link, logo }: { link: DhCompanyLink; logo?: string | null }) {
  return (
    <LinkMention to={salesPath.company(link.company.id)} icon={logo}>
      {link.company.name}
    </LinkMention>
  );
}

// 연결된 기업 고르기: 대협 기업 목록에서 검색해 하나만. 칩을 누르면 기업 페이지로.
function CompanyEditor({ link, onPick }: { link: DhCompanyLink | null; onPick: (companyId: string) => Promise<void> }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<CompanyOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const q = query.trim();
    if (!q) return setFound([]);
    let alive = true;
    setSearching(true);
    const timer = setTimeout(() => {
      searchCompanies(q)
        .then((rows) => alive && setFound(rows))
        .catch(() => alive && setFound([]))
        .finally(() => alive && setSearching(false));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query]);
  const options = [
    ...(link ? [{ value: link.company.id, label: link.company.name, avatar: <CompanyLogo name={link.company.name} domain={link.company.domain} size={20} /> }] : []),
    ...found
      .filter((c) => c.id !== link?.company.id)
      .map((c) => ({ value: c.id, label: c.name, hint: c.description ?? undefined, avatar: <CompanyLogo name={c.name} domain={c.domain} size={20} /> })),
  ];
  return (
    <ChipPicker
      options={options}
      value={link ? [link.company.id] : []}
      onChange={(next) => {
        const picked = next.find((id) => id !== link?.company.id);
        if (!picked || saving) return;
        setSaving(true);
        void onPick(picked).finally(() => setSaving(false));
      }}
      filter={false}
      onQueryChange={setQuery}
      loading={searching}
      disabled={saving}
      placeholder={link ? "다른 기업으로 바꾸기" : "기업 이름으로 검색"}
      emptyText="기업 이름을 입력하세요"
      chipHref={(id) => salesPath.company(id)}
      chipRemovable={false}
      needQuery
    />
  );
}

// 편집할 수 있는 사람의 개요: 칸마다 그 자리에서 고친다(빈 칸도 보여 채울 수 있게).
function InlineOverview({
  project,
  userId,
  dh,
  onSaved,
  onCompanySaved,
}: {
  project: Detail;
  userId: string;
  dh: DhCompanyLink | null | undefined;
  onSaved: () => void;
  onCompanySaved: () => void;
}) {
  const items = useProjectInlineItems({ project, userId, onSaved });
  return (
    <Overview
      className="project-inline"
      items={[
        ...items,
        // 대협 권한이 있을 때만(기업 검색이 대협 권한) 고른다.
        dh !== undefined && {
          key: "dh",
          label: "연결된 기업",
          children: (
            <CompanyEditor
              link={dh}
              onPick={async (companyId) => {
                try {
                  await updateProject(project.notionPageId, userId, { companyId });
                  toast.success("연결된 기업을 바꿨어요. Notion에도 반영됐어요.");
                  onCompanySaved();
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "기업을 바꾸지 못했어요.");
                }
              }}
            />
          ),
        },
      ]}
    />
  );
}

// 개요 표(라벨 | 값). 휴대폰에선 라벨 위·값 아래로 쌓인다(hr/theme.css .hr-descriptions).
type OverviewItem = { key: string; label: string; children: ReactNode };
function Overview({
  items,
  className = "",
}: {
  items: (OverviewItem | false | null)[];
  className?: string;
}) {
  return (
    <dl className={`hr-descriptions section-gap ${className}`}>
      {items
        .filter((item): item is OverviewItem => Boolean(item))
        .map((item) => (
          <Fragment key={item.key}>
            <dt>{item.label}</dt>
            <dd>{item.children}</dd>
          </Fragment>
        ))}
    </dl>
  );
}
