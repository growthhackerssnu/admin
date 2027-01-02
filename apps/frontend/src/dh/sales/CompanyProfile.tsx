import { useState, type ReactNode } from "react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { LoadingScreen } from "@/lib/LoadingScreen";
import type { CompanyProfileData } from "./salesApi";
import "./sales.css";

// 사전조사 주장 카테고리 → 사람이 읽는 질문. 순서는 서버(companyProfile.ts claimOrder)가 맞춰 준다.
const claimLabels: Record<string, string> = {
  product_service: "무엇을 파나",
  target_customer: "누구에게",
  revenue_model: "돈 버는 방식",
  user_journey: "고객 경험",
  operations: "운영",
  recent_change: "관련 기사",
  public_challenge: "드러난 고민",
};
const SHOW = 4;
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};
const dayOf = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getFullYear()).slice(2)}.${d.getMonth() + 1}.${d.getDate()}`;
};

/**
 * 기업 상세 맨 위 "사전조사"(예전 이름 "이 기업은"): 대협봇이 채운 한 줄 소개·홈페이지·산업과 가장 최근 사전조사(무엇을 파나·누구에게 …)를
 * 출처 링크와 함께 보여 준다. 읽기 전용. 서버: GET /companies/{id}/history의 profile.
 */
export function CompanyProfile({
  profile,
  loading = false,
  detail,
  actions,
  description,
  site = true,
}: {
  profile: CompanyProfileData | null | undefined;
  loading?: boolean;
  /** 제목 옆 화살표로 펼치는 상세 사전조사(컨택 상세만). */
  detail?: ReactNode;
  actions?: ReactNode;
  /** 대협봇 소개가 없을 때 쓰는 기업 설명. */
  description?: string | null;
  /** 홈페이지 링크를 제목 줄에 둘지(컨택 상세는 기업 정보에 있다). */
  site?: boolean;
}) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(false);
  if (loading && !profile)
    return (
      <section className="cp" aria-label="사전조사" aria-busy>
        <h2 className="cp-title">사전조사</h2>
        <LoadingScreen inline />
      </section>
    );
  const p = profile;
  const empty = !description && (!p || (!p.summary && !p.claims.length));
  // 한 줄 소개가 없으면 "무엇을 파나" 주장을 첫 문장으로 쓴다(아래 목록에서는 빼서 두 번 보이지 않게).
  const leadClaim = p && !p.summary && !description ? p.claims.find((c) => c.category === "product_service") : undefined;
  const lead = p?.summary ?? description ?? leadClaim?.content ?? null;
  const claims = (p?.claims ?? []).filter((c) => c !== leadClaim);
  const shown = all ? claims : claims.slice(0, SHOW);
  const others = (p?.sources ?? []).filter((s) => !s.cited);
  return (
    <section className="cp" aria-label="사전조사">
      <header className="cp-head">
        <h2 className="cp-title">사전조사</h2>
        {p?.researchedAt && <span className="sales-muted">{dayOf(p.researchedAt)}</span>}
        {site && p?.website && (
          <a className="cp-site" href={p.website} target="_blank" rel="noreferrer" title={p.website}>
            {hostOf(p.website)}
            <ArrowUpRight size={13} aria-hidden />
          </a>
        )}
        {(actions || detail) && (
          <div className="sales-head-actions">
            {actions}
            {detail && (
              <HeaderIconButton icon={ChevronDown} label={open ? "상세 접기" : "상세 보기"} aria-expanded={open} className="cp-toggle" onClick={() => setOpen(!open)} />
            )}
          </div>
        )}
      </header>
      {empty ? (
        <p className="cp-empty">아직 조사한 내용이 없어요.</p>
      ) : (
        <>
          {lead && <p className="cp-lead">{lead}</p>}
          {/* 산업 태그: 서버가 도메인과 TIPS 산업분류를 한국어 이름으로, 대소문자 중복 없이 묶어 준다. */}
          {(p?.industries.length ?? 0) > 0 && (
            <div className="cp-tags">
              {p!.industries.map((i) => <WorkspaceStatus key={i}>{i}</WorkspaceStatus>)}
            </div>
          )}
          {claims.length > 0 && (
            <dl className="cp-claims">
              {shown.map((c, i) => (
                <div key={`${c.category}-${i}`}>
                  <dt>{claimLabels[c.category] ?? c.category}</dt>
                  <dd>
                    {c.content}
                    {c.basis === "inference" && <span className="cp-basis" title="출처에서 바로 확인한 사실이 아니라 대협봇이 추론한 내용"> · 추론</span>}
                    {c.sources.map((s, n) => (
                      <a key={s.url} className="cp-cite" href={s.url} target="_blank" rel="noreferrer" title={s.title}>
                        {c.sources.length > 1 ? `출처 ${n + 1}` : "출처"}
                      </a>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {claims.length > SHOW && (
            <button type="button" className="cp-more" onClick={() => setAll(!all)}>
              {all ? "접기" : `${claims.length - SHOW}개 더 보기`}
            </button>
          )}
          {p && (others.length > 0 || p.missing.length > 0) && (
            <div className="cp-foot">
              {others.length > 0 && (
                <span>
                  다른 출처{" "}
                  {others.map((s, i) => (
                    <span key={s.url}>
                      {i > 0 && " · "}
                      <a href={s.url} target="_blank" rel="noreferrer" title={s.title}>{s.title}</a>
                    </span>
                  ))}
                </span>
              )}
              {p!.missing.length > 0 && <span>조사에서 못 찾은 것: {p!.missing.join(" · ")}</span>}
            </div>
          )}
        </>
      )}
      {detail && open && <div className="cp-detail">{detail}</div>}
    </section>
  );
}
