import { formatStamp } from "@/lib/date";
import { LiveNumber } from "@/components/ui/live-number";
import { useRef, useState, type ReactNode } from "react";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { WorkspaceStatus } from "@/components/ui/workspace-status";
import type { OperationsSummary, PipelinePatch } from "./liveRepository";
import type { SettingsRepository } from "./settingsRepository";

// 대협봇 파이프라인 수도꼭지: 매일 ① 수집(10:00·10:30) → ② 도메인 자동 제외 → ③ 조사(11:00, Gemini 비용이 든다).
// 단계마다 진행/보류하고, 조사는 하루에 꺼낼 건수를 정한다. 판단 근거로 조사 큐와 1건당 비용(최근 30일 실제 사용량)을 보여 준다.
// 바꾸기는 대외협력 팀장·관리자만(서버 requireExternalLead).

const USD_TO_KRW = 1500;
const usd = (value: number) => `$${value < 0.1 ? value.toFixed(3) : value.toFixed(2)}`;
const krw = (value: number) => `약 ${Math.round(value * USD_TO_KRW).toLocaleString("ko-KR")}원`;

export function PipelineValves({
  repository,
  summary,
  reload,
  onError,
}: {
  repository: SettingsRepository;
  summary: OperationsSummary;
  reload: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(String(summary.researchDailyLimit ?? ""));
  const key = useRef<string | null>(null);
  const canManage = summary.canManage;
  const change = async (patch: PipelinePatch) => {
    setBusy(true);
    try {
      key.current ??= crypto.randomUUID();
      await repository.setPipeline(patch, summary.intakeVersion, key.current);
      key.current = null;
      await reload();
    } catch (failure) {
      onError(failure instanceof Error ? failure.message : "바꾸지 못했어요.");
    } finally {
      setBusy(false);
    }
  };
  const unit = summary.researchUnitCostUsd ?? null;
  const daily = summary.researchDailyLimit ?? 0;
  const queued = summary.researchQueued ?? 0;
  const parsed = Number(limit);
  const limitValid = limit.trim() !== "" && Number.isInteger(parsed) && parsed >= 0;

  const step = (opts: {
    no: number;
    title: string;
    when: string;
    paused: boolean;
    detail: ReactNode;
    cost: ReactNode;
    // 없으면 보류할 수 없는 단계(자동 제외).
    onToggle?: () => void;
    extra?: ReactNode;
  }) => (
    <li className="uw-valve" data-paused={opts.paused || undefined}>
      <div className="uw-valve-head">
        <span className="uw-valve-no">{opts.no}</span>
        <div>
          <strong>{opts.title}</strong>
          <small>{opts.when}</small>
        </div>
        {/* 진행/보류는 머리 오른쪽 스위치 하나로(배지와 버튼을 따로 두지 않는다). 못 바꾸는 사람에겐 배지만. */}
        {canManage && opts.onToggle ? (
          <label className="uw-valve-switch">
            <span>{opts.paused ? "보류" : "진행"}</span>
            <Switch checked={!opts.paused} disabled={busy} onCheckedChange={opts.onToggle} aria-label={`${opts.title} 진행`} />
          </label>
        ) : (
          <WorkspaceStatus tone={opts.paused ? "warning" : "info"}>{opts.paused ? "보류" : "진행"}</WorkspaceStatus>
        )}
      </div>
      <div className="uw-valve-body">
        {opts.detail}
        <span className="uw-valve-cost">{opts.cost}</span>
      </div>
      {opts.extra}
    </li>
  );

  return (
    <section className="uw-ops-section" aria-labelledby="uw-ops-valves-title">
      <div className="uw-ops-section-head">
        <div>
          <h2 id="uw-ops-valves-title">대협봇 파이프라인</h2>
        </div>
        {!summary.pipelineEnabled && <WorkspaceStatus tone="neutral">서버 일정 꺼짐 · 활성화되면 시작</WorkspaceStatus>}
      </div>
      <ol className="uw-valves">
        {step({
          no: 1,
          title: "수집",
          when: "매일 10:00 StartupRecipe · 10:30 TIPS",
          paused: summary.intakePaused,
          detail: (
            <span>
              마지막 수집 {summary.lastCollectedAt ? formatStamp(summary.lastCollectedAt) : "기록 없음"}
            </span>
          ),
          cost: "비용 없음(공개 목록을 읽기만 함)",
          onToggle: () => void change({ paused: !summary.intakePaused }),
        })}
        {step({
          no: 2,
          title: "자동 제외",
          when: "수집 직후 · TIPS 산업분류와 기업 소개로 하드웨어·소재·바이오 등 제외",
          paused: false,
          detail: <span>지금까지 제외 <LiveNumber value={summary.autoExcluded} unit="곳" /></span>,
          cost: "비용 없음(규칙)",
        })}
        {step({
          no: 3,
          title: "조사",
          when: "매일 11:00 · 큐에서 하루 한도만큼 꺼내 Gemini로 조사",
          paused: summary.researchPaused === true,
          detail: (
            <span>
              조사 큐 <LiveNumber value={queued} unit="건" /> · 진행 중 <LiveNumber value={summary.researching} unit="곳" /> · 하루 최대{" "}
              {daily.toLocaleString("ko-KR")}건{!summary.researchDailyLimitSet && " (서버 기본값)"}
            </span>
          ),
          cost:
            unit === null
              ? "1건당 비용: 아직 끝난 조사가 없어 계산 전"
              : (
                  <>
                    1건당 <LiveNumber>{usd(unit)}</LiveNumber>(<LiveNumber>{krw(unit)}</LiveNumber>) · 하루 최대{" "}
                    <LiveNumber>{usd(unit * daily)}</LiveNumber>(<LiveNumber>{krw(unit * daily)}</LiveNumber>) · 최근{" "}
                    {summary.researchUnitBasis?.days ?? 30}일 <LiveNumber value={summary.researchUnitBasis?.finished ?? 0} unit="건" /> 기준
                  </>
                ),
          onToggle: () => void change({ researchPaused: !summary.researchPaused }),
          extra: canManage && (
            // 한도는 칸을 벗어나거나 Enter로 바로 저장(저장 버튼 없음).
            <div className="uw-valve-limit">
              <label htmlFor="uw-research-limit">하루 조사 한도</label>
              <Input
                id="uw-research-limit"
                type="number"
                min={0}
                step={10}
                value={limit}
                disabled={busy}
                onChange={(event) => setLimit(event.target.value)}
                onBlur={() => {
                  if (limitValid && parsed !== summary.researchDailyLimit) void change({ researchDailyLimit: parsed });
                  else if (!limitValid) setLimit(String(summary.researchDailyLimit ?? ""));
                }}
                onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
              />
              <span>건</span>
              {limitValid && unit !== null && <small>하루 최대 <LiveNumber>{krw(unit * parsed)}</LiveNumber></small>}
              {busy && <Spinner aria-label="저장 중" />}
            </div>
          ),
        })}
      </ol>
    </section>
  );
}
