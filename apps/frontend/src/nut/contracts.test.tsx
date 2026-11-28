import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ContractInput } from "./api";
import { NutContext } from "./shared";
import type { FinanceOverview, ProjectSuggestion } from "./types";
import { ProjectRow, financeSave, personalClubShare } from "./views/ContractsView";

const project: ProjectSuggestion = {
  id: "p1", notionPageId: null, title: "리텐션", company: "가나", year: 2026, quarter: 3, label: "26-3Q",
  memberCount: 5, contractId: null, teamId: null, team: { name: "가나 · 리텐션", term: "summer" },
  draft: { name: "가나 · 리텐션", type: "vacation", status: "active", memberCount: 5, personal: true, pastProjectId: "p1" },
};
const row = (canEdit: boolean) =>
  renderToStaticMarkup(
    <NutContext.Provider
      value={{
        data: { viewer: { canEdit }, contracts: [], accountingSummaries: [] } as unknown as FinanceOverview,
        isPastPeriod: false,
        run: async () => null,
      }}
    >
      <table>
        <tbody>
          <ProjectRow project={project} onOpen={() => undefined} />
        </tbody>
      </table>
    </NutContext.Provider>,
  );

describe("프로젝트 줄", () => {
  it("편집 권한이 있으면 금액이 없는 줄도 이름 버튼으로 편집기를 연다(만들기 단계 없음)", () => {
    const html = row(true);
    expect(html).toContain('class="nut-contracts__open"');
    expect(html).toContain("nut-contracts__row--editable");
    expect(html).toContain("개인 계약 · 법인화 전");
    expect(html).not.toMatch(/금액 입력|만들기/);
  });

  it("권한이 없으면 편집 버튼이 없다", () => {
    expect(row(false)).not.toContain("nut-contracts__open");
  });
});

describe("금액 저장 값", () => {
  const base: ContractInput = {
    name: " 가나 · 리텐션 ", type: "vacation", status: "active", supplyAmount: 0, personal: true,
    contractDate: null, schedule: [{ date: "2026-08-01", supply: 1 }], payoutMonth: "2026-08",
    memberCount: 5, incomeLineId: null, note: null, pastProjectId: "p1", ledgerIds: [],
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
