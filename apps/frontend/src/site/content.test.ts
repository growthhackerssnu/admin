import { describe, expect, it } from "vitest";
import { describeChanges, EMPTY_CONTENT, type PublicProject } from "./content";

const project = (id: string, label: string): PublicProject => ({
  notionPageId: id, sourceUrl: "", label, nameKo: null, nameEn: null, headline: [], thumbnailUrl: null, blocks: [],
});

describe("describeChanges", () => {
  it("바뀐 블록·숨김·공개 소개를 줄로 알려 준다", () => {
    const live = { content: EMPTY_CONTENT, publicProjects: [project("a", "26-3Q | A"), project("b", "26-3Q | B")] };
    const draft = {
      content: { ...EMPTY_CONTENT, pages: { FAQ: { "1": "<p>x</p>" } }, members: { hidden: ["p1"] } },
      publicProjects: [{ ...project("a", "26-3Q | A"), headline: ["새 제목"] }, project("c", "26-4Q | C")],
    };
    expect(describeChanges(draft, live)).toEqual([
      "JOIN US · FAQ: 블록 1개 수정",
      "멤버 숨김 목록 변경",
      "공개 소개 수정: 26-3Q | A",
      "공개 소개 추가: 26-4Q | C",
      "공개 소개 삭제: 26-3Q | B",
    ]);
    expect(describeChanges(live, live)).toEqual([]);
  });

  it("필드 순서만 다른 공개 소개(DB jsonb vs JSON 파일)는 수정으로 세지 않는다", () => {
    const { blocks, ...rest } = project("a", "26-3Q | A");
    const reordered = { blocks, ...rest } as PublicProject;
    expect(describeChanges({ content: EMPTY_CONTENT, publicProjects: [reordered] }, { content: EMPTY_CONTENT, publicProjects: [project("a", "26-3Q | A")] })).toEqual([]);
  });
});
