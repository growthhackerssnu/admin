import { LoadingScreen } from "@/lib/LoadingScreen";
import { TriangleAlertIcon } from "lucide-react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { useEffect, useState } from "react";
import { AdminQueue } from "../hr/pages/AdminQueue";
import { fetchProjectRequests, type ProjectRequest } from "./api";
import { ProjectRequests } from "./ProjectRequests";
import "./editor.css";

// 미리보기·공개 화면(/pr/publish)의 승인 탭 두 개. 예전 /pr/approvals 화면을 합쳤다.
//   프로필 변경: 그핵드인 프로필 수정 요청(hr.edit_requests)
//   프로젝트 변경: 프로젝트 공개 소개 작성·수정 요청(pr.site_content "project-requests")
// 두 API 모두 admin과 PR 팀장·팀원만 허락한다. 프로젝트 변경의 내용 편집도 같고, 승인·반려는 admin과 PR 팀장만.
export function ProfileChanges({ onPendingCount }: { onPendingCount?: (count: number) => void }) {
  return <AdminQueue embedded onPendingCount={onPendingCount} />;
}

export function ProjectChanges({ onPendingCount }: { onPendingCount?: (count: number) => void }) {
  const [requests, setRequests] = useState<ProjectRequest[] | null>(null);
  const [canReview, setCanReview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetchProjectRequests().then(
      (data) => {
        setRequests(data.requests);
        setCanReview(data.canReview);
      },
      (err: Error) => setError(err.message),
    );
  }, []);
  useEffect(() => {
    if (requests) onPendingCount?.(requests.filter((r) => r.status === "pending").length);
  }, [requests, onPendingCount]);
  if (error)
    return (
      <Alert variant="warning">
        <TriangleAlertIcon />
        <AlertTitle>{error}</AlertTitle>
      </Alert>
    );
  if (!requests) return <LoadingScreen inline />;
  return (
    <ProjectRequests
      requests={requests}
      canReview={canReview}
      onChanged={(done) => setRequests((list) => list && list.map((r) => (r.id === done.id ? { ...r, ...done } : r)))}
      onApproved={() => undefined}
    />
  );
}
