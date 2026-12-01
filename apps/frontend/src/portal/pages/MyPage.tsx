import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Empty, Skeleton, Typography } from "antd";
import { APP_PATH } from "@dhbot/ui-shell";
import { useNotifications } from "@/components/ui/use-notifications";
import { ProfileDetail } from "../../hr/pages/ProfileDetail";
import { getMyEditRequests } from "../../hr/lib/api";
import { getProjects, prefetchProject, type Project } from "../../projects/api";
import { ProjectCard } from "../../projects/pages/ProjectList";
import { useSession } from "../../lib/useSession";
import "./MyPage.css";

// 마이페이지(/mypage) — 관리자가 아닌 사람의 사이드바 맨 위. 관리자에겐 그 자리가 관리자 화면이다.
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
        <Typography.Title level={5}>내가 할 일</Typography.Title>
        {todos.length === 0 && !pendingEdit ? (
          <Typography.Text type="secondary">지금 처리할 일이 없습니다.</Typography.Text>
        ) : (
          <ul className="mypage-todos">
            {todos.map((t) => (
              <li key={t.key}>
                <Link to={t.to}>{t.label}</Link> <strong>{counts[t.key]}건</strong>
              </li>
            ))}
            {pendingEdit && (
              <li>
                <Link to="/hr/requests">내 프로필 수정 요청</Link> <span>승인 대기 중</span>
              </li>
            )}
          </ul>
        )}
      </section>

      <section className="section-gap mypage-section">
        <Typography.Title level={5}>참여한 프로젝트{projects ? ` ${projects.length}건` : ""}</Typography.Title>
        {!projects ? (
          <Skeleton active paragraph={{ rows: 2 }} />
        ) : projects.length === 0 ? (
          <Empty description="참여한 프로젝트가 없습니다" />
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
