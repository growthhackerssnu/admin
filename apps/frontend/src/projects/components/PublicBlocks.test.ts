import { describe, expect, it } from "vitest";
import { topicLevel } from "./PublicBlocks";

describe("topicLevel", () => {
  it("주제 N.은 1단계, 주제 N-M은 2단계, 나머지는 문단", () => {
    expect(topicLevel("주제 1. 문제 정의 & KPI 체계 수립")).toBe(1);
    expect(topicLevel("주제 1-1. 타겟 진단")).toBe(2);
    expect(topicLevel("주제1-2. 구매 세그먼트")).toBe(2);
    expect(topicLevel("1-1. 타겟 진단")).toBeNull();
    expect(topicLevel("이번 주제 1. 은 문장 중간")).toBeNull();
  });
});
