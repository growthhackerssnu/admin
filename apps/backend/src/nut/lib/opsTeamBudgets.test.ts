import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { opsTeamBudgets } from "./financeRepository";

const team = (name: string, scope = "team") => ({ name, scope, supportBudget: 510_000n, computedBudget: false });

describe("opsTeamBudgets", () => {
  it("운영팀 예산은 저장된 금액이 아니라 예산안의 그 팀 항목을 쓴다", () => {
    const lines = [{ name: "대외협력팀 지원비", budget: 450_000 }, { name: "운영팀 회의 지원비", budget: 240_000 }];
    const out = opsTeamBudgets([team("대외협력팀"), team("운영진"), team("에듀팀"), team("대외협력팀", "project")], lines);
    expect(out.map((t) => [Number(t.supportBudget), t.computedBudget])).toEqual([[450_000, true], [240_000, true], [510_000, false], [510_000, false]]);
  });
});
