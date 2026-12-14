import { describe, expect, it } from "vitest";
import { EMAIL_ERROR } from "@/lib/email";
import type { EditRequest, PersonDetail } from "../lib/api";
import { buildInitialFormValues, isPendingField, splitTags, validateProfileValues, parseStudentId } from "./profileEdit";

const person = {
  email: "a@b.com",
  linkedin: null,
  currentCareerOneLine: "회사",
  cohort: 10,
  jobField: ["DS"],
  department: ["경영"],
  team: [],
  careersText: "c",
  activitiesText: "a",
  projectsText: "p",
} as unknown as PersonDetail;

const pending = {
  status: "pending",
  diff: {
    structuredFields: { 이메일: { before: "a@b.com", after: "new@b.com" }, "직무 계열": { before: [], after: "DA" } },
    freeTextSections: { projects: { before: "p", after: "p2" } },
  },
} as unknown as EditRequest;

describe("profile in-place edit", () => {
  it("prefills pending diff over the original (one field edit keeps others pending)", () => {
    const v = buildInitialFormValues(person, pending);
    expect(v.email).toBe("new@b.com");
    expect(v.jobField).toEqual(["DA"]); // 옛 단일 값도 배열로
    expect(v.projectsText).toBe("p2");
    expect(v.careersText).toBe("c");
    expect({ ...v, linkedin: "x" }.email).toBe("new@b.com");
  });

  it("marks only fields in the pending diff", () => {
    expect(isPendingField(pending, "email")).toBe(true);
    expect(isPendingField(pending, "projectsText")).toBe(true);
    expect(isPendingField(pending, "linkedin")).toBe(false);
    expect(isPendingField(null, "email")).toBe(false);
  });

  it("validates like the old form", () => {
    const v = buildInitialFormValues(person, null);
    expect(validateProfileValues(v)).toBeNull();
    expect(validateProfileValues({ ...v, email: "" })).toBeNull();
    expect(validateProfileValues({ ...v, email: "nope" })).toBe(EMAIL_ERROR);
    expect(validateProfileValues({ ...v, cohort: null as unknown as number })).toBe("기수를 선택하세요.");
  });

  it("splits comma tags", () => {
    expect(splitTags(["a, b", "a", " "])).toEqual(["a", "b"]);
  });

  it("parses 학번", () => {
    expect(parseStudentId("21")).toBe(21);
    expect(parseStudentId("21학번")).toBe(21);
    expect(parseStudentId("2021")).toBe(21);
    expect(parseStudentId("05")).toBe(5);
    expect(parseStudentId(" ")).toBeNull();
    expect(parseStudentId("abc")).toBeUndefined();
  });
});
