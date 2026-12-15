import { NoAccess } from "@/components/ui/no-access";
import { LiveNumber } from "@/components/ui/live-number";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { ChevronLeftIcon, ChevronRightIcon, CircleAlertIcon, TriangleAlertIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { toast } from "sonner";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { TableCell, TableRow } from "@/components/ui/table";
import { WorkspaceTable } from "@/components/ui/workspace-table";
import { AppShell } from "@/components/ui/app-shell";
import { AdminNav } from "../components/AdminNav";
import {
  ApiClientError,
  getCostSummary,
  setLlmLimit,
  type CostLine,
  type CostSummary,
} from "../lib/api";
import { useIsAdmin } from "../lib/useIsAdmin";
import { useSession } from "../../lib/useSession";
import { LoadingScreen } from "../../lib/LoadingScreen";
import { PageHeader } from "@/components/ui/page-header";
import "./AdminCosts.css";

function usd(value: number | null) {
  if (value === null) return "—";
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: value > 0 && value < 0.01 ? 4 : 2,
  })}`;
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

const costCache = new Map<string, CostSummary>();

export function AdminCosts() {
  const session = useSession();
  const [loading, setLoading] = useState(!costCache.has(""));
  const [summary, setSummary] = useState<CostSummary | undefined>(costCache.get(""));
  // 보고 있는 달(YYYY-MM). undefined면 이번 달.
  const [month, setMonth] = useState<string>();
  const [error, setError] = useState<string>();
  // 입력 중인 LLM 월 한도. null이면 한도 없음.
  const [limitInput, setLimitInput] = useState<number | null>(null);
  const [savingLimit, setSavingLimit] = useState(false);
  const accessToken = session?.access_token;
  const checked = useIsAdmin(accessToken);
  const isAdmin = checked === true;
  const checking = checked === undefined;

  const load = useCallback(async () => {
    if (!accessToken) return;
    // 본 적 있는 달은 지난 값을 그대로 보여주고 뒤에서 새로 받는다(탭을 오갈 때 깜빡이지 않게).
    const seen = costCache.get(month ?? "");
    if (seen) setSummary(seen);
    else setLoading(true);
    setError(undefined);
    try {
      const next = await getCostSummary(accessToken, month);
      costCache.set(month ?? "", next);
      setSummary(next);
      setLimitInput(next.llmLimit.limitUsd);
    } catch (e) {
      setError(
        e instanceof ApiClientError
          ? e.message
          : "비용 정보를 불러오지 못했어요.",
      );
    } finally {
      setLoading(false);
    }
  }, [accessToken, month]);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  async function saveLimit() {
    if (!accessToken || !summary) return;
    setSavingLimit(true);
    try {
      const llmLimit = await setLlmLimit(accessToken, limitInput);
      setSummary({ ...summary, llmLimit });
      toast.success("LLM 월 한도를 저장했어요.");
    } catch (e) {
      toast.error(
        e instanceof ApiClientError ? e.message : "한도를 저장하지 못했어요.",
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
          actions={summary && (
            <div className="flex flex-wrap items-center gap-2">
                <Button
                  aria-label="지난 달"
                  title="지난 달"
                  icon={<ChevronLeftIcon size="1em" />}
                  onClick={() => setMonth(shiftMonth(summary!.period.month, -1))}
                />
                <strong className="tabular-nums">{summary!.period.month.replace("-", "년 ")}월</strong>
                <Button
                  aria-label="다음 달"
                  title="다음 달"
                  icon={<ChevronRightIcon size="1em" />}
                  disabled={summary!.period.current}
                  onClick={() => setMonth(shiftMonth(summary!.period.month, 1))}
                />
              </div>
          )}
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
            <AlertTitle>일부 항목을 불러오지 못해 합계에서 빠졌어요.</AlertTitle>
          </Alert>
        )}
        <div>
          {loading || !summary ? (
            <LoadingScreen inline />
          ) : (
            <>
              <dl className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
                {stats.map((stat) => (
                  <div key={stat.title}>
                    <dt className="ds-caption text-muted-foreground">{stat.title}</dt>
                    <dd className="ds-headline-4 m-0 tabular-nums"><LiveNumber>{usd(stat.value)}</LiveNumber></dd>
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
                    <TableCell className="w-30 whitespace-nowrap text-right tabular-nums"><LiveNumber>{usd(row.costUsd)}</LiveNumber></TableCell>
                  </TableRow>
                ))}
              </WorkspaceTable>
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
    <section className="admin-costs-limit">
      <h5 className="ds-headline-6">LLM 월 한도</h5>
      {limit.limitUsd === null ? (
        <p className="text-muted-foreground">
          한도 없음 · 이번 달 <LiveNumber>{usd(limit.spentUsd)}</LiveNumber> 사용
        </p>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <Progress
              value={percent}
              className={percent >= 100 ? "[&>[data-slot=progress-indicator]]:bg-destructive" : undefined}
            />
            <span className="ds-caption tabular-nums whitespace-nowrap"><LiveNumber value={Math.round(percent * 10) / 10} unit="%" /></span>
          </div>
          <p className="text-muted-foreground">
            <LiveNumber>{usd(limit.spentUsd)}</LiveNumber> / {usd(limit.limitUsd)}
            {limit.alerted ? " · 50% 알림 보냄" : ""}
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
            placeholder="한도 없음"
            value={value ?? ""}
            onChange={(event) => {
              const next = event.target.valueAsNumber;
              onChange(Number.isFinite(next) ? Math.max(0, next) : null);
            }}
            // 저장 버튼 없이: 칸을 벗어나거나 Enter를 누르면 바로 저장(바뀌었을 때만).
            onBlur={() => value !== limit.limitUsd && onSave()}
            onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
          />
        </InputGroup>
        {saving && <Spinner aria-label="저장 중" />}
      </div>
    </section>
  );
}
