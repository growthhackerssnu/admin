import type { ClaimBasis, ClaimCategory } from "@/generated/prisma";

// 기업 상세 맨 위 "이 기업은" — 대협봇이 채운 기업 정보(한 줄 소개·홈페이지·산업)와 가장 최근 사전조사의
// 주장(무엇을 파는지·누구에게·돈 버는 방식 …)을 출처 링크와 함께 묶는다. 읽기 전용.
export const claimOrder: ClaimCategory[] = [
  "product_service",
  "target_customer",
  "revenue_model",
  "user_journey",
  "operations",
  "recent_change",
  "public_challenge",
];

type CompanyRow = {
  product: string | null;
  domain: string | null;
  websiteUrl: string | null;
  canonicalDomain: string | null;
  industryCodes: string[];
};
type ResearchRow = {
  createdAt: Date;
  missingInformation: string[];
  claims: { id: string; category: ClaimCategory; content: string; basis: ClaimBasis; evidenceIds: string[] }[];
} | null;
type EvidenceRow = { id: string; url: string; title: string | null; sourceKey: string; publishedAt: Date | null };

export type CompanyProfile = ReturnType<typeof companyProfile>;

/** http(s) 주소만 링크로 내보낸다. 도메인만 있으면 https를 붙인다. */
export function safeHttpUrl(value: string | null | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** "std:BIO_MED" · "i12:BIO" → "BIO_MED" · "BIO" (겹치면 하나만). */
const industryLabels = (codes: string[]) => [...new Set(codes.map((c) => c.split(":").pop()!.trim()).filter(Boolean))];

export function companyProfile(company: CompanyRow, research: ResearchRow, evidence: EvidenceRow[]) {
  const byId = new Map(evidence.map((e) => [e.id, e]));
  const claims = [...(research?.claims ?? [])]
    .sort((a, b) => claimOrder.indexOf(a.category) - claimOrder.indexOf(b.category) || a.id.localeCompare(b.id))
    .map((claim) => ({
      category: claim.category,
      content: claim.content,
      basis: claim.basis,
      sources: claim.evidenceIds.flatMap((id) => {
        const e = byId.get(id);
        const url = safeHttpUrl(e?.url);
        return e && url ? [{ url, title: e.title ?? new URL(url).hostname }] : [];
      }),
    }));
  // 주장에 붙지 않은 출처도 아래에 모아 보여 준다(최근 것부터, 최대 5개).
  const cited = new Set(claims.flatMap((c) => c.sources.map((s) => s.url)));
  const sources = evidence
    .flatMap((e) => {
      const url = safeHttpUrl(e.url);
      return url ? [{ url, title: e.title ?? new URL(url).hostname, publishedAt: e.publishedAt?.toISOString() ?? null, cited: cited.has(url) }] : [];
    })
    .filter((s, i, all) => all.findIndex((x) => x.url === s.url) === i)
    .slice(0, 5);
  const website = safeHttpUrl(company.websiteUrl) ?? safeHttpUrl(company.canonicalDomain);
  return {
    summary: company.product?.trim() || null,
    website,
    domain: company.domain?.trim() || null,
    // 산업 코드가 domain과 같은 말이면 한 번만 보인다.
    industries: industryLabels(company.industryCodes).filter((i) => i.toLowerCase() !== company.domain?.trim().toLowerCase()),
    researchedAt: research?.createdAt.toISOString() ?? null,
    missing: research?.missingInformation ?? [],
    claims,
    sources,
  };
}
