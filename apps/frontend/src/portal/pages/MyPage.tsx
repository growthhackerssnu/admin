import { LoadingScreen } from "@/lib/LoadingScreen";
import { useEffect, useState } from "react";
import { LiveNumber } from "@/components/ui/live-number";
import { Link } from "react-router-dom";
import { ChevronRightIcon } from "lucide-react";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { APP_PATH } from "@dhbot/ui-shell";
import { useNotifications } from "@/components/ui/use-notifications";
import { ProfileDetail } from "../../hr/pages/ProfileDetail";
import { getMyEditRequests } from "../../hr/lib/api";
import { getProjects, prefetchProject, type Project } from "../../projects/api";
import { ProjectCard } from "../../projects/pages/ProjectList";
import { useSession } from "../../lib/useSession";
import "./MyPage.css";

// 마이페이지(/mypage) — 관리자가 아닌 사람의 사이드바 맨 위. 관리자에겐 그 자리가 관리자 화면이라
// 관리자가 이 주소로 오면 ProfileDetail(mine)이 /admin/members로 보낸다.
// 탭: 프로필(그핵드인 프로필 그대로) / 프로젝트(참여한 프로젝트) / 할 일(알럼나이에겐 없다: 청구·승인·대협·리크루팅 일이 없다).
export default function MyPage() {
  const session = useSession();
  const counts = useNotifications();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [pendingEdit, setPendingEdit] = useState(false);

  useEffect(() => {
    if (!session) return;
    getProjects(session.user.id).then(
      ({ projects }) => setProjects(projects.filter((p) => p.isMine)),
      () => setProjects([]),
    );
    getMyEditRequests(session.access_token).then(
      (requests) => setPendingEdit(requests.some((r) => r.status === "pending")),
      () => undefined,
    );
  }, [session]);

  const todos = TODO.filter((t) => (counts[t.key] ?? 0) > 0);
  const todoCount = todos.reduce((sum, t) => sum + (counts[t.key] ?? 0), 0) + (pendingEdit ? 1 : 0);
  return (
    <ProfileDetail
      mine
      tabs={(me) => [
        {
          key: "projects",
          label: "프로젝트",
          node: <MyProjects projects={projects} onIntent={(id) => session && prefetchProject(id, session.user.id)} />,
        },
        ...(me.role === "alumni"
          ? []
          : [{ key: "todo", label: "할 일", count: todoCount, node: <MyTodos todos={todos} counts={counts} pendingEdit={pendingEdit} /> }]),
      ]}
    />
  );
}

// 내가 할 일: 사이드바 알림 배지와 같은 숫자(/me/notifications)에 내 프로필 수정 요청 대기를 더한다.
const TODO: { key: "nut" | "sitePublish" | "dh" | "recruit"; label: string; to: string }[] = [
  { key: "dh", label: "배정된 기업 검토", to: APP_PATH.dh },
  { key: "sitePublish", label: "승인·공개 대기", to: APP_PATH.sitePublish },
  { key: "recruit", label: "지원자 검토", to: APP_PATH.recruit },
  { key: "nut", label: "청구서", to: `${APP_PATH.nut}?tab=claims` },
];

function MyTodos({ todos, counts, pendingEdit }: { todos: typeof TODO; counts: ReturnType<typeof useNotifications>; pendingEdit: boolean }) {
  if (todos.length === 0 && !pendingEdit) return <p className="text-muted-foreground">지금 처리할 일이 없어요.</p>;
  return (
    <ul className="mypage-todos">
      {todos.map((t) => (
        <li key={t.key}>
          <Link to={t.to}>
            <span className="mypage-todo-label">{t.label}</span>
            <strong><LiveNumber value={counts[t.key]} unit="건" /></strong>
            <ChevronRightIcon aria-hidden size={16} />
          </Link>
        </li>
      ))}
      {pendingEdit && (
        <li>
          <Link to="/hr/requests">
            <span className="mypage-todo-label">내 프로필 수정 요청</span>
            <span>승인 대기 중</span>
            <ChevronRightIcon aria-hidden size={16} />
          </Link>
        </li>
      )}
    </ul>
  );
}

function MyProjects({ projects, onIntent }: { projects: Project[] | null; onIntent: (notionPageId: string) => void }) {
  if (!projects) return <LoadingScreen inline />;
  if (projects.length === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>참여한 프로젝트가 없어요</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  return (
    <div className="project-grid">
      {projects.map((p) => (
        <ProjectCard key={p.notionPageId} project={p} onIntent={() => onIntent(p.notionPageId)} />
      ))}
    </div>
  );
}
