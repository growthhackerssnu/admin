import { prisma } from "@/lib/prisma";

// 학회 프로젝트와 맞지 않는 도메인(하드웨어·소재·바이오 등)을 조사 전에 거른다.
//   1. TIPS 산업분류: 제외 코드가 하나라도 있고 소프트웨어 코드가 없으면 제외.
//   2. 수집 요약·이름의 하드웨어 낱말: 소프트웨어 코드가 없을 때만(StartupRecipe처럼 코드 없는 후보용).
// 소프트웨어 코드가 있으면 경계 기업으로 보고 남긴다.
// 근거(2026-12-03, 사람 판단 399건): 'fit 부적합' 250건 중 106건을 잡고, 승인·연락처 없음 149건 중 4건만 잘못 잡는다.
// '연락처 없음' 반려는 회사 자체는 괜찮았다는 뜻이라 승인과 같은 쪽으로 셌다.
const EXCLUDED: Record<string, string> = {
  "std:BIO_MED": "바이오·의료",
  "std:CHEM": "화학",
  "std:ELEC": "전기·전자",
  "std:ENERGY_RES": "에너지·자원",
  "std:CERAMIC": "세라믹",
  "i12:BIO": "생명·신약",
  "i12:SEMI": "반도체",
  "i12:ENERGY": "에너지·핵융합",
  "i12:ECO": "친환경",
  "std:MECH_MAT": "기계·소재", // 부적합 41 · 승인 3
  "i12:ROBOT": "로봇", // 11 · 1
  "i12:MOBILITY": "모빌리티", // 12 · 2
  "i12:QUANTUM": "양자", // 11 · 6, 승인 6건은 모두 소프트웨어 코드가 같이 붙어 남는다
  "i12:DEFENSE": "방산",
};
// 사람이 '부적합'으로 반려한 기업 요약에 자주 나온 낱말. '드론'·'센서'·'장비'처럼 승인도 섞인 낱말은 뺐다.
const HARDWARE_WORDS = /반도체|소재|의료기기|신약|항암|치료제|유전자|핵융합|연료전지|방열|광학|광통신|로봇|자율주행|우주|위성|방산|국방|전력|배터리|이차전지|부품|제조|공정|임상|백신|항체|모빌리티|선박|조선|원전|수소|태양광|바이오(?!메디컬)/;
const SOFTWARE = new Set(["std:ICT", "std:KNOW_SVC", "i12:AI", "i12:CONTENT"]);
/** 기업 상세에 보일 TIPS 산업분류 이름(아는 코드만). 모르는 코드는 코드 이름 그대로 보인다. */
export const industryCodeLabels: Record<string, string> = {
  ...EXCLUDED,
  "std:ICT": "정보통신",
  "std:KNOW_SVC": "지식서비스",
  "i12:AI": "인공지능",
  "i12:CONTENT": "콘텐츠",
};

export function domainExclusion(codes: string[], text = "") {
  if (codes.some((code) => SOFTWARE.has(code))) return null;
  const labels = codes.flatMap((code) => (EXCLUDED[code] ? [EXCLUDED[code]] : []));
  if (labels.length) return { category: labels[0]!, reason: `TIPS 산업분류: ${labels.join(", ")} (소프트웨어 분류 없음)` };
  const word = HARDWARE_WORDS.exec(text)?.[0];
  if (word) return { category: "하드웨어·소재", reason: `기업 소개에 '${word}' (소프트웨어 분류 없음)` };
  return null;
}

// 미검토 후보 중 아직 판정하지 않았고 사람이 복원하지 않은 후보에 규칙을 적용한다.
// 이미 배정된 후보(검토 전)가 걸리면 배정도 푼다 — 제외된 기업이 팀원 몫으로 남지 않게. 배정 미리보기 전에도 부른다.
export async function applyDomainExclusion() {
  const rows = await prisma.candidate.findMany({
    where: {
      reviewStatus: "unreviewed",
      autoExcludedAt: null,
      autoExclusionRestoredAt: null,
    },
    select: {
      id: true,
      company: { select: { name: true, industryCodes: true } },
      originCollectedCompany: { select: { name: true, summary: true } },
    },
  });
  const now = new Date();
  let excluded = 0;
  for (const row of rows) {
    const origin = row.originCollectedCompany;
    const verdict = domainExclusion(row.company.industryCodes, `${row.company.name} ${origin?.name ?? ""} ${origin?.summary ?? ""}`);
    if (!verdict) continue;
    // 판정 사이에 검토가 시작됐으면 건드리지 않는다.
    const updated = await prisma.candidate.updateMany({
      where: { id: row.id, reviewStatus: "unreviewed", autoExcludedAt: null, autoExclusionRestoredAt: null },
      data: { autoExcludedAt: now, autoExcludedCategory: verdict.category, autoExcludedReason: verdict.reason, reviewOwnerId: null },
    });
    if (updated.count) await prisma.reviewAssignmentItem.deleteMany({ where: { candidateId: row.id } });
    excluded += updated.count;
  }
  return { checked: rows.length, excluded };
}
