import { describe, expect, it } from "vitest";
import { parseQuarterLabel, quarterChoices } from "./quarters";

describe("quarterChoices", () => {
  it("starts at next quarter, wraps the year, and ends at 20-1Q", () => {
    const choices = quarterChoices(new Date(2026, 10, 29));
    expect(choices[0]).toMatchObject({ value: "2027-1", label: "27-1Q" });
    expect(choices[1]).toMatchObject({ value: "2026-4", label: "26-4Q" });
    expect(choices.at(-1)).toMatchObject({ label: "20-1Q" });
  });

  it("parses Notion quarter labels", () => {
    expect(parseQuarterLabel("25-2Q")).toMatchObject({ year: 2025, quarter: 2 });
    expect(parseQuarterLabel("미정")).toBeNull();
  });
});
