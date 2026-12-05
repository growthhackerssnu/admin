import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const { isPlaceholder } = await import("./preResearch");

describe("사전조사 템플릿 빈 자리", () => {
  it("빈 이름·대괄호 자리·예시 문구만 빈 자리로 본다", () => {
    for (const t of ["", "설립:", "핵심 자산 (제품, IP, 라인업):", "A. [제목 (DA / DS)]", "⇒ 우리가 접근 가능한 영역: [번호와 이유]", "기능 1", "(과거 진행 이력): [주제와 남은 한계]"])
      expect(isPlaceholder(t), t).toBe(true);
    for (const t of ["설립: 2026년 6월", "대표가 말하길 리텐션이 문제라고 함", "주요 기능 (서비스 사진 필수!(다다익선) - 수익모델과 연결되면 하이라이트)"])
      expect(isPlaceholder(t), t).toBe(false);
  });
});
