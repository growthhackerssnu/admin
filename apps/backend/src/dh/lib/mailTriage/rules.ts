import { emailOf, type ParsedMail } from "./parse";

// 수주 메일인지 규칙으로 정한다(LLM 없음). 예전 Gmail 필터는 팀장 이름·"프로젝트" 한두 단어였고 팀장이 바뀌면 고쳐야 했다.
// 여기선 근거를 DB에서 그때그때 읽는다: 지금 대외협력팀 이름, 우리가 메일을 보낸 기업 담당자 주소·기업 도메인.
//   1. 확실히 관련: 우리가 연락한 담당자 주소에서 온 메일, 우리 제안 메일에 대한 회신 제목.
//   2. 확실히 무관: 대량·자동 발송, no-reply, Gmail 프로모션·소셜·업데이트·포럼 탭.
//   3. 나머지는 점수: 팀 이름·수주 단어·연락한 기업 도메인·회사 메일·첨부(+), 리크루팅 단어·개인 메일(−). 3점 이상이면 관련.

export type TriageContext = {
  user: string;
  leads: string[];
  members: string[];
  knownEmails: Set<string>;
  knownDomains: Set<string>;
};
export type Verdict = { relevant: boolean; reason: string };

export const THRESHOLD = 3;
const NOISE_LABELS = ["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_UPDATES", "CATEGORY_FORUMS", "SPAM"];
export const FREE_MAIL = new Set([
  "gmail.com", "naver.com", "daum.net", "hanmail.net", "kakao.com", "nate.com", "hotmail.com", "outlook.com", "live.com", "icloud.com", "me.com", "yahoo.com", "yahoo.co.kr",
]);
// 우리 제안 메일 제목(대협 메일 양식 "[데이터 분석/모델링 산학협력 제안] …")에 대한 회신.
const OUTREACH_REPLY = /^\s*(re|fw|fwd|회신|답장|전달)\s*:.*(산학\s*협력|협업\s*제안|프로젝트\s*제안|growth\s*hackers|그로스\s*해커스)/i;
const STRONG = /산학\s*협력|협업\s*(제안|문의|요청)|프로젝트\s*(제안|문의|의뢰)|제휴\s*(제안|문의)|공동\s*프로젝트|데이터\s*(제공|공유|분석\s*의뢰)|비밀\s*유지|NDA|견적|계약서|용역|발주|PoC|세금\s*계산서|킥\s*오프|kick[- ]?off/gi;
const MEDIUM = /협업|협력|제휴|미팅|프로젝트|데이터\s*분석|모델링|제안|담당자|회의|일정\s*조율/gi;
const RECRUITING = /지원서|지원자|리크루팅|모집|서류\s*(접수|합격|마감)|면접|합격|지원\s*(문의|관련)|설명회|퀘스트\s*제출|\d+기\s*지원/gi;

const domainOf = (email: string) => email.split("@")[1] ?? "";

/** 1·2단계: 점수 없이 정해지면 판정, 아니면 null */
export function decisiveVerdict(mail: ParsedMail, ctx: TriageContext): Verdict | null {
  const sender = emailOf(mail.from);
  if (sender === ctx.user.toLowerCase()) return { relevant: false, reason: "보낸 메일" };
  if (ctx.knownEmails.has(sender)) return { relevant: true, reason: "우리가 연락한 기업 담당자 주소" };
  if (OUTREACH_REPLY.test(mail.subject)) return { relevant: true, reason: "산학협력 제안 메일에 대한 회신" };
  if (mail.labels.some((label) => NOISE_LABELS.includes(label))) return { relevant: false, reason: "Gmail 분류: 프로모션·소셜·업데이트·포럼" };
  if (mail.bulk) return { relevant: false, reason: "대량·자동 발송 메일" };
  if (/^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|notifications?|alerts?)@/i.test(sender))
    return { relevant: false, reason: "자동 발송 주소" };
  return null;
}

/** 3단계: 점수와 근거 */
export function scoreMail(mail: ParsedMail, ctx: TriageContext) {
  const sender = emailOf(mail.from);
  const domain = domainOf(sender);
  const head = `${mail.subject}\n${mail.to}`;
  const all = `${head}\n${mail.text.slice(0, 20000)}`;
  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, why: string) => {
    score += points;
    reasons.push(`${why} ${points > 0 ? "+" : ""}${points}`);
  };

  const lead = ctx.leads.find((name) => name && all.includes(name));
  const member = ctx.members.find((name) => name && all.includes(name));
  if (lead) add(3, `팀장 이름(${lead})`);
  else if (member) add(2, `대외협력팀 이름(${member})`);

  if (ctx.knownDomains.has(domain)) add(3, `연락한 기업 도메인(${domain})`);

  const strong = [...new Set((all.match(STRONG) ?? []).map((w) => w.replace(/\s+/g, "")))];
  if (strong.length) add(Math.min(4, 2 + strong.length), `수주 단어(${strong.slice(0, 3).join(", ")})`);
  // 제목에 나오면 더 무겁게(본문 서명·인용에 섞인 단어보다 확실하다).
  const medium = [...new Set([...(mail.subject.match(MEDIUM) ?? []), ...(mail.text.slice(0, 3000).match(MEDIUM) ?? [])])];
  if (medium.length) add(Math.min(2, medium.length), `관련 단어(${medium.slice(0, 3).join(", ")})`);
  if (new RegExp(MEDIUM.source, "i").test(mail.subject)) add(1, "제목에 관련 단어");

  if (domain && !FREE_MAIL.has(domain) && !/\.ac\.kr$|\.edu$|ghsnu\.com$/.test(domain)) add(1, "회사 메일 주소");
  if (FREE_MAIL.has(domain)) add(-1, "개인 메일 주소");
  if (mail.attachments.some((name) => /\.(pdf|pptx?|xlsx?|docx?|hwp|zip)$/i.test(name))) add(1, "문서 첨부");

  const recruiting = [...new Set(all.match(RECRUITING) ?? [])];
  if (recruiting.length) add(-4, `리크루팅 단어(${recruiting.slice(0, 2).join(", ")})`);

  return { score, reasons };
}

export function ruleVerdict(mail: ParsedMail, ctx: TriageContext): Verdict {
  const decisive = decisiveVerdict(mail, ctx);
  if (decisive) return decisive;
  const { score, reasons } = scoreMail(mail, ctx);
  return { relevant: score >= THRESHOLD, reason: `점수 ${score}: ${reasons.join(", ") || "근거 없음"}` };
}
