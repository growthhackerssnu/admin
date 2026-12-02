// 분기 회고 분석의 계산 부분(순수 함수, 테스트 대상). DB 읽기·저장·적용은 insights.ts.
// 보낸 메시지마다 "보내기 전에 알 수 있던 특징"을 뽑고, 특징 값별 답장률을 나머지와 비교한다.
// 표본이 작아서(분기에 수십 건 답장) 우연을 거르는 기준을 둔다: 한쪽 피셔 정확 검정 p < 0.05,
// 그 값으로 보낸 것 10건 이상, 답장 3건 이상. 넘은 것만 배정 순서에 쓴다.

export type SentFacts = {
  replied: boolean;
  source: string | null;
  industryCodes: string[];
  summary: string;
  recipientTitle: string | null;
  channel: string | null;
  sentAt: Date;
};

/** 기업 특징: 배정할 때(보내기 전) 알 수 있어 추천 순서에 쓸 수 있다. */
export type CompanyFacts = Pick<SentFacts, "source" | "industryCodes" | "summary">;

const CONSUMER = /플랫폼|앱|커머스|배송|소비자|고객|이용자|회원|구독|예약|중고|커뮤니티|팬덤|여행|뷰티|식품|교육/;
const SOFTWARE_GROUP: [string, string][] = [
  ["i12:AI", "AI"],
  ["i12:CONTENT", "콘텐츠"],
  ["std:KNOW_SVC", "지식서비스"],
  ["std:ICT", "정보통신"],
];

/** 기업 특징 값들. 키는 "특징=값". */
export function companyFeatures(c: CompanyFacts): Record<string, string> {
  const group = SOFTWARE_GROUP.find(([code]) => c.industryCodes.includes(code))?.[1] ?? (c.industryCodes.length ? "기타 산업" : "산업 분류 없음");
  return {
    수집처: c.source ?? "직접",
    산업: group,
    소비자서비스: CONSUMER.test(c.summary) ? "예" : "아니오",
  };
}

/** 메시지 특징(보고용 — 배정에는 쓰지 않는다). */
export function messageFeatures(s: SentFacts): Record<string, string> {
  const kst = new Date(+s.sentAt + 9 * 3_600_000);
  return {
    받는사람: /ceo|대표|founder|창업/i.test(s.recipientTitle ?? "") ? "대표" : "대표 아님",
    채널: s.channel === "linkedin" ? "LinkedIn" : s.channel === "email" ? "이메일" : "기타",
    요일: "일월화수목금토"[kst.getUTCDay()]!,
  };
}

const lnChoose = (n: number, k: number) => {
  let r = 0;
  for (let i = 1; i <= k; i++) r += Math.log(n - k + i) - Math.log(i);
  return r;
};
/** 한쪽 피셔 정확 검정: 전체 N건 중 답장 K건일 때, 이 값(n건)에 답장이 k건 이상 몰릴 확률. */
export function fisherGreater(N: number, K: number, n: number, k: number) {
  let p = 0;
  for (let x = k; x <= Math.min(n, K); x++) {
    if (K - x > N - n) continue;
    p += Math.exp(lnChoose(K, x) + lnChoose(N - K, n - x) - lnChoose(N, n));
  }
  return Math.min(1, p);
}

export type FeatureRow = {
  kind: "company" | "message";
  feature: string;
  value: string;
  replied: number;
  total: number;
  rate: number;
  p: number;
  significant: boolean;
};

export const MIN_TOTAL = 10;
export const MIN_REPLIED = 3;
export const MAX_P = 0.05;

export function featureTable(rows: SentFacts[]): FeatureRow[] {
  const N = rows.length;
  const K = rows.filter((r) => r.replied).length;
  const counts = new Map<string, { kind: FeatureRow["kind"]; total: number; replied: number }>();
  for (const r of rows) {
    const add = (kind: FeatureRow["kind"], feats: Record<string, string>) => {
      for (const [f, v] of Object.entries(feats)) {
        const key = `${f}=${v}`;
        const c = counts.get(key) ?? { kind, total: 0, replied: 0 };
        c.total += 1;
        if (r.replied) c.replied += 1;
        counts.set(key, c);
      }
    };
    add("company", companyFeatures(r));
    add("message", messageFeatures(r));
  }
  return [...counts]
    .map(([key, c]) => {
      const [feature, value] = key.split("=") as [string, string];
      const p = fisherGreater(N, K, c.total, c.replied);
      return {
        kind: c.kind,
        feature,
        value,
        replied: c.replied,
        total: c.total,
        rate: c.total ? c.replied / c.total : 0,
        p,
        significant: c.total >= MIN_TOTAL && c.replied >= MIN_REPLIED && p < MAX_P,
      };
    })
    .sort((a, b) => a.feature.localeCompare(b.feature, "ko") || b.rate - a.rate);
}

/**
 * 배정 가중치: 의미 있는 기업 특징만, 전체 답장률 대비 몇 배인지의 로그(최대 ±1).
 * 추천 점수는 후보가 가진 특징 값의 가중치 합이다.
 */
export function assignmentWeights(table: FeatureRow[], overallRate: number): Record<string, number> {
  const out: Record<string, number> = {};
  if (overallRate <= 0) return out;
  for (const row of table)
    if (row.kind === "company" && row.significant)
      out[`${row.feature}=${row.value}`] = Math.max(-1, Math.min(1, Math.log(row.rate / overallRate)));
  return out;
}

export function recommendationScore(c: CompanyFacts, weights: Record<string, number>) {
  return Object.entries(companyFeatures(c)).reduce((sum, [f, v]) => sum + (weights[`${f}=${v}`] ?? 0), 0);
}
