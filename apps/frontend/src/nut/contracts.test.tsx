import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ContractInput } from "./api";
import { NutContext } from "./shared";
import type { FinanceOverview, ProjectContract, ProjectSuggestion } from "./types";
import {
  ProjectRow,
  ReceiptControl,
  TimingControl,
  timingChoices,
  apartParts,
  currentChoice,
  financeSave,
  movable,
  nextTask,
  objectParticle,
  personalClubShare,
  quarterOptions,
  receiptChoices,
  receiptRequest,
  receiptState,
  rulePeriod,
  type Row,
} from "./views/ContractsView";
import { ProjectName } from "./views/BudgetView";
import { TeamColumn } from "./views/TeamSupport";
import { LedgerDays, LedgerRow } from "./views/LedgerView";

const project: ProjectSuggestion = {
  id: "p1", notionPageId: null, title: "리텐션", company: "가나", year: 2026, quarter: 3, label: "26-3Q",
  memberCount: 5, contractId: null, teamId: null, team: { name: "리텐션", term: "summer" },
  draft: { name: "리텐션", type: "vacation", status: "active", memberCount: 5, personal: true, pastProjectId: "p1" },
};
const contract = (overrides: Partial<ProjectContract>): ProjectContract => ({
  id: "c1", periodId: "2026-2h", name: "볼라 (26.4Q)", type: "regular", status: "active", schedule: [],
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
const baseRow: Row = { key: "p1", name: "리텐션", quarter: "26-3Q", project, open: () => undefined };

describe("프로젝트 줄", () => {
  it("편집 권한이 있으면 금액이 없는 줄도 눌러서 편집기를 연다(만들기 단계 없음)", () => {
    const html = render(baseRow);
    expect(html).toContain("nut-proj-row--editable");
    expect(html).toContain("개인 계약");
    expect(html).not.toMatch(/만들기/);
  });

  it("권한이 없으면 버튼이 아니다", () => {
    expect(render(baseRow, false)).not.toContain("<button");
  });

  it("제목은 프로젝트 이름 하나, 입금 반기 상태 칩과 입금액(부가세 포함)을 보여준다", () => {
    const html = render({ key: "c1", name: "볼라 (26.4Q)", quarter: "26-4Q", contract: contract({}), open: () => undefined });
    expect(html).not.toContain("볼라 · 볼라");
    expect(html).toContain("다음 반기 · 2027-1");
    expect(html).toContain("5,500,000원");
    expect(render({ key: "c1", name: "볼라 (26.4Q)", quarter: "26-4Q", contract: contract({ receiptPeriodId: "2026-2h", receiptSource: "override" }), open: () => undefined }))
      .toContain("이번 반기 입금 예정");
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

  it("내부 프로젝트는 '받는 돈 없음'으로 조용히 두고 인원·금액 입력을 묻지 않는다", () => {
    const internal = contract({ internal: true, supply: 0, total: 0, toReceive: 0, personal: true, type: "side" });
    expect(receiptState(internal, "2026-2h")).toBe("internal");
    expect(nextTask(internal, { id: "t" } as never, "2026-2h")).toBeUndefined();
    const html = render({ key: "c1", name: "그로스해커스의 자료 정리 및 AX", quarter: "26-3Q", contract: internal, open: () => undefined });
    expect(html).toContain("내부 프로젝트 · 받는 돈 없음");
    expect(html).not.toContain("금액 입력 전");
    expect(html).not.toContain("개인 계약");
  });

  it("입금일만 적은(이은 거래 없는) 계약은 '입금 완료 · 날짜'", () => {
    const done = contract({ receivedWithoutRecord: true, receivedOnInput: "2026-11-30", toReceive: 0, receiptPeriodId: "2026-2h", receiptSource: "override" });
    expect(receiptState(done, "2026-2h")).toBe("done");
    const html = render({ key: "c1", name: "트이다", quarter: "26-3Q", contract: done, open: () => undefined });
    expect(html).toContain("입금 완료 · 11.30");
  });

  it("입금 칸에서 고르는 값: 입금 완료 또는 분기(2년치, 다음 해까지)", () => {
    const quarters = ["2026-3q", "2026-4q", "2027-1q", "2027-2q", "2027-3q", "2027-4q", "2028-1q", "2028-2q"];
    expect(receiptChoices(contract({}), "2026-2h")).toEqual(["done", ...quarters]);
    // 일부를 거래로 받은 계약은 남은 돈의 분기만 고른다.
    expect(receiptChoices(contract({ received: 1_000_000, toReceive: 4_500_000 }), "2026-2h")).toEqual(quarters);
    expect(quarterOptions("2027-1h", "2026-4q").slice(0, 2)).toEqual(["2026-4q", "2027-1q"]);
    expect(currentChoice(contract({}), "2026-2h")).toBeUndefined();
    expect(currentChoice(contract({ receiptQuarter: "2027-3q", receiptPeriodId: "2027-2h" }), "2026-2h")).toBe("2027-3q");
    expect(currentChoice(contract({ received: 5_500_000, toReceive: 0 }), "2026-2h")).toBe("done");
    const period = { start: "2026-07-01", end: "2026-12-31" };
    expect(receiptRequest("2027-3q", "2026-2h", period)).toEqual({ target: "2027-2h", quarter: "2027-3q", receivedOn: null });
    expect(receiptRequest("done", "2026-2h", period, "2026-11-30")).toEqual({ target: "2026-2h", quarter: null, receivedOn: "2026-11-30" });
    // 날짜를 안 주면 오늘(반기 밖이면 반기 끝 날).
    expect(receiptRequest("done", "2020-2h", { start: "2020-07-01", end: "2020-12-31" }).receivedOn).toBe("2020-12-31");
  });

  it("대금과 다른 분기에 나가는 부가세·인건비를 줄에 보여준다", () => {
    const split = contract({
      type: "side", payout: 4_875_000, receiptPeriodId: "2027-2h", receiptQuarter: "2027-3q",
      vatTiming: { periodId: "2027-2h", quarter: "2027-3q", source: "receipt" },
      payrollTiming: { periodId: "2026-2h", quarter: "2026-4q", source: "paid" },
    });
    expect(apartParts(split)).toEqual(["인건비 26-4Q"]);
    const html = render({ key: "c1", name: "인포시즈", quarter: "26-4Q", contract: split, open: () => undefined });
    expect(html).toContain("입금 예정 · 27-3Q");
    expect(html).toContain("인건비 26-4Q");
    // 대금도 같은 때면 따로 적지 않는다.
    expect(apartParts({ ...split, receiptPeriodId: "2026-2h", receiptQuarter: undefined })).toEqual([]);
  });

  it("입금 칸은 누르면 메뉴가 뜨는 칸(회원 관리 상태 칸과 같은 InlineCell), 이은 거래가 있으면 자물쇠", () => {
    const wrap = (node: React.ReactNode) =>
      renderToStaticMarkup(
        <NutContext.Provider value={{ data: { viewer: { canEdit: true }, period: { id: "2026-2h" } } as unknown as FinanceOverview, isPastPeriod: false, run: async () => null }}>
          {node}
        </NutContext.Provider>,
      );
    const editable = wrap(<ReceiptControl contract={contract({})} periodId="2026-2h" onPick={() => undefined} />);
    expect(editable).toContain('class="inline-edit-cell"');
    expect(editable).toContain('aria-label="볼라 (26.4Q) 입금 상태 바꾸기"');
    expect(editable).toContain("다음 반기 · 2027-1");
    const locked = wrap(<ReceiptControl contract={contract({ receiptSource: "received", received: 5_500_000, toReceive: 0, receiptPeriodId: "2026-2h" })} periodId="2026-2h" onPick={() => undefined} />);
    expect(locked).not.toContain("inline-edit-cell");
    expect(locked).toContain("입금 완료");
    expect(locked).toContain('aria-label="잠김"');
  });

  it("분기 칩: 원천세는 인건비와 따로 고르고, 다 낸 인건비는 잠근다. 권한이 없으면 칩만", () => {
    const paid = contract({
      payout: 4_875_000, withholding: 160_870, vatTiming: { periodId: "2027-1h", source: "receipt" },
      payrollTiming: { periodId: "2026-2h", quarter: "2026-4q", source: "paid", paidQuarter: "2026-4q", settled: true },
      withholdingTiming: { periodId: "2026-2h", quarter: "2026-4q", source: "payroll" },
    });
    const show = (node: React.ReactNode, canEdit = true) =>
      renderToStaticMarkup(
        <NutContext.Provider value={{ data: { viewer: { canEdit }, period: { id: "2026-2h" } } as unknown as FinanceOverview, isPastPeriod: false, run: async () => null }}>
          {node}
        </NutContext.Provider>,
      );
    expect(show(<TimingControl contract={paid} part="payroll" />)).toContain("지급함 · 26-4Q");
    expect(show(<TimingControl contract={paid} part="payroll" />)).toContain('aria-label="잠김"');
    expect(show(<TimingControl contract={paid} part="payroll" />)).not.toContain("inline-edit-cell");
    const tax = show(<TimingControl contract={paid} part="withholding" />);
    expect(tax).toContain("인건비와 같이");
    expect(tax).toContain("inline-edit-cell");
    expect(show(<TimingControl contract={paid} part="vat" />)).toContain("대금과 같이");
    expect(show(<TimingControl contract={paid} part="withholding" />, false)).not.toContain("inline-edit-cell");
    expect(show(<ReceiptControl contract={contract({})} periodId="2026-2h" onPick={() => undefined} />, false)).not.toContain("inline-edit-cell");
  });

  it("예산의 프로젝트 이름 옆에 분기를 붙여 같은 기업의 프로젝트를 가른다", () => {
    const now = renderToStaticMarkup(<ProjectName name="인포시즈" contract={contract({ type: "side" })} />);
    const next = renderToStaticMarkup(<ProjectName name="인포시즈" contract={contract({ type: "vacation", quarter: { year: 2027, quarter: 1 } })} />);
    expect(now).toContain("26-4Q 사이드");
    expect(next).toContain("27-1Q");
  });

  it("분기 메뉴에 같은 분기가 두 번 나오지 않는다", () => {
    const paid = timingChoices({ periodId: "2026-2h", quarter: "2026-4q", source: "paid", paidQuarter: "2026-4q" }, "2026-2h");
    expect(paid.values.filter((value) => value === "2026-4q")).toHaveLength(1);
    expect(paid).toMatchObject({ current: "2026-4q", auto: "2026-4q" });
    expect(paid.values).not.toContain("auto");
    // 지급한 뒤 다른 분기로 정했으면, 지급한 분기를 고르는 것이 자동으로 되돌리기다.
    expect(timingChoices({ periodId: "2027-1h", quarter: "2027-1q", source: "set", paidQuarter: "2026-4q" }, "2026-2h")).toMatchObject({ current: "2027-1q", auto: "2026-4q" });
    const follow = timingChoices({ periodId: "2027-1h", source: "receipt" }, "2026-2h");
    expect(follow).toMatchObject({ current: "auto", auto: "auto" });
    expect(new Set(follow.values).size).toBe(follow.values.length);
  });

  it("입금 상태 바꾸기: 이 반기·넘어온 계약만, 이은 입금 거래가 있으면 잠근다", () => {
    expect(movable(contract({}), "2026-2h")).toBe("yes");
    expect(movable(contract({ receiptSource: "received", received: 5_500_000, toReceive: 0 }), "2026-2h")).toBe("locked");
    // 일부만 받았으면 남은 돈을 옮길 수 있다.
    expect(movable(contract({ receiptSource: "received", received: 1_000_000, toReceive: 4_500_000 }), "2026-2h")).toBe("yes");
    // 앞 반기에서 넘어온 계약은 몇 반기 전 것이든 바꿀 수 있고, 뒤 반기 계약은 못 바꾼다.
    expect(movable(contract({ periodId: "2026-1h" }), "2026-2h")).toBe("yes");
    expect(movable(contract({ periodId: "2025-2h" }), "2026-2h")).toBe("yes");
    expect(movable(contract({ periodId: "2027-1h" }), "2026-2h")).toBe("no");
    expect(movable(contract({ receivedWithoutRecord: true, receivedOnInput: "2026-11-30", toReceive: 0 }), "2026-2h")).toBe("yes");
    expect(movable(contract({ internal: true }), "2026-2h")).toBe("no");
    expect(movable(contract({ status: "cancelled" }), "2026-2h")).toBe("no");
    expect(movable(contract({ supply: 0 }), "2026-2h")).toBe("no");
    expect(movable(undefined, "2026-2h")).toBe("no");
    expect(objectParticle("PWC")).toBe("를");
    expect(objectParticle("인포시즈")).toBe("를");
    expect(objectParticle("사운독")).toBe("을");
    expect(objectParticle("NNT")).toBe("를");
  });

  it("입금 반기 규칙: 방학은 같은 반기, 정규·사이드는 다음 반기", () => {
    expect(rulePeriod("vacation", "2026-2h")).toBe("2026-2h");
    expect(rulePeriod("regular", "2026-2h")).toBe("2027-1h");
    expect(rulePeriod("side", "2027-1h")).toBe("2027-2h");
  });
});

describe("금액 저장 값", () => {
  const base: ContractInput = {
    name: " 리텐션 ", type: "vacation", status: "active", supplyAmount: 0, personal: true,
    contractDate: null, schedule: [{ date: "2026-08-01", supply: 1 }], payoutMonth: "2026-08",
    memberCount: 5, note: null, pastProjectId: "p1", ledgerIds: [],
  };

  it("개인 계약은 인당 금액 × 인원이고 청구 일정·지급 달을 비운다. 새 행은 id 없이 프로젝트에 붙인다", () => {
    expect(financeSave(base, 800_000)).toMatchObject({
      name: "리텐션", supplyAmount: 4_000_000, schedule: [], payoutMonth: null, pastProjectId: "p1",
    });
    expect(financeSave(base, 800_000).id).toBeUndefined();
    expect(personalClubShare(4_000_000)).toBe(1_934_000);
  });

  it("내부 프로젝트는 금액·청구·입금 반기를 비운다", () => {
    expect(financeSave({ ...base, internal: true, receiptPeriodId: "2026-2h", receivedOn: "2026-11-01" }, 800_000)).toMatchObject({
      internal: true, personal: false, supplyAmount: 0, schedule: [], payoutMonth: null, receiptPeriodId: null, receivedOn: null,
    });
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
          data: { viewer: { canEdit: true }, ledger: [], claims: [], accountingSummaries: [], period: { id: "x" } } as unknown as FinanceOverview,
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

  it("팀별 사용 내역은 거래 내역과 같은 줄(LedgerRow)이다 — 청구인 썸네일·항목·금액·잔액", () => {
    const entry = {
      id: "l1", date: "2026-11-02", month: 11, type: "expense", bucket: "26-2 정규 프로젝트 팀 지원비", detail: "회의 간식",
      income: 0, expense: 23_000, amount: 23_000, balance: 1_000_000, teamId: "t2", claimant: "홍길동", source: "manual", taxClass: "tax_deductible_expense",
    };
    const team = { ...legacy, id: "t2", name: "볼라", pastProjectId: "p1", entryCount: 1 };
    const data = { viewer: { canEdit: true }, ledger: [entry], claims: [], accountingSummaries: [team], period: { id: "x" } } as unknown as FinanceOverview;
    const wrap = (node: React.ReactNode) =>
      renderToStaticMarkup(<NutContext.Provider value={{ data, isPastPeriod: false, run: async () => null }}>{node}</NutContext.Provider>);
    const fromTeam = wrap(<LedgerDays entries={[entry as never]} empty="" />);
    const fromLedger = wrap(<ul><LedgerRow entry={entry as never} canEdit onEdit={() => undefined} /></ul>);
    expect(fromTeam).toContain(fromLedger.replace(/^<ul>|<\/ul>$/g, ""));
    expect(fromLedger).toContain("person-avatar");
    expect(fromLedger).toContain("26-2 정규 프로젝트 팀 지원비 · 볼라 · 홍길동");
    expect(fromLedger).toContain("−23,000원");
  });
});
