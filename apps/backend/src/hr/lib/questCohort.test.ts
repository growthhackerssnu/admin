import { beforeEach, describe, expect, it, vi } from "vitest";

// deleteCohort: 지난 기수는 막고, 새 기수는 퀘스트·첨부를 지우고, 다시 불러도 괜찮다.
const db = { questDraft: { findMany: vi.fn() }, $queryRaw: vi.fn() };
const remove = vi.fn(async (_paths: string[]) => ({ error: null }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("./profileImage", () => ({ getStorageAdminClient: () => ({ storage: { from: () => ({ remove }) } }) }));
vi.mock("./quests", async (orig) => ({
  ...(await orig<typeof import("./quests")>()),
  listQuests: async () => [{ cohort: 20, kind: "서류", files: [{ id: "drive-20" }] }, { cohort: 21, kind: "서류", files: [{ id: "up-21" }] }],
}));
const { deleteCohort } = await import("./questDrafts");

beforeEach(() => {
  vi.clearAllMocks();
  db.questDraft.findMany.mockResolvedValue([{ driveFileId: "up-21" }, { driveFileId: null }]);
});

describe("deleteCohort", () => {
  it("드라이브 자료가 있는 지난 기수는 지우지 않는다", async () => {
    await expect(deleteCohort(20)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it("새 기수(드라이브엔 앱에서 올린 파일만)는 퀘스트와 첨부를 지우고 드라이브에 올린 수를 알려 준다", async () => {
    db.$queryRaw.mockResolvedValue([
      { attachments: [{ path: "drafts/a/1.png" }], drive_file_id: "up-21" },
      { attachments: [], drive_file_id: null },
    ]);
    expect(await deleteCohort(21)).toEqual({ cohort: 21, deleted: 2, uploadedToDrive: 1 });
    expect(remove).toHaveBeenCalledWith(["drafts/a/1.png"]);
  });

  it("이미 비었으면 deleted: 0(멱등)", async () => {
    db.$queryRaw.mockResolvedValue([]);
    expect(await deleteCohort(22)).toEqual({ cohort: 22, deleted: 0, uploadedToDrive: 0 });
    expect(remove).not.toHaveBeenCalled();
  });
});
