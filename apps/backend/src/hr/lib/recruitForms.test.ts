import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { driveFileId, matchPerson, parseAcquaintance, parseCsv, parseTimeGrid } from "./recruitForms";

// 12기 "학회원대상(면접 불가 시간 체크)" 응답 시트의 머리와 두 줄(이름은 가림)
const fixture = readFileSync(new URL("./recruitForms.fixture.csv", import.meta.url), "utf8");
const days = ["03", "04", "05", "06"].map((d) => ({ date: `2022-09-${d}`, from: "09:00", to: "22:00" }));

describe("구글폼 응답 읽기", () => {
  it("불가 시간 그리드: 날짜·시 머리와 '0분~20분' 칸을 30분 블록으로", () => {
    const grid = parseTimeGrid(parseCsv(fixture), days);
    expect(grid.timeColumns).toBeGreaterThan(20);
    const first = grid.rows[0]!;
    expect(first.cells).toContain("면접관1");
    expect(first.available).toEqual([]);
    // 18시 칸 전체 체크 → 18:00·18:30 둘 다
    // 18시 칸 전체(0분~20분, 20분~40분, 40분~) 체크 → 18:00·18:30 둘 다
    const at18 = first.unavailable.filter((b) => b.endsWith("T18:00") || b.endsWith("T18:30"));
    expect(at18.length % 2).toBe(0);
    expect(at18.length).toBeGreaterThan(0);
  });
  it("부분 체크: 0분~20분만이면 앞 30분, 40분~만이면 뒤 30분", () => {
    const csv = 'name,"9월 3일 면접 \'불가능\' [10시]","9월 3일 면접 \'불가능\' [11시]"\nA,0분~20분,40분~\n';
    const row = parseTimeGrid(parseCsv(csv), days).rows[0]!;
    expect(row.unavailable).toEqual(["2022-09-03T10:00", "2022-09-03T11:30"]);
  });
  it("가능 시간 폼이면 available로, 날짜가 면접 날이 아니면 건너뛴다", () => {
    const csv = 'email,"9/3 면접 가능 시간 [10:30]","9/9 면접 가능 시간 [10:30]"\nb@x.com,가능,가능\n';
    const row = parseTimeGrid(parseCsv(csv), days).rows[0]!;
    expect(row.available).toEqual(["2022-09-03T10:30"]);
  });
  it("지인·사람 찾기·링크", () => {
    const rows = parseCsv('t,이름,지인\n1,김철수,"홍길동, 김영희"\n');
    const [r] = parseAcquaintance(rows);
    expect(r!.names).toEqual(expect.arrayContaining(["김철수", "홍길동", "김영희"]));
    expect(matchPerson(["x", "B@X.com"], [{ name: "비", email: "b@x.com" }])?.name).toBe("비");
    expect(driveFileId("https://docs.google.com/spreadsheets/d/1jSyfMK393IcRhO_yk3MoI4vs4kgUdLDWkTggsuMN068/edit#gid=0")).toBe(
      "1jSyfMK393IcRhO_yk3MoI4vs4kgUdLDWkTggsuMN068",
    );
  });
});
