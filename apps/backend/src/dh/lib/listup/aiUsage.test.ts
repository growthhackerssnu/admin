import { describe, expect, it } from "vitest";
import { llmLimitState } from "./aiUsage";

describe("llmLimitState", () => {
  const base = { month: "2026-12", alertedMonth: null, limitUsd: 10 };

  it("한도가 없으면 막지도 알리지도 않는다", () => {
    expect(llmLimitState({ ...base, limitUsd: null, spentUsd: 999 })).toEqual({ blocked: false, shouldAlert: false });
  });

  it("50% 미만이면 아무것도 안 한다", () => {
    expect(llmLimitState({ ...base, spentUsd: 4.99 })).toEqual({ blocked: false, shouldAlert: false });
  });

  it("50%를 넘으면 이번 달 한 번만 알린다", () => {
    expect(llmLimitState({ ...base, spentUsd: 5 }).shouldAlert).toBe(true);
    expect(llmLimitState({ ...base, spentUsd: 5, alertedMonth: "2026-12" }).shouldAlert).toBe(false);
    expect(llmLimitState({ ...base, spentUsd: 5, alertedMonth: "2026-11" }).shouldAlert).toBe(true);
  });

  it("한도에 닿으면 호출을 막는다", () => {
    expect(llmLimitState({ ...base, spentUsd: 10 }).blocked).toBe(true);
    expect(llmLimitState({ ...base, limitUsd: 0, spentUsd: 0 })).toEqual({ blocked: true, shouldAlert: false });
  });
});
