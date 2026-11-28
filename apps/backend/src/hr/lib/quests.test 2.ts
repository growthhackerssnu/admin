import { describe, expect, it } from "vitest";
import { isExcludedFile, isExcludedFolder, shapeQuests, type RawEntry } from "./quests";

const PDF = "application/pdf";

describe("퀘스트 제외 규칙", () => {
  it("지원자 자료·채점 결과·배치 폴더는 내려가지 않는다", () => {
    for (const name of ["51.12 지원자별 채점 결과 (비울 것)", "학회원 피드백 ", "면접관 배치", "주소록(응답)", "50.09 HR 휴지통"]) {
      expect(isExcludedFolder(name)).toBe(true);
    }
    for (const name of ["지원서 퀘스트_배포용", "모범답안", "면접 대본 및 채점표", "20기 면접문제, 면접 채점", "DS_퀘스트"]) {
      expect(isExcludedFolder(name)).toBe(false);
    }
  });

  it("지원자 이름이 붙은 파일·채점표·폼·CSV는 뺀다", () => {
    expect(isExcludedFile("GH19기_DS_이현중_지원자 (2).ipynb", "application/json")).toBe(true);
    expect(isExcludedFile("19기 리크루팅 지원자별 채점표 [26. 3. 6. 수정]", "application/vnd.google-apps.spreadsheet")).toBe(true);
    expect(isExcludedFile("19기 리크루팅 종합 채점표 (내용 삭제 후 사본)", "application/vnd.google-apps.spreadsheet")).toBe(true);
    expect(isExcludedFile("면접관 배치_최종.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBe(true);
    expect(isExcludedFile("Growth Hackers 20기 지원", "application/vnd.google-apps.form")).toBe(true);
    expect(isExcludedFile("users.csv", "text/csv")).toBe(true);
    expect(isExcludedFile(".DS_Store", "application/octet-stream")).toBe(true);
  });

  it("문제·배포본·모범답안·면접 대본은 남긴다", () => {
    expect(isExcludedFile("20기_DS_서류퀘스트.pdf", PDF)).toBe(false);
    expect(isExcludedFile("DA 비즈니스 인사이트 모범 답안.pdf", PDF)).toBe(false);
    expect(isExcludedFile("19기 리크루팅 대본 [26. 3. 6. 수정]", "application/vnd.google-apps.document")).toBe(false);
    expect(isExcludedFile("지원서 채점 기준.hwp", "application/haansofthwp")).toBe(false);
    expect(isExcludedFile("20기_DA_지원서.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe(false);
  });
});

describe("shapeQuests", () => {
  const entry = (name: string, rootKind: RawEntry["rootKind"], folders: string[], mimeType = PDF): RawEntry => ({
    id: name,
    name,
    mimeType,
    modifiedTime: "2026-01-01T00:00:00Z",
    rootKind,
    folders,
  });

  it("기수·종류로 묶고 최신 기수, 서류→면접 순으로 정렬한다", () => {
    const groups = shapeQuests([
      entry("GH 10기 리크루팅 퀘스트.pdf", "서류", ["10기 지원서, 퀘스트 파일"]),
      entry("20기_DS_서류퀘스트.pdf", "서류", ["20기 지원서, 퀘스트 파일", "지원서 퀘스트_배포용", "DS"]),
      entry("GH_20기_면접대본", "면접", ["20기"], "application/vnd.google-apps.document"),
      // 서류 루트 안이라도 경로에 "면접"이 있으면 면접
      entry("GH택시 면접 데이터 문제.docx", "서류", ["11기 지원서, 퀘스트 파일", "면접 퀘스트"]),
    ]);
    expect(groups.map((g) => `${g.cohort}${g.kind}`)).toEqual(["20서류", "20면접", "11면접", "10서류"]);
    expect(groups[0]?.files[0]?.path).toBe("지원서 퀘스트_배포용 / DS");
    expect(groups[3]?.files[0]?.path).toBe("");
  });

  it("제외 대상과 기수 없는 폴더는 버린다", () => {
    const groups = shapeQuests([
      entry("sol_홍길동.py", "서류", ["13기 지원서, 퀘스트 파일", "학회원 피드백 ", "programming"], "text/x-python"),
      entry("지원자별 면접채점표_0216_DA_뷰티", "면접", ["17기", "면접채점표"]),
      entry("아무거나.pdf", "서류", ["기타"]),
    ]);
    expect(groups).toEqual([]);
  });
});
