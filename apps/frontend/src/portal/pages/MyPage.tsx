import { useEffect, useState } from "react";
import { LiveNumber } from "@/components/ui/live-number";
import { Link } from "react-router-dom";
import { ChevronRightIcon } from "lucide-react";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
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
// 내 그핵드인 프로필(보기·수정 요청·사진 바꾸기는 ProfileDetail 그대로) 아래에 내가 할 일과 참여한 프로젝트를 붙인다.
export default function MyPage() {
  return <ProfileDetail mine aside={() => <MyAside />} />;
}

// 내가 할 일: 사이드바 알림 배지와 같은 숫자(/me/notifications)에 내 프로필 수정 요청 대기를 더한다.
const TODO: { key: "nut" | "sitePublish" | "dhSales" | "dh"; label: string; to: string }[] = [
  { key: "dhSales", label: "오늘 연락할 기업", to: APP_PATH.dhSales },
  { key: "dh", label: "배정된 기업 검토", to: APP_PATH.dh },
  { key: "sitePublish", label: "승인·공개 대기", to: APP_PATH.sitePublish },
  { key: "nut", label: "청구서", to: `${APP_PATH.nut}?tab=claims` },
];

function MyAside() {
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
  return (
    <>
      <section className="section-gap mypage-section">
        <h5 className="ds-headline-6">내가 할 일</h5>
        {todos.length === 0 && !pendingEdit ? (
          <span className="text-muted-foreground">지금 처리할 일이 없습니다.</span>
        ) : (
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
        )}
      </section>

      <section className="section-gap mypage-section">
        <h5 className="ds-headline-6">참여한 프로젝트{projects ? ` ${projects.length}건` : ""}</h5>
        {!projects ? (
          <Skeleton className="h-16" />
        ) : projects.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>참여한 프로젝트가 없습니다</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="project-grid">
            {projects.map((p) => (
              <ProjectCard key={p.notionPageId} project={p} onIntent={() => session && prefetchProject(p.notionPageId, session.user.id)} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}
