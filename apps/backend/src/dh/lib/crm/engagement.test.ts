import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@/generated/prisma";
import {
  activityInput,
  assertCanEditActivity,
  assertExternalTeam,
  externalTeamWhere,
  changeEngagementStage,
  createEngagementInput,
  engagementStage,
  todayKst,
  updateEngagementInput,
} from "./engagement";

const at = (s: string) => new Date(s);

describe("engagementStage", () => {
  it("uses the saved stage for manual engagements", () => {
    expect(engagementStage({ stage: "discussing", stageSetAt: at("2026-11-01"), outreach: null })).toBe("discussing");
  });
  it("follows the bot outcome unless a person changed the stage after the last outcome", () => {
    const outreach = { outcomeStatus: "in_discussion" as const, lastOutcomeAt: at("2026-11-10") };
    expect(engagementStage({ stage: null, stageSetAt: null, outreach })).toBe("discussing");
    expect(engagementStage({ stage: "won", stageSetAt: at("2026-11-11"), outreach })).toBe("won");
    expect(engagementStage({ stage: "won", stageSetAt: at("2026-11-09"), outreach })).toBe("discussing");
    expect(engagementStage({ stage: null, stageSetAt: null, outreach: { outcomeStatus: "unresolved", lastOutcomeAt: null } })).toBe("closed");
  });
});

describe("validation", () => {
  const base = { company: { id: "c1" }, source: "inbound", ownerId: "m1", startedAt: "2026-11-29" };
  it("accepts an inbound engagement with a quick-added counterpart and defaults the stage", () => {
    const parsed = createEngagementInput.parse({ ...base, counterpart: { name: "김대표", email: "ceo@x.com" }, memo: "  " });
    expect(parsed).toMatchObject({ stage: "contacted", memo: null, counterpart: { name: "김대표", title: null, phone: null } });
  });
  it("rejects the bot source, bad dates, bad emails and the 발굴 stage", () => {
    expect(createEngagementInput.safeParse({ ...base, source: "outbound_bot" }).success).toBe(false);
    expect(createEngagementInput.safeParse({ ...base, startedAt: "11/29" }).success).toBe(false);
    expect(createEngagementInput.safeParse({ ...base, counterpart: { name: "a", email: "nope" } }).success).toBe(false);
    expect(createEngagementInput.safeParse({ ...base, stage: "candidate" }).success).toBe(false);
  });
  it("activities: notes need a body, only meetings take a location, stage changes are server-only", () => {
    const occurredAt = "2026-12-01T05:00:00.000Z";
    expect(activityInput.safeParse({ type: "note", occurredAt }).success).toBe(false);
    expect(activityInput.safeParse({ type: "meeting", occurredAt, location: "https://meet" }).success).toBe(true);
    expect(activityInput.safeParse({ type: "call", occurredAt, location: "강남" }).success).toBe(false);
    expect(activityInput.safeParse({ type: "stage_change", occurredAt, body: "x" }).success).toBe(false);
    expect(activityInput.safeParse({ type: "email", occurredAt: "어제" }).success).toBe(false);
  });
  it("PATCH leaves omitted fields alone and needs at least one field", () => {
    expect(updateEngagementInput.parse({ stage: "won" })).toEqual({ stage: "won" });
    expect(updateEngagementInput.safeParse({}).success).toBe(false);
  });
});

describe("changeEngagementStage", () => {
  const tx = () => ({ engagement: { update: vi.fn() }, engagementActivity: { create: vi.fn(async ({ data }) => data) } });
  it("saves the stage and auto-logs the change with from/to", async () => {
    const db = tx();
    const now = at("2026-11-29T00:00:00Z");
    const log = await changeEngagementStage(db as unknown as Prisma.TransactionClient,
      { id: "e1", stage: null, stageSetAt: null, outreach: { outcomeStatus: "pending", lastOutcomeAt: null } }, "won", "m1", now);
    expect(db.engagement.update).toHaveBeenCalledWith({ where: { id: "e1" }, data: { stage: "won", stageSetAt: now, stageSetById: "m1" } });
    expect(log).toEqual({ engagementId: "e1", type: "stage_change", fromStage: "contacted", toStage: "won", occurredAt: now, authorId: "m1" });
  });
  it("does nothing when the visible stage is already the target", async () => {
    const db = tx();
    expect(await changeEngagementStage(db as unknown as Prisma.TransactionClient, { id: "e1", stage: "won", stageSetAt: at("2026-11-01") }, "won", "m1")).toBeNull();
    expect(db.engagement.update).not.toHaveBeenCalled();
    expect(db.engagementActivity.create).not.toHaveBeenCalled();
  });
});

describe("assertCanEditActivity", () => {
  const member = (id: string, role = "acting", ops = "external_member") => ({ id, role, opsRoles: [{ opsRole: ops }] }) as never;
  it("lets the author, admins and the 대외협력 팀장 edit, but nobody edits stage-change logs", () => {
    const note = { authorId: "m1", type: "note" as const };
    expect(() => assertCanEditActivity(member("m1"), note)).not.toThrow();
    expect(() => assertCanEditActivity(member("m2"), note)).toThrow(expect.objectContaining({ code: "FORBIDDEN" }));
    expect(() => assertCanEditActivity(member("m3", "admin"), note)).not.toThrow();
    expect(() => assertCanEditActivity(member("m4", "acting", "external_lead"), note)).not.toThrow();
    expect(() => assertCanEditActivity(member("m1"), { authorId: "m1", type: "stage_change" })).toThrow(expect.objectContaining({ code: "STATE_CONFLICT" }));
  });
});

it("todayKst rolls over at midnight Korea time", () => {
  expect(todayKst(at("2026-11-29T14:59:00Z")).toISOString()).toBe("2026-11-29T00:00:00.000Z");
  expect(todayKst(at("2026-11-29T15:00:00Z")).toISOString()).toBe("2026-11-30T00:00:00.000Z");
});

describe("assertExternalTeam", () => {
  const db = (count: number) => ({ member: { count: vi.fn().mockResolvedValue(count) } }) as never;
  it("only counts active members holding the 대외협력 lead or member role", async () => {
    const fake = db(2);
    await assertExternalTeam(fake, ["m1", "m2", "m1"]);
    expect((fake as { member: { count: ReturnType<typeof vi.fn> } }).member.count).toHaveBeenCalledWith({
      where: { id: { in: ["m1", "m2"] }, ...externalTeamWhere },
    });
    expect(externalTeamWhere).toEqual({
      active: true,
      opsRoles: { some: { opsRole: { in: ["external_lead", "external_member"] } } },
    });
  });
  it("rejects anyone outside the current team and skips the query when nobody changed", async () => {
    await expect(assertExternalTeam(db(1), ["m1", "former"])).rejects.toThrow("대외협력 팀원");
    const fake = db(0);
    await assertExternalTeam(fake, []);
    expect((fake as { member: { count: ReturnType<typeof vi.fn> } }).member.count).not.toHaveBeenCalled();
  });
});
