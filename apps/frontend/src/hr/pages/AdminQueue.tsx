import { AppButton as Button } from "@/components/ui/app-button";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { CircleAlertIcon, SearchIcon, TriangleAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { TableCell, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { WorkspaceTable } from "@/components/ui/workspace-table";
import { AppShell } from "@/components/ui/app-shell";
import { LoadingScreen } from "../../lib/LoadingScreen";
import { PersonLink } from "../../lib/PersonLink";
import { HrNav } from "../components/HrNav";
import { EditRequestDiff } from "../components/EditRequestDiff";
import { EditRequestStatusTag } from "../components/EditRequestStatusTag";
import {
  ApiClientError,
  approveEditRequest,
  getAdminEditRequests,
  getMe,
  rejectEditRequest,
  type AdminEditRequest,
  type EditRequestStatus,
  type Me,
} from "../lib/api";
import { summarizeDiff, formatSubmittedAt } from "../lib/editRequestDisplay";
import { useSession } from "../../lib/useSession";
import { signOut } from "../../lib/supabase";
import { PageHeader } from "@/components/ui/page-header";

type StatusFilter = "all" | EditRequestStatus;

// 승인 큐(/hr/admin, ARCHITECTURE.md §12.4) — admin과 PR 팀(팀장·팀원). 본인이 낸
// 요청은 서버가 다른 검토자에게 넘기도록 거절한다. 벤치마크는
// AdminMembers.tsx(Table+rowSelection 체크박스+Modal) 패턴(§12.4, 원래
// 참고하려던 dh SourcingPage.tsx는 개편으로 없어짐).
// embedded: PR 묶음의 미리보기·공개 화면(/pr/publish) 프로필 변경 탭에 넣을 때 — 겉옷(AppShell·제목·HR 탭) 없이 본문만.
export function AdminQueue({
  embedded = false,
  onPendingCount,
}: {
  embedded?: boolean;
  /** 대기 중인 요청 수가 바뀔 때(미리보기·공개 탭 이름의 숫자). */
  onPendingCount?: (count: number) => void;
} = {}) {
  const session = useSession();
  const navigate = useNavigate();

  const [me, setMe] = useState<Me>();
  const [requests, setRequests] = useState<AdminEditRequest[]>();
  const [error, setError] = useState<string>();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("pending");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [detail, setDetail] = useState<AdminEditRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [rejecting, setRejecting] = useState(false);

  async function load(token: string) {
    const [meResult, requestsResult] = await Promise.all([
      getMe(token),
      getAdminEditRequests(token),
    ]);
    setMe(meResult);
    setRequests(requestsResult);
  }

  useEffect(() => {
    if (session === undefined) return;
    if (session === null) {
      navigate("/login", { replace: true });
      return;
    }
    load(session.access_token).catch((e) => {
      setError(
        e instanceof ApiClientError
          ? e.message
          : "승인 큐를 불러오지 못했어요.",
      );
    });
  }, [session]);

  const counts = useMemo(() => {
    const base = {
      all: requests?.length ?? 0,
      pending: 0,
      approved: 0,
      rejected: 0,
    };
    for (const r of requests ?? []) base[r.status]++;
    return base;
  }, [requests]);
  useEffect(() => {
    if (requests) onPendingCount?.(counts.pending);
  }, [requests, counts.pending, onPendingCount]);

  const filtered = useMemo(() => {
    return (requests ?? []).filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (search.trim() && !r.requesterName.includes(search.trim()))
        return false;
      return true;
    });
  }, [requests, statusFilter, search]);

  async function reload() {
    if (!session) return;
    await load(session.access_token);
  }

  async function handleApprove(id: string, reviewNote?: string) {
    if (!session) return;
    setBusy(true);
    try {
      await approveEditRequest(id, reviewNote, session.access_token);
      toast.success("승인 완료. Notion에 반영됐어요.");
      setDetail(null);
      setSelectedIds((ids) => ids.filter((i) => i !== id));
      await reload();
    } catch (e) {
      toast.error(
        e instanceof ApiClientError ? e.message : "승인에 실패했어요.",
      );
    } finally {
      setBusy(false);
    }
  }

  function handleReject(id: string) {
    setRejectNote("");
    setRejectId(id);
  }

  async function confirmReject() {
    if (!rejectId) return;
    if (!rejectNote.trim() || !session) {
      toast.error("반려 사유를 입력하세요.");
      return;
    }
    setRejecting(true);
    try {
      await rejectEditRequest(rejectId, rejectNote.trim(), session.access_token);
      toast.success("반려 처리했어요.");
      setRejectId(null);
      setDetail(null);
      await reload();
    } catch (e) {
      toast.error(
        e instanceof ApiClientError ? e.message : "반려에 실패했어요.",
      );
    } finally {
      setRejecting(false);
    }
  }

  async function handleBulkApprove() {
    if (!session || selectedIds.length === 0) return;
    setBusy(true);
    try {
      for (const id of selectedIds) {
        await approveEditRequest(id, undefined, session.access_token);
      }
      toast.success(`${selectedIds.length}건 일괄 승인 완료.`);
      setSelectedIds([]);
      await reload();
    } catch (e) {
      toast.error(
        e instanceof ApiClientError
          ? e.message
          : "일괄 승인 중 일부가 실패했어요.",
      );
    } finally {
      setBusy(false);
    }
  }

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
            <AlertTitle>{error ?? "승인 큐를 불러오지 못했어요."}</AlertTitle>
            <AlertDescription>
              <Button onClick={() => void signOut()}>로그아웃</Button>
            </AlertDescription>
          </Alert>
        </div>
      </div>
    );
  }

  // 본인 요청은 서버가 막는다(다른 검토자가 처리) — 고르지도 승인하지도 못하게 한다.
  const isOwn = (r: { requesterMemberId: string }) => r.requesterMemberId === me.memberId;
  const selectable = filtered.filter((r) => r.status === "pending" && !isOwn(r));
  const allSelected =
    selectable.length > 0 && selectable.every((r) => selectedIds.includes(r.id));
  const someSelected = selectable.some((r) => selectedIds.includes(r.id));

  const body = (
      <>
        <div className="filters">
          <ToggleGroup
            type="single"
            variant="outline"
            value={statusFilter}
            onValueChange={(value) =>
              value && setStatusFilter(value as StatusFilter)
            }
          >
            <ToggleGroupItem value="all">전체 ({counts.all})</ToggleGroupItem>
            <ToggleGroupItem value="pending">
              대기중 ({counts.pending})
            </ToggleGroupItem>
            <ToggleGroupItem value="approved">
              승인됨 ({counts.approved})
            </ToggleGroupItem>
            <ToggleGroupItem value="rejected">
              반려됨 ({counts.rejected})
            </ToggleGroupItem>
          </ToggleGroup>
          <InputGroup>
            <InputGroupInput
              type="search"
              placeholder="요청자 이름 검색"
              aria-label="요청자 이름 검색"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
          </InputGroup>
        </div>

        {selectedIds.length > 0 && (
          <div
            className="actions"
            style={{ borderTop: "none", marginTop: 0, paddingTop: 0 }}
          >
            <span>{selectedIds.length}건 선택됨</span>
            <div className="flex gap-2">
              <Button type="primary" loading={busy} onClick={handleBulkApprove}>
                선택 일괄 승인
              </Button>
            </div>
          </div>
        )}

        {filtered.length === 0 ? (
          <Empty style={{ marginTop: 48 }}>
            <EmptyHeader>
              <EmptyTitle>조건에 맞는 요청이 없어요</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          // 좁은 화면에선 표를 가로로 밀어서 본다(열을 줄이지 않는다).
          <WorkspaceTable
            caption="승인 큐"
            columns={[
              {
                key: "select",
                label: (
                  <Checkbox
                    aria-label="전체 선택"
                    disabled={selectable.length === 0}
                    checked={
                      allSelected ? true : someSelected ? "indeterminate" : false
                    }
                    onCheckedChange={(checked) => {
                      const ids = selectable.map((r) => r.id);
                      setSelectedIds((prev) =>
                        checked === true
                          ? [...new Set([...prev, ...ids])]
                          : prev.filter((id) => !ids.includes(id)),
                      );
                    }}
                  />
                ),
              },
              { key: "requesterName", label: "요청자" },
              { key: "requesterCohort", label: "기수" },
              { key: "submittedAt", label: "요청일시" },
              { key: "diff", label: "변경 항목" },
              { key: "status", label: "상태" },
            ]}
          >
            {filtered.map((record) => (
              <TableRow
                key={record.id}
                onClick={() => setDetail(record)}
                style={{ cursor: "pointer" }}
                data-state={
                  selectedIds.includes(record.id) ? "selected" : undefined
                }
              >
                <TableCell onClick={(event) => event.stopPropagation()}>
                  <Checkbox
                    aria-label={`${record.requesterName} 선택`}
                    disabled={record.status !== "pending" || isOwn(record)}
                    checked={selectedIds.includes(record.id)}
                    onCheckedChange={(checked) =>
                      setSelectedIds((prev) =>
                        checked === true
                          ? [...prev, record.id]
                          : prev.filter((id) => id !== record.id),
                      )
                    }
                  />
                </TableCell>
                <TableCell>
                  {/* 행을 누르면 상세가 열리므로 프로필 링크는 행 클릭을 막는다. */}
                  <span onClick={(event) => event.stopPropagation()}>
                    <PersonLink
                      avatar
                      name={record.requesterName}
                      cohort={record.requesterCohort}
                      personId={record.requesterPersonId}
                      photo={record.requesterPhoto}
                    />
                  </span>
                </TableCell>
                <TableCell>
                  {record.requesterCohort ? `${record.requesterCohort}기` : "-"}
                </TableCell>
                <TableCell className="whitespace-nowrap tabular-nums">{formatSubmittedAt(record.submittedAt)}</TableCell>
                <TableCell>{record.firstRegistration ? `첫 등록 · ${summarizeDiff(record.diff)}` : summarizeDiff(record.diff)}</TableCell>
                <TableCell>
                  <EditRequestStatusTag status={record.status} />
                </TableCell>
              </TableRow>
            ))}
          </WorkspaceTable>
        )}

        <Dialog
          open={detail !== null}
          onOpenChange={(open) => !open && setDetail(null)}
        >
          <DialogContent className="sm:max-w-[min(720px,calc(100vw-24px))]">
            <DialogHeader>
              <DialogTitle>
                {detail
                  ? `${detail.requesterName}(${detail.requesterCohort ?? "-"}기) ${detail.firstRegistration ? "첫 등록" : "수정 요청"}`
                  : ""}
              </DialogTitle>
            </DialogHeader>
            {detail?.firstRegistration && (
              <p className="text-muted-foreground text-sm">승인하면 ghsnu.com 멤버 목록에 처음 보여요.</p>
            )}
            {detail && (
              <EditRequestDiff
                diff={detail.diff}
                status={detail.status}
                newOptions={detail.newOptions}
              />
            )}
            {detail && detail.status === "rejected" && detail.reviewNote && (
              <Alert style={{ marginTop: 16 }}>
                <TriangleAlertIcon />
                <AlertTitle>{`반려 사유: ${detail.reviewNote}`}</AlertTitle>
              </Alert>
            )}
            {detail?.status === "pending" && isOwn(detail) && (
              <p className="text-muted-foreground text-sm">본인 요청은 다른 검토자가 처리해요.</p>
            )}
            {detail?.status === "pending" && !isOwn(detail) && (
              <DialogFooter>
                <Button
                  danger
                  disabled={busy}
                  onClick={() => detail && handleReject(detail.id)}
                >
                  반려
                </Button>
                <Button
                  type="primary"
                  loading={busy}
                  onClick={() => detail && handleApprove(detail.id)}
                >
                  승인
                </Button>
              </DialogFooter>
            )}
          </DialogContent>
        </Dialog>

        <AlertDialog
          open={rejectId !== null}
          onOpenChange={(open) => !open && !rejecting && setRejectId(null)}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>반려 사유를 입력하세요</AlertDialogTitle>
            </AlertDialogHeader>
            <Textarea
              rows={3}
              aria-label="반려 사유"
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
            />
            <AlertDialogFooter>
              <AlertDialogCancel disabled={rejecting}>취소</AlertDialogCancel>
              <Button
                type="primary"
                danger
                loading={rejecting}
                onClick={() => void confirmReject()}
              >
                반려
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>
  );
  if (embedded) return body;
  return (
    <AppShell role={me.role} current="hr">
      <main>
        <PageHeader eyebrow="HR" title="승인 큐" />
        <HrNav me={me} />
        {body}
      </main>
    </AppShell>
  );
}
