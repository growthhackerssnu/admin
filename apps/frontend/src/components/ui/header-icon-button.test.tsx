import { renderToStaticMarkup } from "react-dom/server";
import { PlusIcon } from "lucide-react";
import { describe, expect, it } from "vitest";
import { HeaderIconButton } from "./header-icon-button";
import { ConfirmDialog } from "./confirmation-dialog";
import { TooltipProvider } from "./tooltip";

describe("HeaderIconButton", () => {
  it("is named by its label, and is off while loading", () => {
    const html = renderToStaticMarkup(<TooltipProvider><HeaderIconButton primary loading icon={PlusIcon} label="저장" /></TooltipProvider>);
    expect(html).toContain('aria-label="저장"');
    expect(html).toContain("disabled");
  });
  it("opens a ConfirmDialog as its trigger", () => {
    const html = renderToStaticMarkup(
      <TooltipProvider><ConfirmDialog title="공개할까요?"><HeaderIconButton icon={PlusIcon} label="공개" /></ConfirmDialog></TooltipProvider>,
    );
    expect(html).toMatch(/<button[^>]*aria-haspopup="dialog"/);
  });
});
