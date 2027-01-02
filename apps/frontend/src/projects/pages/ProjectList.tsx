import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CircleAlertIcon, LockIcon, PlusIcon, SearchIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { AppShell } from "@/components/ui/app-shell";
import { LoadingScreen } from "../../lib/LoadingScreen";
import { ApiClientError, getMe, peekCached, type Me } from "../../hr/lib/api";
import { useSession } from "../../lib/useSession";
import { signOut } from "../../lib/supabase";
import {
  getProjects,
  peekProjects,
  prefetchProject,
  projectPath,
  ProjectsApiError,
  type Project,
} from "../api";
import { groupByQuarter, isSideProject, matchesProject } from "../lib/filter";
import { companyName, ProjectThumbnail } from "../components/ProjectThumbnail";
import { MemberStack } from "../components/MemberAvatars";
import { ProjectCreateModal } from "../components/ProjectForm";
import { FacetButton } from "@/components/ui/facet-filter";
import { TabBar, TabBarItem } from "@/components/ui/tab-bar";
import "./ProjectList.css";
import "@/components/ui/group-collapse.css";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import { PageHeader } from "@/components/ui/page-header";

// 프로젝트(/projects) — Notion Projects DB의 프로젝트 백서 목록. 서버가 최신 분기순으로
// 주고, 화면은 분기별로 묶어 보여준다. 검색(기업·한줄설명·참여자·산업)과 분기·기술분류·내 프로젝트 필터는 메모리에서
// 거른다. alumni는 참여한 프로젝트만 백서 본문을 보고, 나머지는 개요만 본다(자물쇠 표시).
export function ProjectList() {
  const session = useSession();
  const navigate = useNavigate();
  const [me, setMe] = useState<Me>();
  const [projects, setProjects] = useState<Project[]>();
  const [error, setError] = useState<string>();
  const [canCreate, setCanCreate] = useState(false);
  const [creating, setCreating] = useState(false);

  const [search, setSearch] = useState("");
  const [quarters, setQuarters] = useState<string[]>([]);
  const [technologies, setTechnologies] = useState<string[]>([]);
  const [mineOnly, setMineOnly] = useState(false);

  useEffect(() => {
    if (session === undefined) return;
    if (session === null) {
      navigate("/login", { replace: true });
      return;
    }
    const userId = session.user.id;

    // 상세에서 돌아오면 받아둔 목록을 바로 보여주고 뒤에서 새로 받는다.
    const cachedMe = peekCached<Me>(userId, "me");
    const cached = peekProjects(userId);
    if (cachedMe && cached) {
      setMe(cachedMe);
      setProjects(cached);
    }

    (async () => {
      try {
        const [meResult, list] = await Promise.all([
          getMe(session.access_token, userId),
          getProjects(userId),
        ]);
        setMe(meResult);
        setProjects(list.projects);
        setCanCreate(list.canCreate);
      } catch (e) {
        if (!cached) {
          setError(
            e instanceof ApiClientError || e instanceof ProjectsApiError
              ? e.message
              : "프로젝트 목록을 불러오지 못했어요.",
          );
        }
      }
    })();
  }, [session]);

  // 서버가 이미 최신 분기순으로 정렬해서 주므로 등장 순서가 곧 분기 순서다.
  const count = (values: (string | null)[]) => (value: string) => values.filter((v) => v === value).length;
  const quarterOptions = useMemo(() => {
    const all = (projects ?? []).map((p) => p.quarter);
    return unique(all).map((q) => ({ value: q, label: q, count: count(all)(q) }));
  }, [projects]);
  const technologyOptions = useMemo(() => {
    const all = (projects ?? []).flatMap((p) => p.technology);
    return unique(all)
      .sort((a, b) => a.localeCompare(b, "ko"))
      .map((t) => ({ value: t, label: t, count: count(all)(t) }));
  }, [projects]);
  const hasMine = useMemo(
    () => (projects ?? []).some((p) => p.isMine),
    [projects],
  );
  const hasLocked = useMemo(
    () => (projects ?? []).some((p) => !p.canRead),
    [projects],
  );

  const filtered = useMemo(
    () =>
      (projects ?? []).filter((p) =>
        matchesProject(p, { search, quarters, technologies, mineOnly }),
      ),
    [projects, search, quarters, technologies, mineOnly],
  );

  const groups = useMemo(() => groupByQuarter(filtered), [filtered]);

  if (session === undefined || session === null || (!projects && !error)) {
    return <LoadingScreen />;
  }

  if (error || !projects || !me) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>{error ?? "프로젝트 목록을 불러오지 못했어요."}</AlertTitle>
            <AlertDescription>
              <Button onClick={() => void signOut()}>로그아웃</Button>
            </AlertDescription>
          </Alert>
        </div>
      </div>
    );
  }

  return (
    <AppShell role={me.role} current="projects">
      <main>
        <PageHeader
          eyebrow="DH"
          title="프로젝트"
          actions={
            canCreate && (
              <HeaderIconButton icon={PlusIcon} label="프로젝트 만들기" onClick={() => setCreating(true)} />
            )
          }
        />
        {creating && (
          <ProjectCreateModal
            onClose={() => setCreating(false)}
            onCreated={(id) => navigate(projectPath(id))}
          />
        )}

        {/* 그핵드인처럼 제목 아래 탭 줄: 전체 · 내 프로젝트(참여한 게 있을 때). */}
        <TabBar indicator="projects" label="프로젝트 보기">
          <TabBarItem active={!mineOnly} onClick={() => setMineOnly(false)}>
            전체<span className="ds-tab-bar__total">{projects.length}</span>
          </TabBarItem>
          {hasMine && (
            <TabBarItem active={mineOnly} onClick={() => setMineOnly(true)}>
              내 프로젝트<span className="ds-tab-bar__total">{projects.filter((p) => p.isMine).length}</span>
            </TabBarItem>
          )}
        </TabBar>

        {hasLocked && (
          <p className="project-access-note text-muted-foreground">
            <LockIcon size="1em" /> 백서는 내부 문서라 내가 참여한 프로젝트만 볼 수
            있어요. 다른 프로젝트는 홈페이지 공개 소개와 개요를 볼 수 있어요.
          </p>
        )}

        <div className="project-toolbar">
          <InputGroup className="project-search">
            <InputGroupInput
              type="search"
              placeholder="검색"
              aria-label="기업·참여자·산업으로 검색"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <InputGroupAddon>
              <SearchIcon size="1em" style={{ color: "var(--ds-gray-600)" }} />
            </InputGroupAddon>
          </InputGroup>
          <FacetButton label="분기" options={quarterOptions} selected={quarters} onChange={setQuarters} />
          <FacetButton label="기술분류" options={technologyOptions} selected={technologies} onChange={setTechnologies} />
          {quarters.length + technologies.length > 0 && (
            <Button
              type="link"
              onClick={() => {
                setQuarters([]);
                setTechnologies([]);
              }}
            >
              초기화
            </Button>
          )}
        </div>

        {filtered.length === 0 ? (
          <Empty style={{ marginTop: 48 }}>
            <EmptyHeader>
              <EmptyTitle>조건에 맞는 프로젝트가 없어요</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          // 그핵드인 기수 묶음처럼 분기마다 접었다 펼 수 있다(처음엔 전부 펼침).
          <Accordion type="multiple" className="cohort-collapse" defaultValue={groups.map((g) => g.quarter ?? "none")}>
          {groups.map((group) => (
            <AccordionItem key={group.quarter ?? "none"} value={group.quarter ?? "none"} className="border-b-0">
              <AccordionTrigger className="cohort-collapse-header">
                <span className="cohort-heading">
                  {group.label}
                  <span className="cohort-count">{group.projects.length}건</span>
                </span>
              </AccordionTrigger>
              <AccordionContent>
              <div className="project-grid">
                {group.projects.map((p) => (
                  <ProjectCard
                    key={p.notionPageId}
                    project={p}
                    onIntent={() =>
                      prefetchProject(p.notionPageId, session.user.id)
                    }
                  />
                ))}
              </div>
              </AccordionContent>
            </AccordionItem>
          ))}
          </Accordion>
        )}
      </main>
    </AppShell>
  );
}

