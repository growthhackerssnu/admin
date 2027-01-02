import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import { NutContext } from "./shared";
import type { FinanceOverview, PayMethod } from "./types";
import ClaimsView from "./views/ClaimsView";

const render = (payMethod: PayMethod) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <NutContext.Provider
        value={{
          data: {
            viewer: { canEdit: true }, period: { id: "2027-1h" }, periods: [],
            claims: [{ id: "c1", periodId: "2027-1h", date: "2027-01-02", detail: "다과", amount: 1000, claimant: "홍길동", bucket: "기타", status: "review", source: "Slack", prepaid: payMethod === "personal_card", payMethod, taxInvoice: false, mine: false }],
          } as unknown as FinanceOverview,
          isPastPeriod: false,
          run: async () => null,
        }}
      >
        <ClaimsView />
      </NutContext.Provider>
    </MemoryRouter>,
  );

it("세금계산서 체크는 법인계좌이체 청구서에만 보인다", () => {
  expect(render("biz_transfer")).toContain("세금계산서·지출증빙 받음");
  expect(render("personal_card")).not.toContain("세금계산서");
  expect(render("biz_card")).not.toContain("세금계산서");
});
