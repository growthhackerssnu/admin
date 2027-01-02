import { useState } from "react";
import { toast } from "sonner";
import { RefreshCw, Sparkles } from "lucide-react";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import type { SalesApi } from "./salesApi";

// 사전조사봇 결과(백엔드 preResearch.ts). 노션 수주 현황 행 본문에도 같은 내용이 있다.
export type PreResearch = {
  oneLiner: string;
  company: { founded: string | null; ceo: string | null; funding: string | null };
  service: { flow: string; features: { name: string; revenue: boolean }[]; scale: string | null };
  revenue: { source: string; note: string }[];
  ourAngle: string;
  kpis: { name: string; why: string }[];
  ideas: { title: string; kind: "DA" | "DS"; content: string; output: string; data: string }[];
  questions: string[];
  links: { title: string; url: string }[];
  sources: string[];
};

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** "사전조사" 제목 옆 버튼: 사전조사봇을 지금 돌린다. 비용이 들어 이름에 금액을 적는다. */
export function PreResearchButton({ api, engagementId, done, onDone }: { api: SalesApi; engagementId: string; done: boolean; onDone: () => void }) {
  const [running, setRunning] = useState(false);
  const run = async () => {
    setRunning(true);
    try {
      await api.preResearch(engagementId);
      toast.success("사전조사를 마쳤어요. 노션 행에도 썼어요.");
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "사전조사를 하지 못했어요.");
    } finally {
      setRunning(false);
    }
  };
  return <HeaderIconButton icon={done ? RefreshCw : Sparkles} label={running ? "조사하는 중…" : done ? "다시 조사 (약 30원)" : "사전조사 돌리기 (약 30원)"} loading={running} onClick={() => void run()} />;
}

/** 사전조사봇 결과. "사전조사"(CompanyProfile)에서 펼친다. */
export function PreResearchDetail({ value: r, at }: { value: PreResearch; at: string | null }) {
  return (
    <div className="sales-pre" aria-label="상세 사전조사">
      {at && <span className="sales-muted">{new Date(at).toLocaleDateString("ko-KR")}</span>}
        <div className="sales-pre-body">
          <p>{r.oneLiner}</p>
          {[r.company.founded && `설립 ${r.company.founded}`, r.company.ceo && `대표 ${r.company.ceo}`, r.company.funding && `투자 ${r.company.funding}`]
            .filter(Boolean)
            .map((t) => <span key={t as string} className="sales-muted">{t}</span>)}
          <h3>서비스</h3>
          <p>{r.service.flow}</p>
          {r.service.scale && <p className="sales-muted">규모: {r.service.scale}</p>}
          <ul>{r.service.features.map((f) => <li key={f.name}>{f.name}{f.revenue && <b> · 수익 연결</b>}</li>)}</ul>
          <h3>수익 모델</h3>
          <ul>{r.revenue.map((x) => <li key={x.source}><b>{x.source}</b> — {x.note}</li>)}</ul>
          <p>⇒ {r.ourAngle}</p>
          <h3>KPI</h3>
          <ul>{r.kpis.map((k) => <li key={k.name}><b>{k.name}</b> — {k.why}</li>)}</ul>
          <h3>프로젝트 아이디어</h3>
          {r.ideas.map((i, n) => (
            <div key={i.title} className="sales-pre-idea">
              <b>{String.fromCharCode(65 + n)}. {i.title} ({i.kind})</b>
              <span>내용: {i.content}</span>
              <span>산출물: {i.output}</span>
              <span>필요 데이터: {i.data}</span>
            </div>
          ))}
          <h3>미팅에서 물어볼 것</h3>
          <ol>{r.questions.map((q) => <li key={q}>{q}</li>)}</ol>
          {(r.links.length > 0 || r.sources.length > 0) && (
            <>
              <h3>자료·출처</h3>
              <ul>
                {r.links.map((l) => <li key={l.url}><a href={l.url} target="_blank" rel="noreferrer">{l.title || host(l.url)}</a></li>)}
                {r.sources.map((u) => <li key={u}><a href={u} target="_blank" rel="noreferrer">{host(u)}</a></li>)}
              </ul>
            </>
          )}
        </div>
    </div>
  );
}
