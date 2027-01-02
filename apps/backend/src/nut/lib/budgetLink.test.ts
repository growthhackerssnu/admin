import { beforeEach, describe, expect, it, vi } from "vitest";

// 거래·청구서 ↔ 예산 항목 id 연결. 저장 경로는 메모리 가짜 DB로 돌린다(같음·in 조건만 지원).
type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
const matches = (row: Row, where: Row = {}) =>
  Object.entries(where).every(([key, cond]) =>
    cond && typeof cond === "object" && "in" in cond ? (cond.in as unknown[]).includes(row[key]) : row[key] === cond,
  );
const table = (name: string) => ({
  findMany: async ({ where }: { where?: Row } = {}) => tables[name]!.filter((row) => matches(row, where)),
  findFirst: async ({ where }: { where?: Row } = {}) => tables[name]!.find((row) => matches(row, where)) ?? null,
  findUnique: async ({ where }: { where: Row }) => tables[name]!.find((row) => matches(row, where)) ?? null,
  findUniqueOrThrow: async ({ where }: { where: Row }) => {
    const row = tables[name]!.find((item) => matches(item, where));
    if (!row) throw new Error(`${name} not found`);
    return row;
  },
  count: async ({ where }: { where?: Row } = {}) => tables[name]!.filter((row) => matches(row, where)).length,
  create: async ({ data }: { data: Row }) => (tables[name]!.push({ ...data }), data),
  upsert: async ({ where, create }: { where: Row; create: Row }) =>
    tables[name]!.find((row) => matches(row, where)) ?? (tables[name]!.push({ ...create }), create),
  update: async ({ where, data }: { where: Row; data: Row }) => {
    const row = tables[name]!.find((item) => matches(item, where));
    if (!row) throw new Error(`${name} not found`);
    return Object.assign(row, data);
  },
  updateMany: async ({ where, data }: { where: Row; data: Row }) => {
    const rows = tables[name]!.filter((row) => matches(row, where));
    rows.forEach((row) => Object.assign(row, data));
    return { count: rows.length };
  },
});
const db = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock("@/lib/prisma", () => ({ prisma: db }));

const {
  createLedgerEntry,
  updateLedgerEntry,
  updateBudgetNode,
  createClaim,
  actOnClaim,
  matchBudgetNode,
  spendingByNode,
} = await import("./financeRepository");

const node = (id: string, periodId: string, name: string) => ({
  id, periodId, name, parentId: null, level: "minor", kind: "expense", taxClass: "tax_deductible_expense",
  budget: 100000n, spent: 0n, sortOrder: 1, formula: null, formulaKey: null, formulaExpression: null,
  note: null, active: true, billing: "every", closed: false, recurringAmount: null, recurringCount: null,
});
const expense = { date: "2026-10-01", type: "expense" as const, detail: "구독", amount: 5000, taxClass: "tax_deductible_expense" as const };
const spentOf = (periodId: string) => {
  const nodes = tables.nutBudgetNode!.filter((row) => row.periodId === periodId && row.active) as Array<{ id: string; name: string }>;
  const ledger = tables.nutLedgerEntry!.filter((row) => row.periodId === periodId) as Parameters<typeof spendingByNode>[1];
  return spendingByNode(nodes, ledger);
};

beforeEach(() => {
  tables.nutBudgetNode = [node("slack", "p1", "Slack"), node("etc-a", "p1", "기타"), node("etc-b", "p1", "기타"), node("slack-next", "p2", "Slack")];
  tables.nutLedgerEntry = [];
  tables.nutClaim = [];
  tables.nutBudgetParameter = [];
  tables.nutAccountingSummary = [];
  tables.nutIncomeLine = [{ id: "carry", periodId: "p2", name: "26-2 잔금", carryAuto: true }];
  tables.nutFinancePeriod = [
    { id: "p1", periodStart: new Date("2026-07-01T00:00:00Z") },
    { id: "p2", periodStart: new Date("2027-01-01T00:00:00Z") },
  ];
  Object.assign(db, {
    nutBudgetNode: table("nutBudgetNode"),
    nutLedgerEntry: table("nutLedgerEntry"),
    nutClaim: table("nutClaim"),
    nutBudgetParameter: table("nutBudgetParameter"),
    nutAccountingSummary: table("nutAccountingSummary"),
    nutFinancePeriod: table("nutFinancePeriod"),
    nutIncomeLine: table("nutIncomeLine"),
    $transaction: (fn: (tx: unknown) => unknown) => fn(db),
  });
});

