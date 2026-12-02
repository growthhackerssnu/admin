import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { LiveNumber } from "@/components/ui/live-number";
import type { AcquisitionQuarterApi, OutreachInsight } from "./acquisitionQuarter";

// 분기 회고: 매 분기 첫날 자동으로 다시 계산한다. 의미 있는 기업 특징은 배정 순서에, 답장이 온 메시지는 초안 예시에 쓰인다.
// 표본이 작은 동안은 "아직 의미 있는 차이 없음"이 정상이다.
export function InsightSettings({ api, canManage }: { api: AcquisitionQuarterApi; canManage: boolean }) {
  const [insight, setInsight] = useState<OutreachInsight | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.insight().then(setInsight, (failure: Error) => setError(failure.message));
  }, [api]);
  const significant = insight?.features.filter((f) => f.significant) ?? [];
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  return (
    <section className="uw-ops-section" aria-labelledby="uw-insight-title">
      <div className="uw-ops-section-head">
        <div>
          <h2 id="uw-insight-title">분기 회고</h2>
          <p>답장이 온 곳의 특징을 매 분기 첫날 다시 계산해 배정 순서와 메시지 초안에 반영합니다.</p>
        </div>
        {canManage && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                setInsight(await api.recomputeInsight());
              } catch (failure) {
                setError(failure instanceof Error ? failure.message : "분석하지 못했습니다.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy && <Spinner />} 지금 다시 분석
          </Button>
        )}
      </div>
      {error && <p className="uw-ops-notice" role="alert">{error}</p>}
      {insight === null && <p className="uw-insight-empty">아직 분석한 적이 없습니다.</p>}
      {insight && (
        <>
          <p className="uw-insight-line">
            {insight.season} · 보낸 메시지 <LiveNumber value={insight.sent} unit="건" /> 중 답장{" "}
            <LiveNumber value={insight.replied} unit="건" /> ({insight.sent ? pct(insight.replied / insight.sent) : "0%"})
          </p>
          {significant.length ? (
            <ul className="uw-insight-list">
              {significant.map((f) => (
                <li key={`${f.feature}=${f.value}`}>
                  <strong>
                    {f.feature} {f.value}
                  </strong>
                  <span>
                    <LiveNumber value={f.replied} />/<LiveNumber value={f.total} /> ({pct(f.rate)})
                  </span>
                  <small>{f.kind === "company" ? "배정 순서에 반영" : "참고만"}</small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="uw-insight-empty">아직 의미 있는 차이가 없어 배정은 먼저 들어온 순입니다. 답장이 더 쌓이면 다음 분기에 다시 봅니다.</p>
          )}
        </>
      )}
    </section>
  );
}
