import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { LeftOutlined, RightOutlined } from "@ant-design/icons";
import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import {
  Alert,
  App as AntApp,
  Col,
  InputNumber,
  Progress,
  Row,
  Skeleton,
  Space,
  Statistic,
  Table,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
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
  return new Date(value).toLocaleDateString("ko-KR");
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
  const { message } = AntApp.useApp();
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
      void message.success("LLM 월 한도를 저장했습니다.");
    } catch (e) {
      void message.error(
        e instanceof ApiClientError ? e.message : "한도를 저장하지 못했습니다.",
      );
    } finally {
      setSavingLimit(false);
    }
  }

  if (session === undefined || checking) return <LoadingScreen />;
  if (session === null) return <Navigate to="/login" replace />;
  if (!isAdmin) {
    return (
      <Alert
        type="error"
        showIcon
        message="접근 권한이 없습니다"
        description="관리자만 비용을 볼 수 있습니다."
      />
    );
  }

  const columns: ColumnsType<CostLine> = [
    {
      title: "구분",
      dataIndex: "category",
      width: 80,
      render: (value: CostLine["category"]) => (
        <Tag color={value === "llm" ? undefined : "blue"}>
          {CATEGORY_LABEL[value]}
        </Tag>
      ),
    },
    { title: "항목", dataIndex: "name" },
    {
      title: "사용량",
      key: "usage",
      render: (_, row) =>
        row.error ? (
          <Typography.Text type="danger">{row.error}</Typography.Text>
        ) : (
          <Typography.Text type="secondary">{row.usage}</Typography.Text>
        ),
    },
    {
      title: "비용 (USD)",
      dataIndex: "costUsd",
      align: "right",
      width: 120,
      render: (value: number | null) => usd(value),
    },
  ];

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
          <Alert
            className="feedback"
            type="error"
            showIcon
            message={error}
            action={<Button onClick={() => void load()}>다시 불러오기</Button>}
          />
        )}
        {summary && !summary.totals.complete && (
          <Alert
            className="feedback"
            type="warning"
            showIcon
            message="일부 항목을 불러오지 못해 합계에서 빠졌습니다."
          />
        )}
        <div className="surface">
          {loading || !summary ? (
            <Skeleton active paragraph={{ rows: 8 }} />
          ) : (
            <>
              <Space style={{ marginBottom: 16 }}>
                <Button
                  aria-label="지난 달"
                  icon={<LeftOutlined />}
                  onClick={() => setMonth(shiftMonth(summary.period.month, -1))}
                />
                <Typography.Text strong>
                  {summary.period.month.replace("-", "년 ")}월
                </Typography.Text>
                <Button
                  aria-label="다음 달"
                  icon={<RightOutlined />}
                  disabled={summary.period.current}
                  onClick={() => setMonth(shiftMonth(summary.period.month, 1))}
                />
                <Typography.Text type="secondary">
                  {formatDate(summary.period.start)} ~{" "}
                  {formatDate(summary.period.end)} (UTC)
                </Typography.Text>
              </Space>
              <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
                <Col xs={12} md={6}>
                  <Statistic
                    title={summary.period.current ? "이번 달 합계" : "합계"}
                    value={usd(summary.totals.totalUsd)}
                  />
                </Col>
                <Col xs={12} md={6}>
                  <Statistic
                    title="서버"
                    value={usd(summary.totals.serverUsd)}
                  />
                </Col>
                <Col xs={12} md={6}>
                  <Statistic title="LLM" value={usd(summary.totals.llmUsd)} />
                </Col>
                {summary.period.current && (
                  <Col xs={12} md={6}>
                    <Statistic
                      title="월말 예상"
                      value={usd(summary.totals.forecastUsd)}
                    />
                  </Col>
                )}
              </Row>
              {summary.period.current && (
                <LlmLimitPanel
                  limit={summary.llmLimit}
                  value={limitInput}
                  onChange={setLimitInput}
                  onSave={() => void saveLimit()}
                  saving={savingLimit}
                />
              )}
              <Table
                rowKey="key"
                dataSource={summary.lines}
                scroll={{ x: "max-content" }}
                columns={columns}
                pagination={false}
              />
              <Typography.Paragraph type="secondary" style={{ marginTop: 16 }}>
                LLM 비용은 백엔드가 기록한 Gemini 호출 사용량 기준입니다
                {summary.llmTrackingSince
                  ? ` (${formatDate(summary.llmTrackingSince)}부터 기록)`
                  : " (아직 기록된 호출이 없습니다)"}
                . Vercel·Supabase·Inngest·Resend는 각 서비스 대시보드에서
                확인해야 합니다.
              </Typography.Paragraph>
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
      <Typography.Title level={5}>LLM 월 한도</Typography.Title>
      {limit.limitUsd === null ? (
        <Typography.Paragraph type="secondary">
          한도 없음 · 이번 달 {usd(limit.spentUsd)} 사용
        </Typography.Paragraph>
      ) : (
        <>
          <Progress
            percent={Math.round(percent * 10) / 10}
            status={percent >= 100 ? "exception" : "normal"}
          />
          <Typography.Paragraph type="secondary">
            {usd(limit.spentUsd)} / {usd(limit.limitUsd)}
            {limit.alerted ? " · 이번 달 50% 알림을 보냈습니다" : ""}
          </Typography.Paragraph>
        </>
      )}
      <Space wrap>
        <InputNumber
          min={0}
          step={1}
          prefix="$"
          placeholder="비워 두면 한도 없음"
          value={value}
          onChange={(next) => onChange(typeof next === "number" ? next : null)}
          style={{ width: 200 }}
        />
        <Button type="primary" loading={saving} onClick={onSave}>
          저장
        </Button>
      </Space>
      <Typography.Paragraph type="secondary" style={{ marginTop: 8 }}>
        이번 달(UTC) LLM 추정 비용이 한도에 닿으면 Gemini 호출을 멈춥니다. 50%를
        넘으면 총무·대외협력 팀장에게 Slack DM으로 한 번 알립니다.
      </Typography.Paragraph>
    </div>
  );
}