describe("예산 항목 연결", () => {
  it("이름으로 찾을 때 정확히 같은 이름 → 공백·대소문자 무시, 하나뿐일 때만", () => {
    const nodes = [{ id: "a", name: "Slack" }, { id: "b", name: "HR팀 지원비" }, { id: "c", name: "기타" }, { id: "d", name: "기타" }];
    expect(matchBudgetNode(nodes, "Slack")?.id).toBe("a");
    expect(matchBudgetNode(nodes, " hr팀  지원비 ")?.id).toBe("b");
    expect(matchBudgetNode(nodes, "기타")).toBeUndefined();
    expect(matchBudgetNode(nodes, "미분류")).toBeUndefined();
  });

  it("id로 이은 행은 그 항목에만, id 없는 행은 같은 이름에 센다", () => {
    const spent = spendingByNode(
      [{ id: "a", name: "기타" }, { id: "b", name: "기타" }],
      [
        { budgetNodeId: "a", bucket: "기타", expense: 1000n },
        { budgetNodeId: null, bucket: "기타", expense: 10n },
      ],
    );
    expect(spent.get("a")).toEqual({ spent: 1010, paidCount: 2 });
    expect(spent.get("b")).toEqual({ spent: 10, paidCount: 1 });
  });

  it("항목 이름을 바꿔도 실제 지출 합계가 그대로다", async () => {
    await createLedgerEntry("p1", { ...expense, bucket: "Slack", budgetNodeId: "slack" });
    await createLedgerEntry("p1", { ...expense, bucket: "Slack", amount: 7000 }); // 이름만 → 이름으로 찾아 잇는다
    expect(tables.nutLedgerEntry!.map((row) => row.budgetNodeId)).toEqual(["slack", "slack"]);
    const before = spentOf("p1").get("slack");

    await updateBudgetNode("slack", { name: "Slack 구독" });

    expect(spentOf("p1").get("slack")).toEqual(before);
    expect(before).toEqual({ spent: 12000, paidCount: 2 });
    // 거래에는 기록 당시 이름이 남는다(화면은 지금 이름 + 툴팁).
    expect(tables.nutLedgerEntry!.map((row) => row.bucket)).toEqual(["Slack", "Slack"]);
  });

  it("이름을 바꾸기 전에 예전 이름으로만 이어지던 행도 id로 잇는다", async () => {
    tables.nutLedgerEntry!.push({ id: "old", periodId: "p1", type: "expense", bucket: "Slack", budgetNodeId: null, expense: 3000n });
    await updateBudgetNode("slack", { name: "Slack 구독" });
    expect(spentOf("p1").get("slack")?.spent).toBe(3000);
  });

  it("거래 수정에서 같은 항목 그대로면 기록 당시 이름을 남기고, 다른 항목을 고르면 그 이름으로 바꾼다", async () => {
    await createLedgerEntry("p1", { ...expense, bucket: "Slack", budgetNodeId: "slack" });
    const id = tables.nutLedgerEntry![0]!.id as string;
    await updateBudgetNode("slack", { name: "Slack 구독" });
    await updateLedgerEntry(id, { bucket: "Slack 구독", budgetNodeId: "slack", amount: 6000 });
    expect(tables.nutLedgerEntry![0]).toMatchObject({ bucket: "Slack", budgetNodeId: "slack", expense: 6000n });
    await updateLedgerEntry(id, { bucket: "기타", budgetNodeId: "etc-b" });
    expect(tables.nutLedgerEntry![0]).toMatchObject({ bucket: "기타", budgetNodeId: "etc-b" });
  });

  it("같은 이름이 여럿이면 이름만으로는 잇지 않는다(이름 집계 유지)", async () => {
    await createLedgerEntry("p1", { ...expense, bucket: "기타" });
    expect(tables.nutLedgerEntry![0]!.budgetNodeId).toBeNull();
  });

  it("다른 반기의 항목은 고를 수 없다", async () => {
    await expect(createLedgerEntry("p1", { ...expense, bucket: "Slack", budgetNodeId: "slack-next" })).rejects.toThrow(/같은 반기/);
  });

  it("수입 거래는 예산 항목에 잇지 않는다", async () => {
    await createLedgerEntry("p1", { ...expense, type: "income", bucket: "Slack", budgetNodeId: "slack", taxClass: "taxable_gain" });
    expect(tables.nutLedgerEntry![0]).toMatchObject({ bucket: "Slack", budgetNodeId: null });
  });

  it("거래·청구서가 연결된 항목은 지울 수 없다", async () => {
    await createLedgerEntry("p1", { ...expense, bucket: "Slack", budgetNodeId: "slack" });
    await expect(updateBudgetNode("slack", { active: false })).rejects.toThrow(/'Slack' 항목에 연결된 거래 1건이 있어 지울 수 없습니다/);
    expect(tables.nutBudgetNode!.find((row) => row.id === "slack")!.active).toBe(true);
    await expect(updateBudgetNode("etc-a", { active: false })).resolves.toBe("p1");
  });

  it("청구서 지급: 고른 항목 id가 청구서와 회계 행에 같이 남는다", async () => {
    const id = await createClaim("p1", {
      memberId: null, claimantId: null, claimantName: "홍길동", date: "2026-10-01", detail: "다과", amount: 9000, bucket: "미분류", payMethod: "biz_card", source: "Slack",
    });
    expect(tables.nutClaim![0]!.budgetNodeId).toBeNull();
    await expect(actOnClaim(id, { type: "pay", date: "2026-10-02" }, "rev")).rejects.toThrow(/예산 항목/);
    await actOnClaim(id, { type: "pay", date: "2026-10-02", budgetNodeId: "etc-a" }, "rev");
    expect(tables.nutClaim![0]).toMatchObject({ status: "paid", bucket: "기타", budgetNodeId: "etc-a" });
    expect(tables.nutLedgerEntry![0]).toMatchObject({ bucket: "기타", budgetNodeId: "etc-a", expense: 9000n });
    expect(spentOf("p1").get("etc-a")?.spent).toBe(9000);
    expect(spentOf("p1").get("etc-b")?.spent).toBe(0);
  });
});

