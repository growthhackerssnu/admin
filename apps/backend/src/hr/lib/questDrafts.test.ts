import { describe, expect, it } from "vitest";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { canEditQuests, contentToMarkdown, extractDataImages, htmlToMarkdown, notebookToMarkdown, pastCohorts, requireQuestEditor } from "./questDrafts";
import type { QuestGroup } from "./quests";

describe("htmlToMarkdown", () => {
  it("mammoth가 만드는 제목·문단·강조·링크·목록을 마크다운으로 옮긴다", () => {
    const html =
      '<h1>DA 퀘스트</h1><p>아래 <strong>데이터</strong>를 <em>분석</em>하세요 &amp; 제출 <a href="https://x.io">링크</a></p>' +
      "<ul><li>첫째<ul><li>하위</li></ul></li><li>둘째</li></ul><ol><li>하나</li><li>둘</li></ol>";
    expect(htmlToMarkdown(html)).toBe(
      "# DA 퀘스트\n\n아래 **데이터**를 *분석*하세요 & 제출 [링크](https://x.io)\n\n- 첫째\n   - 하위\n- 둘째\n\n1. 하나\n2. 둘",
    );
  });

  it("표는 GFM 표로, 셀 안 문단은 한 줄로 붙이고 | 는 이스케이프한다", () => {
    const html = "<table><tr><td><p>항목</p></td><td><p>배점</p></td></tr><tr><td><p>정확도</p><p>a|b</p></td><td>30</td></tr></table>";
    expect(htmlToMarkdown(html)).toBe("| 항목 | 배점 |\n| --- | --- |\n| 정확도 a\\|b | 30 |");
  });

  it("강조 안쪽 공백은 바깥으로 빼고, 빈 앵커·주석은 버리고, 마크다운 기호는 이스케이프한다", () => {
    expect(htmlToMarkdown('<p><a id="_x"></a>점수<strong> 3점 </strong>입니다 <!-- c -->*주의* file_name</p>')).toBe(
      "점수 **3점** 입니다 \\*주의\\* file\\_name",
    );
  });

  it("그림은 data URI 그대로 마크다운 그림이 된다", () => {
    expect(htmlToMarkdown('<p><img src="data:image/png;base64,AAAA" alt="도표" /></p>')).toBe("![도표](data:image/png;base64,AAAA)");
  });
});

describe("notebookToMarkdown", () => {
  it("코드 셀은 python 블록, 출력은 그 아래 블록", () => {
    expect(
      notebookToMarkdown([
        { kind: "markdown", source: "## Quest 1\n" },
        { kind: "code", source: "df.shape", output: "(10, 3)" },
        { kind: "code", source: "print(1)" },
      ]),
    ).toBe("## Quest 1\n\n```python\ndf.shape\n```\n\n```\n(10, 3)\n```\n\n```python\nprint(1)\n```");
  });
});

describe("contentToMarkdown", () => {
  const file = { id: "f1", name: "DA_퀘스트.pdf" };
  it("문서·docx·노트북은 본문으로 옮긴다", () => {
    expect(contentToMarkdown({ format: "markdown", markdown: "# 제목\n" }, file)).toBe("# 제목");
    expect(contentToMarkdown({ format: "html", html: "<p>본문</p>" }, file)).toBe("본문");
  });
  it("PDF 등은 원본 링크만 두고 빈 본문으로 시작한다", () => {
    const md = contentToMarkdown({ format: "pdf", url: null, filename: "a.pdf" }, file);
    expect(md).toContain("[DA\\_퀘스트.pdf](https://drive.google.com/file/d/f1/view)");
    expect(md).toContain("PDF");
  });
});

describe("extractDataImages", () => {
  it("인라인·참조형 data URI를 떼어 att:<id>로 바꾼다", () => {
    let n = 0;
    const md = "![](data:image/png;base64,iVBORw==) 글\n\n[image1]: <data:image/jpeg;base64,/9j/AA==>";
    const { markdown, images } = extractDataImages(md, () => `id${++n}`);
    expect(markdown).toBe("![](att:id1) 글\n\n[image1]: <att:id2>");
    expect(images.map((i) => [i.id, i.contentType, i.data.length])).toEqual([
      ["id1", "image/png", Buffer.from("iVBORw==", "base64").length],
      ["id2", "image/jpeg", Buffer.from("/9j/AA==", "base64").length],
    ]);
  });
});

describe("퀘스트 작성 권한", () => {
  const member = (role: "admin" | "acting" | "alumni", ...ops: string[]) =>
    ({ id: "m", role, opsRoles: ops.map((opsRole) => ({ opsRole })) }) as unknown as MemberWithOpsRoles;

  it("admin과 HR팀(팀장·팀원)만 작성한다", () => {
    expect(canEditQuests(member("admin"))).toBe(true);
    for (const r of ["hr_lead", "hr_member"]) expect(canEditQuests(member("acting", r))).toBe(true);
    for (const r of ["edu_lead", "edu_member"]) expect(canEditQuests(member("acting", r))).toBe(false);
    expect(canEditQuests(member("acting"))).toBe(false);
    expect(canEditQuests(member("acting", "pr_member", "president"))).toBe(false);
  });

  it("alumni와 직책 없는 acting(에듀세션 준회원)은 보기부터 막힌다", () => {
    expect(() => requireQuestEditor(member("alumni"))).toThrow(/관리자와 운영진/);
    expect(() => requireQuestEditor(member("acting"))).toThrow(/관리자와 운영진/);
    expect(() => requireQuestEditor(member("acting", "external_member"))).toThrow(/HR팀/);
    expect(() => requireQuestEditor(member("acting", "hr_member"))).not.toThrow();
  });
});

describe("pastCohorts", () => {
  const group = (cohort: number, ...ids: string[]) => ({ cohort, kind: "서류", files: ids.map((id) => ({ id })) }) as unknown as QuestGroup;
  it("드라이브에 원래 있던 파일이 있는 기수만 지난 기수다(앱에서 올린 파일은 세지 않는다)", () => {
    const past = pastCohorts([group(20, "a"), group(21, "up"), group(19, "b", "up2")], ["up", "up2", null]);
    expect([...past].sort()).toEqual([19, 20]);
  });
});
