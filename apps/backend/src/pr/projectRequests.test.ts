import { describe, expect, it } from "vitest";
import type { PublicProjectRecord } from "@/hr/lib/publicProjects";
import { addRequest, canEditProjectRequest, canReviewProjectRequests, canWritePublicIntro, editRequest, requireSeenVersion, mergeRecord, pendingFor, reviewRequest, type ProjectRequest } from "./projectRequests";

const record = (notionPageId: string, label = "26-3Q | A"): PublicProjectRecord => ({
  notionPageId, sourceUrl: "", label, nameKo: null, nameEn: null, headline: [], thumbnailUrl: null, blocks: [],
});
const request = (id: string, notionPageId: string, status: ProjectRequest["status"] = "pending"): ProjectRequest => ({
  id, notionPageId, record: record(notionPageId), requestedBy: "갑", requestedById: "m1", requestedAt: "2026-11-28", status,
});

describe("project requests", () => {
  it("keeps one pending request per project (ids compared without dashes)", () => {
    const list = [request("1", "ab-cd"), request("2", "abcd", "rejected"), request("3", "ef")];
    const next = addRequest(list, request("4", "abcd"));
    expect(next.map((r) => r.id)).toEqual(["4", "2", "3"]);
    expect(pendingFor(next, "ab-cd")?.id).toBe("4");
  });

  it("reviews only pending requests", () => {
    const list = [request("1", "a"), request("2", "b", "approved")];
    const done = reviewRequest(list, "1", { status: "rejected", reviewedBy: "을", reviewedAt: "t", note: "사진 없음" });
    expect(done?.request).toMatchObject({ status: "rejected", reviewedBy: "을", note: "사진 없음" });
    expect(done?.list[0]!.status).toBe("rejected");
    expect(reviewRequest(list, "2", { status: "approved", reviewedBy: "을", reviewedAt: "t" })).toBeNull();
    expect(reviewRequest(list, "x", { status: "approved", reviewedBy: "을", reviewedAt: "t" })).toBeNull();
  });

  it("edits only the content of a pending request, which can then be approved", () => {
    const list = [request("1", "a"), request("2", "b", "approved")];
    const edit = { record: record("a", "고친 이름"), editedBy: "병", editedAt: "t" };
    const done = editRequest(list, "1", edit)!;
    expect(done.request).toMatchObject({ id: "1", status: "pending", requestedBy: "갑", requestedById: "m1", editedBy: "병", record: { label: "고친 이름" } });
    expect(reviewRequest(done.list, "1", { status: "approved", reviewedAt: "t" })?.request.record.label).toBe("고친 이름");
    expect(editRequest(list, "2", edit)).toBeNull();
    expect(editRequest(list, "x", edit)).toBeNull();
  });

  it("replaces the live record by project or appends", () => {
    const live = [record("a-1", "old"), record("b")];
    expect(mergeRecord(live, record("a1", "new")).map((r) => r.label)).toEqual(["new", "26-3Q | A"]);
    expect(mergeRecord(live, record("c")).map((r) => r.notionPageId)).toEqual(["a-1", "b", "c"]);
  });
});

describe("canWritePublicIntro", () => {
  const m = (role: string, ...roles: string[]) => ({ role, opsRoles: roles.map((opsRole) => ({ opsRole })) }) as never;
  it("allows admins, the PR team and the project's participants only", () => {
    expect(canWritePublicIntro(m("admin"), false)).toBe(true);
    expect(canWritePublicIntro(m("acting", "pr_lead"), false)).toBe(true);
    expect(canWritePublicIntro(m("acting", "pr_member"), false)).toBe(true);
    expect(canWritePublicIntro(m("alumni"), true)).toBe(true);
    expect(canWritePublicIntro(m("acting"), true)).toBe(true);
    expect(canWritePublicIntro(m("acting", "external_lead"), false)).toBe(false);
    expect(canWritePublicIntro(m("acting"), false)).toBe(false);
    expect(canWritePublicIntro(m("alumni"), false)).toBe(false);
  });
});

describe("canReviewProjectRequests", () => {
  const m = (role: string, ...roles: string[]) => ({ role, opsRoles: roles.map((opsRole) => ({ opsRole })) }) as never;
  it("allows admins and the PR lead only (approval publishes right away)", () => {
    expect(canReviewProjectRequests(m("admin"))).toBe(true);
    expect(canReviewProjectRequests(m("acting", "pr_lead"))).toBe(true);
    expect(canReviewProjectRequests(m("acting", "pr_member"))).toBe(false);
    expect(canReviewProjectRequests(m("acting", "president"))).toBe(false);
    expect(canReviewProjectRequests(m("acting"))).toBe(false);
  });
});

describe("editing a pending request", () => {
  const m = (role: string, ...roles: string[]) => ({ role, opsRoles: roles.map((opsRole) => ({ opsRole })) }) as never;
  it("is open to admins, the PR team and the project's PMs, who still cannot approve", () => {
    expect(canEditProjectRequest(m("admin"), false)).toBe(true);
    expect(canEditProjectRequest(m("acting", "pr_member"), false)).toBe(true);
    for (const pm of [m("acting"), m("alumni")]) {
      expect(canEditProjectRequest(pm, true)).toBe(true);
      expect(canReviewProjectRequests(pm)).toBe(false);
    }
    expect(canEditProjectRequest(m("acting"), false)).toBe(false);
    expect(canEditProjectRequest(m("alumni", "pr_lead"), false)).toBe(false);
  });

  it("stops saving or approving over an edit the screen has not seen", () => {
    const seen = request("1", "a");
    const edited = { ...seen, editedBy: "병", editedAt: "2026-12-31" };
    expect(() => requireSeenVersion(seen, seen.requestedAt)).not.toThrow();
    expect(() => requireSeenVersion(edited, seen.requestedAt)).toThrow("병 님이 먼저");
    expect(() => requireSeenVersion(edited, edited.editedAt)).not.toThrow();
    expect(() => requireSeenVersion(edited, null)).not.toThrow();
  });
});