describe("겹치는 반기 예산", () => {
  const claim = { memberId: null, claimantId: null, claimantName: "홍길동", date: "2027-01-05", detail: "신년회", amount: 5000, bucket: "Slack", payMethod: "biz_card" as const, source: "Slack" as const };

  it("반기가 끝난 뒤 날짜의 거래도 고른 예산에 남는다", async () => {
    await createLedgerEntry("p1", { ...expense, date: "2027-01-20", bucket: "Slack", budgetNodeId: "slack" });
    expect(spentOf("p1").get("slack")!.spent).toBe(5000);
    expect(spentOf("p2").get("slack-next")!.spent).toBe(0);
  });

  it("청구서를 지난 반기 예산으로 바꾸면 그 반기 항목으로 지급된다", async () => {
    const id = await createClaim("p2", claim);
    await actOnClaim(id, { type: "period", periodId: "p1" }, "reviewer");
    expect(tables.nutClaim![0]).toMatchObject({ periodId: "p1", bucket: "Slack", budgetNodeId: "slack" });
    await actOnClaim(id, { type: "pay", date: "2027-01-06" }, "reviewer");
    expect(tables.nutLedgerEntry![0]).toMatchObject({ periodId: "p1", budgetNodeId: "slack", transactionDate: new Date("2027-01-06T00:00:00Z") });
    await expect(actOnClaim(id, { type: "period", periodId: "p2" }, "reviewer")).rejects.toThrow("거래 내역에서");
  });

  it("개인카드로 바꾸면 세금계산서 체크가 풀리고, 다른 수단으로 바꾸면 그대로다", async () => {
    const id = await createClaim("p2", { ...claim, payMethod: "biz_transfer" });
    await actOnClaim(id, { type: "taxInvoice", value: true }, "reviewer");
    await actOnClaim(id, { type: "card", payMethod: "biz_card" }, "reviewer");
    expect(tables.nutClaim![0]).toMatchObject({ payMethod: "biz_card", prepaid: false, taxInvoice: true });
    await actOnClaim(id, { type: "card", payMethod: "personal_card" }, "reviewer");
    expect(tables.nutClaim![0]).toMatchObject({ payMethod: "personal_card", prepaid: true, taxInvoice: false });
  });

  it("지급하면서 지난 반기를 고르면 청구서와 거래가 같이 그 예산으로 간다", async () => {
    const id = await createClaim("p2", claim);
    await expect(actOnClaim(id, { type: "pay", date: "2027-01-06", periodId: "p1", budgetNodeId: "slack-next" }, "reviewer")).rejects.toThrow(/같은 반기/);
    await actOnClaim(id, { type: "pay", date: "2027-01-06", periodId: "p1", budgetNodeId: "etc-a" }, "reviewer");
    expect(tables.nutClaim![0]).toMatchObject({ status: "paid", periodId: "p1", budgetNodeId: "etc-a" });
    expect(tables.nutLedgerEntry![0]).toMatchObject({ periodId: "p1", budgetNodeId: "etc-a", transactionDate: new Date("2027-01-06T00:00:00Z") });
  });

  it("지난 반기로 지급할 때 항목을 안 고르면 같은 이름의 그 반기 항목에 잇는다", async () => {
    const id = await createClaim("p2", claim);
    await actOnClaim(id, { type: "pay", date: "2027-01-06", periodId: "p1" }, "reviewer");
    expect(tables.nutLedgerEntry![0]).toMatchObject({ periodId: "p1", budgetNodeId: "slack" });
  });

  it("그 반기에 같은 항목이 없으면 항목을 비워 다시 고르게 한다", async () => {
    const id = await createClaim("p1", { ...claim, bucket: "Slack" });
    await updateBudgetNode("slack-next", { name: "슬랙 구독" });
    await actOnClaim(id, { type: "period", periodId: "p2" }, "reviewer");
    expect(tables.nutClaim![0]).toMatchObject({ periodId: "p2", bucket: "미분류", budgetNodeId: null });
  });

  it("기록한 거래를 옮기면 청구서도 같이 옮기고 날짜는 그대로다", async () => {
    const id = await createClaim("p2", claim);
    await actOnClaim(id, { type: "pay", date: "2027-01-06" }, "reviewer");
    const entry = tables.nutLedgerEntry![0]!;
    expect(await updateLedgerEntry(entry.id as string, { periodId: "p1", bucket: "Slack", budgetNodeId: "slack" })).toBe("p2");
    expect(entry).toMatchObject({ periodId: "p1", budgetNodeId: "slack", transactionDate: new Date("2027-01-06T00:00:00Z") });
    expect(tables.nutClaim![0]).toMatchObject({ periodId: "p1", budgetNodeId: "slack" });
  });

  it("자동으로 이어진 잔금은 수입으로 또 적지 못한다", async () => {
    await expect(createLedgerEntry("p2", { ...expense, type: "income", bucket: "26-2 잔금" })).rejects.toThrow("자동으로");
  });
});
