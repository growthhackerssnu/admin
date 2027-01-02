import { afterEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ prisma: {} as Record<string, unknown> }));
vi.mock("@/lib/prisma", () => db);

import { checkProblems, deadlineText, deleteFile, putFile, saveDraft, submitForm, fileProblem, formInterviewDays, formPeriod, availabilityOf, receiptFiles, renderApplication, submitProblems, type Draft } from "./recruitForm";
import { FORM_PERIOD, slotsFor } from "./recruitFormSpec";
import { gradable } from "./recruitAi";
import { allBlocks } from "./recruitForms";
import { autoSchedule } from "./recruitSchedule";

const draft = (patch: Partial<Draft> = {}) =>
  ({
    track: "DS",
    consent: "yes",
    name: "홍길동",
    gender: "남성",
    birthdate: "2003-02-28",
    phone: "010-1234-5678",
    admissionYear: "2022",
    completedSemesters: "4",
    remainingSemesters: "4",
    major: "경영학과",
    motivation: "가".repeat(200),
    project: "나".repeat(500),
    passion: "다",
    source: "에브리타임 게시글",
    interviewInPerson: "yes",
    noticeConfirmed: "yes",
    ...patch,
  }) as Draft;
const now = new Date("2027-01-02T00:00:00Z");

describe("온라인 지원서", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("전형마다 공통 퀘스트와 그 전형 퀘스트만 받는다", () => {
    expect(slotsFor("DS").map((s) => s.id)).toEqual(["quest1", "quest2-ds"]);
    expect(slotsFor("DA").map((s) => s.id)).toEqual(["quest1", "quest2-da", "quest2-da-report"]);
  });

  it("글자 수는 공백 포함, 이모지도 한 글자로 센다", () => {
    expect(submitProblems(draft({ motivation: "가 ".repeat(100) }), now)).toEqual({});
    expect(submitProblems(draft({ motivation: "😀".repeat(200) }), now)).toEqual({});
    expect(submitProblems(draft({ motivation: "가".repeat(201) }), now).motivation).toContain("201자");
    // 추가 사항은 분량 제한이 없다
    expect(submitProblems(draft({ courses: "가".repeat(20_000) }), now)).toEqual({});
  });

  it("빠진 칸과 잘못된 값을 칸마다 알린다", () => {
    expect(Object.keys(submitProblems({} as Draft, now)).sort()).toEqual(
      ["track", "name", "gender", "birthdate", "phone", "admissionYear", "completedSemesters", "remainingSemesters", "major", "source", "interviewInPerson", "consent", "noticeConfirmed"].sort(),
    );
    // 추가 사항·자기소개서·퀘스트·불가능 시간은 비워도 된다
    expect(submitProblems(draft({ motivation: undefined, project: "", passion: " " }), now)).toEqual({});
    expect(Object.keys(submitProblems(draft({ birthdate: "2003-02-30" }), now))).toEqual(["birthdate"]);
    for (const phone of ["1234", "01012345678", "010 1234 5678", "011-1234-5678", "010-123-4567", "010-1234-56789"])
      expect(submitProblems(draft({ phone }), now)).toEqual({ phone: "010-1234-5678 형식으로 입력해 주세요." });
    expect(submitProblems(draft({ consent: "no" }), now)).toEqual({ consent: "개인정보 수집·이용에 동의해야 지원할 수 있어요." });
    expect(Object.keys(submitProblems(draft({ consent: undefined }), now))).toEqual(["consent"]);
    for (const gender of ["여성", "남성"]) expect(submitProblems(draft({ gender }), now)).toEqual({});
    expect(Object.keys(submitProblems(draft({ gender: "기타·응답하지 않음" }), now))).toEqual(["gender"]);
    expect(Object.keys(submitProblems(draft({ admissionYear: "22" }), now))).toEqual(["admissionYear"]);
  });

  it("2페이지: 경로·대면 면접·유의 사항은 꼭, 불가능 시간은 없어도 된다", () => {
    const keys = (patch: Partial<Draft>) => Object.keys(submitProblems(draft(patch), now));
    expect(keys({ source: undefined, interviewInPerson: undefined, noticeConfirmed: undefined })).toEqual(["source", "interviewInPerson", "noticeConfirmed"]);
    // 2페이지 "제출"은 유의 사항만 빼고 모두 본다
    expect(Object.keys(checkProblems(draft({ source: undefined, noticeConfirmed: undefined })))).toEqual(["source"]);
    expect(checkProblems(draft({ noticeConfirmed: undefined }))).toEqual({});
    expect(keys({ source: "없는 경로" })).toEqual(["source"]);
    expect(keys({ source: "기타", sourceOther: " " })).toEqual(["source"]);
    expect(keys({ source: "기타", sourceOther: "가".repeat(101) })).toEqual(["source"]);
    expect(keys({ source: "기타", sourceOther: "교수님 추천" })).toEqual([]);
    expect(keys({ interviewUnavailable: "day1 10:00,day2 21:40,day3 18:00" })).toEqual([]);
    for (const bad of ["day1 9:00", "day3 17:40", "day9 18:00", "10:00", "day1 10:10"]) expect(keys({ interviewUnavailable: bad })).toEqual(["interviewUnavailable"]);
    const text = renderApplication("a@snu.ac.kr", draft({ source: "기타", sourceOther: "교수님 추천", interviewUnavailable: "day1 10:00,day1 21:40,day3 18:20" }));
    expect(text).toContain("알게 된 경로: 기타 - 교수님 추천");
    expect(text).toContain("면접 불가능 시간:\n3월 6일 토요일 10:00~10:20, 21:40~22:00\n3월 8일 월요일 18:20~18:40\n유의 사항");
    expect(renderApplication("a@snu.ac.kr", draft())).toContain("면접 불가능 시간:\n없음(모두 가능)");
  });

  it("불가능 시간이 면접 자동 배정으로 이어진다", () => {
    const days = formInterviewDays();
    expect(days).toEqual([
      { date: "2027-03-06", from: "10:00", to: "22:00" },
      { date: "2027-03-07", from: "10:00", to: "22:00" },
      { date: "2027-03-08", from: "18:00", to: "22:00" },
    ]);
    expect(availabilityOf("")).toEqual(allBlocks(days));
    // 20~40분은 30분 블록 둘에 걸친다
    const gone = (value: string) => allBlocks(days).filter((b) => !availabilityOf(value).includes(b));
    expect(gone("day1 10:00")).toEqual(["2027-03-06T10:00"]);
    expect(gone("day1 10:20")).toEqual(["2027-03-06T10:00", "2027-03-06T10:30"]);
    expect(gone("day3 21:40")).toEqual(["2027-03-08T21:30"]);
    const members = ["a", "b", "c", "d"];
    const applicant = { id: "x", track: "DA" as const, excluded: [], start: null, panel: {} };
    const start = (value: string) => autoSchedule({ days, pool: {}, members, applicants: [{ ...applicant, availability: availabilityOf(value) }] }).assigned[0]?.start;
    expect(start("")).toBe("2027-03-06T10:00");
    expect(start("day1 10:00,day1 11:20")).toBe("2027-03-06T12:00");
  });

  it("최종 제출한 지원서는 답도 파일도 고치지 못하고, 다시 제출해도 그대로다", async () => {
    vi.stubEnv("PREVIEW_REVISION", "1");
    const submittedAt = new Date("2027-02-10T00:00:00Z");
    const form = { id: "f", email: "a@snu.ac.kr", version: 3, draft: draft(), files: [], submitted: { draft: draft(), files: [] }, submittedAt, receiptNo: "GH21-DS-ABC", receiptMailAt: submittedAt, updatedAt: submittedAt };
    const deleteMany = vi.fn();
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const tx = { $queryRaw: vi.fn(), recruitForm: { findUniqueOrThrow: vi.fn().mockResolvedValue(form), updateMany }, recruitFormFile: { findMany: vi.fn().mockResolvedValue([]), deleteMany } };
    const transaction = vi.fn((work: (t: typeof tx) => unknown) => Promise.resolve(work(tx)));
    Object.assign(db.prisma, tx, { $transaction: transaction });
    const locked = { code: "CONFLICT", message: "이미 최종 제출한 지원서라 고칠 수 없어요." };
    await expect(saveDraft("f", { version: 3, draft: {} })).rejects.toMatchObject(locked);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "f", version: 3, submittedAt: null } }));
    await expect(putFile("f", "quest1", "a.ipynb", Buffer.from('{"cells":[{}]}'))).rejects.toMatchObject(locked);
    await expect(deleteFile("f", "quest1")).rejects.toMatchObject(locked);
    expect(deleteMany).not.toHaveBeenCalled();
    transaction.mockClear();
    for (const body of [{ version: 3 }, { version: 9 }, { version: 3, check: true }])
      expect(await submitForm("f", body)).toMatchObject({ submitted: { receiptNo: "GH21-DS-ABC", at: submittedAt } });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("확인 메일에 받은 파일과 올리지 않은 파일을 적는다", () => {
    const file = (slot: string) => ({ slot, name: `${slot}.ipynb`, size: 2048 });
    expect(receiptFiles("DS", [file("quest1"), file("quest2-ds")])).toEqual({ missing: [], lines: ["받은 파일:", "- Quest 1 코드: quest1.ipynb (2KB)", "- Quest 2 코드: quest2-ds.ipynb (2KB)"] });
    expect(receiptFiles("DA", [file("quest1")]).lines.at(-1)).toBe("올리지 않은 파일: Quest 2 코드, Quest 2 답안");
    expect(receiptFiles("DS", []).lines).toEqual(["받은 파일: 없음", "올리지 않은 파일: Quest 1 코드, Quest 2 코드"]);
  });

  it("깨진 파일은 받지 않는다", () => {
    expect(fileProblem("ipynb", Buffer.from('{"cells":[{"cell_type":"code","source":[]}]}'))).toBeNull();
    expect(fileProblem("ipynb", Buffer.from('{"cells":[]}'))).not.toBeNull();
    expect(fileProblem("ipynb", Buffer.from('{"cells":[{"cell_ty'))).not.toBeNull();
    expect(fileProblem("ipynb", Buffer.from("null"))).not.toBeNull();
    expect(fileProblem("ipynb", Buffer.alloc(0))).not.toBeNull();
    expect(fileProblem("pdf", Buffer.from("%PDF-1.7"))).toBeNull();
    expect(fileProblem("pdf", Buffer.from("hello"))).not.toBeNull();
  });

  it("지원 기간 전에는 운영에서 열리지 않고, 미리보기는 테스트 기수로 간다", () => {
    expect(formPeriod(now, false).open).toBe(false);
    expect(formPeriod(now, true)).toMatchObject({ open: true, cohort: 999 });
  });

  it("2월 4일 0시부터 3월 3일 23:59까지 받고 그 뒤에는 닫힌다", () => {
    const open = (at: string) => formPeriod(new Date(at), false).open;
    expect(open("2027-02-03T23:59:59+09:00")).toBe(false);
    expect(open("2027-02-04T00:00:00+09:00")).toBe(true);
    expect(open("2027-03-03T23:59:30+09:00")).toBe(true);
    expect(open("2027-03-04T00:00:00+09:00")).toBe(false);
    expect(deadlineText(FORM_PERIOD.closesAt!)).toBe("3월 3일 (수) 23:59");
  });

  it("사본에 이메일과 답이 모두 들어간다", () => {
    const text = renderApplication("a@snu.ac.kr", draft());
    for (const part of ["전형: DS", "성명: 홍길동", "이메일: a@snu.ac.kr", "가".repeat(200), "나".repeat(500)]) expect(text).toContain(part);
  });

  it("이름에 '지원'이 든 퀘스트 파일도 AI 가채점에서 빠지지 않는다", () => {
    expect(gradable({ name: "Quest 1 코드 - 홍길동_지원.ipynb", path: "", contentType: "", size: 1 })).toBe(true);
    expect(gradable({ name: "Quest 2 답안 - 홍길동_지원.pdf", path: "", contentType: "application/pdf", size: 1 })).toBe(true);
  });
});
