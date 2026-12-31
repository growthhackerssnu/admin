import { describe, expect, it } from "vitest";
import { pmEmails, pmRequestText } from "./projectRequestSlack";

describe("pmEmails", () => {
  it("skips the requester and inactive members, and falls back to the directory email", () => {
    const pm = (knownEmail: string, claimedBy: { id: string; email: string; active: boolean } | null) => ({ knownEmail, claimedBy });
    expect(
      pmEmails(
        [
          pm("me@x", { id: "me", email: "me@x", active: true }),
          pm("old@x", { id: "a", email: "new@x", active: true }),
          pm("same@x", { id: "b", email: "same@x", active: true }),
          pm("gone@x", { id: "c", email: "gone@x", active: false }),
          pm("unjoined@x", null),
          pm("", null),
        ],
        "me",
      ),
    ).toEqual([["new@x", "old@x"], ["same@x"], ["unjoined@x"]]);
  });
});

it("links the DM to the project's intro tab", () => {
  const text = pmRequestText({ notionPageId: "p1", requestedBy: "갑", record: { label: "26-4Q | 인포시즈" } } as never);
  expect(text).toContain("https://admin.ghsnu.com/dh/projects/p1?tab=intro");
});
