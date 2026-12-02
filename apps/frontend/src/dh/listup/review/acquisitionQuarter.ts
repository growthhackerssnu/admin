import type { AcquisitionRound, TargetQuarter } from "./contracts";
import {
  HumanReviewApiError,
  type HumanReviewTransport,
  type ApiEnvelope,
} from "./humanReviewApi";

export type Brochure = { url: string | null; name: string | null };

export type OutreachInsight = {
  id: string;
  season: string;
  sent: number;
  replied: number;
  features: { kind: "company" | "message"; feature: string; value: string; replied: number; total: number; rate: number; p: number; significant: boolean }[];
  weights: Record<string, number>;
  createdAt: string;
};

export class AcquisitionQuarterApi {
  constructor(private readonly api: HumanReviewTransport) {}
  /** 분기 회고: 답장이 온 메시지의 특징(가장 최근 분석). 없으면 null. */
  async insight() {
    return (await this.api.request<OutreachInsight | null>("/review-insights")).data;
  }
  /** 지금까지 보낸 메시지로 다시 분석한다(팀장). */
  async recomputeInsight() {
    return (await this.api.request<OutreachInsight>("/review-insights", "POST", {}, crypto.randomUUID())).data;
  }
  /** 제안 메일에 첨부하는 학회소개서(하나). */
  async brochure() {
    return (await this.api.request<Brochure>("/dh-brochure")).data;
  }
  /** PDF를 저장소에 바로 올리고(서명된 주소) 학회소개서로 정한다. 이전 파일은 서버가 지운다. */
  async uploadBrochure(file: File) {
    const { bucket, path, token, publicUrl } = (
      await this.api.request<{ bucket: string; path: string; token: string; publicUrl: string }>("/dh-brochure", "POST", {
        name: file.name,
        type: file.type,
        size: file.size,
      })
    ).data;
    const { supabase } = await import("../../../lib/supabase");
    const { error } = await supabase.storage.from(bucket).uploadToSignedUrl(path, token, file, { contentType: file.type });
    if (error) throw new Error(`파일을 올리지 못했습니다: ${error.message}`);
    return (await this.api.request<Brochure>("/dh-brochure", "PUT", { url: publicUrl, name: file.name })).data;
  }
  async removeBrochure() {
    return (await this.api.request<Brochure>("/dh-brochure", "DELETE")).data;
  }
  async current() {
    return (
      await this.api.request<AcquisitionRound | null>(
        "/acquisition-rounds/current",
      )
    ).data;
  }
  async quarters() {
    const rows: TargetQuarter[] = [];
    const seen = new Set<string>();
    let cursor: string | null = null;
    do {
      const page: ApiEnvelope<TargetQuarter[]> = await this.api.request<
        TargetQuarter[]
      >(
        `/target-quarters?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      );
      rows.push(...page.data);
      const next: string | null = page.page?.hasMore
        ? page.page.nextCursor
        : null;
      if (page.page?.hasMore && (!next || seen.has(next)))
        throw new Error("수주 분기 목록을 불러오지 못했습니다.");
      if (next) seen.add(next);
      cursor = next;
    } while (cursor);
    return rows;
  }
  async register(year: number, quarter: number, key: string) {
    try {
      return (
        await this.api.request<TargetQuarter>(
          "/target-quarters",
          "POST",
          { year, quarter },
          key,
        )
      ).data;
    } catch (error) {
      if (
        !(error instanceof HumanReviewApiError) ||
        error.code !== "ALREADY_EXISTS"
      )
        throw error;
      const existing = (await this.quarters()).find(
        (item) => item.year === year && item.quarter === quarter,
      );
      if (!existing) throw error;
      return existing;
    }
  }
  async set(
    targetQuarterId: string,
    expectedActiveRoundId: string | null,
    key: string,
  ) {
    return (
      await this.api.request<{
        currentRound: AcquisitionRound;
        closedRoundId: string | null;
        unresolvedCount: number;
      }>(
        "/acquisition-rounds",
        "POST",
        { targetQuarterId, expectedActiveRoundId },
        key,
      )
    ).data;
  }
}
