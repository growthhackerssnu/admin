import { describe, expect, it } from "vitest";
import { recontactDmText } from "./recontactReminder";

describe("recontactDmText", () => {
  it("기업마다 한 줄, 기업 페이지 링크와 담당자", () => {
    const text = recontactDmText([
      { companyId: "c1", company: "PWC", owners: ["김주형"] },
      { companyId: "c 2", company: "토스", owners: [] },
    ]);
    expect(text).toContain("2곳");
    expect(text).toContain("<https://admin.ghsnu.com/dh/sales/deal?company=c1|PWC> (담당 김주형)");
    expect(text).toContain("company=c%202|토스>");
    expect(text).not.toContain("토스> (담당");
  });
});
