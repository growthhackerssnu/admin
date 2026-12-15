import { describe, expect, it, vi } from "vitest";
import { LiveCrmApi, overdue, parseAliases, parseDomains } from "./crm";

describe("LiveCrmApi", () => {
  it("calls the engagement endpoints and sends a fresh idempotency key on every write", async () => {
    const request = vi.fn(async () => ({ data: { sameName: [] } }));
    const api = new LiveCrmApi({ request } as never);
    await api.loadCompany("c 1");
    await api.updateCompany("c1", { name: "S-OIL", aliases: ["S-OIL (WIP)"] });
    await api.previewMerge("c1", "c2");
    await api.merge("c1", "c2");
    await api.updateEngagement("e1", { stage: "won" });
    await api.deleteActivity("a1");
    await api.deleteActivity("a1");
    await api.retryNotionSync("e1");
    await api.notionStatus(true);
    await api.importFromNotion();
    const calls = request.mock.calls as unknown as [string, string?, unknown?, string?][];
    expect(calls.map(([path, method]) => `${method ?? "GET"} ${path}`)).toEqual([
      "GET /companies/c%201/engagements",
      "PATCH /companies/c1",
      "GET /companies/c1/merge?sourceCompanyId=c2",
      "POST /companies/c1/merge",
      "PATCH /engagements/e1",
      "DELETE /engagement-activities/a1",
      "DELETE /engagement-activities/a1",
      "POST /engagements/e1/notion-sync",
      "GET /notion-pipeline?fresh=1",
      "POST /notion-pipeline",
    ]);
    const keys = calls.filter(([, method]) => method).map(([, , , key]) => key);
    expect(keys.every(Boolean)).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
    expect(calls[3]![2]).toEqual({ sourceCompanyId: "c2" });
  });
});

describe("helpers", () => {
  it("treats today's due date as not yet overdue", () => {
    expect(overdue("2026-11-28", "2026-11-29")).toBe(true);
    expect(overdue("2026-11-29", "2026-11-29")).toBe(false);
    expect(overdue(null, "2026-11-29")).toBe(false);
  });
  it("splits aliases on commas and new lines and drops blanks and repeats", () => {
    expect(parseAliases(" 에쓰오일, S-Oil ,\nS-Oil,, ")).toEqual(["에쓰오일", "S-Oil"]);
  });
});

describe("parseDomains", () => {
  it("keeps only domains, from urls or addresses too", () => {
    expect(parseDomains("infocz.co.kr, https://www.infocz.ai/about seoyy@infocz.co.kr, 아무말")).toEqual(["infocz.co.kr", "infocz.ai"]);
  });
});
