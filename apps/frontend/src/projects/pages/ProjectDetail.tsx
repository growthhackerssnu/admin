import { Pencil } from "lucide-react";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Alert, App as AntApp, Descriptions, Modal, Skeleton, Typography } from "antd";
import { LockOutlined } from "@ant-design/icons";
import { AppShell } from "@/components/ui/app-shell";
import { LoadingScreen } from "../../lib/LoadingScreen";
import { PHONE_QUERY, useMediaQuery } from "../../hr/lib/useMediaQuery";
import { ApiClientError, getMe, peekCached, type Me } from "../../hr/lib/api";
import { useSession } from "../../lib/useSession";
import {
  outcomeLabels,
  type Outcome,
} from "../../dh/listup/review/historyContracts";
import {
  getDhCompanyLink,
  getProject,
  peekProject,
  ProjectsApiError,
  submitPublicIntro,
  type Project,
  type DhCompanyLink,
  type ProjectDetail as Detail,
  type ProjectMember,
  type PublicInfo,
  type PublicRequest,
} from "../api";
import { PublicProjectFields, publicProjectProblems } from "../../site/ProjectsEditor";
import { NotionBlocks } from "../components/NotionBlocks";
import { PublicBlocks } from "../components/PublicBlocks";
import { ProjectThumbnail } from "../components/ProjectThumbnail";
import "./ProjectDetail.css";
import { MemberChips } from "../components/MemberAvatars";
import { useProjectInlineItems } from "../components/ProjectForm";
// 편집기(ProseMirror)는 [편집]을 누를 때만 불러온다 — 보기만 하는 사람의 번들은 그대로.
const WhitepaperEditor = lazy(() => import("../components/WhitepaperEditor"));

