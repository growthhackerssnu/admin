import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { AppButton as Button } from "@/components/ui/app-button";
import { BucketName, Meter, money, overlapLines, shortDate, useNut } from "../shared";
import { LiveNumber } from "@/components/ui/live-number";

type Tab = "claims" | "budget";

// 요약: "지금 얼마 있고, 처리할 게 뭐고, 예산은 어디가 빠듯한가"를 한 화면에.
export default function OverviewView({
  onOpen,
}: {
  onOpen: (tab: Tab) => void;
}) {
  const { data, isPastPeriod } = useNut();
  const manage = data.viewer.canEdit;
  const pending = data.claims.filter((claim) =>
    manage
      ? claim.status === "review" || claim.status === "approved"
      : claim.mine && claim.status !== "paid",
  );
  const majors = data.budgetTree
    .filter((node) => node.parentId === null && node.kind === "expense")
    .sort((a, b) => a.order - b.order);
  const over = majors.filter((node) => node.actual > node.budget);
  // 예산 탭 '예상 잔액'(서버 projectPeriod)과 같은 숫자: 통장 + 들어올 돈 − 나갈 돈 = 반기 말 예상 잔액.
  const p = data.projection;
  const toPay = p.budgetRest + p.scheduled + p.contracts.toPay;
  const started = data.ledger.length > 0 || Boolean(data.overlap);
  const planned = data.openingCash + data.plan.income - data.plan.expense;

  return (
    <div className="nut-overview">
      <div className="nut-balance">
        <div className="nut-balance__main">
          {/* 끝난 반기는 통장에 다음 반기 돈도 섞여 있어 이 예산에 남은 돈만 말한다. */}
          <span>{isPastPeriod ? `${data.period.operatingCohort}기 예산에 남은 돈` : "지금 통장 잔액"}</span>
          <strong><LiveNumber>{money(data.carriedCash?.amount ?? data.currentCash)}</LiveNumber></strong>
          {data.carriedCash && (
            <small>
              아직 시작 전인 반기라 {data.carriedCash.label} 잔액을 보여줘요
            </small>
          )}
        </div>
        <dl className="nut-balance__facts">
          <div>
            <dt>이번 반기 들어온 돈</dt>
            <dd><LiveNumber>{money(data.actual.income)}</LiveNumber></dd>
          </div>
          <div>
            <dt>이번 반기 쓴 돈</dt>
            <dd><LiveNumber>{money(data.actual.expense)}</LiveNumber></dd>
          </div>
          {started ? (
            <>
              <div>
                <dt>더 들어올 돈</dt>
                <dd><LiveNumber>{money(p.incomeToCome)}</LiveNumber></dd>
              </div>
              <div>
                <dt>더 나갈 돈</dt>
                <dd><LiveNumber>{money(toPay)}</LiveNumber></dd>
              </div>
              {overlapLines(data).map((line) => (
                <div key={line.label}>
                  <dt>{line.label}</dt>
                  <dd><LiveNumber>{money(line.amount)}</LiveNumber></dd>
                </div>
              ))}
              <div>
                <dt>지금 기준 예상 잔액</dt>
                <dd className={p.closing < 0 ? "nut-negative" : undefined}>
                  <LiveNumber>{money(p.closing)}</LiveNumber>
                </dd>
              </div>
            </>
          ) : (
            <div>
              <dt>예산안 기준 반기 말 잔액</dt>
              <dd className={planned < 0 ? "nut-negative" : undefined}>
                <LiveNumber>{money(planned)}</LiveNumber>
              </dd>
            </div>
          )}
        </dl>
      </div>

      <div className="nut-overview__grid">
        <section className="nut-panel" aria-labelledby="todo-title">
          <header className="nut-panel__head">
            <h2 id="todo-title">{manage ? "처리할 청구서" : "내 청구서"}</h2>
            {/* 청구서 탭은 총무·admin만 있다. 다른 사람에게는 갈 곳이 없어 링크를 숨긴다. */}
            {manage && (
              <Button type="link" onClick={() => onOpen("claims")}>
                청구서로 가기
              </Button>
            )}
          </header>
          {pending.length === 0 ? (
            <p className="nut-empty">
              {manage
                ? "처리할 청구서가 없어요."
                : "진행 중인 청구서가 없어요. 청구는 Slack 청구서 워크플로로 올려요."}
            </p>
          ) : (
            <ul className="nut-list">
              {pending.slice(0, 6).map((claim) => {
                const row = (
                  <>
                    <div>
                      <strong>{claim.detail}</strong>
                      <span>
                        {claim.claimant} · {shortDate(claim.date)} ·{" "}
                        <BucketName row={claim} />
                      </span>
                    </div>
                    <div className="nut-list__end">
                      <span className="nut-amount">{money(claim.amount)}</span>
                      <WorkspaceStatus tone={statusTone[claim.status]}>
                        {statusLabel[claim.status]}
                      </WorkspaceStatus>
                    </div>
                  </>
                );
                return (
                  <li key={claim.id}>
                    {manage ? (
                      <button type="button" className="nut-list__row nut-list__link" onClick={() => onOpen("claims")}>
                        {row}
                      </button>
                    ) : (
                      <div className="nut-list__row">{row}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="nut-panel" aria-labelledby="budget-title">
          <header className="nut-panel__head">
            <h2 id="budget-title">예산 사용</h2>
            <Button type="link" onClick={() => onOpen("budget")}>
              예산 보기
            </Button>
          </header>
          {over.length > 0 && (
            <p className="nut-callout">
              예산을 넘긴 항목: {over.map((node) => node.name).join(", ")}
            </p>
          )}
          <ul className="nut-list">
            {majors.map((node) => (
              <li key={node.id} className="nut-budget-row">
                <div className="nut-budget-row__top">
                  <strong>{node.name}</strong>
                  <span>
                    {node.remaining < 0 ? (
                      <>
                        <span className="nut-negative"><LiveNumber>{money(-node.remaining)}</LiveNumber></span> 초과
                      </>
                    ) : (
                      <>
                        <LiveNumber>{money(node.remaining)}</LiveNumber> 남음
                      </>
                    )}
                  </span>
                </div>
                <Meter
                  used={node.actual}
                  total={node.budget}
                  label={`${node.name} 예산 사용`}
                />
                <span className="nut-budget-row__sub">
                  <LiveNumber>{money(node.actual)}</LiveNumber> / <LiveNumber>{money(node.budget)}</LiveNumber>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

export const statusLabel = {
  review: "검토 중",
  approved: "승인",
  paid: "지급 완료",
  rejected: "반려",
} as const;
// 청구 상태 색: 다른 화면(그핵드인 승인 등)과 같은 뜻은 같은 색 — 검토 중 주황, 승인 초록, 반려 빨강, 지급 완료 회색.
export const statusTone = { review: "warning", approved: "success", paid: "neutral", rejected: "danger" } as const;
