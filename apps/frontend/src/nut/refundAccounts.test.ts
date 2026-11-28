import { describe, expect, it } from "vitest";
import { buildRefundGroups, cohortLabel, cohortsNewestFirst } from "./refundAccounts";

const account = (id: string, name: string, cohort?: string, email?: string) => ({
  id,
  name,
  cohort,
  email,
  bankAccount: "토스 1000",
});

describe("refund account groups", () => {
  it("normalizes cohort labels", () => {
    expect(cohortLabel("20")).toBe("20기");
    expect(cohortLabel(" 20 기")).toBe("20기");
    expect(cohortLabel("")).toBe("기수 미상");
    expect(cohortLabel(undefined)).toBe("기수 미상");
    expect(cohortLabel("OB")).toBe("OB");
  });

  it("groups accounts by cohort and fills a missing cohort from the roster", () => {
    const groups = buildRefundGroups(
      [account("a", "김가나", "19"), account("b", "이다라"), account("c", "박마바")],
      [{ name: "이 다라", email: "d@x.com", cohort: "20기" }],
    );
    expect(groups.map((g) => [g.cohort, g.accounts.map((a) => a.id)])).toEqual([
      ["19기", ["a"]],
      ["20기", ["b"]],
      ["기수 미상", ["c"]],
    ]);
    expect(groups.every((g) => g.placeholders.length === 0)).toBe(true);
  });

  it("adds placeholders only for people without an account", () => {
    const groups = buildRefundGroups(
      [account("a", "김가나", "20기"), account("b", "최사아", "19기", "s@x.com")],
      [
        { name: "김가나", email: "k@x.com", cohort: "20기" }, // 이름+기수로 이미 있음
        { name: "최 사아", email: "S@x.com", cohort: null }, // 이메일로 이미 있음
        { name: "정자차", email: "j@x.com", cohort: "20기" },
        { name: "정자차", cohort: "20기" }, // 그핵드인 명단과 겹침 → 한 칸만
        { name: "김가나", cohort: "18기" }, // 동명이인(다른 기수)
        { name: "한카타", email: "h@x.com", cohort: null },
      ],
    );
    const placeholders = Object.fromEntries(
      groups.map((g) => [g.cohort, g.placeholders.map((p) => p.name)]),
    );
    expect(placeholders).toEqual({
      "18기": ["김가나"],
      "19기": [],
      "20기": ["정자차"],
      "기수 미상": ["한카타"],
    });
    expect(groups.find((g) => g.cohort === "20기")!.placeholders[0]!.email).toBe("j@x.com");
  });

  it("lists roster cohorts newest first", () => {
    expect(
      cohortsNewestFirst([
        { name: "a", cohort: "19기" },
        { name: "b", cohort: "21기" },
        { name: "c", cohort: "20기" },
        { name: "d", cohort: "21기" },
      ]),
    ).toEqual(["21기", "20기", "19기"]);
  });
});
