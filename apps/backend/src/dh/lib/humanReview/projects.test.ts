import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => {
  // createProject는 Notion을 만들기 전에 prisma로, 트랜잭션 안에서 tx로 같은 확인을 한다.
  const checks = {
    company: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn() },
    outreach: { findUnique: vi.fn() },
    member: { findFirst: vi.fn() },
    contact: { findFirst: vi.fn() },
  };
  return {
    member: { id: "lead-1", role: "acting", opsRoles: [{ opsRole: "external_lead" }] } as Record<string, unknown>,
    idempotency: vi.fn(),
    replay: vi.fn(),
    notion: {
      createProjectPage: vi.fn(), archiveProjectPage: vi.fn(), readProjectPage: vi.fn(), updateProjectPage: vi.fn(),
      findCompanyPage: vi.fn(), writeCompanyIndustry: vi.fn(),
    },
    invalidate: vi.fn(),
    adopt: vi.fn(),
    prisma: { ...checks, pastProject: { findUnique: vi.fn(), updateMany: vi.fn() }, sentMessage: { findFirst: vi.fn() } },
    tx: { ...checks, pastProject: { create: vi.fn(), findUniqueOrThrow: vi.fn(), updateMany: vi.fn() } },
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/dh/lib/listup/apiHandler", () => ({
  withListupApiHandler: (handler: (...args: unknown[]) => unknown) =>
    (req: unknown, context: { params: unknown }) => handler(req, { member: mocks.member, params: context.params }),
}));
vi.mock("@/dh/lib/idempotency", () => ({ withIdempotency: mocks.idempotency, readIdempotentResult: mocks.replay }));
vi.mock("@/hr/lib/projectNotion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hr/lib/projectNotion")>()),
  ...mocks.notion,
  notionErrorMessage: () => "노션 오류",
}));
vi.mock("@/hr/lib/whitepapers", () => ({ invalidateWhitepaperList: mocks.invalidate }));
vi.mock("@/nut/lib/contracts", () => ({ adoptPlaceholder: mocks.adopt }));
vi.mock("@/hr/lib/peopleCache", () => ({ getPeopleList: async () => [{ notionPageId: "person-1" }] }));

import { GET, POST } from "../../../../app/api/v1/projects/route";
import { PATCH } from "../../../../app/api/v1/projects/[projectId]/route";
import { canEditProject, updateProject } from "@/dh/lib/projects";

const now = new Date("2026-10-03T00:00:00Z");
const row = (extra: Record<string, unknown> = {}) => ({
  id: "p-1", companyId: "c-1", title: "신규 프로젝트", year: 2027, quarter: 1, status: "in_progress", summary: null,
  ownerId: null, contactId: null, resultUrl: null, sourceOutreachId: null, version: 1, createdAt: now, updatedAt: now, ...extra,
});
const create = (body: Record<string, unknown> = {}) => POST(new NextRequest("https://api.example.test/api/v1/projects", {
  method: "POST",
  headers: { "Content-Type": "application/json", "Idempotency-Key": "k-1" },
  body: JSON.stringify({ company: { id: "c-1" }, title: "신규 프로젝트", year: 2027, quarter: 1, status: "in_progress", ...body }),
}), { params: {} });
const patch = (body: Record<string, unknown>) => PATCH(new NextRequest("https://api.example.test/api/v1/projects/p-1", {
  method: "PATCH",
  headers: { "Content-Type": "application/json", "Idempotency-Key": "k-2" },
  body: JSON.stringify(body),
}), { params: { projectId: "p-1" } });

const source = (extra: Record<string, unknown> = {}) => ({
  id: "o-1", companyId: "c-1", version: 4, outcomeStatus: "won", sourcedProject: null,
  acquisitionRound: { targetQuarter: { year: 2027, quarter: 1 } }, ...extra,
});

