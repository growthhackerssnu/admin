import { describe, expect, it } from "vitest";
import { memberPreferencesSchema, mergePreferences, readPreferences } from "./memberPreferences";

describe("memberPreferences", () => {
  it("보낸 키만 덮어쓴다", () => {
    expect(mergePreferences({ theme: "dark", decoSeen: ["spring"] }, { deco: { theme: "off", on: "2026-12-14" } })).toEqual({
      theme: "dark",
      decoSeen: ["spring"],
      deco: { theme: "off", on: "2026-12-14" },
    });
  });
  it("저장된 값 중 형식이 어긋난 키는 버린다", () => {
    expect(readPreferences({ theme: "neon", decoSeen: ["autumn"], junk: 1 })).toEqual({ decoSeen: ["autumn"] });
    expect(readPreferences(null)).toEqual({});
  });
  it("모르는 키·틀린 값은 받지 않는다", () => {
    expect(memberPreferencesSchema.safeParse({ theme: "blue" }).success).toBe(false);
    expect(memberPreferencesSchema.safeParse({ other: 1 }).success).toBe(false);
    expect(memberPreferencesSchema.safeParse({ deco: null }).success).toBe(true);
  });
});
