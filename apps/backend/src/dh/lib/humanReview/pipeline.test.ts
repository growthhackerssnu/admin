import { describe, expect, it } from "vitest";
import type { OutcomeStatus } from "@/generated/prisma";
import { contactedThisQuarter, derivePipelineStage, isRecontactCandidate, pipelineStage, type PipelineInput } from "./pipeline";

const input = (patch: Partial<PipelineInput> = {}): PipelineInput => ({
  lastSend: null, projects: [], lastActivityAt: null, override: null, ...patch,
});
const sent = (at: string, outcome: OutcomeStatus | null = null) => ({ at: new Date(at), outcome });

describe("derivePipelineStage", () => {
  it("maps the latest send outcome when there is no project", () => {
    expect(derivePipelineStage(input())).toBe("candidate");
    expect(derivePipelineStage(input({ lastSend: sent("2026-10-01T00:00:00Z") }))).toBe("contacted");
    expect(derivePipelineStage(input({ lastSend: sent("2026-10-01T00:00:00Z", "pending") }))).toBe("contacted");
    expect(derivePipelineStage(input({ lastSend: sent("2026-10-01T00:00:00Z", "in_discussion") }))).toBe("discussing");
    expect(derivePipelineStage(input({ lastSend: sent("2026-10-01T00:00:00Z", "won") }))).toBe("won");
    expect(derivePipelineStage(input({ lastSend: sent("2026-10-01T00:00:00Z", "rejected") }))).toBe("closed");
    expect(derivePipelineStage(input({ lastSend: sent("2026-10-01T00:00:00Z", "unresolved") }))).toBe("closed");
  });

  it("an active project wins over everything", () => {
    expect(derivePipelineStage(input({
      lastSend: sent("2027-05-01T00:00:00Z", "rejected"),
      projects: [{ status: "in_progress", year: 2027, quarter: 1 }],
    }))).toBe("won");
  });

  it("a finished project is completed until a send after its quarter ends (recontact)", () => {
    const projects = [{ status: "completed" as const, year: 2027, quarter: 1 }];
    // 수주로 이어진 발송은 프로젝트 분기보다 앞선다.
    expect(derivePipelineStage(input({ lastSend: sent("2026-11-01T00:00:00Z", "won"), projects }))).toBe("completed");
    // 분기 마지막 날 KST 23시는 아직 그 분기다.
    expect(derivePipelineStage(input({ lastSend: sent("2027-03-31T14:00:00Z"), projects }))).toBe("completed");
    expect(derivePipelineStage(input({ lastSend: sent("2027-04-02T00:00:00Z"), projects }))).toBe("contacted");
    expect(derivePipelineStage(input({ lastSend: sent("2027-04-02T00:00:00Z", "in_discussion"), projects }))).toBe("discussing");
  });

  it("legacy undated projects count as past collaboration", () => {
    const projects = [{ status: null, year: null, quarter: null }];
    expect(derivePipelineStage(input({ projects }))).toBe("completed");
    expect(derivePipelineStage(input({ lastSend: sent("2026-10-01T00:00:00Z", "won"), projects }))).toBe("completed");
    expect(derivePipelineStage(input({ lastSend: sent("2026-10-01T00:00:00Z", "pending"), projects }))).toBe("contacted");
  });
});

describe("pipelineStage override", () => {
  const setAt = new Date("2026-10-10T00:00:00Z");
  it("uses the manual stage until a newer human record arrives", () => {
    const base = { lastSend: sent("2026-10-01T00:00:00Z", "pending"), override: { stage: "discussing" as const, setAt } };
    expect(pipelineStage(input({ ...base, lastActivityAt: new Date("2026-10-01T00:00:00Z") })))
      .toEqual({ stage: "discussing", auto: "contacted", overridden: true });
    expect(pipelineStage(input({ ...base, lastActivityAt: new Date("2026-10-11T00:00:00Z") })))
      .toEqual({ stage: "contacted", auto: "contacted", overridden: false });
  });

  it("puts an inbound engagement on the board and lets the newer of board move / engagement stage win", () => {
    const engagement = { stage: "discussing" as const, setAt: new Date("2026-11-02T00:00:00Z") };
    expect(pipelineStage(input({ engagement })).stage).toBe("discussing");
    expect(pipelineStage(input({ engagement, override: { stage: "closed", setAt: new Date("2026-11-01T00:00:00Z") } })).stage).toBe("discussing");
    expect(pipelineStage(input({ engagement, override: { stage: "closed", setAt: new Date("2026-11-03T00:00:00Z") } })).stage).toBe("closed");
    // 그 뒤 새 발송이 생기면 기록 기준으로 돌아간다.
    expect(pipelineStage(input({ engagement, lastSend: sent("2026-11-05T00:00:00Z"), lastActivityAt: new Date("2026-11-05T00:00:00Z") })).stage).toBe("contacted");
  });

  it("lets a never-contacted company be put on the board", () => {
    expect(pipelineStage(input({ override: { stage: "candidate", setAt } })).overridden).toBe(true);
  });
});

describe("recontact candidates", () => {
  const now = new Date("2027-10-15T00:00:00Z"); // 2027-Q4
  const done = (year: number, quarter: number) => [{ status: "completed" as const, year, quarter }];
  it("is a project that ended 2–4 quarters ago without contact this quarter", () => {
    expect(isRecontactCandidate(input({ projects: done(2027, 3) }), now)).toBe(false);
    expect(isRecontactCandidate(input({ projects: done(2027, 2) }), now)).toBe(true);
    expect(isRecontactCandidate(input({ projects: done(2026, 4) }), now)).toBe(true);
    expect(isRecontactCandidate(input({ projects: done(2026, 3) }), now)).toBe(false);
    expect(isRecontactCandidate(input({ projects: done(2027, 2), lastSend: sent("2027-10-02T00:00:00Z") }), now)).toBe(false);
    expect(isRecontactCandidate(input({ projects: [...done(2027, 1), { status: "in_progress", year: 2027, quarter: 4 }] }), now)).toBe(false);
  });

  it("counts contact in the current KST quarter", () => {
    expect(contactedThisQuarter(input({ lastSend: sent("2027-09-30T16:00:00Z") }), now)).toBe(true);
    expect(contactedThisQuarter(input({ lastSend: sent("2027-09-30T14:00:00Z") }), now)).toBe(false);
  });
});
