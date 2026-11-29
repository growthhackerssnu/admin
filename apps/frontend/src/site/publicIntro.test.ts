import { describe, expect, it } from "vitest";
import data from "../../../backend/src/hr/data/publicProjects.json";
import type { SiteProjectBlock } from "./content";
import { bodyToText, fromSections, introProblems, pickThumbnails, splitLabel, joinLabel, textToBody, toSections, withTemplate } from "./publicIntro";

const projects = (data as unknown as { projects: { label: string; headline: string[]; blocks: SiteProjectBlock[] }[] }).projects;

describe("공개 소개 양식 변환", () => {
  it("기존 소개 26건이 양식으로 열고 그대로 저장해도 blocks가 똑같다", () => {
    expect(projects.length).toBe(26);
    for (const p of projects) {
      const sections = withTemplate(toSections(p.blocks));
      expect(fromSections(sections), p.label).toEqual(p.blocks);
      expect(introProblems(p.headline, sections), p.label).toEqual([]);
    }
  });

  it("문법: 목록·굵게·인용·이미지·이스케이프", () => {
    const blocks: SiteProjectBlock[] = [
      { type: "text", text: "문단" },
      { type: "text", text: "세부 목표:", bold: true },
      { type: "text", text: "항목", list: true },
      { type: "text", text: "굵은 항목", list: true, bold: true },
      { type: "text", text: "질문?", quote: true },
      { type: "image", url: "https://x.test/a.png" },
      { type: "text", text: "- 글자 그대로" },
      { type: "text", text: "**별표 그대로**" },
      { type: "text", text: "https://x.test/글자" },
    ];
    const text = bodyToText(blocks);
    expect(text).toBe(
      "문단\n\n**세부 목표:**\n\n- 항목\n- **굵은 항목**\n\n> 질문?\n\nhttps://x.test/a.png\n\n\\- 글자 그대로\n\n\\**별표 그대로**\n\n\\https://x.test/글자",
    );
    expect(textToBody(text)).toEqual(blocks);
  });

  it("첫 소제목 앞 글은 프로젝트 소개, 빈 구역은 저장하지 않고, 새 소개는 기본 양식", () => {
    expect(toSections([{ type: "text", text: "앞글" }])).toEqual([{ title: "프로젝트 소개", body: "앞글" }]);
    expect(fromSections([{ title: "로드맵", body: "  \n" }])).toEqual([]);
    expect(withTemplate(toSections([{ type: "heading", text: "프로젝트 소개" }, { type: "text", text: "" }])).map((s) => s.title)).toEqual(
      ["프로젝트 소개", "로드맵", "진행 프로세스", "성과 및 인사이트", "PM 소회"],
    );
    expect(introProblems([""], withTemplate([]))).toHaveLength(4);
  });

  it("목록 이름", () => {
    expect(splitLabel("25-3Q Side | 1SelfWorld")).toEqual({ quarter: "25-3Q", side: true, name: "1SelfWorld" });
    expect(joinLabel("26-3Q", false, "워프스페이스")).toBe("26-3Q | 워프스페이스");
  });
});

describe("pickThumbnails", () => {
  const c = (url: string, notionPageId: string | null, names: string[]) => ({ url, label: url, notionPageId, names });
  const all = [
    c("a", "aaaa-1111", ["더브이씨"]),
    c("logo", "aaaa-1111", ["더브이씨"]),
    c("b", "bbbb", ["THE VC"]),
    c("x", "xxxx", ["다른 기업"]),
    c("a", "cccc", ["더브이씨"]),
  ];
  it("지금 썸네일 → 연결한 백서 → 같은 기업 순, 주소 중복 없이", () => {
    const picked = pickThumbnails(all, { notionPageId: "aaaa1111", nameKo: null, nameEn: "the vc", thumbnailUrl: "now" });
    expect(picked.map((p) => p.url)).toEqual(["now", "a", "logo", "b"]);
  });
  it("연결이 없으면 기업명으로만, 맞는 게 없으면 빈 목록", () => {
    expect(pickThumbnails(all, { notionPageId: "pr-1", nameKo: "더 브이씨", nameEn: null, thumbnailUrl: null }).map((p) => p.url)).toEqual(["a", "logo"]);
    expect(pickThumbnails(all, { notionPageId: "pr-1", nameKo: "", nameEn: null, thumbnailUrl: null })).toEqual([]);
  });
});
