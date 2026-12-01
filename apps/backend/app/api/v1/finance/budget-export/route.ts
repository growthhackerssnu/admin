import { withApiHandler } from "@/nut/lib/apiHandler";
import { budgetWorkbook } from "@/nut/lib/budgetExport";
import { getFinanceOverview } from "@/nut/lib/financeRepository";
import { canEditFinance, periodFrom } from "@/nut/lib/respond";

// ?period=2026-2h → GH_<반기 이름>_예산안.xlsx. 보기 권한(GET)은 예산 화면과 같다.
export const GET = withApiHandler(async (req, { member }) => {
  const overview = await getFinanceOverview(await periodFrom(req.nextUrl.searchParams.get("period")), {
    memberId: member.id,
    canEdit: canEditFinance(member),
  });
  const filename = `GH_${overview.period.label}_예산안.xlsx`.replace(/[\\/:*?"<>|]/g, "-");
  return new Response(new Uint8Array(await budgetWorkbook(overview)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="budget.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store",
    },
  });
});
