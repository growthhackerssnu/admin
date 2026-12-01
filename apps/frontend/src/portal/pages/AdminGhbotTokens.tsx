import { NoAccess } from "@/components/ui/no-access";
import { PersonLink } from "../../lib/PersonLink";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { CircleAlertIcon, CopyIcon, InfoIcon, TriangleAlertIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { TableCell, TableRow } from "@/components/ui/table";
import { WorkspaceTable } from "@/components/ui/workspace-table";
import { useConfirmation } from "@/components/ui/confirmation-dialog";
import { AppShell } from "@/components/ui/app-shell";
import { AdminNav } from "../components/AdminNav";
import {
  ApiClientError,
  getMe,
  getGhbotTokenSecret,
  issueGhbotToken,
  listGhbotTokenMembers,
  revokeGhbotToken,
  type GhbotTokenMember,
} from "../lib/api";
import { useSession } from "../../lib/useSession";
import { LoadingScreen } from "../../lib/LoadingScreen";
import { PageHeader } from "@/components/ui/page-header";

// 표 칸에서 한 줄로 보이게 "2026.10.29 11:31"(24시간제) — 회원 관리 표와 같은 모양.
function formatDate(value: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function AdminGhbotTokens() {
  const preview =
    import.meta.env.DEV &&
    new URLSearchParams(window.location.search).has("preview");
  const session = useSession();
  const { confirm, dialog } = useConfirmation();
  const [isAdmin, setIsAdmin] = useState(false);
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busyMemberId, setBusyMemberId] = useState<string>();
  const [members, setMembers] = useState<GhbotTokenMember[]>([]);
  const [error, setError] = useState<string>();
  const [newToken, setNewToken] = useState<{ name: string; value: string }>();
  const accessToken = session?.access_token;

  const previewMembers: GhbotTokenMember[] = [
    {
      memberId: "preview-1",
      displayName: "김그핵",
      cohort: "21기",
      email: "gh@example.com",
      token: {
        id: "preview-token",
        prefix: "ghbot_abcd…wxyz12",
        issuedAt: "2026-10-01T04:00:00.000Z",
        lastUsedAt: "2026-10-01T05:10:00.000Z",
        expiresAt: null,
      },
    },
    {
      memberId: "preview-2",
      displayName: "이액팅",
      cohort: "22기",
      email: "acting@example.com",
      token: null,
    },
  ];

  const load = useCallback(async () => {
    if (preview) {
      setMembers(previewMembers);
      setLoading(false);
      return;
    }
    if (!accessToken) return;
    setLoading(true);
    setError(undefined);
    try {
      setMembers((await listGhbotTokenMembers(accessToken)).items);
    } catch (e) {
      setError(
        e instanceof ApiClientError
          ? e.message
          : "GH Bot 토큰 목록을 불러오지 못했습니다.",
      );
    } finally {
      setLoading(false);
    }
  }, [accessToken, preview]);

  useEffect(() => {
    if (preview) {
      setIsAdmin(true);
      setChecking(false);
      return;
    }
    if (!accessToken) return;
    void getMe(accessToken)
      .then((me) => setIsAdmin(me.role === "admin"))
      .catch(() => setIsAdmin(false))
      .finally(() => setChecking(false));
  }, [accessToken, preview]);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  // `?preview=1` is a local-development-only fixture. It deliberately does
  // not initialize a real Supabase session or call the API.
  if (!preview && (session === undefined || checking)) return <LoadingScreen />;
  if (!preview && session === null) return <Navigate to="/login" replace />;
  if (!isAdmin) {
    return <NoAccess what="GH Bot 토큰" audience="관리자" />;
  }

  async function issue(target: GhbotTokenMember) {
    setBusyMemberId(target.memberId);
    try {
      if (preview) {
        setNewToken({
          name: target.displayName,
          value: "ghbot_preview_token_visible_once_only",
        });
        setMembers((current) =>
          current.map((item) =>
            item.memberId === target.memberId
              ? {
                  ...item,
                  token: {
                    id: "preview-new",
                    prefix: "ghbot_prev…nly",
                    issuedAt: new Date().toISOString(),
                    lastUsedAt: null,
                    expiresAt: null,
                  },
                }
              : item,
          ),
        );
        return;
      }
      const result = await issueGhbotToken(accessToken!, target.memberId);
      setNewToken({ name: target.displayName, value: result.token });
      await load();
    } catch (e) {
      toast.error(
        e instanceof ApiClientError ? e.message : "토큰을 발급하지 못했습니다.",
      );
    } finally {
      setBusyMemberId(undefined);
    }
  }

  function confirmIssue(target: GhbotTokenMember) {
    const rotating = Boolean(target.token);
    confirm({
      title: rotating
        ? `${target.displayName}님의 토큰을 재발급할까요?`
        : `${target.displayName}님에게 토큰을 발급할까요?`,
      description: rotating
        ? "기존 토큰은 즉시 사용할 수 없게 됩니다."
        : "발급 직후 원문을 확인할 수 있고, 이후에도 관리자 토큰 목록에서 복사할 수 있습니다.",
      okText: rotating ? "재발급" : "발급",
      danger: rotating,
      onConfirm: () => issue(target),
    });
  }

  function confirmRevoke(target: GhbotTokenMember) {
    if (!target.token) return;
    confirm({
      title: `${target.displayName}님의 GH Bot 접근을 회수할까요?`,
      description: "즉시 해당 토큰으로 로그인하거나 MCP를 사용할 수 없게 됩니다.",
      okText: "회수",
      danger: true,
      onConfirm: async () => {
        setBusyMemberId(target.memberId);
        try {
          if (preview) {
            setMembers((current) =>
              current.map((item) =>
                item.memberId === target.memberId
                  ? { ...item, token: null }
                  : item,
              ),
            );
            return;
          }
          await revokeGhbotToken(accessToken!, target.token!.id);
          toast.success("토큰을 회수했습니다.");
          await load();
        } catch (e) {
          toast.error(
            e instanceof ApiClientError
              ? e.message
              : "토큰을 회수하지 못했습니다.",
          );
        } finally {
          setBusyMemberId(undefined);
        }
      },
    });
  }

  async function copyIssuedToken() {
    if (!newToken?.value) return;
    try {
      await navigator.clipboard.writeText(newToken.value);
      toast.success("토큰을 복사했습니다.");
    } catch {
      toast.error(
        "토큰 복사에 실패했습니다. 토큰을 선택해 직접 복사해 주세요.",
      );
    }
  }

  async function copyStoredToken(target: GhbotTokenMember) {
    if (!target.token) return;
    setBusyMemberId(target.memberId);
    try {
      const token = preview
        ? "ghbot_preview_token_visible_once_only"
        : (await getGhbotTokenSecret(accessToken!, target.token.id)).token;
      await navigator.clipboard.writeText(token);
      toast.success(`${target.displayName}님의 토큰을 복사했습니다.`);
    } catch (e) {
      toast.error(
        e instanceof ApiClientError ? e.message : "토큰 복사에 실패했습니다.",
      );
    } finally {
      setBusyMemberId(undefined);
    }
  }

  const columns = [
    { key: "cohort", label: "기수" },
    { key: "member", label: "회원" },
    { key: "token", label: "토큰" },
    { key: "issuedAt", label: "발급일" },
    { key: "lastUsedAt", label: "마지막 사용" },
    { key: "actions", label: "관리" },
  ];

  return (
    <AppShell role="admin" current="admin">
      <main>
        <PageHeader
          eyebrow="관리자"
          title="GH Bot API 키 발급"
          subtitle="활성 acting 회원만 발급 대상입니다. 마스킹된 토큰을 클릭하면 원문을 복사할 수 있습니다."
        />
        <AdminNav />
        {preview && (
          <Alert className="feedback">
            <InfoIcon />
            <AlertTitle>개발용 화면 미리보기</AlertTitle>
            <AlertDescription>
              실제 회원·토큰을 읽거나 쓰지 않습니다. 발급·회수 버튼은 화면 상태만 바꿉니다.
            </AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert variant="destructive" className="feedback flex items-center gap-3">
            <CircleAlertIcon />
            <AlertTitle className="flex-1">{error}</AlertTitle>
            <Button onClick={() => void load()}>다시 불러오기</Button>
          </Alert>
        )}
        <div className="surface">
          {loading ? (
            <Skeleton className="h-48" />
          ) : (
            <WorkspaceTable caption="GH Bot 토큰" columns={columns}>
              {members.map((row) => (
                <TableRow key={row.memberId}>
                  <TableCell className="w-[90px] tabular-nums">{row.cohort ?? "—"}</TableCell>
                  <TableCell>
                    <div>
                      <PersonLink avatar name={row.displayName} cohort={row.cohort} />
                    </div>
                    <div className="meta">{row.email}</div>
                  </TableCell>
                  <TableCell>
                    {row.token ? (
                      <Button
                        type="text"
                        size="small"
                        className="-ml-3"
                        loading={busyMemberId === row.memberId}
                        title="클릭하면 원문 토큰을 복사합니다"
                        onClick={() => void copyStoredToken(row)}
                      >
                        <Tag color="green">{row.token.prefix}</Tag>
                      </Button>
                    ) : (
                      <Tag>미발급</Tag>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">{formatDate(row.token?.issuedAt ?? null)}</TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">{formatDate(row.token?.lastUsedAt ?? null)}</TableCell>
                  <TableCell>
                    <div className="flex gap-2">
                      <Button
                        size="small"
                        loading={busyMemberId === row.memberId}
                        onClick={() => confirmIssue(row)}
                      >
                        {row.token ? "재발급" : "발급"}
                      </Button>
                      {row.token && (
                        <Button
                          size="small"
                          danger
                          loading={busyMemberId === row.memberId}
                          onClick={() => confirmRevoke(row)}
                        >
                          회수
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </WorkspaceTable>
          )}
        </div>
        {dialog}
        <Dialog open={Boolean(newToken)} onOpenChange={(open) => !open && setNewToken(undefined)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{`${newToken?.name ?? ""}님의 GH Bot 토큰`}</DialogTitle>
            </DialogHeader>
            <Alert variant="warning">
              <TriangleAlertIcon />
              <AlertTitle>토큰을 안전하게 전달하세요</AlertTitle>
              <AlertDescription>
                창을 닫은 뒤에도 관리자 토큰 목록의 마스킹된 값을 클릭하면 원문을 다시 복사할 수 있습니다.
              </AlertDescription>
            </Alert>
            <p
              onClick={() => void copyIssuedToken()}
              title="클릭하면 토큰을 복사합니다"
              className="flex cursor-copy items-start gap-2 break-all rounded-[var(--radius)] bg-[var(--ds-gray-100)] p-3"
            >
              <span className="flex-1">{newToken?.value}</span>
              <button
                type="button"
                aria-label="복사"
                className="shrink-0 text-muted-foreground hover:text-foreground"
                onClick={(event) => {
                  event.stopPropagation();
                  void copyIssuedToken();
                }}
              >
                <CopyIcon className="size-4" />
              </button>
            </p>
            <DialogFooter>
              <Button type="primary" onClick={() => setNewToken(undefined)}>
                확인했습니다
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </main>
    </AppShell>
  );
}