describe("POST /projects", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.member = { id: "lead-1", role: "acting", opsRoles: [{ opsRole: "external_lead" }] };
    mocks.idempotency.mockImplementation(async (_req, _member, _route, _payload, handler) => handler(mocks.tx));
    mocks.tx.company.findUnique.mockResolvedValue({ id: "c-1", name: "알파", aliases: [] });
    mocks.tx.company.findMany.mockResolvedValue([]);
    mocks.tx.pastProject.create.mockImplementation(async ({ data }) => row(data));
    mocks.notion.createProjectPage.mockResolvedValue({ id: "np-1", url: "https://notion.so/np-1", templateCopied: true });
    mocks.notion.archiveProjectPage.mockResolvedValue(undefined);
    mocks.prisma.pastProject.findUnique.mockResolvedValue({ id: "p-1", companyId: "c-1" });
    mocks.invalidate.mockResolvedValue(undefined);
    mocks.adopt.mockResolvedValue(false);
    mocks.notion.findCompanyPage.mockResolvedValue({ property: "기업", pageId: "cp-1", created: false });
    mocks.notion.writeCompanyIndustry.mockResolvedValue(null);
  });

  it("links the Notion 기업 relation to the company page and adds 산업 분류 there", async () => {
    mocks.tx.company.findUnique.mockResolvedValue({ id: "c-1", name: "알파", aliases: ["Alpha"] });
    await create({ industry: ["핀테크"], technology: ["AI"] });
    expect(mocks.notion.findCompanyPage).toHaveBeenCalledWith(["알파", "Alpha"], true);
    expect(mocks.notion.createProjectPage).toHaveBeenCalledWith(expect.objectContaining({
      company: { property: "기업", pageId: "cp-1", created: false }, technology: ["AI"],
    }), undefined);
    expect(mocks.notion.writeCompanyIndustry).toHaveBeenCalledWith("cp-1", ["핀테크"], true, undefined);
    expect(mocks.tx.pastProject.create).toHaveBeenCalledWith({ data: expect.objectContaining({ industryCategory: "핀테크" }) });
  });

  it("keeps 산업 분류 on the company: every project row of it follows the company's value", async () => {
    mocks.notion.writeCompanyIndustry.mockResolvedValue(["금융", "핀테크"]);
    await create({ industry: ["핀테크"], industryRemoved: ["커머스"] });
    expect(mocks.notion.writeCompanyIndustry).toHaveBeenCalledWith("cp-1", ["핀테크"], true, ["커머스"]);
    expect(mocks.prisma.pastProject.updateMany).toHaveBeenCalledWith({ where: { companyId: "c-1" }, data: { industryCategory: "금융, 핀테크" } });
  });

  it("moves a same-name dummy's income plan to the new project, and survives its failure", async () => {
    mocks.adopt.mockRejectedValue(new Error("nut down"));
    await create({ memberIds: ["person-1"], pmIds: ["person-1"] });
    expect(mocks.adopt).toHaveBeenCalledWith("p-1", { side: false, memberCount: 1 });
    expect(mocks.invalidate).toHaveBeenCalled();
  });

  it("passes the uploaded thumbnail to the Notion page and rejects ids that aren't upload ids", async () => {
    const imageId = "3f2b8c1e-5a47-4d0e-9a51-0c6a1b2d3e4f";
    await create({ imageId });
    expect(mocks.notion.createProjectPage).toHaveBeenCalledWith(expect.anything(), imageId);
    await expect(create({ imageId: "../x" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("still creates the project when the company page lookup fails", async () => {
    mocks.notion.findCompanyPage.mockRejectedValue(new Error("no access"));
    await create();
    expect(mocks.notion.createProjectPage).toHaveBeenCalledWith(expect.not.objectContaining({ company: expect.anything() }), undefined);
    expect(mocks.tx.pastProject.create).toHaveBeenCalled();
  });

  it("only the external lead or an admin can register", async () => {
    mocks.member = { id: "m-1", role: "acting", opsRoles: [{ opsRole: "external_member" }] };
    await expect(create()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("goes through the single creation path: Notion page first, then the row linked by notionPageId", async () => {
    await create();
    expect(mocks.notion.createProjectPage).toHaveBeenCalledWith(expect.objectContaining({
      name: "알파 (27.1Q)", quarter: "27-1Q", oneLiner: "신규 프로젝트",
    }), undefined);
    expect(mocks.tx.pastProject.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ notionPageId: "np-1", notionUrl: "https://notion.so/np-1" }),
    });
    expect(mocks.notion.archiveProjectPage).not.toHaveBeenCalled();
    expect(mocks.invalidate).toHaveBeenCalled();
  });

  it("archives the just-created Notion page when the DB write fails", async () => {
    mocks.tx.pastProject.create.mockRejectedValue(new Error("db down"));
    await expect(create()).rejects.toThrow("db down");
    expect(mocks.notion.archiveProjectPage).toHaveBeenCalledWith("np-1");
  });

  it("archives the page when an idempotent race returned another request's response and our row is gone", async () => {
    mocks.prisma.pastProject.findUnique.mockResolvedValue(null);
    await create();
    expect(mocks.notion.archiveProjectPage).toHaveBeenCalledWith("np-1");
  });

  it("writes nothing to the DB when Notion fails", async () => {
    mocks.notion.createProjectPage.mockRejectedValue(Object.assign(new Error("x"), { code: "validation_error" }));
    await expect(create()).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE", message: "노션 오류" });
    expect(mocks.idempotency).not.toHaveBeenCalled();
  });

  it("replays a retried key without creating another Notion page", async () => {
    mocks.replay.mockResolvedValue({ status: 201, body: { data: { id: "p-1" } } });
    expect(await create()).toMatchObject({ status: 201 });
    expect(mocks.notion.createProjectPage).not.toHaveBeenCalled();
  });

  it("saves a manually entered past project for an existing company with the registrant recorded and no source", async () => {
    const result = await create({ summary: "요약" });
    expect(result).toMatchObject({ status: 201, body: { data: { companyId: "c-1", status: "in_progress", version: 1 } } });
    expect(mocks.tx.pastProject.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ companyId: "c-1", status: "in_progress", createdById: "lead-1", updatedById: "lead-1", sourceOutreachId: null }),
    });
  });

  it("requires a status, a title and a quarter, and rejects non-http result links", async () => {
    await expect(create({ status: undefined })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(create({ title: "  " })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(create({ quarter: 5 })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(create({ resultUrl: "javascript:alert(1)" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(mocks.tx.pastProject.create).not.toHaveBeenCalled();
  });

  it("never merges a new company into one with the same name and returns the candidates", async () => {
    mocks.tx.company.findMany.mockResolvedValue([{ id: "c-9", name: "Alpha" }]);
    await expect(create({ company: { name: "alpha" } })).rejects.toMatchObject({
      code: "ALREADY_EXISTS", details: { candidateCompanyIds: ["c-9"] },
    });
    expect(mocks.tx.company.create).not.toHaveBeenCalled();
    expect(mocks.tx.company.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { name: { equals: "alpha", mode: "insensitive" } },
    }));
  });

  it("creates a new company and its project together when the name is free", async () => {
    mocks.tx.company.create.mockResolvedValue({ id: "c-new" });
    await create({ company: { name: "새 기업", description: "설명" } });
    expect(mocks.tx.company.create).toHaveBeenCalledWith({ data: { name: "새 기업", product: "설명" } });
    expect(mocks.tx.pastProject.create).toHaveBeenCalledWith({ data: expect.objectContaining({ companyId: "c-new" }) });
  });

  it("rejects a contact that belongs to another company", async () => {
    mocks.tx.contact.findFirst.mockResolvedValue(null);
    await expect(create({ contactId: "contact-x" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(mocks.tx.contact.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "contact-x", companyId: "c-1" } }));
  });

  describe("from a won outreach", () => {
    const fromSource = (body: Record<string, unknown> = {}) => create({ sourceOutreachId: "o-1", expectedSourceOutreachVersion: 4, ...body });

    it("links the source and keeps the won outreach's quarter", async () => {
      mocks.tx.outreach.findUnique.mockResolvedValue(source());
      await fromSource();
      expect(mocks.tx.pastProject.create).toHaveBeenCalledWith({ data: expect.objectContaining({ sourceOutreachId: "o-1" }) });
    });

    it("needs the source version", async () => {
      await expect(create({ sourceOutreachId: "o-1" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    });

    it("refuses an outreach that is not won, was edited, or belongs to another company", async () => {
      mocks.tx.outreach.findUnique.mockResolvedValue(source({ outcomeStatus: "pending" }));
      await expect(fromSource()).rejects.toMatchObject({ code: "STATE_CONFLICT" });
      mocks.tx.outreach.findUnique.mockResolvedValue(source({ version: 5 }));
      await expect(fromSource()).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
      mocks.tx.outreach.findUnique.mockResolvedValue(source({ companyId: "c-2" }));
      await expect(fromSource()).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
      expect(mocks.tx.pastProject.create).not.toHaveBeenCalled();
    });

    it("refuses a progress quarter that differs from the won outreach's target quarter", async () => {
      mocks.tx.outreach.findUnique.mockResolvedValue(source());
      await expect(fromSource({ quarter: 3 })).rejects.toMatchObject({ code: "VALIDATION_ERROR", details: { expectedQuarter: 1 } });
    });

    it("trusts the typed quarter when an old won outreach has no round to compare with", async () => {
      mocks.tx.outreach.findUnique.mockResolvedValue(source({ acquisitionRound: null }));
      await fromSource({ quarter: 3 });
      expect(mocks.tx.pastProject.create).toHaveBeenCalled();
    });

    it("reports the existing project instead of creating a second one for the same source", async () => {
      mocks.tx.outreach.findUnique.mockResolvedValue(source({ sourcedProject: { id: "p-existing" } }));
      await expect(fromSource()).rejects.toMatchObject({ code: "ALREADY_EXISTS", details: { projectId: "p-existing" } });
      expect(mocks.tx.pastProject.create).not.toHaveBeenCalled();
    });
  });
});

describe("PATCH /projects/:id", () => {
  const existing = (extra: Record<string, unknown> = {}) => ({ ...row(), sourceOutreach: null, ...extra });

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.member = { id: "lead-1", role: "acting", opsRoles: [{ opsRole: "external_lead" }] };
    mocks.idempotency.mockImplementation(async (_req, _member, _route, _payload, handler) => handler(mocks.tx));
    mocks.prisma.pastProject.findUnique.mockResolvedValue({ id: "p-1" });
    mocks.tx.pastProject.findUniqueOrThrow
      .mockResolvedValueOnce(existing())
      .mockResolvedValue(row({ version: 2, status: "completed" }));
    mocks.tx.pastProject.updateMany.mockResolvedValue({ count: 1 });
  });

  it("is lead-only and needs at least one field", async () => {
    await expect(patch({ expectedVersion: 1 })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    mocks.member = { id: "m-1", role: "acting", opsRoles: [{ opsRole: "external_member" }] };
    await expect(patch({ expectedVersion: 1, status: "completed" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("returns 404 for an unknown project", async () => {
    mocks.prisma.pastProject.findUnique.mockResolvedValue(null);
    await expect(patch({ expectedVersion: 1, status: "completed" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("updates conditionally on the version and records the editor", async () => {
    const result = await patch({ expectedVersion: 1, status: "completed" });
    expect(result).toMatchObject({ status: 200, body: { data: { version: 2, status: "completed" } } });
    expect(mocks.tx.pastProject.updateMany).toHaveBeenCalledWith({
      where: { id: "p-1", version: 1 },
      data: { status: "completed", updatedById: "lead-1", version: { increment: 1 } },
    });
  });

  it("conflicts when the project changed since it was read, before or during the write", async () => {
    await expect(patch({ expectedVersion: 9, status: "completed" })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    mocks.tx.pastProject.findUniqueOrThrow.mockReset().mockResolvedValue(existing());
    mocks.tx.pastProject.updateMany.mockResolvedValue({ count: 0 });
    await expect(patch({ expectedVersion: 1, status: "completed" })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
  });

  it("will not move a project that came from a won outreach to another quarter", async () => {
    mocks.tx.pastProject.findUniqueOrThrow.mockReset().mockResolvedValue(existing({
      sourceOutreachId: "o-1", sourceOutreach: { acquisitionRound: { targetQuarter: { year: 2027, quarter: 1 } } },
    }));
    await expect(patch({ expectedVersion: 1, quarter: 2 })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(mocks.tx.pastProject.updateMany).not.toHaveBeenCalled();
  });

  it("does not accept the company or the source in a patch", async () => {
    await expect(patch({ expectedVersion: 1, companyId: "c-2" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(patch({ expectedVersion: 1, sourceOutreachId: "o-9" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});

describe("GET /projects?notionPageId", () => {
  const get = (query = "?notionPageId=n-1") =>
    GET(new NextRequest(`https://api.example.test/api/v1/projects${query}`), { params: {} }) as unknown as Promise<{ body: { data: unknown } }>;

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.member = { id: "m-1", role: "acting", opsRoles: [{ opsRole: "external_member" }] };
  });

  it("links the whitepaper to its company by Notion page id and returns the last contact", async () => {
    mocks.prisma.pastProject.findUnique.mockResolvedValue({ company: { id: "c-1", name: "데이블", canonicalDomain: "dable.io", websiteUrl: null, emailDomains: [], _count: { pastProjects: 2 } } });
    mocks.prisma.sentMessage.findFirst.mockResolvedValue({
      sentAt: now, outreach: { outcomeStatus: "rejected", owner: { displayName: "김대협" } },
    });
    const result = await get();
    expect(mocks.prisma.pastProject.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { notionPageId: "n-1" } }));
    expect(result.body.data).toEqual({
      company: { id: "c-1", name: "데이블", domain: "dable.io" },
      projectCount: 2,
      lastContact: { sentAt: now.toISOString(), outcomeStatus: "rejected", ownerName: "김대협" },
    });
  });

  it("returns null when no DH project row carries that page id", async () => {
    mocks.prisma.pastProject.findUnique.mockResolvedValue(null);
    expect((await get()).body.data).toBeNull();
  });

  it("alumni and non-external members cannot read DH history", async () => {
    mocks.member = { id: "a-1", role: "alumni", opsRoles: [] };
    await expect(get()).rejects.toMatchObject({ code: "FORBIDDEN" });
    mocks.member = { id: "m-2", role: "acting", opsRoles: [{ opsRole: "pr_member" }] };
    await expect(get()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("requires notionPageId", async () => {
    await expect(get("")).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});

describe("프로젝트 상세에서 사람 연결·수정(updateProject)", () => {
  const page = { id: "np-1", name: "알파 (26.4Q)", pmIds: ["pm-1"], memberIds: ["pm-1", "m-1"], companyIds: ["cp-1"] };
  const acting = (...roles: string[]) => ({ id: "x", role: "acting", opsRoles: roles.map((opsRole) => ({ opsRole })) }) as never;

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.notion.readProjectPage.mockResolvedValue(page);
    mocks.notion.updateProjectPage.mockResolvedValue(undefined);
    mocks.prisma.pastProject.updateMany.mockResolvedValue({ count: 1 });
    mocks.invalidate.mockResolvedValue(undefined);
  });

  it("lets admins, the external lead and acting members on the project edit; not alumni or outsiders", () => {
    expect(canEditProject({ role: "admin", opsRoles: [] }, null, page)).toBe(true);
    expect(canEditProject(acting("external_lead"), null, page)).toBe(true);
    expect(canEditProject(acting(), "m-1", page)).toBe(true);
    expect(canEditProject(acting("external_member"), "other", page)).toBe(false);
    expect(canEditProject({ role: "alumni", opsRoles: [] }, "m-1", page)).toBe(false);
  });

  it("writes people back to Notion, keeping PMs in 참여인원, and refreshes caches", async () => {
    await updateProject("np-1", { pmIds: ["person-1"] }, acting("external_lead"), null);
    expect(mocks.notion.updateProjectPage).toHaveBeenCalledWith("np-1", expect.objectContaining({ pmIds: ["person-1"], memberIds: page.memberIds }));
    expect(mocks.prisma.pastProject.updateMany).not.toHaveBeenCalled();
    expect(mocks.invalidate).toHaveBeenCalled();
  });

  it("renames the page and syncs the DB row when the quarter changes", async () => {
    await updateProject("np-1", { year: 2027, quarter: 1, oneLiner: "새 한 줄" }, acting("external_lead"), null);
    expect(mocks.notion.updateProjectPage).toHaveBeenCalledWith("np-1", expect.objectContaining({ name: "알파 (27.1Q)", quarter: "27-1Q", oneLiner: "새 한 줄" }));
    expect(mocks.prisma.pastProject.updateMany).toHaveBeenCalledWith({
      where: { notionPageId: "np-1" },
      data: expect.objectContaining({ title: "새 한 줄", year: 2027, quarter: 1 }),
    });
  });

  it("refuses strangers and people outside the 그핵드인 list without touching Notion", async () => {
    await expect(updateProject("np-1", { pmIds: [] }, acting(), "other")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(updateProject("np-1", { memberIds: ["ghost"] }, acting("external_lead"), null)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(mocks.notion.updateProjectPage).not.toHaveBeenCalled();
  });

  it("replaces 산업 분류 on the linked company page and mirrors it on the DB row", async () => {
    await updateProject("np-1", { industry: ["커머스", "AI"] }, acting("external_lead"), null);
    expect(mocks.notion.findCompanyPage).not.toHaveBeenCalled();
    expect(mocks.notion.writeCompanyIndustry).toHaveBeenCalledWith("cp-1", ["커머스", "AI"], false);
    expect(mocks.prisma.pastProject.updateMany).toHaveBeenCalledWith({
      where: { notionPageId: "np-1" },
      data: expect.objectContaining({ industryCategory: "커머스, AI" }),
    });
  });

  it("links an old page without 기업 relation using the DB row's company (or the title)", async () => {
    mocks.notion.readProjectPage.mockResolvedValue({ ...page, companyIds: [] });
    mocks.prisma.pastProject.findUnique.mockResolvedValue({ company: { name: "알파 주식회사", aliases: [] } });
    mocks.notion.findCompanyPage.mockResolvedValue({ property: "기업", pageId: "cp-9", created: true });
    await updateProject("np-1", { oneLiner: "x" }, acting("external_lead"), null);
    expect(mocks.notion.findCompanyPage).toHaveBeenCalledWith(["알파 주식회사"], true);
    expect(mocks.notion.updateProjectPage).toHaveBeenCalledWith("np-1", expect.objectContaining({ company: expect.objectContaining({ pageId: "cp-9" }) }));
    mocks.prisma.pastProject.findUnique.mockResolvedValue(null);
    await updateProject("np-1", { oneLiner: "x" }, acting("external_lead"), null);
    expect(mocks.notion.findCompanyPage).toHaveBeenLastCalledWith(["알파"], true);
  });

  it("turns Notion failures into a Korean 503", async () => {
    mocks.notion.updateProjectPage.mockRejectedValue(new Error("boom"));
    await expect(updateProject("np-1", { oneLiner: "x" }, acting("external_lead"), null)).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE", message: "노션 오류" });
  });
});
