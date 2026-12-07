import { describe, expect, it } from "vitest";
import { eventTime, memberEventsSchema } from "./memberEvents";

describe("eventTime", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  it("keeps recent browser time", () => {
    expect(eventTime("2026-12-07T11:59:50Z", now).toISOString()).toBe("2026-12-07T11:59:50.000Z");
  });
  it("falls back to server time for future, stale or missing time", () => {
    for (const at of ["2026-12-07T12:05:00Z", "2026-12-07T10:00:00Z", undefined]) expect(eventTime(at, now)).toBe(now);
  });
});

describe("memberEventsSchema", () => {
  it("rejects unknown types and oversized batches", () => {
    expect(memberEventsSchema.safeParse({ events: [{ type: "click", path: "/" }] }).success).toBe(false);
    expect(memberEventsSchema.safeParse({ events: Array(51).fill({ type: "page_view", path: "/" }) }).success).toBe(false);
    expect(memberEventsSchema.safeParse({ events: [{ type: "page_view", path: "/hr/directory" }] }).success).toBe(true);
  });
});
