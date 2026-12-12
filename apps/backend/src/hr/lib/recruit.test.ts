import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { calibrateInterviews, canScoreInterview, criteriaFor, requireRecruitAccess, savePoolEntry, percent, stageScore, senderName, summarize, trackOf, unzipFiles, type SettingView } from "./recruit";

const setting: SettingView = {
  cohort: 21,
  saved: true,
  interviewCount: null,
  scorePassCount: null,
  totalSelect: null,
  documentWeight: 40,
  interviewWeight: 60,
  documentCriteria: [{ id: "a", name: "논리", max: 10 }, { id: "b", name: "코드", max: 10 }],
  interviewCriteria: [{ id: "c", name: "태도", max: 5 }],
  documentAssignments: {},
  purgedAt: null,
  interviewDays: [],
  interviewerPool: {},
  interviewScript: "",
  interviewMaterials: [],
  driveLinks: {},
  questData: [],
  aiModel: "",
};

describe("지원자 점수", () => {
  it("채점자 점수를 100점 만점으로, 지운 항목은 버리고 만점을 넘으면 만점", () => {
    expect(percent({ a: 8, b: 6, old: 100 }, setting.documentCriteria)).toBe(70);
    expect(percent({ a: 30 }, setting.documentCriteria)).toBe(50);
    expect(percent({}, setting.documentCriteria)).toBeNull();
  });
  it("단계별 채점자 평균과 비중으로 최종 점수, 한 단계가 없으면 최종 없음", () => {
    const rows = [
      { stage: "서류", scores: { a: 10, b: 10 } },
      { stage: "서류", scores: { a: 5, b: 5 } },
    ];
    expect(summarize(rows, setting)).toMatchObject({ document: { average: 75, graders: 2 }, interview: { average: null }, final: null });
    const all = [...rows, { stage: "면접", scores: { c: 5 } }];
    expect(summarize(all, setting).final).toBe(75 * 0.4 + 100 * 0.6);
    expect(summarize(rows, { ...setting, interviewWeight: 0 }).final).toBe(75);
  });
  it("문제별로 나눠 채점: 항목마다 매긴 사람들의 평균을 더한다, 다 매겨야 점수", () => {
    const c = setting.documentCriteria; // a 10점, b 10점
    const rows = [
      { stage: "서류", scores: { a: 8 } }, // 1번 채점자는 a만
      { stage: "서류", scores: { a: 6 } }, // 2번도 a만
    ];
    expect(stageScore(rows, c)).toMatchObject({ average: null, done: 1, total: 2, graders: 2 });
    const all = [...rows, { stage: "서류", scores: { b: 10 } }]; // 3번은 b만
    expect(stageScore(all, c).average).toBe(((7 + 10) / 20) * 100);
  });
  it("보낸 사람 이름", () => {
    expect(senderName('"홍길동" <hong@snu.ac.kr>')).toBe("홍길동");
    expect(senderName("hong@snu.ac.kr")).toBe("hong");
    expect(senderName("\u00ad김주형 / 학생 / 산업공학과 <csjay@snu.ac.kr>")).toBe("김주형");
  });
  it("전형은 제목·첨부 이름에서, 없으면 null", () => {
    expect(trackOf("김주형_DA_GH20기_지원")).toBe("DA");
    expect(trackOf("[GH19기_DS_홍길동] 지원서 제출")).toBe("DS");
    expect(trackOf("[김주형 GH19기 지원] 지원서 제출합니다", "김주형_DA_GH19기_지원.zip")).toBe("DA");
    expect(trackOf("Growth Hackers 20기 DA 전형 지원자")).toBe("DA");
    expect(trackOf("DATA 지원합니다", "ADS.pdf")).toBeNull();
  });
  it("전형별 항목: 공통 + 그 전형, 다른 전형 항목은 만점에 넣지 않는다", () => {
    const criteria = [
      { id: "q1", name: "공통", max: 30 },
      { id: "da", name: "DA", max: 70, track: "DA" as const },
      { id: "ds", name: "DS", max: 70, track: "DS" as const },
    ];
    expect(criteriaFor(criteria, "DA").map((c) => c.id)).toEqual(["q1", "da"]);
    expect(criteriaFor(criteria, null).map((c) => c.id)).toEqual(["q1"]);
    const s = { ...setting, documentWeight: 100, interviewWeight: 0, documentCriteria: criteria };
    expect(summarize([{ stage: "서류", scores: { q1: 30, da: 35 } }], s, "DA").document.average).toBe(65);
  });
});

