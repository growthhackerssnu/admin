import { describe, expect, it } from "vitest";
import { isExcludedFile, isExcludedFolder, questTitle, questTrack, questType, shapeQuests, type RawEntry } from "./quests";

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

describe("분류: 트랙·유형·제목", () => {
  it("트랙은 파일 이름 → 가까운 폴더 순으로 DA/DS 표시를 찾고, 없으면 주제어, 그래도 없으면 공통", () => {
    expect(questTrack("20기_DS_서류퀘스트.pdf", ["지원서 퀘스트_배포용", "DS"])).toBe("DS");
    expect(questTrack("Quest_1.ipynb", ["지원서 퀘스트_배포용", "DA", "Quest 1"])).toBe("DA");
    // DA 폴더 아래 Programming은 DA(주제어보다 표시가 먼저)
    expect(questTrack("solution.ipynb", ["16기_퀘스트", "DA", "Programming", "quest-1"])).toBe("DA");
    // 파일 이름이 폴더보다 먼저
    expect(questTrack("11기 지원서 DS퀘스트 초안.docx", ["지원서 퀘스트", "DataAnalysis", "2. 가상채점 데이터"])).toBe("DS");
    expect(questTrack("11기 지원서 DA퀘스트 수정1.docx", ["지원서 퀘스트", "DataAnalysis", "1. 바이크샵 데이터"])).toBe("DA");
    expect(questTrack("GH_20기_면접문제(대기실,DA,DS).pdf", ["20기 면접문제, 면접 채점"])).toBe("공통");
    expect(questTrack("[Quest 1: Python & Pandas 기초]", ["지원서 퀘스트", "공통 [완성]"])).toBe("공통");
    expect(questTrack("19기 서류 퀘스트_DSS.pdf", ["지원서 퀘스트", "DS_Designed"])).toBe("DS");
    expect(questTrack("[19기 리크루팅] DA 현장 퀘스트 (260305 수정).pdf", ["19기 면접문제"])).toBe("DA");
    expect(questTrack("DA 비즈니스 인사이트 모범 답안.pdf", [])).toBe("DA");
    expect(questTrack("sol.py", ["programming"])).toBe("DS");
    expect(questTrack("solution.py", ["Algorithm", "quest-1"])).toBe("DS");
    expect(questTrack("면접 알고리즘1(369).docx", ["면접 퀘스트"])).toBe("DS");
    expect(questTrack("GH택시 면접 데이터 문제.docx", ["면접 퀘스트"])).toBe("공통");
    expect(questTrack("GH_20기_면접대본", [])).toBe("공통");
  });

  it("유형", () => {
    expect(questType("20기_DA_서류퀘스트.pdf", "지원서 퀘스트_배포용 / DA", "서류")).toBe("서류 문제");
    expect(questType("GH_20기_면접문제_DA면접실.pdf", "20기 면접문제, 면접 채점", "면접")).toBe("면접 문제");
    expect(questType("GH_20기_면접대본", "", "면접")).toBe("면접 대본");
    expect(questType("문제풀이실_2차 리허설 수정.pdf", "면접대본", "면접")).toBe("면접 대본");
    expect(questType("지원서 채점 기준.hwp", "", "서류")).toBe("채점 기준");
    expect(questType("20기_DA_지원서.docx", "지원서 퀘스트", "서류")).toBe("지원서 양식");
    expect(questType("GH 9기 지원서.docx", "", "서류")).toBe("지원서 양식");
    expect(questType("9기 지원서 퀘스트.docx", "", "서류")).toBe("서류 문제");
    expect(questType("지원서 문제 (풀이O)", "", "서류")).toBe("모범답안·풀이");
    expect(questType("DA 비즈니스 인사이트 모범 답안.pdf", "", "서류")).toBe("모범답안·풀이");
    expect(questType("solution.ipynb", "pandas", "서류")).toBe("모범답안·풀이");
    expect(questType("sol.py", "programming", "서류")).toBe("모범답안·풀이");
    expect(questType("answer.txt", "programming", "서류")).toBe("데이터·코드");
    expect(questType("gym_locations.PNG", "지원서 퀘스트 / DA", "서류")).toBe("데이터·코드");
    expect(questType("Quest_1.ipynb", "지원서 퀘스트 / 공통", "서류")).toBe("서류 문제");
    expect(questType("250808_Quest_1_수정사항", "DA / DA_퀘스트 / Quest 1", "서류")).toBe("기타");
    expect(questType("DS 문제 후보.zip", "", "서류")).toBe("기타");
  });

  it("제목은 확장자·사본 꼬리표·이 기수 표시를 걷어내고, 뜻 없는 이름엔 폴더를 붙인다", () => {
    expect(questTitle("20기_DS_서류퀘스트.pdf", ["지원서 퀘스트_배포용", "DS"], 20)).toBe("DS 서류퀘스트");
    expect(questTitle("[19기 리크루팅] 대기실 퀘스트 (260306 수정).pdf", ["19기 면접문제"], 19)).toBe("대기실 퀘스트 (260306 수정)");
    expect(questTitle("Growth Hackers 16기 DA Quest", ["16기_퀘스트", "DA"], 16)).toBe("DA Quest");
    expect(questTitle("GrowthHackers_20기_공통퀘스트.docx", ["지원서 퀘스트", "공통"], 20)).toBe("공통퀘스트");
    expect(questTitle("면접 현장 문제(9기)", [], 9)).toBe("면접 현장 문제");
    expect(questTitle("17기-서류-퀘스트-DA.pdf", ["DA", "DA_퀘스트"], 17)).toBe("서류 퀘스트 DA");
    expect(questTitle("19기 서류 퀘스트 - DA_ver1_260131185342.pdf", ["지원서 퀘스트", "DA_Designed"], 19)).toBe("서류 퀘스트 DA ver1");
    expect(questTitle("GH19기_DA_지원서 (1).docx", [], 19)).toBe("DA 지원서");
    // 다른 기수 표시와 이름 속 괄호 숫자는 남긴다
    expect(questTitle("18기 퀘스트 모음.pdf", ["지원서 퀘스트"], 19)).toBe("18기 퀘스트 모음");
    expect(questTitle("면접 알고리즘1(369).docx", ["면접 퀘스트"], 11)).toBe("면접 알고리즘1(369)");
    expect(questTitle("GH택시 면접 데이터 문제.docx", ["면접 퀘스트"], 11)).toBe("GH택시 면접 데이터 문제");
    expect(questTitle("sol.py", ["15기_퀘스트", "Programming", "quest-2"], 15)).toBe("quest 2 · sol");
    expect(questTitle("Quest_1.ipynb", ["지원서 퀘스트", "공통"], 20)).toBe("공통 · Quest 1");
    expect(questTitle("Quest_1.ipynb", ["지원서 퀘스트_배포용", "DA", "Quest 1"], 20)).toBe("Quest 1");
  });
});
