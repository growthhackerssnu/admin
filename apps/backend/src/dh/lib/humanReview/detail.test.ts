import { describe, expect, it, vi } from "vitest";

vi.mock("./serializers", () => ({
  reviewCandidateInclude: {},
  serializeReviewCandidate: (row: { id: string }) => ({ id: row.id }),
  serializeReviewDecision: vi.fn(),
}));

import { getReviewCandidateDetail } from "./detail";

describe("review candidate detail contacts", () => {
  it("returns only the company's stored people with a usable address", async () => {
    const findMany = vi.fn().mockResolvedValue([
      { id: "e1", channel: "email", address: "a@example.test", contact: { id: "c1", name: "가", title: "팀장" } },
      { id: "e2", channel: "linkedin", address: "https://www.linkedin.com/company/x", contact: { id: "c2", name: "나", title: null } },
      { id: "e3", channel: "email", address: "b@example.test", contact: null },
    ]);
    const tx = {
      candidate: { findUnique: vi.fn().mockResolvedValue({ id: "candidate-1", companyId: "company-1", originCollectedCompanyId: "o1", currentResearch: null, activeReviewDecision: null }) },
      evidence: { findMany: vi.fn() },
      contactEndpoint: { findMany },
    };
    const detail = await getReviewCandidateDetail(tx as never, "candidate-1", "member-1");
    expect(findMany.mock.calls[0]?.[0].where).toMatchObject({ companyId: "company-1", contactId: { not: null }, ownerType: "person" });
    expect(detail.contacts).toEqual([{ contactId: "c1", endpointId: "e1", name: "가", title: "팀장", channel: "email", address: "a@example.test" }]);
  });
});
