import { describe, expect, it } from "vitest";
import { announcementMeta, faqEntries, memberMeta, projectMeta, SITE_NAME } from "./siteMeta";
import type { SitePerson, SiteProject } from "./site";

const person = (over: Partial<SitePerson> = {}): SitePerson => ({
  id: "m-1",
  name: "홍길동",
  cohort: 19,
  position: null,
  acting: true,
  department: ["통계학과", "경영학과 부전공"],
  studentId: 21,
  teams: ["PR팀"],
  photo: "https://img/m.png",
  hidden: false,
  ...over,
});

describe("site detail meta", () => {
  it("names a member's role as N대, else team as N기, else cohort only", () => {
    expect(memberMeta(person({ position: "PR팀장" })).title).toBe("홍길동 | 서울대학교 Growth Hackers 19대 PR팀장");
    expect(memberMeta(person({ position: "회장" })).description).toBe("서울대학교 Growth Hackers 19대 회장 홍길동. 서울대학교 통계학과 21, 경영학과 부전공.");
    expect(memberMeta(person()).title).toBe("홍길동 | 서울대학교 Growth Hackers 19기 PR팀");
    expect(memberMeta(person({ teams: [] })).title).toBe("홍길동 | 서울대학교 Growth Hackers 19기");
    const meta = memberMeta(person());
    expect(meta.description).toBe("서울대학교 Growth Hackers 19기 PR팀 홍길동. 서울대학교 통계학과 21, 경영학과 부전공.");
    expect(meta.path).toBe("/member-view?id=m-1");
    expect(meta.image).toBe("https://img/m.png");
  });

  it("titles a project by its company and headline", () => {
    const project: SiteProject = {
      id: "p-1",
      title: "26-2Q | 코인원",
      nameEn: "Coinone",
      headline: "거래 데이터로 이탈 예측",
      thumbnailUrl: null,
      blocks: [{ type: "heading", text: "프로젝트 소개" }, { type: "text", text: "  코인원과   함께 " }],
      hidden: false,
    };
    const meta = projectMeta(project);
    expect(meta.title).toBe(`코인원 프로젝트 · 거래 데이터로 이탈 예측 | ${SITE_NAME}`);
    expect(meta.description).toBe("거래 데이터로 이탈 예측. 코인원과 함께");
    expect(meta.project).toEqual({ company: "코인원", year: 2026 });
    expect(projectMeta({ ...project, title: "코인원" }).project).toEqual({ company: "코인원", year: null });
  });

  it("strips FAQ category tags and turns answers into plain text", () => {
    expect(
      faqEntries([
        { question: "[지원] 지원 자격이 어떻게 되나요?", html: "<div><span>재적 중인&nbsp;대학(원)생</span></div><div>\u200b휴학생도 됩니다.</div>" },
        { question: "[기타] 빈 답", html: "<p> </p>" },
      ]),
    ).toEqual([{ question: "지원 자격이 어떻게 되나요?", answer: "재적 중인 대학(원)생 휴학생도 됩니다." }]);
  });

  it("turns an announcement body into plain text, clipped", () => {
    const meta = announcementMeta({ id: "7", title: "20기 모집", date: "2026-08-09", html: "<p>안녕&amp;<b>반가워요</b></p>" + "가".repeat(300) });
    expect(meta.title).toBe(`20기 모집 | ${SITE_NAME}`);
    expect(meta.description.startsWith("안녕& 반가워요")).toBe(true);
    expect(meta.description.length).toBe(150);
    expect(meta.path).toBe("/ANNOUNCEMENT?id=7");
  });
});