describe("zip 풀기", () => {
  it("맨 위 폴더는 떼고, 맥 찌꺼기·체크포인트는 버린다", async () => {
    const zip = new JSZip();
    zip.file("김주형_DA_GH20기_지원/김주형_DA_GH20기_지원.pdf", "pdf");
    zip.file("김주형_DA_GH20기_지원/Quest_1.ipynb", "{}");
    zip.file("김주형_DA_GH20기_지원/.ipynb_checkpoints/Quest_1-checkpoint.ipynb", "{}");
    zip.file("__MACOSX/김주형_DA_GH20기_지원/._Quest_1.ipynb", "x");
    const files = await unzipFiles(await zip.generateAsync({ type: "nodebuffer" }));
    expect(files.map((f) => f.name).sort()).toEqual(["Quest_1.ipynb", "김주형_DA_GH20기_지원.pdf"]);
  });
  it("윈도우 압축(CP949 이름, UTF-8 표시 없음)도 한글로 읽는다", async () => {
    const zip = new JSZip();
    zip.file("홍길동.pdf", "pdf");
    const cp949 = Buffer.from([0xc8, 0xab, 0xb1, 0xe6, 0xb5, 0xbf, 0x2e, 0x70, 0x64, 0x66]); // "홍길동.pdf"
    const buf = await zip.generateAsync({ type: "nodebuffer", encodeFileName: (() => cp949) as unknown as (name: string) => string });
    expect((await unzipFiles(buf)).map((f) => f.name)).toEqual(["홍길동.pdf"]);
  });
});

describe("면접 점수 권한", () => {
  const who = (id: string, roles: string[] = [], role = "acting") => ({ id, role, opsRoles: roles.map((opsRole) => ({ opsRole })) }) as never;
  const interview = { leadId: "a", daId: "b", dsId: null, staffId: "c" };
  it("면접관이 정해지면 그 사람들과 HR 팀장만", () => {
    expect(canScoreInterview(who("b", ["hr_member"]), interview)).toBe(true);
    expect(canScoreInterview(who("x", ["hr_member"]), interview)).toBe(false);
    expect(canScoreInterview(who("y", ["hr_lead"]), interview)).toBe(true);
    expect(canScoreInterview(who("x", ["hr_member"]), null)).toBe(true);
  });
});

describe("지원자 검토 접근·면접관 가능 시간 권한", () => {
  const who = (id: string, roles: string[] = [], role = "acting") => ({ id, role, opsRoles: roles.map((opsRole) => ({ opsRole })) }) as never;
  it("직책 없는 acting(에듀세션 준회원)과 alumni는 못 보고, 직책 있는 acting·admin은 본다", () => {
    expect(() => requireRecruitAccess(who("a"))).toThrow();
    expect(() => requireRecruitAccess(who("a", [], "alumni"))).toThrow();
    expect(() => requireRecruitAccess(who("a", ["pr_member"]))).not.toThrow();
    expect(() => requireRecruitAccess(who("a", [], "admin"))).not.toThrow();
  });
  it("HR 팀장이 아니면 남의 칸도, 역할도 못 바꾼다", async () => {
    await expect(savePoolEntry(who("me", ["hr_member"]), "other", { unavailable: [] })).rejects.toThrow();
    await expect(savePoolEntry(who("me", ["hr_member"]), "other", {})).rejects.toThrow();
    await expect(savePoolEntry(who("me", ["hr_member"]), "me", { roles: ["lead"] })).rejects.toThrow();
  });
});

describe("면접 보정", () => {
  it("같은 지원자를 본 다른 면접관보다 늘 후한 사람의 점수를 깎는다(몇 번 안 봤으면 덜)", () => {
    // 후한 H는 늘 다른 사람보다 10점 높다. A·B는 공정하다.
    const rows = [
      { applicantId: "x", graderId: "H", percent: 90 },
      { applicantId: "x", graderId: "A", percent: 80 },
      { applicantId: "y", graderId: "H", percent: 70 },
      { applicantId: "y", graderId: "B", percent: 60 },
      { applicantId: "z", graderId: "A", percent: 50 },
      { applicantId: "z", graderId: "B", percent: 50 },
    ];
    const { scores, bias } = calibrateInterviews(rows);
    // H: 차이 +10, +10 → 20 / (2 + 2) = 5
    expect(bias.get("H")!.bias).toBe(5);
    expect(scores.get("x")!.raw).toBe(85);
    // x: H 90-5, A 80-(-10/(2+2))=82.5 → 83.75
    expect(scores.get("x")!.calibrated).toBeCloseTo(83.75);
    // 혼자 본 지원자도 그 면접관 치우침만큼 보정된다
    expect(calibrateInterviews([{ applicantId: "q", graderId: "H", percent: 90 }, ...rows]).scores.get("q")!.calibrated).toBe(85);
  });
});
