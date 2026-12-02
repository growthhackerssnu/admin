import { NoAccess } from "@/components/ui/no-access";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { ChevronLeftIcon, ChevronRightIcon, CircleAlertIcon, TriangleAlertIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { toast } from "sonner";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { TableCell, TableRow } from "@/components/ui/table";
import { WorkspaceTable } from "@/components/ui/workspace-table";
import { AppShell } from "@/components/ui/app-shell";
import { AdminNav } from "../components/AdminNav";
import {
  ApiClientError,
  getCostSummary,
  getMe,
  setLlmLimit,
  type CostLine,
  type CostSummary,
} from "../lib/api";
import { useSession } from "../../lib/useSession";
import { LoadingScreen } from "../../lib/LoadingScreen";
import { PageHeader } from "@/components/ui/page-header";

function usd(value: number | null) {
  if (value === null) return "—";
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: value > 0 && value < 0.01 ? 4 : 2,
  })}`;
}

function formatDate(value: string) {
  const d = new Date(value);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
}

// "2026-11" → 한 달 앞/뒤.
function shiftMonth(month: string, delta: number) {
  const [year, m] = month.split("-").map(Number) as [number, number];
  const date = new Date(Date.UTC(year, m - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

const CATEGORY_LABEL: Record<CostLine["category"], string> = {
  server: "서버",
  llm: "LLM",
};

export function AdminCosts() {
  const session = useSession();
  const [isAdmin, setIsAdmin] = useState(false);
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<CostSummary>();
  // 보고 있는 달(YYYY-MM). undefined면 이번 달.
  const [month, setMonth] = useState<string>();
  const [error, setError] = useState<string>();
  // 입력 중인 LLM 월 한도. null이면 한도 없음.
  const [limitInput, setLimitInput] = useState<number | null>(null);
  const [savingLimit, setSavingLimit] = useState(false);
  const accessToken = session?.access_token;

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(undefined);
    try {
      const next = await getCostSummary(accessToken, month);
      setSummary(next);
      setLimitInput(next.llmLimit.limitUsd);
    } catch (e) {
      setError(
        e instanceof ApiClientError
          ? e.message
          : "비용 정보를 불러오지 못했습니다.",
      );
    } finally {
      setLoading(false);
    }
  }, [accessToken, month]);

  useEffect(() => {
    if (!accessToken) return;
    void getMe(accessToken)
      .then((me) => setIsAdmin(me.role === "admin"))
      .catch(() => setIsAdmin(false))
      .finally(() => setChecking(false));
  }, [accessToken]);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  async function saveLimit() {
    if (!accessToken || !summary) return;
    setSavingLimit(true);
    try {
      const llmLimit = await setLlmLimit(accessToken, limitInput);
      setSummary({ ...summary, llmLimit });
      toast.success("LLM 월 한도를 저장했습니다.");
    } catch (e) {
      toast.error(
        e instanceof ApiClientError ? e.message : "한도를 저장하지 못했습니다.",
      );
    } finally {
      setSavingLimit(false);
    }
  }

  if (session === undefined || checking) return <LoadingScreen />;
  if (session === null) return <Navigate to="/login" replace />;
  if (!isAdmin) {
    return <NoAccess what="비용" audience="관리자" />;
  }

  const columns = [
    { key: "category", label: "구분" },
    { key: "name", label: "항목" },
    { key: "usage", label: "사용량" },
    { key: "costUsd", label: <span className="flex justify-end">비용 (USD)</span> },
  ];
  const stats = summary
    ? [
        { title: summary.period.current ? "이번 달 합계" : "합계", value: summary.totals.totalUsd },
        { title: "서버", value: summary.totals.serverUsd },
        { title: "LLM", value: summary.totals.llmUsd },
        ...(summary.period.current ? [{ title: "월말 예상", value: summary.totals.forecastUsd }] : []),
      ]
    : [];

  return (
    <AppShell role="admin" current="admin">
      <main>
        <PageHeader
          eyebrow="관리자"
          title="비용"
          subtitle="그 달 사용량에 공개 단가를 곱한 추정치입니다. 실제 청구 금액과 다를 수 있습니다."
        />
        <AdminNav />
        {error && (
          <Alert variant="destructive" className="feedback flex items-center gap-3">
            <CircleAlertIcon />
            <AlertTitle className="flex-1">{error}</AlertTitle>
            <Button onClick={() => void load()}>다시 불러오기</Button>
          </Alert>
        )}
        {summary && !summary.totals.complete && (
          <Alert variant="warning" className="feedback">
            <TriangleAlertIcon />
            <AlertTitle>일부 항목을 불러오지 못해 합계에서 빠졌습니다.</AlertTitle>
          </Alert>
        )}
        <div className="surface">
          {loading || !summary ? (
            <Skeleton className="h-48" />
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <Button
                  aria-label="지난 달"
                  title="지난 달"
                  icon={<ChevronLeftIcon size="1em" />}
                  onClick={() => setMonth(shiftMonth(summary.period.month, -1))}
                />
                <strong className="tabular-nums">{summary.period.month.replace("-", "년 ")}월</strong>
                <Button
                  aria-label="다음 달"
                  title="다음 달"
                  icon={<ChevronRightIcon size="1em" />}
                  disabled={summary.period.current}
                  onClick={() => setMonth(shiftMonth(summary.period.month, 1))}
                />
                <span className="text-muted-foreground">
                  {formatDate(summary.period.start)} ~{" "}
                  {formatDate(summary.period.end)} (UTC)
                </span>
              </div>
              <dl className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
                {stats.map((stat) => (
                  <div key={stat.title}>
                    <dt className="ds-caption text-muted-foreground">{stat.title}</dt>
                    <dd className="ds-headline-4 m-0 tabular-nums">{usd(stat.value)}</dd>
                  </div>
                ))}
              </dl>
              {summary.period.current && (
                <LlmLimitPanel
                  limit={summary.llmLimit}
                  value={limitInput}
                  onChange={setLimitInput}
                  onSave={() => void saveLimit()}
                  saving={savingLimit}
                />
              )}
              <WorkspaceTable caption="비용 항목" columns={columns}>
                {summary.lines.map((row) => (
                  <TableRow key={row.key}>
                    <TableCell className="w-20">
                      <Tag color={row.category === "llm" ? undefined : "blue"}>
                        {CATEGORY_LABEL[row.category]}
                      </Tag>
                    </TableCell>
                    <TableCell>{row.name}</TableCell>
                    <TableCell>
                      {row.error ? (
                        <span className="text-destructive">{row.error}</span>
                      ) : (
                        <span className="text-muted-foreground">{row.usage}</span>
                      )}
                    </TableCell>
                    <TableCell className="w-30 whitespace-nowrap text-right tabular-nums">{usd(row.costUsd)}</TableCell>
                  </TableRow>
                ))}
              </WorkspaceTable>
              <p className="mt-4 text-muted-foreground">
                LLM 비용은 백엔드가 기록한 Gemini 호출 사용량 기준입니다
                {summary.llmTrackingSince
                  ? ` (${formatDate(summary.llmTrackingSince)}부터 기록)`
                  : " (아직 기록된 호출이 없습니다)"}
                . Vercel·Supabase·Inngest·Resend는 각 서비스 대시보드에서
                확인해야 합니다.
              </p>
            </>
          )}
        </div>
      </main>
    </AppShell>
  );
}

function LlmLimitPanel({
  limit,
  value,
  onChange,
  onSave,
  saving,
}: {
  limit: CostSummary["llmLimit"];
  value: number | null;
  onChange: (value: number | null) => void;
  onSave: () => void;
  saving: boolean;
}) {
  const percent =
    limit.limitUsd && limit.limitUsd > 0
      ? Math.min(100, (limit.spentUsd / limit.limitUsd) * 100)
      : limit.limitUsd === 0
        ? 100
        : 0;
  return (
    <div style={{ marginBottom: 24 }}>
      <h5 className="ds-headline-6">LLM 월 한도</h5>
      {limit.limitUsd === null ? (
        <p className="text-muted-foreground">
          한도 없음 · 이번 달 {usd(limit.spentUsd)} 사용
        </p>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <Progress
              value={percent}
              className={percent >= 100 ? "[&>[data-slot=progress-indicator]]:bg-destructive" : undefined}
            />
            <span className="ds-caption tabular-nums whitespace-nowrap">{Math.round(percent * 10) / 10}%</span>
          </div>
          <p className="text-muted-foreground">
            {usd(limit.spentUsd)} / {usd(limit.limitUsd)}
            {limit.alerted ? " · 이번 달 50% 알림을 총무·대외협력 팀장에게 슬랙 DM(앱 메시지)으로 보냈습니다" : ""}
          </p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <InputGroup className="w-[200px]">
          <InputGroupAddon>
            <InputGroupText>$</InputGroupText>
          </InputGroupAddon>
          <InputGroupInput
            type="number"
            min={0}
            step={1}
            aria-label="LLM 월 한도 (USD)"
            placeholder="비워 두면 한도 없음"
            value={value ?? ""}
            onChange={(event) => {
              const next = event.target.valueAsNumber;
              onChange(Number.isFinite(next) ? Math.max(0, next) : null);
            }}
          />
        </InputGroup>
        <Button type="primary" loading={saving} onClick={onSave}>
          저장
        </Button>
      </div>
      <p className="mt-2 text-muted-foreground">
        이번 달(UTC) LLM 추정 비용이 한도에 닿으면 Gemini 호출을 멈춥니다. 50%를
        넘으면 총무·대외협력 팀장에게 Slack DM으로 한 번 알립니다.
      </p>
    </div>
  );
}
