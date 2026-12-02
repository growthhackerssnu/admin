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
  /** 전에 관련으로 판단해 채널에 올린 메일의 발신 도메인(회사 메일만). 새 담당자가 처음 보내도 잡힌다. */
  learnedDomains?: Set<string>;
};
export type Verdict = { relevant: boolean; reason: string };

export const THRESHOLD = 3;
const NOISE_LABELS = ["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_UPDATES", "CATEGORY_FORUMS", "SPAM"];
export const FREE_MAIL = new Set([
  "gmail.com", "naver.com", "daum.net", "hanmail.net", "kakao.com", "nate.com", "hotmail.com", "outlook.com", "live.com", "icloud.com", "me.com", "yahoo.com", "yahoo.co.kr",
]);
// 우리 제안 메일 제목(대협 메일 양식 "[데이터 분석/모델링 산학협력 제안] …")에 대한 회신.
const OUTREACH_REPLY = /^\s*(re|fw|fwd|회신|답장|전달)\s*:.*(산학\s*협력|협업\s*제안|프로젝트\s*제안|growth\s+hackers|그로스\s*해커스)/i;
// "[기업 X Growth Hackers]"·"Growth Hackers × 기업"처럼 우리와 기업을 나란히 쓴 제목.
const PAIRED = /(growth\s+hackers|그로스\s*해커스|\bGH\b)\s*[x×&<>]+\s*\S|\S\s*[x×&<>]+\s*(growth\s+hackers|그로스\s*해커스|\bGH\b)/i;
const STRONG = /산학\s*협력|협업\s*(제안|문의|요청)|프로젝트\s*(제안|문의|의뢰)|제휴\s*(제안|문의)|공동\s*프로젝트|데이터\s*(제공|공유|분석\s*의뢰)|비밀\s*유지|견적|계약서|용역|발주|세금\s*계산서|킥\s*오프|kick[- ]?off/gi;
// 대소문자를 가리고 단어로만(Monday·Sunday의 'nda' 같은 것을 거른다).
const STRONG_CASED = /\bNDA\b|\bPoC\b/g;
// 회원 행정(활동 증명서·확인서 발급, 강연 자료 등) — 대외협력이 아닌 운영 메일.
const MEMBER_ADMIN = /증명서|확인서|발급|강연\s*자료|회비|환급/g;
// 전자계약(모두싸인)은 '서명완료'만 — 같은 문서에 요청·시작·완료가 몇 통씩 온다.
const ESIGN_DONE = /^\[서명완료\].*(계약서|NDA|서약서|해지)/;
const MEDIUM = /협업|협력|제휴|미팅|프로젝트|데이터\s*분석|모델링|제안|담당자|회의|일정\s*조율/gi;
const RECRUITING = /지원서|지원자|리크루팅|모집|서류\s*(접수|합격|마감)|면접|합격|지원\s*(문의|관련)|설명회|퀘스트\s*제출|\d+기\s*지원/gi;

const domainOf = (email: string) => email.split("@")[1] ?? "";

/** 1·2단계: 점수 없이 정해지면 판정, 아니면 null */
export function decisiveVerdict(mail: ParsedMail, ctx: TriageContext): Verdict | null {
  const sender = emailOf(mail.from);
  if (sender === ctx.user.toLowerCase()) return { relevant: false, reason: "보낸 메일" };
  if (ctx.knownEmails.has(sender)) return { relevant: true, reason: "우리가 연락한 기업 담당자 주소" };
  if (/@modusign\.co\.kr$/.test(sender) && ESIGN_DONE.test(mail.subject)) return { relevant: true, reason: "전자계약 서명완료(계약서·NDA)" };
  // 자동 발송·대량 메일은 제목이 회신처럼 보여도(깃허브 'Re: [저장소] …') 무관.
  if (/^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|notifications?|alerts?|.*\[bot\])@/i.test(sender) || /\[bot\]/i.test(mail.from))
    return { relevant: false, reason: "자동 발송 주소" };
  if (OUTREACH_REPLY.test(mail.subject) && !new RegExp(MEMBER_ADMIN.source).test(mail.subject))
    return { relevant: true, reason: "산학협력 제안 메일에 대한 회신" };
  if (mail.labels.some((label) => NOISE_LABELS.includes(label))) return { relevant: false, reason: "Gmail 분류: 프로모션·소셜·업데이트·포럼" };
  if (mail.bulk) return { relevant: false, reason: "대량·자동 발송 메일" };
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
  else if (ctx.learnedDomains?.has(domain)) add(3, `전에 수주 메일이 온 도메인(${domain})`);
  if (PAIRED.test(mail.subject)) add(3, "제목에 'X Growth Hackers'");

  const strong = [...new Set([...(all.match(STRONG) ?? []), ...(all.match(STRONG_CASED) ?? [])].map((w) => w.replace(/\s+/g, "")))];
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
  const memberAdmin = [...new Set(mail.subject.match(MEMBER_ADMIN) ?? [])];
  if (memberAdmin.length) add(-4, `회원 행정(${memberAdmin.join(", ")})`);

  return { score, reasons };
}

/** 같은 내용이 두 통씩 오는 자동 알림(전자계약 서명완료·국세청 세금계산서 등). 사람이 보낸 연속 회신은 해당 없음. */
export const isAutomatedSender = (from: string) => /^(no-?reply|noreply|do-?not-?reply|hometaxadmin|notifications?)[._-]?[\w-]*@/i.test(emailOf(from));

/** 이미 관련으로 올린 대화의 후속 메일: 우리가 보낸 것·자동 발송(전송 실패 알림 등)만 빼고 관련. */
export function threadVerdict(mail: ParsedMail, ctx: TriageContext): Verdict {
  const base = ruleVerdict(mail, ctx);
  if (base.relevant || base.reason === "보낸 메일" || base.reason === "자동 발송 주소") return base;
  return { relevant: true, reason: "관련으로 올린 대화의 후속 메일" };
}

export function ruleVerdict(mail: ParsedMail, ctx: TriageContext): Verdict {
  const decisive = decisiveVerdict(mail, ctx);
  if (decisive) return decisive;
  const { score, reasons } = scoreMail(mail, ctx);
  return { relevant: score >= THRESHOLD, reason: `점수 ${score}: ${reasons.join(", ") || "근거 없음"}` };
}
