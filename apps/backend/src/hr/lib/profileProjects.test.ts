import { describe, expect, it } from "vitest";
import type { MatchableProject } from "./projectTextMatch";
import { projectLine, withProjectLine } from "./profileProjects";

const ME = "me";
const dable: MatchableProject = { notionPageId: "dable-25", title: "데이블 (25.2Q)", quarter: "25-2Q", members: [{ notionPageId: ME }] };
const other: MatchableProject = { notionPageId: "dable-24", title: "데이블 (24.4Q)", quarter: "24-4Q", members: [] };
const projects = [dable, other];

describe("withProjectLine", () => {
  it("빈 Projects에 줄을 붙이고, 붙인 줄은 그 프로젝트로 이어진다", () => {
    expect(projectLine(dable, "LP 모델 검증")).toBe("- 데이블 | LP 모델 검증 | 2025.03 ~ 2025.06");
    const text = withProjectLine("", projects, ME, dable, "LP 모델 검증");
    expect(text).toBe("- 데이블 | LP 모델 검증 | 2025.03 ~ 2025.06");
    // 한 번 붙였으면 다시 붙이지 않는다.
    expect(withProjectLine(text!, projects, ME, dable, "LP 모델 검증")).toBeNull();
  });

  it("다른 분기 같은 기업 줄만 있으면 새 줄을 맨 위에 붙인다(최신이 위)", () => {
    const before = "데이블 | 광고 피로도 | 2024.09 ~ 2024.12\n";
    expect(withProjectLine(before, projects, ME, dable, "LP")).toBe(
      "- 데이블 | LP | 2025.03 ~ 2025.06\n데이블 | 광고 피로도 | 2024.09 ~ 2024.12",
    );
  });
});
