import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  member: { findFirst: vi.fn(), create: vi.fn() },
  peopleDirectory: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  profile: { create: vi.fn(), upsert: vi.fn() },
  $transaction: vi.fn(),
}));
const pagesCreate = vi.hoisted(() => vi.fn());
vi.mock("@/hr/lib/notionOptions", () => ({ ensurePeriodOption: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/portal/lib/notion", () => ({ getNotionClient: () => ({ pages: { create: pagesCreate, update: vi.fn() } }) }));
vi.mock("@/portal/lib/newMemberNotice", () => ({ notifyNewMember: vi.fn() }));
vi.mock("@/hr/lib/peopleCache", () => ({ invalidatePeople: vi.fn() }));
vi.mock("@/hr/lib/fieldOptions", () => ({ invalidateFieldOptions: vi.fn() }));
vi.mock("@/hr/lib/profileImage", () => ({
  getStorageAdminClient: () => ({ auth: { admin: { inviteUserByEmail: async () => ({ error: null }) } } }),
}));

import { inviteMembers } from "./registerMember";

const entry = {
  id: "d1", notionPageId: "p1", cohort: "20", cohortNormalized: "20", name: "홍길동", nameNormalized: "홍길동",
  knownEmail: "old@example.test", claimedByMemberId: null,
};

describe("회원 일괄 초대", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NOTION_PEOPLE_DATABASE_ID", "db");
    db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
    db.member.findFirst.mockResolvedValue(null);
    db.member.create.mockImplementation(async ({ data }) => ({ id: "m1", ...data }));
    db.peopleDirectory.findMany.mockResolvedValue([{ ...entry }]);
    pagesCreate.mockResolvedValue({ id: "new-page" });
  });

  it("명단에 있는 미가입자는 노션 페이지를 만들지 않고 연결한다", async () => {
    const [result] = await inviteMembers([{ email: "new@example.test", name: "홍 길동", cohort: 20 }]);
    expect(result).toMatchObject({ status: "invited", message: "기존 명단(20기 홍길동)에 연결했어요." });
    expect(pagesCreate).not.toHaveBeenCalled();
    expect(db.peopleDirectory.create).not.toHaveBeenCalled();
    expect(db.peopleDirectory.update.mock.calls[0]![0]).toMatchObject({
      where: { id: "d1", AND: { claimedByMemberId: null } }, data: { claimedByMemberId: "m1" },
    });
    expect(db.profile.upsert.mock.calls[0]![0].update).toEqual({});
  });

  it("명단에 없는 사람은 예전처럼 새로 만든다", async () => {
    const [result] = await inviteMembers([{ email: "new@example.test", name: "김철수", cohort: 20 }]);
    expect(result!.status).toBe("invited");
    expect(pagesCreate).toHaveBeenCalledOnce();
    expect(db.peopleDirectory.create).toHaveBeenCalledOnce();
  });

  it("같은 줄에 두 사람을 연결하지 않는다", async () => {
    await inviteMembers([
      { email: "x@example.test", name: "홍길동", cohort: 20 },
      { email: "y@example.test", name: "홍길동", cohort: 20 },
    ]);
    expect(db.peopleDirectory.update).toHaveBeenCalledOnce();
    expect(pagesCreate).toHaveBeenCalledOnce();
  });
});
