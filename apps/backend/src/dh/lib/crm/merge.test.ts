import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma";
import { companyRelations, mergeCompanies, mergedAliases, previewCompanyMerge } from "./merge";

// 아무 delegate·메서드나 vi.fn으로 만들어 주는 가짜 트랜잭션. 읽기 결과만 따로 정한다.
function fakeTx(reads: Record<string, (args: never) => unknown>) {
  const fns = new Map<string, ReturnType<typeof vi.fn>>();
  const tx = new Proxy({}, {
    get: (_t, model: string) =>
      new Proxy({}, {
        get: (_m, method: string) => {
          const key = `${model}.${method}`;
          if (!fns.has(key)) fns.set(key, vi.fn(async (args: never) => reads[key]?.(args) ?? (method === "count" ? 2 : { count: 0 })));
          return fns.get(key);
        },
      }),
  });
  return { tx: tx as Prisma.TransactionClient, fn: (key: string) => fns.get(key) };
}

const company = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, aliases: [], legalName: null, websiteUrl: null, canonicalDomain: null, product: null, domain: null, emailDomains: [],
  industryCodes: [], pipelineStage: null, pipelineStageSetAt: null, pipelineStageSetById: null, ...extra,
});
const models = Prisma.dmmf.datamodel.models;
const lowerFirst = (s: string) => s[0]!.toLowerCase() + s.slice(1);
// Company를 가리키는 모든 관계(스키마 기준). 새 관계가 생기면 이 목록이 늘어 테스트가 빠진 것을 잡는다.
const companyRefs = models.find((m) => m.name === "Company")!.fields.filter((f) => f.kind === "object" && f.isList);
const endpointRefs = models.find((m) => m.name === "ContactEndpoint")!.fields.filter((f) => f.kind === "object" && f.isList);

function setup(extra: Record<string, (args: never) => unknown> = {}) {
  return fakeTx({
    "company.findUnique": ({ where }: { where: { id: string } }) =>
      where.id === "A"
        ? company("A", { name: "S-OIL", aliases: ["에쓰오일"], industryCodes: ["i1"], canonicalDomain: "s-oil.com" })
        : company("B", { name: "S-OIL (WIP)", aliases: ["S-OIL"], product: "정유", canonicalDomain: "s-oil.co.kr", emailDomains: ["S-OIL.com", "soil.kr"], industryCodes: ["i1", "i2"], pipelineStage: "won", pipelineStageSetAt: new Date(0) }),
    "candidate.findMany": () => [{ companyId: "B" }],
    "outreach.findMany": () => [{ companyId: "A", acquisitionRoundId: "r1" }, { companyId: "B", acquisitionRoundId: "r2" }],
    "contactEndpoint.findMany": ({ where }: { where: { companyId: string } }) =>
      where.companyId === "A"
        ? [{ id: "eA", channel: "email", address: "x@s-oil.com" }]
        : [{ id: "eB", channel: "email", address: "x@s-oil.com" }, { id: "eB2", channel: "email", address: "y@s-oil.com" }],
    ...extra,
  });
}

describe("mergeCompanies", () => {
  it("covers every relation that points at a company", () => {
    expect(new Set(companyRelations)).toEqual(new Set(companyRefs.map((f) => f.name)));
  });

  it("moves every related row to the target, keeps the source name as alias and deletes the source", async () => {
    const { tx, fn } = setup();
    const result = await mergeCompanies(tx, "A", "B");

    for (const field of companyRefs)
      expect(fn(`${lowerFirst(field.type)}.updateMany`), field.name).toHaveBeenCalledWith({
        where: { companyId: "B" },
        data: { companyId: "A" },
      });
    // 같은 주소의 연락 수단은 A 쪽으로 합치고, 그 수단을 가리키던 모든 기록을 A 쪽으로 돌린다.
    for (const field of endpointRefs) {
      const calls = fn(`${lowerFirst(field.type)}.updateMany`)?.mock.calls.map((c) => c[0] as { where: object; data: object }) ?? [];
      expect(calls.some((c) => Object.values(c.where).includes("eB") && Object.values(c.data).includes("eA")), field.name).toBe(true);
    }
    expect(fn("contactEndpoint.delete")).toHaveBeenCalledWith({ where: { id: "eB" } });
    expect(fn("contactEndpoint.delete")).toHaveBeenCalledTimes(1);

    expect(fn("company.update")).toHaveBeenCalledWith({
      where: { id: "A" },
      data: expect.objectContaining({
        aliases: ["에쓰오일", "S-OIL (WIP)"],
        product: "정유",
        industryCodes: ["i1", "i2"],
        // 없어지는 기업의 도메인은 메일 도메인으로 남기고, 남는 기업의 대표 도메인과 같은 것은 뺀다.
        emailDomains: ["s-oil.co.kr", "soil.kr"],
        pipelineStage: "won",
        version: { increment: 1 },
      }),
    });
    expect(fn("company.delete")).toHaveBeenCalledWith({ where: { id: "B" } });
    expect(result.counts).toMatchObject({ pastProjects: 2, contactEndpoints: 1, duplicateEndpoints: 1 });
  });

  it("refuses when both companies hold a one-per-company row, before writing anything", async () => {
    const { tx, fn } = setup({ "candidate.findMany": () => [{ companyId: "A" }, { companyId: "B" }] });
    await expect(mergeCompanies(tx, "A", "B")).rejects.toMatchObject({ code: "STATE_CONFLICT" });
    expect(fn("company.delete")).toBeUndefined();
    expect(fn("pastProject.updateMany")).toBeUndefined();

    const sameRound = setup({ "outreach.findMany": () => [{ companyId: "A", acquisitionRoundId: "r1" }, { companyId: "B", acquisitionRoundId: "r1" }] });
    expect((await previewCompanyMerge(sameRound.tx, "A", "B")).blockers).toHaveLength(1);
    await expect(mergeCompanies(setup().tx, "A", "A")).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("previews without writing", async () => {
    const { tx, fn } = setup();
    const preview = await previewCompanyMerge(tx, "A", "B");
    expect(preview).toMatchObject({ aliases: ["에쓰오일", "S-OIL (WIP)"], blockers: [], counts: { engagements: 2, activities: 2 } });
    expect(fn("company.update")).toBeUndefined();
  });
});

describe("mergedAliases", () => {
  it("drops names equal to the target or each other, ignoring spaces and case", () => {
    expect(mergedAliases({ name: "마켓 탭", aliases: ["Markettab"] }, { name: "마켓탭", aliases: ["markettab", "MT"] })).toEqual(["Markettab", "MT"]);
  });
});
