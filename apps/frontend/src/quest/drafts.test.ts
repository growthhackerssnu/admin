import { describe, expect, it } from "vitest";
import type { QuestDraftSummary, QuestFile, QuestGroup } from "../hr/lib/api";
import { cohortsOf, importCandidates, importSource, isShownByDefault, mergeBoard, nextCohort, pastCohortsOf, resolveAttachment } from "./drafts";

const file = (id: string, over: Partial<QuestFile> = {}): QuestFile => ({
  id,
  name: `${id}.pdf`,
  mimeType: "application/pdf",
  modifiedTime: "2026-01-01T00:00:00Z",
  path: "",
  track: "DA",
  type: "서류 문제",
  title: id,
  final: true,
  ...over,
});

const draft = (id: string, over: Partial<QuestDraftSummary> = {}): QuestDraftSummary => ({
  id,
  cohort: 21,
  stage: "서류",
  track: "DA",
  type: "서류 문제",
  title: `앱 ${id}`,
  status: "draft",
  basedOnFileId: null,
  driveFileId: null,
  updatedAt: "2026-11-29T00:00:00Z",
  updatedByName: "홍길동",
  ...over,
});

const groups: QuestGroup[] = [
  { cohort: 20, kind: "서류", files: [file("a20"), file("b20", { track: "DS" }), file("old20", { final: false })] },
  { cohort: 20, kind: "면접", files: [file("i20", { type: "면접 문제" })] },
  { cohort: 19, kind: "서류", files: [file("a19"), file("up", { track: "공통" })] },
];

describe("mergeBoard", () => {
  it("앱 작성 퀘스트를 기수·단계 칸에 넣고, 새 기수면 묶음을 만든다", () => {
    const board = mergeBoard(groups, [draft("d1"), draft("d2", { stage: "면접", status: "done", type: "면접 대본", track: "공통" })]);
    expect(board.map((g) => `${g.cohort}${g.kind}`)).toEqual(["21서류", "21면접", "20서류", "20면접", "19서류"]);
    const d2 = board[1]!.files[0]!;
    expect(d2).toMatchObject({ id: "draft:d2", track: "공통", type: "면접 대본", final: true, cohort: 21 });
    expect(board[0]!.files[0]!.final).toBe(false); // 작성 중은 최종본이 아니다
    expect(board[0]!.files.every(isShownByDefault)).toBe(true); // 그래도 기본 화면에 보인다
  });

  it("드라이브에 올린 앱 작성 퀘스트는 드라이브 쪽 사본을 숨긴다", () => {
    const board = mergeBoard(groups, [draft("d", { cohort: 19, driveFileId: "up" })]);
    const g19 = board.find((g) => g.cohort === 19)!;
    expect(g19.files.map((f) => f.id)).toEqual(["a19", "draft:d"]);
  });
});

describe("기수 목록", () => {
  it("드라이브·앱·방금 추가한 기수를 합쳐 최신부터, 다음 기수는 가장 큰 기수 + 1", () => {
    const board = mergeBoard(groups, []);
    expect(cohortsOf(board, [21, 20])).toEqual([21, 20, 19]);
    expect(nextCohort(cohortsOf(board))).toBe(21);
    expect(nextCohort([])).toBe(1);
  });
});

describe("importCandidates", () => {
  it("이전 기수의 같은 단계 최종본만, 같은 칸 → 같은 트랙 → 최근 기수 순", () => {
    const board = mergeBoard(groups, [draft("prev", { cohort: 20, status: "done", track: "DS" }), draft("wip", { cohort: 20 })]);
    const ids = importCandidates(board, { cohort: 21, stage: "서류", track: "DS", type: "서류 문제" }).map((f) => f.id);
    expect(ids).toEqual(["draft:prev", "b20", "a20", "a19", "up"]); // 같은 점수·기수는 제목순
    // 작업본(old20)·작성 중(wip)·면접·이후 기수는 빠진다
    expect(importCandidates(board, { cohort: 20, stage: "서류", track: "DA", type: "서류 문제" }).map((f) => f.id)).toEqual(["a19", "up"]);
  });

  it("앱 작성 퀘스트는 basedOnDraftId, 드라이브 파일은 basedOnFileId로 가져온다", () => {
    const [item] = mergeBoard([], [draft("x", { status: "done" })])[0]!.files;
    expect(importSource(item!)).toEqual({ basedOnDraftId: "x" });
    expect(importSource({ ...file("f"), cohort: 20 })).toEqual({ basedOnFileId: "f" });
  });
});

describe("resolveAttachment", () => {
  it("att:<id>만 서명 URL로 바꾼다", () => {
    const urls = new Map([["a1", "https://signed/a1"]]);
    expect(resolveAttachment("att:a1", urls)).toBe("https://signed/a1");
    expect(resolveAttachment("att:zz", urls)).toBe("");
    expect(resolveAttachment("https://x.io", urls)).toBeNull();
  });
});

describe("pastCohortsOf", () => {
  it("드라이브 파일이 있는 기수만 지난 기수, 앱에서 쓰고 드라이브에 올린 것만 있는 기수는 새 기수", () => {
    const board = mergeBoard([...groups, { cohort: 21, kind: "서류", files: [file("up21")] }], [draft("d1"), draft("d2", { cohort: 21, driveFileId: "up21" })]);
    expect([...pastCohortsOf(board)].sort()).toEqual([19, 20]);
  });
});
