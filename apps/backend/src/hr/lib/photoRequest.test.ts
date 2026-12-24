import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  editRequest: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
  profile: { update: vi.fn(), updateMany: vi.fn() },
}));
const image = vi.hoisted(() => ({ publish: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("./notion", () => ({ getNotionClient: () => ({ pages: { update: vi.fn() } }), callNotionRateLimited: vi.fn() }));
vi.mock("./profileImage", async (original) => ({
  ...(await original<typeof import("./profileImage")>()),
  getStorageAdminClient: () => ({}),
  publishPendingPhoto: image.publish,
}));

import { approveEditRequest } from "./editRequestApproval";
import { submitPhotoRequest } from "./editRequests";
import { pendingPhotoPath } from "./profileImage";

const member = { id: "m1" } as never;
const photo = { before: "https://x.test/old.jpg", after: "https://x.test/hr-profile-photos/pending/p1/a.jpg?v=1" };

beforeEach(() => vi.resetAllMocks());

describe("프로필 사진 수정 요청", () => {
  it("대기 중인 다른 칸은 그대로 두고 사진만 넣는다", async () => {
    const email = { before: "a", after: "b" };
    db.editRequest.findFirst.mockResolvedValue({ id: "r1", diff: { structuredFields: { 이메일: email }, freeTextSections: {} } });
    await submitPhotoRequest(member, "p1", photo);
    expect(db.editRequest.update.mock.calls[0]?.[0].data.diff.structuredFields).toEqual({ 이메일: email, "프로필 사진": photo });
    expect(db.profile.update).not.toHaveBeenCalled();
  });

  it("승인하면 새로 올린 주소가 프로필에 들어간다", async () => {
    db.editRequest.findUnique.mockResolvedValue({ id: "r1", status: "pending", notionPageId: "p1", requesterMemberId: "m1", diff: { structuredFields: { "프로필 사진": photo }, freeTextSections: {} } });
    image.publish.mockResolvedValue("https://x.test/p1.jpg?v=2");
    await approveEditRequest({ id: "m2" } as never, "r1");
    expect(db.profile.update.mock.calls[0]?.[0].data).toEqual({ profileImageUrl: "https://x.test/p1.jpg?v=2" });
  });

  it("사진을 못 올리면 프로필도 요청도 그대로다", async () => {
    db.editRequest.findUnique.mockResolvedValue({ id: "r1", status: "pending", notionPageId: "p1", requesterMemberId: "m1", diff: { structuredFields: { "프로필 사진": photo }, freeTextSections: {} } });
    image.publish.mockRejectedValue(new Error("storage"));
    await expect(approveEditRequest({ id: "m2" } as never, "r1")).rejects.toThrow("storage");
    expect(db.profile.update).not.toHaveBeenCalled();
    expect(db.editRequest.update).not.toHaveBeenCalled();
  });

  it("대기 사진 주소만 경로로 바꾼다", () => {
    expect(pendingPhotoPath(photo.after)).toBe("pending/p1/a.jpg");
    expect(pendingPhotoPath("https://x.test/hr-profile-photos/p1.jpg?v=1")).toBeNull();
  });
});
