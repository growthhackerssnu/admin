import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { companyLinkFromSchema, mergeNames, projectPageName, quarterLabel, renamePageQuarter, toBlockPayload, toNotionProperties } from "./projectNotion";

const types = { Name: "title", 분기: "select", 한줄설명: "rich_text", 기술분류: "multi_select", PM: "relation", 참여인원: "relation", "산업 분류": "rollup" };

describe("프로젝트 이름·분기", () => {
  it("formats the quarter and page name like existing rows", () => {
    expect(quarterLabel(2026, 4)).toBe("26-4Q");
    expect(projectPageName("데이블", 2025, 2)).toBe("데이블 (25.2Q)");
    expect(projectPageName("블리몽키즈", 2025, 1, true)).toBe("블리몽키즈 (25.1Q-S)");
    expect(renamePageQuarter("블리몽키즈 (25.1Q-S)", 2026, 3, true)).toBe("블리몽키즈 (26.3Q-S)");
  });
});

describe("toNotionProperties", () => {
  it("maps the form to Notion properties by their real types and always puts PMs in 참여인원", () => {
    expect(
      toNotionProperties(
        { name: "알파 (26.4Q)", quarter: "26-4Q", oneLiner: "한 줄", technology: ["AI", " "], pmIds: ["p1"], memberIds: ["m1", "p1"] },
        types,
      ),
    ).toEqual({
      Name: { title: [{ type: "text", text: { content: "알파 (26.4Q)" } }] },
      분기: { select: { name: "26-4Q" } },
      한줄설명: { rich_text: [{ type: "text", text: { content: "한 줄" } }] },
      기술분류: { multi_select: [{ name: "AI" }] },
      PM: { relation: [{ id: "p1" }] },
      참여인원: { relation: [{ id: "p1" }, { id: "m1" }] },
    });
  });

  it("writes 분기 as text when the DB uses rich_text, and only sends the fields given", () => {
    expect(toNotionProperties({ quarter: "26-4Q" }, { ...types, 분기: "rich_text" })).toEqual({
      분기: { rich_text: [{ type: "text", text: { content: "26-4Q" } }] },
    });
    expect(toNotionProperties({ oneLiner: null, pmIds: [] }, types)).toEqual({ 한줄설명: { rich_text: [] }, PM: { relation: [] } });
  });

  it("sets the 기업 relation to the company page when the property is a relation", () => {
    expect(toNotionProperties({ company: { property: "기업", pageId: "cp-1" } }, { ...types, 기업: "relation" })).toEqual({
      기업: { relation: [{ id: "cp-1" }] },
    });
    expect(toNotionProperties({ company: { property: "기업", pageId: "cp-1" } }, types)).toEqual({});
  });

  it("skips properties missing from the DB or of an unwritable type", () => {
    expect(toNotionProperties({ technology: ["AI"], memberIds: ["m1"] }, { 기술분류: "rollup" })).toEqual({});
  });
});

describe("toBlockPayload (백서 템플릿 복사)", () => {
  const block = (type: string, body: Record<string, unknown>, extra = {}) => ({ id: "b", type, [type]: body, ...extra });

  it("copies text blocks with plain rich text and nested children", () => {
    const child = toBlockPayload(block("paragraph", { rich_text: [{ plain_text: "내용", href: null, annotations: { bold: true } }] }));
    expect(toBlockPayload(block("heading_2", { rich_text: [{ plain_text: "프로젝트 개요" }], color: "default" }), [child!])).toEqual({
      type: "heading_2",
      heading_2: {
        rich_text: [{ type: "text", text: { content: "프로젝트 개요", link: null } }],
        color: "default",
        children: [{ type: "paragraph", paragraph: { rich_text: [{ type: "text", text: { content: "내용", link: null }, annotations: { bold: true } }] } }],
      },
    });
  });

  it("drops what Notion cannot take back: uploaded images, child pages, empty columns", () => {
    expect(toBlockPayload(block("image", { type: "file", file: { url: "https://s3/x" } }))).toBeNull();
    expect(toBlockPayload(block("child_page", { title: "x" }))).toBeNull();
    expect(toBlockPayload(block("column", {}))).toBeNull();
    expect(toBlockPayload(block("image", { type: "external", external: { url: "https://e/x.png" } }))).toEqual({
      type: "image", image: { type: "external", external: { url: "https://e/x.png" } },
    });
  });

  it("copies tables with their rows", () => {
    const rowPayload = toBlockPayload(block("table_row", { cells: [[{ plain_text: "a" }], []] }))!;
    expect(toBlockPayload(block("table", { table_width: 2, has_column_header: true }), [rowPayload])).toEqual({
      type: "table",
      table: {
        table_width: 2, has_column_header: true, has_row_header: false,
        children: [{ type: "table_row", table_row: { cells: [[{ type: "text", text: { content: "a", link: null } }], []] } }],
      },
    });
  });
});

describe("companyLinkFromSchema (산업 분류 rollup → 기업 relation → Companies DB)", () => {
  it("reads the relation name, companies DB and industry property from the rollup config", () => {
    expect(
      companyLinkFromSchema({
        "산업 분류": { type: "rollup", rollup: { relation_property_name: "기업", rollup_property_name: "산업 분류" } },
        기업: { type: "relation", relation: { database_id: "companies-db" } },
      }),
    ).toEqual({ relation: "기업", databaseId: "companies-db", industryProperty: "산업 분류" });
  });

  it("returns null when 산업 분류 is not a rollup over a relation", () => {
    expect(companyLinkFromSchema({ "산업 분류": { type: "multi_select" } })).toBeNull();
    expect(companyLinkFromSchema({ "산업 분류": { type: "rollup", rollup: { relation_property_name: "기업", rollup_property_name: "x" } } })).toBeNull();
  });

  it("mergeNames trims, drops blanks and keeps the first occurrence", () => {
    expect(mergeNames(["AI", " 커머스 "], ["커머스", "", "핀테크"])).toEqual(["AI", "커머스", "핀테크"]);
  });
});
