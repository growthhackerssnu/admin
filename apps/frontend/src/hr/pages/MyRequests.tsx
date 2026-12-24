import { AppButton as Button } from "@/components/ui/app-button";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CircleAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { TableCell, TableRow } from "@/components/ui/table";
import { WorkspaceTable } from "@/components/ui/workspace-table";
import { AppShell } from "@/components/ui/app-shell";
import { LoadingScreen } from "../../lib/LoadingScreen";
import { HrNav } from "../components/HrNav";
import { EditRequestDiff } from "../components/EditRequestDiff";
import { EditRequestStatusTag } from "../components/EditRequestStatusTag";
import {
  ApiClientError,
  getMe,
  getMyEditRequests,
  type EditRequest,
  type Me,
} from "../lib/api";
import { summarizeDiff, formatSubmittedAt } from "../lib/editRequestDisplay";
import { useSession } from "../../lib/useSession";
import { signOut } from "../../lib/supabase";
import { PageHeader } from "@/components/ui/page-header";

// 내 수정 요청(/hr/requests, ARCHITECTURE.md §12.5) — 본인이 제출한
// edit_requests 이력 전체(상태 무관). 승인 큐의 "읽기 전용 + 본인 것만"
// 부분집합이라, 검색·상태 필터는 없다. 반려된 건은 사유까지 같이 보여줘서
// §12.3에서 미해결이던 "반려 사유를 본인이 볼 수 있어야 하나" 질문을
// 이 화면으로 해결한다.
export function MyRequests() {
  const session = useSession();
  const navigate = useNavigate();
  const [me, setMe] = useState<Me>();
  const [requests, setRequests] = useState<EditRequest[]>();
  const [error, setError] = useState<string>();
  const [selected, setSelected] = useState<EditRequest | null>(null);

  useEffect(() => {
    if (session === undefined) return;
    if (session === null) {
      navigate("/login", { replace: true });
      return;
    }
    (async () => {
      try {
        const [meResult, requestsResult] = await Promise.all([
          getMe(session.access_token),
          getMyEditRequests(session.access_token),
        ]);
        setMe(meResult);
        setRequests(requestsResult);
      } catch (e) {
        setError(
          e instanceof ApiClientError
            ? e.message
            : "수정 요청 이력을 불러오지 못했어요.",
        );
      }
    })();
  }, [session]);

  // 화면 코드 로딩 단계(RouteFallback)와 같은 로딩 화면을 이어서 보여준다(lib/LoadingScreen.tsx).
  if (session === undefined || session === null || (!requests && !error)) {
    return <LoadingScreen />;
  }

  if (error || !requests || !me) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>{error ?? "수정 요청 이력을 불러오지 못했어요."}</AlertTitle>
            <AlertDescription>
              <Button onClick={() => void signOut()}>로그아웃</Button>
            </AlertDescription>
          </Alert>
        </div>
      </div>
    );
  }

  return (
    <AppShell role={me.role} current="hr">
      <main>
        <PageHeader eyebrow="HR" title="내 수정 요청" />

        <HrNav me={me} />

        {requests.length === 0 ? (
          <Empty style={{ marginTop: 48 }}>
            <EmptyHeader>
              <EmptyTitle>제출한 수정 요청이 없어요</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <WorkspaceTable
            caption="내 수정 요청"
            columns={[
              { key: "submittedAt", label: "제출일시" },
              { key: "diff", label: "변경 항목" },
              { key: "status", label: "상태" },
              { key: "reviewNote", label: "반려 사유" },
            ]}
          >
            {requests.map((record) => (
              <TableRow
                key={record.id}
                onClick={() => setSelected(record)}
                style={{ cursor: "pointer" }}
              >
                <TableCell className="whitespace-nowrap tabular-nums">{formatSubmittedAt(record.submittedAt)}</TableCell>
                <TableCell>{summarizeDiff(record.diff)}</TableCell>
                <TableCell>
                  <EditRequestStatusTag status={record.status} />
                </TableCell>
                <TableCell>
                  {record.status === "rejected"
                    ? (record.reviewNote ?? "-")
                    : "-"}
                </TableCell>
              </TableRow>
            ))}
          </WorkspaceTable>
        )}

        <Dialog
          open={selected !== null}
          onOpenChange={(open) => !open && setSelected(null)}
        >
          <DialogContent className="sm:max-w-[min(720px,calc(100vw-24px))]">
            <DialogHeader>
              <DialogTitle>수정 요청 상세</DialogTitle>
            </DialogHeader>
            {selected && <EditRequestDiff diff={selected.diff} status={selected.status} />}
          </DialogContent>
        </Dialog>
      </main>
    </AppShell>
  );
}
