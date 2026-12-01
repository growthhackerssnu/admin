import { Alert, Skeleton, Tabs } from "antd";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { PageHeader } from "@/components/ui/page-header";
import { AdminQueue } from "../hr/pages/AdminQueue";
import { fetchProjectRequests, type ProjectRequest } from "./api";
import { ProjectRequests } from "./ProjectRequests";
import "./editor.css";

// /pr/approvals — PR팀이 승인할 것을 한곳에서 본다.
//   그핵드인 프로필 수정 요청(hr.edit_requests) · 프로젝트 공개 소개 작성·수정 요청(pr.site_content "project-requests")
// 두 API 모두 admin과 PR 팀장·팀원만 허락한다(403이면 안내).
export default function Approvals() {
  const role = useAppRole();
  const [params, setParams] = useSearchParams();
  const [requests, setRequests] = useState<ProjectRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchProjectRequests().then(setRequests, (err: Error) => setError(err.message));
  }, []);

  const pendingProjects = requests?.filter((r) => r.status === "pending").length ?? 0;
  return (
    <AppShell role={role} current="approvals">
      <main>
        <PageHeader eyebrow="PR" title="승인 요청" subtitle="그핵드인 프로필 수정과 프로젝트 공개 소개를 PR팀이 검토합니다." />
        <Tabs
          activeKey={params.get("tab") ?? "profiles"}
          onChange={(tab) => setParams({ tab }, { replace: true })}
          items={[
            { key: "profiles", label: "그핵드인 프로필", children: <AdminQueue embedded /> },
            {
              key: "projects",
              label: `프로젝트 공개 소개${pendingProjects ? ` (${pendingProjects})` : ""}`,
              children: error ? (
                <Alert type="warning" showIcon message={error} />
              ) : !requests ? (
                <Skeleton active />
              ) : (
                <ProjectRequests
                  requests={requests}
                  onReviewed={(done) => setRequests((list) => list && list.map((r) => (r.id === done.id ? done : r)))}
                  onApproved={() => undefined}
                />
              ),
            },
          ]}
        />
      </main>
    </AppShell>
  );
}