// 프로젝트 상세(/projects/:notionPageId) — 개요(분기·산업·기술·PM·참여인원)와 홈페이지
// 공개 소개는 누구나, 백서(내부 문서) 본문은 볼 수 있는 사람(canRead)에게만 보여준다. 못 보는 경우 서버가 본문을
// 아예 안 보내므로(blocks 없음) 여기선 안내만 한다. 참여인원은 각자의 그핵드인 프로필로 잇는다.
// 목록에서 들어오면 받아둔 개요로 머리 부분을 바로 그리고, 본문 자리는 받을 때까지 뼈대만 보인다.
// 공개 소개는 관리자·PR팀·참여자(canWriteIntro)가 여기서 작성·수정 요청을 올리고, PR팀이 /pr에서 승인하면 공개된다.
export function ProjectDetail() {
  const { notionPageId } = useParams<{ notionPageId: string }>();
  const session = useSession();
  const navigate = useNavigate();
  const phone = useMediaQuery(PHONE_QUERY);
  const userId = session?.user.id;
  const [me, setMe] = useState<Me | undefined>(() =>
    userId ? peekCached<Me>(userId, "me") : undefined,
  );
  const [summary, setSummary] = useState<Project | undefined>(() =>
    userId && notionPageId ? peekProject(userId, notionPageId) : undefined,
  );
  const [project, setProject] = useState<Detail>();
  const [error, setError] = useState<string>();
  const [dh, setDh] = useState<DhCompanyLink | null>(null);
  const [editingBody, setEditingBody] = useState(false);
  const [reload, setReload] = useState(0);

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
            : "프로젝트를 불러오지 못했습니다.",
        );
      }
    })();
  }, [session, notionPageId, reload]);

  // 대협봇 연락 이력은 대협 권한(admin·대협 팀원)만 받는다. alumni는 부르지도 않고,
  // 권한 없는 acting은 서버가 403을 주므로 조용히 안 보여준다.
  const canSeeDh = me !== undefined && me.role !== "alumni";
  useEffect(() => {
    setDh(null);
    if (!canSeeDh || !notionPageId) return;
    let alive = true;
    getDhCompanyLink(notionPageId)
      .then((link) => alive && setDh(link))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [canSeeDh, notionPageId]);

  const view: Project | undefined = project ?? summary;
  if (session === undefined || session === null || (!error && (!view || !me))) {
    return <LoadingScreen />;
  }

  if (error || !view || !me) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <Alert
            type="error"
            showIcon
            message={error ?? "프로젝트를 불러오지 못했습니다."}
            action={<Link to="/projects">프로젝트 목록으로</Link>}
          />
        </div>
      </div>
    );
  }

  const pms = view.members.filter((m) => m.isPm);
  const members = view.members.filter((m) => !m.isPm);
  const readBody = (
    <article className="project-body notion-body section-gap">
      {project?.blocks && project.blocks.length > 0 ? (
        <NotionBlocks blocks={project.blocks} />
      ) : (
        <Typography.Text type="secondary">아직 작성된 내용이 없습니다.</Typography.Text>
      )}
    </article>
  );

  return (
    <AppShell role={me.role} current="projects">
      <main>
        <div className="section-gap">
          <Link to="/projects">← 프로젝트 목록으로</Link>
        </div>

        <div className="project-hero section-gap">
          <ProjectThumbnail project={view} className="project-hero-thumb" />
          <div>
            <div className="hr-eyebrow">
              백서{view.quarter ? ` · ${view.quarter}` : ""}
            </div>
            <Typography.Title level={3} className="hr-page-title">
              {view.title}
            </Typography.Title>
            {(view.oneLiner ?? view.publicTitle) && (
              <Typography.Text type="secondary">
                {view.oneLiner ?? view.publicTitle}
              </Typography.Text>
            )}
            {view.isMine && (
              <div>
                <span className="hr-badge">내 프로젝트</span>
              </div>
            )}
          </div>
        </div>
        {project?.canEdit ? (
          <InlineOverview
            project={project}
            userId={session.user.id}
            phone={phone}
            dh={dh}
            onSaved={() => {
              // 화면을 비우지 않고 서버 값으로 다시 채운다.
              void getProject(project.notionPageId, session.user.id).then(setProject, () => {});
            }}
          />
        ) : (
        <Descriptions
          column={1}
          bordered
          size="small"
          className="section-gap"
          layout={phone ? "vertical" : "horizontal"}
        >
          {view.industry.length > 0 && (
            <Descriptions.Item label="산업 분류">
              <TagList values={view.industry} />
            </Descriptions.Item>
          )}
          {view.technology.length > 0 && (
            <Descriptions.Item label="기술분류">
              <TagList values={view.technology} color="blue" />
            </Descriptions.Item>
          )}
          {pms.length > 0 && (
            <Descriptions.Item label="PM">
              <MemberChips members={pms} />
            </Descriptions.Item>
          )}
          {members.length > 0 && (
            <Descriptions.Item label="참여인원">
              <MemberChips members={members} />
            </Descriptions.Item>
          )}
          {dh && (
            <Descriptions.Item label="대협봇">
              <DhCompanySummary link={dh} />
            </Descriptions.Item>
          )}
        </Descriptions>
        )}

        {project ? (
          <>
            {project.publicInfo && <PublicSection info={project.publicInfo} />}
            {project.canWriteIntro && userId && (
              <PublicIntroRequest
                project={project}
                userId={userId}
                onSubmitted={(publicRequest) => setProject({ ...project, publicRequest })}
              />
            )}

            <h2 className="project-section-title">
              백서 <span className="project-section-note">내부 문서</span>{" "}
              {project.canEdit && project.canRead && !editingBody && (
                <Button
                  size="small"
                  type="text"
                  aria-label="백서 편집"
                  title="편집"
                  icon={<Pencil size={14} aria-hidden />}
                  onClick={() => setEditingBody(true)}
                />
              )}
            </h2>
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
                <LockOutlined className="project-locked-icon" />
                <div>
                  <div className="project-locked-title">
                    백서는 참여자만 볼 수 있습니다
                  </div>
                  <Typography.Text type="secondary">
                    내가 참여한 프로젝트는 백서 전체를 볼 수 있어요.
                    {project.publicInfo
                      ? " 위 공개 소개를 참고하거나 참여자에게 물어보세요."
                      : " 궁금한 점은 위 참여자에게 물어보세요."}
                  </Typography.Text>
                </div>
              </div>
            )}
          </>
        ) : (
          // 개요는 목록에서 받아 둔 것으로 먼저 그리고, 공개 소개·백서 자리는 받을 때까지 뼈대.
          <Skeleton active paragraph={{ rows: 10 }} className="section-gap" />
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
      <h2 className="project-section-title">
        프로젝트 소개{" "}
        <span className="project-section-note">홈페이지 공개</span>
      </h2>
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

// 공개 소개 작성·수정 요청. 내가 올린 대기 요청이 있으면 그걸, 없으면 지금 공개 소개를, 그것도 없으면
// 빈 양식("프로젝트 소개" 소제목 + 문단)을 채워 연다. 새로 올리면 누가 올렸든 대기 중인 요청을 대신한다.
function PublicIntroRequest({
  project,
  userId,
  onSubmitted,
}: {
  project: Detail;
  userId: string;
  onSubmitted: (request: PublicRequest) => void;
}) {
  const { message } = AntApp.useApp();
  const [draft, setDraft] = useState<PublicInfo | null>(null);
  const [saving, setSaving] = useState(false);
  const pending = project.publicRequest;

  const open = () =>
    setDraft(
      pending?.record ??
        project.publicInfo ?? {
          notionPageId: project.notionPageId,
          sourceUrl: "",
          label: [project.quarter, project.title].filter(Boolean).join(" | "),
          nameKo: null,
          nameEn: null,
          headline: [project.publicTitle ?? ""],
          thumbnailUrl: null,
          blocks: [], // 편집기가 빈 소개는 기본 양식 구역으로 연다
        },
    );

  async function submit() {
    if (!draft) return;
    const problems = publicProjectProblems(draft);
    if (problems.length) {
      message.warning(problems[0]);
      return;
    }
    setSaving(true);
    try {
      onSubmitted(await submitPublicIntro(project.notionPageId, userId, draft));
      setDraft(null);
      message.success("요청했습니다. PR팀이 승인하면 공개됩니다.");
    } catch (e) {
      message.error(e instanceof Error ? e.message : "요청하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="section-gap">
      {pending && (
        <Alert
          type="info"
          showIcon
          className="section-gap"
          message="공개 소개 PR팀 승인 대기 중"
          description={`${pending.mine ? "내가" : `${pending.requestedBy} 님이`} ${new Date(pending.requestedAt).toLocaleString("ko-KR")}에 요청했습니다. 승인되면 홈페이지와 이 화면에 보입니다.`}
        />
      )}
      <Button onClick={open}>
        {pending?.mine ? "대기 중인 요청 고치기" : project.publicInfo ? "공개 소개 수정 요청" : "공개 소개 작성"}
      </Button>
      <Modal
        open={!!draft}
        title={project.publicInfo ? "공개 소개 수정 요청" : "공개 소개 작성"}
        okText="PR팀에 승인 요청"
        cancelText="취소"
        width="min(1280px, 96vw)"
        style={{ top: 24 }}
        confirmLoading={saving}
        onCancel={() => setDraft(null)}
        onOk={() => void submit()}
      >
        <Typography.Paragraph type="secondary">
          홈페이지(그로스해커스 PROJECT)와 프로젝트 앱에 누구나 보는 소개입니다. 백서 내부 내용은 빼고 써 주세요.
          PR팀이 승인하면 공개됩니다.
          {pending && !pending.mine && ` 지금 ${pending.requestedBy} 님의 요청이 대기 중이고, 새로 올리면 그 요청을 대신합니다.`}
        </Typography.Paragraph>
        {draft && (
          <PublicProjectFields record={draft} onChange={setDraft} />
        )}
      </Modal>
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
function DhCompanySummary({ link }: { link: DhCompanyLink }) {
  const last = link.lastContact;
  const outcome =
    last?.outcomeStatus && last.outcomeStatus in outcomeLabels
      ? outcomeLabels[last.outcomeStatus as Outcome]
      : "결과 미기록";
  return (
    <span className="project-members">
      <span>
        {link.company.name} · 프로젝트 {link.projectCount}건 ·{" "}
        {last
          ? `마지막 연락 ${last.sentAt.slice(0, 10)} (${outcome}, ${last.ownerName} 담당)`
          : "발송 기록 없음"}
      </span>
      <Link
        to={`/dh?${new URLSearchParams({ view: "collaboration-history", historyCompany: link.company.id })}`}
      >
        대협봇에서 보기
      </Link>
    </span>
  );
}

// 편집할 수 있는 사람의 개요: 칸마다 그 자리에서 고친다(빈 칸도 보여 채울 수 있게).
function InlineOverview({
  project,
  userId,
  phone,
  dh,
  onSaved,
}: {
  project: Detail;
  userId: string;
  phone: boolean;
  dh: DhCompanyLink | null;
  onSaved: () => void;
}) {
  const items = useProjectInlineItems({ project, userId, onSaved });
  return (
    <Descriptions
      column={1}
      bordered
      size="small"
      className="section-gap project-inline"
      layout={phone ? "vertical" : "horizontal"}
      items={[
        ...items,
        ...(dh ? [{ key: "dh", label: "대협봇", children: <DhCompanySummary link={dh} /> }] : []),
      ]}
    />
  );
}
