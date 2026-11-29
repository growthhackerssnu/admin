import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ContractInput } from "./api";
import { NutContext } from "./shared";
import type { FinanceOverview, ProjectContract, ProjectSuggestion } from "./types";
import { ProjectRow, financeSave, nextTask, personalClubShare, receiptState, rulePeriod, type Row } from "./views/ContractsView";
import { TeamColumn } from "./views/TeamSupport";

const project: ProjectSuggestion = {
  id: "p1", notionPageId: null, title: "리텐션", company: "가나", year: 2026, quarter: 3, label: "26-3Q",
  memberCount: 5, contractId: null, teamId: null, team: { name: "가나 · 리텐션", term: "summer" },
  draft: { name: "가나 · 리텐션", type: "vacation", status: "active", memberCount: 5, personal: true, pastProjectId: "p1" },
};
const contract = (overrides: Partial<ProjectContract>): ProjectContract => ({
  id: "c1", periodId: "2026-2h", name: "볼라 · 볼라 (26.4Q)", type: "regular", status: "active", schedule: [],
  quarter: { year: 2026, quarter: 4 }, incomeGroup: "26-2 정규 프로젝트", receiptPeriodId: "2027-1h",
  receiptPeriodLabel: "2027-1 · 20기 운영팀 임기", receiptSource: "rule", landingHere: 0, personal: false,
  supply: 5_000_000, vat: 500_000, total: 5_500_000, share: 100, clubShare: 5_000_000, payout: 0, withholding: 0,
  payoutMonth: "2027-06", received: 0, paidOut: 0, toReceive: 5_500_000, toPay: 500_000, installments: [],
  ...overrides,
});
const render = (row: Row, canEdit = true) =>
  renderToStaticMarkup(
    <NutContext.Provider
      value={{
        data: { viewer: { canEdit }, period: { id: "2026-2h" }, contracts: [], accountingSummaries: [] } as unknown as FinanceOverview,
        isPastPeriod: false,
        run: async () => null,
      }}
    >
      <ProjectRow row={row} />
    </NutContext.Provider>,
  );
const baseRow: Row = { key: "p1", company: "가나", subtitle: "리텐션", quarter: "26-3Q", project, open: () => undefined };

describe("프로젝트 줄", () => {
  it("편집 권한이 있으면 금액이 없는 줄도 눌러서 편집기를 연다(만들기 단계 없음)", () => {
    const html = render(baseRow);
    expect(html).toContain("nut-proj-row--editable");
    expect(html).toContain("개인 계약");
    expect(html).toContain("금액 입력");
    expect(html).not.toMatch(/만들기/);
  });

  it("권한이 없으면 버튼이 아니다", () => {
    expect(render(baseRow, false)).not.toContain("<button");
  });

  it("제목은 기업 이름 하나, 입금 반기 상태 칩과 입금액(부가세 포함)을 보여준다", () => {
    const html = render({ key: "c1", company: "볼라", quarter: "26-4Q", contract: contract({}), open: () => undefined });
    expect(html).not.toContain("볼라 · 볼라");
    expect(html).toContain("다음 반기 · 2027-1");
    expect(html).toContain("5,500,000원");
    expect(render({ key: "c1", company: "볼라", quarter: "26-4Q", contract: contract({ receiptPeriodId: "2026-2h", receiptSource: "override" }), open: () => undefined }))
      .toContain("이번 반기 · 미리 입금");
  });
});

describe("입금 상태와 남은 일", () => {
  it("입금 완료 / 이번 반기 / 다음 반기 / 금액 입력 전", () => {
    expect(receiptState(undefined, "2026-2h")).toBe("none");
    expect(receiptState(contract({ supply: 0 }), "2026-2h")).toBe("draft");
    expect(receiptState(contract({ received: 5_500_000, toReceive: 0 }), "2026-2h")).toBe("done");
    expect(receiptState(contract({ receiptPeriodId: "2026-2h" }), "2026-2h")).toBe("now");
    expect(receiptState(contract({}), "2026-2h")).toBe("next");
    expect(receiptState(contract({}), "2027-1h")).toBe("now");
  });

  it("남은 일은 하나만: 금액 → 입금 확인 → 용역비 → 팀 지원비", () => {
    expect(nextTask(undefined, undefined, "2026-2h")).toBe("금액 입력");
    expect(nextTask(contract({ receiptPeriodId: "2026-2h" }), undefined, "2026-2h")).toBe("입금 확인");
    expect(nextTask(contract({}), undefined, "2026-2h")).toBe("팀 지원비 잇기");
    expect(nextTask(contract({ type: "side", payout: 6_750_000, toReceive: 0, payoutMonth: "2026-12" }), undefined, "2026-2h")).toBe("용역비 12월 지급");
  });

  it("입금 반기 규칙: 방학은 같은 반기, 정규·사이드는 다음 반기", () => {
    expect(rulePeriod("vacation", "2026-2h")).toBe("2026-2h");
    expect(rulePeriod("regular", "2026-2h")).toBe("2027-1h");
    expect(rulePeriod("side", "2027-1h")).toBe("2027-2h");
  });
});

describe("금액 저장 값", () => {
  const base: ContractInput = {
    name: " 가나 · 리텐션 ", type: "vacation", status: "active", supplyAmount: 0, personal: true,
    contractDate: null, schedule: [{ date: "2026-08-01", supply: 1 }], payoutMonth: "2026-08",
    memberCount: 5, note: null, pastProjectId: "p1", ledgerIds: [],
  };

  it("개인 계약은 인당 금액 × 인원이고 청구 일정·지급 달을 비운다. 새 행은 id 없이 프로젝트에 붙인다", () => {
    expect(financeSave(base, 800_000)).toMatchObject({
      name: "가나 · 리텐션", supplyAmount: 4_000_000, schedule: [], payoutMonth: null, pastProjectId: "p1",
    });
    expect(financeSave(base, 800_000).id).toBeUndefined();
    expect(personalClubShare(4_000_000)).toBe(1_934_000);
  });

  it("법인 계약은 적은 공급가액을 그대로 보낸다", () => {
    expect(financeSave({ ...base, personal: false, supplyAmount: 10_000_000 }, 800_000)).toMatchObject({
      supplyAmount: 10_000_000, payoutMonth: "2026-08",
    });
  });
});

describe("팀 지원비 칸(프로젝트 화면 안)", () => {
  const legacy = {
    id: "t1", scope: "project", term: "summer", name: "예전 팀", pastProjectId: null,
    supportBudget: 100_000, technicalBudget: 0, supportSpent: 0, technicalSpent: 0, entryCount: 0,
  };
  it("프로젝트에 안 이은 예전 프로젝트 팀도 보이고 프로젝트를 골라 이을 수 있다", () => {
    const html = renderToStaticMarkup(
      <NutContext.Provider
        value={{
          data: { viewer: { canEdit: true }, accountingDetails: [], period: { id: "x" } } as unknown as FinanceOverview,
          isPastPeriod: false,
          run: async () => null,
        }}
      >
        <TeamColumn title="연결 필요" teams={[legacy as never]} projects={[project]} />
      </NutContext.Provider>,
    );
    expect(html).toContain("예전 팀");
    expect(html).toContain("프로젝트 연결 필요 — 프로젝트를 고르세요");
  });
});
