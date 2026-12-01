import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../../../lib/supabase", () => ({
  supabase: { auth: { getSession: vi.fn() } },
}));
import { LiveHistoryRepository } from "./liveHistoryRepository";
import { PreviewHistoryRepository } from "./historyRepository";
import type { HumanReviewTransport } from "./humanReviewApi";

const query = { query: "", owner: "all", industry: "all", focus: null };

describe("live pipeline board", () => {
  it("maps filters to the API and fills missing descriptions", async () => {
    const request = vi.fn(async () => ({
      data: {
        stages: [
          {
            stage: "contacted",
            count: 1,
            hasMore: false,
            cards: [{ id: "c1", name: "기업", description: null, stage: "contacted" }],
          },
        ],
        summary: { projects: 0, active: 1, recontact: 0 },
        industries: [],
      },
    }));
    const repo = new LiveHistoryRepository({ request } as unknown as HumanReviewTransport);
    const board = await repo.loadPipeline({
      query: " 루프 ",
      owner: "m-1",
      industry: "커머스",
      focus: "recontact",
      stage: "won",
      offset: 30,
    });
    const url = new URL(`https://x${(request.mock.calls[0] as unknown[])[0]}`);
    expect(url.pathname).toBe("/pipeline");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      limit: "30", query: "루프", ownerId: "m-1", industry: "커머스", focus: "recontact", stage: "won", offset: "30",
    });
    expect(board.stages[0].cards[0].description).toBe("");

    await repo.movePipelineStage("c 1", null);
    expect(request).toHaveBeenLastCalledWith("/companies/c%201/pipeline-stage", "PATCH", { stage: null }, expect.any(String));
  });
});

describe("preview pipeline board", () => {
  beforeEach(() => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => values.set(k, v),
    });
  });
  const stageOf = async (repo: PreviewHistoryRepository, id: string) =>
    (await repo.loadPipeline(query)).stages.find((s) => s.cards.some((c) => c.id === id))?.stage;

  it("derives stages from records and keeps never-contacted companies off unless added", async () => {
    const repo = new PreviewHistoryRepository();
    expect(await stageOf(repo, "history-morningloop")).toBe("closed");
    expect(await stageOf(repo, "history-datawave")).toBe("discussing");
    expect(await stageOf(repo, "history-vc")).toBe("won");
    expect(await stageOf(repo, "history-legacy")).toBe("completed");
    expect(await stageOf(repo, "history-sparklab")).toBe("candidate");
  });

  it("stores a manual move and clears it when moved back to the record stage", async () => {
    const repo = new PreviewHistoryRepository();
    await repo.movePipelineStage("history-morningloop", "discussing");
    const board = await repo.loadPipeline(query);
    const card = board.stages.flatMap((s) => s.cards).find((c) => c.id === "history-morningloop")!;
    expect(card).toMatchObject({ stage: "discussing", autoStage: "closed" });
    expect(card.override).not.toBeNull();
    await repo.movePipelineStage("history-morningloop", null);
    expect(await stageOf(repo, "history-morningloop")).toBe("closed");
  });
});
