import { describe, expect, it } from "vitest";
import data from "../../../backend/src/hr/data/publicProjects.json";
import type { SiteProjectBlock } from "./content";
import {
  fixPm,
  withFixedPm,
  pmQuestions,
  withGwaWa,
  addSubItem,
  bodyToText,
  processFollowsGoals,
  syncProcess,
  fromSections,
  moveItem,
  removeItem,
  introProblems,
  joinSection,
  pickThumbnails,
  SECTION_ITEMS,
  splitLabel,
  joinLabel,
  splitSection,
  textToBody,
  toSections,
  withTemplate,
} from "./publicIntro";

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
    // 내용 있는 옛 소개에도 로드맵(선택)과 빠진 필수 구역(성과)은 제자리에 빈 칸으로 깔린다
    const filled = (t: string) => ({ title: t, body: "내용" });
    expect(withTemplate([filled("프로젝트 소개"), filled("진행 프로세스"), filled("PM 소회")]).map((s) => s.title)).toEqual([
      "프로젝트 소개",
      "로드맵",
      "진행 프로세스",
      "성과 및 인사이트",
      "PM 소회",
    ]);
    expect(introProblems([""], withTemplate([]))).toHaveLength(6); // 한 줄 제목·필수 구역 넷·세부 목표
  });

  it("성과 및 인사이트는 필수다. 옛 소개의 '프로젝트별 성과'도 성과로 친다", () => {
    const missing = '"성과 및 인사이트" 구역을 채워 주세요.';
    const old = [{ title: "프로젝트 소개", body: "가" }, { title: "진행 프로세스", body: "나" }, { title: "PM 소회", body: "다" }];
    expect(withTemplate(old).map((s) => s.title)).toEqual(["프로젝트 소개", "로드맵", "진행 프로세스", "성과 및 인사이트", "PM 소회"]);
    expect(introProblems(["제목"], withTemplate(old))).toContain(missing);
    const perProject = [...old, { title: "프로젝트별 성과", body: "- 결과" }];
    expect(withTemplate(perProject).map((s) => s.title)).not.toContain("성과 및 인사이트");
    expect(introProblems(["제목"], perProject)).not.toContain(missing);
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

describe("splitSection / joinSection", () => {
  it("기존 소개 26건의 항목 구역이 모두 나뉘고, 다시 합치면 그대로다", () => {
    for (const p of projects)
      for (const s of toSections(p.blocks)) {
        if (!SECTION_ITEMS[s.title]) continue;
        const shape = splitSection(s.title, s.body);
        expect(shape, `${p.label} · ${s.title}`).not.toBeNull();
        expect(joinSection(s.title, shape!)).toBe(s.body);
      }
  });

  const roundTrip = (title: string, body: string) => {
    const shape = splitSection(title, body);
    expect(shape).not.toBeNull();
    expect(joinSection(title, shape!)).toBe(body);
    return shape!;
  };

  it("프로젝트 소개: 소개 줄글 + 세부 목표 + 굵은 목표 제목·설명", () => {
    const shape = roundTrip(
      "프로젝트 소개",
      "소개 글\n\n**세부 목표:**\n\n**1. 요약**\n\n1-1. 분류\n\n1-2. 파이프라인\n\n**2. 기업 정보**",
    );
    expect(shape.lead).toBe("소개 글");
    expect(shape.header).toBe("세부 목표:");
    // 번호는 떼어 담고(합칠 때 다시 단다), 1-1. 줄은 하위 목표가 된다
    expect(shape.numbering).toEqual({ word: "", gap: "" });
    expect(shape.items).toEqual([
      { title: "요약", body: "", level: 1 },
      { title: "분류", body: "", level: 2 },
      { title: "파이프라인", body: "", level: 2 },
      { title: "기업 정보", body: "", level: 1 },
    ]);
  });

  it("목표를 굵지 않은 문단으로 쓴 옛 소개는 그 모양 그대로", () => {
    const shape = roundTrip("프로젝트 소개", "소개\n\n**세부 목표:**\n\n1. 첫째\n\n2. 둘째");
    expect(shape.plainTitles).toBe(true);
    expect(shape.items.map((i) => i.title)).toEqual(["첫째", "둘째"]);
  });

  it("주제 구역: 굵은 주제 제목마다 문단·목록이 묶인다", () => {
    const shape = roundTrip("진행 프로세스", "**주제 1. 요약**\n\n설명\n\n- 한 일\n- 또 한 일\n\n**주제 2. 기업**\n\n- 끝");
    expect(shape.items).toEqual([
      { title: "요약", body: "설명\n\n- 한 일\n- 또 한 일", level: 1 },
      { title: "기업", body: "- 끝", level: 1 },
    ]);
  });

  it("PM 소회: 인용 질문 + 답", () => {
    const shape = roundTrip("PM 소회", "> 좋았던 점은?\n\n- 존중\n\n> 어려움은?\n\n답");
    expect(shape.numbering).toBeNull();
    expect(shape.items.map(({ title, body }) => ({ title, body }))).toEqual([
      { title: "좋았던 점은?", body: "- 존중" },
      { title: "어려움은?", body: "답" },
    ]);
  });

  it("빈 구역은 빈 항목 하나로 열고, 아무것도 안 쓰면 비어 있다", () => {
    const intro = splitSection("프로젝트 소개", "")!;
    expect(intro.items).toEqual([{ title: "", body: "", level: 1 }]);
    expect(joinSection("프로젝트 소개", intro)).toBe("");
    // 새 소개의 세부 목표는 "세부 목표:" 줄을 붙여 굵은 제목으로 쓴다
    expect(joinSection("프로젝트 소개", { ...intro, lead: "소개", items: [{ title: "목표", body: "설명", level: 1 }] })).toBe(
      "소개\n\n**세부 목표:**\n\n**1. 목표**\n\n설명",
    );
  });

  it("번호는 순서대로 새로 단다: 옮기거나 빼거나 하위로 바꾸면 다시 센다", () => {
    const shape = roundTrip("진행 프로세스", "**주제1. 가**\n\n**주제1-1. 나**\n\n**[추가 분석]**\n\n**주제2. 다**");
    expect(shape.numbering).toEqual({ word: "주제", gap: "" });
    expect(shape.items.map((i) => i.level)).toEqual([1, 2, 0, 1]);
    const [a, b, extra, c] = shape.items;
    expect(joinSection("진행 프로세스", { ...shape, items: [c!, a!, b!, extra!] })).toBe(
      "**주제1. 다**\n\n**주제2. 가**\n\n**주제2-1. 나**\n\n**[추가 분석]**",
    );
    expect(joinSection("진행 프로세스", { ...shape, items: [a!, { ...c!, level: 2 }] })).toBe("**주제1. 가**\n\n**주제1-1. 다**");
  });

  it("하위 항목은 위 항목에 묶여 같이 옮기고 빠진다", () => {
    const L = (t: string, level: 0 | 1 | 2) => ({ t, level });
    const items = [L("1", 1), L("1-1", 2), L("1-2", 2), L("2", 1), L("추가", 0)];
    const ts = (x: typeof items | null) => x?.map((i) => i.t);
    expect(ts(moveItem(items, 3, -1))).toEqual(["2", "1", "1-1", "1-2", "추가"]);
    expect(ts(moveItem(items, 0, 1))).toEqual(["2", "1", "1-1", "1-2", "추가"]);
    expect(ts(moveItem(items, 1, 1))).toEqual(["1", "1-2", "1-1", "2", "추가"]);
    expect(moveItem(items, 1, -1)).toBeNull(); // 하위 항목은 제 묶음 밖으로 못 나간다
    expect(moveItem(items, 2, 1)).toBeNull();
    expect(moveItem(items, 0, -1)).toBeNull();
    expect(ts(removeItem(items, 0))).toEqual(["2", "추가"]);
    expect(ts(removeItem(items, 1))).toEqual(["1", "1-2", "2", "추가"]);
    expect(ts(addSubItem(items, 0, L("새", 2)))).toEqual(["1", "1-1", "1-2", "새", "2", "추가"]);
    expect(ts(addSubItem(items, 3, L("새", 2)))).toEqual(["1", "1-1", "1-2", "2", "새", "추가"]);
  });

  it("제목 없는 위 항목도 내용 있는 하위 항목이 있으면 번호를 지킨다", () => {
    const shape = splitSection("프로젝트 소개", "")!;
    const items = [
      { title: "가", body: "", level: 1 as const },
      { title: "", body: "", level: 1 as const },
      { title: "나", body: "", level: 2 as const },
      { title: "", body: "", level: 2 as const },
    ];
    expect(joinSection("프로젝트 소개", { ...shape, items })).toBe("**세부 목표:**\n\n**1. 가**\n\n**2.**\n\n2-1. 나");
  });

  it("번호가 건너뛰거나 모양이 섞인 옛 소개는 제목을 쓴 그대로 둔다", () => {
    const skipped = roundTrip("성과 및 인사이트", "**주제 1. 가**\n\n**주제 3. 나**");
    expect(skipped.numbering).toBeNull();
    expect(skipped.items.map((i) => i.title)).toEqual(["주제 1. 가", "주제 3. 나"]);
    expect(roundTrip("성과 및 인사이트", "**주제1. 가**\n\n**2. 나**").numbering).toBeNull();
  });

  it("양식에 없는 구역·되돌릴 수 없는 모양은 나누지 않는다", () => {
    expect(splitSection("로드맵", "https://x/a.png")).toBeNull();
    expect(splitSection("프로젝트 소개", "소개\n\n**세부 목표:**\n\n- 목록부터")).toBeNull();
  });

  it("답을 안 쓴 PM 소회 질문은 승인 요청 전에 걸린다", () => {
    const base = [
      { title: "프로젝트 소개", body: "소개\n\n**세부 목표:**\n\n**1. 목표**" },
      { title: "진행 프로세스", body: "과정" },
      { title: "성과 및 인사이트", body: "결과" },
    ];
    expect(introProblems(["제목"], [...base, { title: "PM 소회", body: "> 질문\n\n답\n\n> 빈 질문" }])).toContain(
      '"PM 소회"에 답을 안 쓴 질문이 있어요.',
    );
    expect(introProblems(["제목"], [...base, { title: "PM 소회", body: "> 질문\n\n답" }])).toEqual([]);
  });
});

describe("syncProcess: 진행 프로세스가 세부 목표를 따라간다", () => {
  const intro = (goals: string) => `소개\n\n**세부 목표:**\n\n${goals}`;

  it("목표·하위 목표가 주제·하위 주제가 된다", () => {
    expect(syncProcess(intro("**1. 가**\n\n1-1. 나\n\n**2. 다**"), "")).toBe(
      "**주제 1. 가**\n\n**주제 1-1. 나**\n\n**주제 2. 다**",
    );
  });

  it("설명은 제목 따라, 제목을 고치면 자리 따라 간다", () => {
    const process = "**주제 1. 가**\n\n가 설명\n\n**주제 2. 다**\n\n다 설명";
    // 순서를 바꾸면 설명도 같이 옮겨 간다
    expect(syncProcess(intro("**1. 다**\n\n**2. 가**"), process)).toBe("**주제 1. 다**\n\n다 설명\n\n**주제 2. 가**\n\n가 설명");
    // 제목을 고쳐도 설명이 남는다
    expect(syncProcess(intro("**1. 가**\n\n**2. 라**"), process)).toBe("**주제 1. 가**\n\n가 설명\n\n**주제 2. 라**\n\n다 설명");
    // 목표를 빼면 그 주제도 빠진다
    expect(syncProcess(intro("**1. 다**"), process)).toBe("**주제 1. 다**\n\n다 설명");
  });

  it("옛 번호 모양·번호 없는 항목은 지킨다", () => {
    expect(syncProcess(intro("**1. 가**"), "**주제1. 가**\n\n설명\n\n**[추가 분석]**\n\n더")).toBe(
      "**주제1. 가**\n\n설명\n\n**[추가 분석]**\n\n더",
    );
  });

  it("이미 같은 구조이거나 비어 있으면 따라가는 것으로 본다", () => {
    expect(processFollowsGoals(intro("**1. 가**"), "")).toBe(true);
    expect(processFollowsGoals(intro("**1. 가**"), "**주제 1. 가**\n\n설명")).toBe(true);
    expect(processFollowsGoals(intro("**1. 가**"), "**주제 1. 다른 제목**\n\n설명")).toBe(false);
    expect(syncProcess("목표 없이 쓴 소개", "")).not.toBeNull(); // 빈 목표 = 빈 진행 프로세스
    expect(syncProcess("**세부 목표:**\n\n- 목록부터", "")).toBeNull();
  });

  it("세부 목표가 비면 승인 요청 전에 걸린다", () => {
    const rest = [
      { title: "진행 프로세스", body: "과정" },
      { title: "성과 및 인사이트", body: "결과" },
      { title: "PM 소회", body: "> 질문\n\n답" },
    ];
    expect(introProblems(["제목"], [{ title: "프로젝트 소개", body: "소개만" }, ...rest])).toContain(
      '"세부 목표"를 하나 이상 써 주세요.',
    );
    expect(introProblems(["제목"], [{ title: "프로젝트 소개", body: intro("**1. 가**") }, ...rest])).toEqual([]);
  });
});

describe("PM 소회 고정 질문", () => {
  it("기업명 받침에 따라 과/와를 고른다", () => {
    const pick = (n: string) => withGwaWa(n).slice(n.length);
    expect(["코인원", "세타원", "NH투자증권", "두잇", "프립", "데이블"].map(pick)).toEqual(["과", "과", "과", "과", "과", "과"]);
    expect(["더브이씨", "트이다", "슈퍼센트", "볼라", "모드하우스"].map(pick)).toEqual(["와", "와", "와", "와", "와"]);
    expect(["S-OIL", "ScatterLab", "Marketap", "Dable", "365mc"].map(pick)).toEqual(["과", "과", "과", "과", "과"]);
    expect(["THE VC", "ABetter", "Kooky", "Supercent2"].map(pick)).toEqual(["와", "와", "와", "와"]);
  });

  it("질문 넷으로 맞추고 답은 순서대로 옮긴다. 이름이 없으면 '이 프로젝트를'", () => {
    const old = "> 이 프로젝트를 진행하며 좋았던 점은?\n\n답1\n\n> 어려움?\n\n답2\n\n> 인사이트?\n\n답3";
    const fixed = fixPm(old, "코인원");
    const q = pmQuestions("코인원");
    expect(q[0]).toBe("코인원과 프로젝트를 진행하며 좋았던 점은 무엇인가요?");
    expect(fixed).toBe(`> ${q[0]}\n\n답1\n\n> ${q[1]}\n\n답2\n\n> ${q[2]}\n\n답3\n\n> ${q[3]}`);
    expect(fixPm(fixed, "코인원")).toBe(fixed);
    expect(pmQuestions("")[0]).toBe("이 프로젝트를 진행하며 좋았던 점은 무엇인가요?");
    expect(fixPm("", "더브이씨").split("\n\n")).toEqual(pmQuestions("더브이씨").map((x) => `> ${x}`));
  });

  it("미리보기용 기록도 고정 질문으로(기업명은 한글 → 영문 → 목록 이름)", () => {
    const rec = {
      label: "26-2Q | 더브이씨",
      nameKo: null,
      nameEn: null,
      blocks: [
        { type: "heading" as const, text: "PM 소회" },
        { type: "text" as const, text: "프로젝트를 진행하며 좋았던 점은 무엇인가요?", quote: true as const },
        { type: "text" as const, text: "답" },
      ],
    };
    const out = withFixedPm(rec);
    expect(out.blocks[1]).toEqual({ type: "text", text: "더브이씨와 프로젝트를 진행하며 좋았던 점은 무엇인가요?", quote: true });
    expect(out.blocks[2]).toEqual({ type: "text", text: "답" });
    expect(withFixedPm(out)).toBe(out);
    expect(withFixedPm({ ...rec, blocks: [] }).blocks).toEqual([]);
  });

  it("다섯째부터의 답은 넷째 답 뒤에 붙는다", () => {
    const body = ["a", "b", "c", "d", "e"].map((x) => `> 질문 ${x}\n\n${x}`).join("\n\n");
    expect(fixPm(body, "볼라").endsWith("d\n\ne")).toBe(true);
  });
});