// onIntent: 마우스를 올리거나 누르기 시작하면 상세를 미리 받는다.
export function ProjectCard({
  project,
  onIntent,
}: {
  project: Project;
  onIntent: () => void;
}) {
  const pms = project.members.filter((m) => m.isPm);
  return (
    <Link
      to={projectPath(project.notionPageId)}
      className="project-card-link"
      onMouseEnter={onIntent}
      onFocus={onIntent}
      onTouchStart={onIntent}
    >
      {/* 내 프로젝트는 글자 배지 대신 카드 바탕을 파랗게 물들인다(title·화면 낭독기용 이름은 남긴다). */}
      <Card
        className={project.isMine ? "project-card project-card--mine" : "project-card"}
        title={project.isMine ? "내가 참여한 프로젝트" : undefined}
      >
        <ProjectThumbnail project={project} />
        <div className="project-card-body">
          <div className="project-card-title">
            {companyName(project.title)}
            {isSideProject(project) && <Tag>사이드</Tag>}
          </div>
          {(project.oneLiner ?? project.publicTitle) && (
            <div className="project-card-oneliner">
              {project.oneLiner ?? project.publicTitle}
            </div>
          )}
          {(project.industry.length > 0 || project.technology.length > 0) && (
            <div className="project-card-tags">
              {project.industry.map((i) => (
                <Tag key={`i-${i}`}>{i}</Tag>
              ))}
              {project.technology.map((t) => (
                <Tag key={`t-${t}`} color="blue">
                  {t}
                </Tag>
              ))}
            </div>
          )}
          <div className="project-card-meta">
            <span className="project-card-people">
              {project.members.length > 0 && <MemberStack members={project.members} />}
              <span>
                {pms.length > 0 && `PM ${pms.map((m) => m.name).join(", ")} · `}
                참여 {project.members.length}명
              </span>
            </span>
            {project.isMine ? (
              <span className="sr-only">내가 참여한 프로젝트</span>
            ) : (
              !project.canRead && (
                <span
                  className="project-card-lock"
                  title="백서는 참여자만 볼 수 있어요"
                >
                  <LockIcon size="1em" /> 공개 소개만
                </span>
              )
            )}
          </div>
        </div>
      </Card>
    </Link>
  );
}

function unique<T>(values: (T | null)[]): T[] {
  return [...new Set(values.filter((v): v is T => v !== null))];
}
