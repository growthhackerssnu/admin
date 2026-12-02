import { prisma } from "@/lib/prisma";
import { slackApi } from "@/hr/lib/slack";
import { loadOperatingCohort } from "@/pr/site";
import { runStructuredOutput } from "@/dh/lib/listup/gemini";
import { getMessage, listInboxSince } from "./gmail";
import { emailOf, parseMessage, type ParsedMail } from "./parse";

// admin@ghsnu.com 받은편지함 → 대외협력 수주와 관련 있는 메일만 #대외협력-수주-메일함에 원문 그대로 올리고 @dhm을 부른다.
// 예전 Gmail 필터(팀장 이름·"프로젝트" 같은 단어)는 팀장이 바뀔 때마다 고쳐야 해서, Gemini가 내용을 보고 고른다.
// 지금 대외협력팀(운영 기수의 팀장·팀원) 이름은 판단 근거로 DB에서 그때그때 읽는다.
// MAIL_TRIAGE_USER(읽을 계정, 예: admin@ghsnu.com)가 없으면 아무것도 하지 않는다.

const CHANNEL = process.env.MAIL_TRIAGE_CHANNEL_ID ?? "C0BMU2J809J"; // #대외협력-수주-메일함
const MENTION = "<!subteam^S0BDAEGF5L6>"; // @dhm(대외협력팀)
const FIRST_LOOKBACK_MS = 6 * 60 * 60 * 1000; // 처음 켤 때는 최근 6시간만 본다(지난 메일이 한꺼번에 올라가지 않게).
const OVERLAP_MS = 60 * 60 * 1000; // 늦게 색인되는 메일을 놓치지 않게 마지막 메일 1시간 전부터 다시 본다(이미 본 건 건너뛴다).
const BODY_FOR_LLM = 6000;
const BODY_FOR_SLACK = 30000;

async function externalTeam() {
  const operating = await loadOperatingCohort(prisma);
  const rows = await prisma.memberOpsRole.findMany({
    where: { opsRole: { in: ["external_lead", "external_member"] }, member: { active: true } },
    select: { opsRole: true, cohort: true, member: { select: { displayName: true, email: true } } },
  });
  const current = rows.filter((row) => row.cohort === operating);
  const list = current.length ? current : rows;
  return list.map((row) => `${row.member.displayName}(${row.opsRole === "external_lead" ? "대외협력 팀장" : "대외협력 팀원"})`);
}

export async function judge(mail: ParsedMail, team: string[]) {
  const prompt = `너는 서울대 비즈니스 데이터 분석 학회 Growth Hackers의 공용 메일함(admin@ghsnu.com)을 분류한다.
대외협력팀은 기업과의 산학협력 프로젝트를 수주한다(기업에 협업 제안 메일 보내기 → 회신·미팅·조건 협의·계약·데이터 공유·NDA·견적·일정 조율·프로젝트 진행 중 연락).
지금 대외협력팀: ${team.join(", ") || "(정보 없음)"}

이 메일이 대외협력팀이 봐야 하는 "수주·기업 협업" 메일인지 판단해라.
관련 있음: 기업·기관이 보낸 협업/프로젝트 문의, 우리가 보낸 산학협력 제안 메일에 대한 회신(수락·거절·보류 모두), 미팅·계약·데이터·NDA·견적·세금계산서 등 진행 중인 기업 프로젝트 연락, 대외협력팀 사람을 찾는 기업 연락.
관련 없음: 광고·뉴스레터·마케팅, 구글/슬랙/노션 등 서비스 자동 알림, 학회 지원자·리크루팅 문의, 학교·동아리 공지, 회원 개인 연락, 결제 영수증(기업 프로젝트와 무관한 것), 스팸.
지금 대외협력 팀장의 이름이 메일(받는 사람·본문·서명 인용 등)에 나오면 수주 관련일 가능성이 크다(우리 제안 메일에 팀장 이름으로 서명한다) — 참고하되 내용으로 판단해라.
애매하면 관련 있음으로 본다(놓치는 것이 더 나쁘다).

보낸 사람: ${mail.from}
받는 사람: ${mail.to}
제목: ${mail.subject}
첨부: ${mail.attachments.join(", ") || "없음"}
본문:
${mail.text.slice(0, BODY_FOR_LLM)}`;
  const { value } = await runStructuredOutput<{ relevant: boolean; reason: string }>(prompt, {
    type: "object",
    properties: {
      relevant: { type: "boolean" },
      reason: { type: "string", description: "한국어 한 문장" },
    },
    required: ["relevant", "reason"],
  });
  return value;
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function slackText(mail: ParsedMail, user: string) {
  const link = `https://mail.google.com/mail/u/${encodeURIComponent(user)}/#all/${mail.threadId}`;
  const when = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(mail.receivedAt);
  const body = mail.text.length > BODY_FOR_SLACK ? `${mail.text.slice(0, BODY_FOR_SLACK)}\n…(이하 생략 — Gmail에서 전체 보기)` : mail.text;
  return [
    `${MENTION} 수주 관련 메일 · <${link}|Gmail에서 열기>`,
    `*보낸 사람* ${escape(mail.from)}`,
    `*제목* ${escape(mail.subject)}`,
    `*받은 시각* ${when}`,
    ...(mail.attachments.length ? [`*첨부* ${escape(mail.attachments.join(", "))}`] : []),
    "",
    escape(body) || "(본문 없음)",
  ].join("\n");
}

/** 한 번 실행: 새 메일을 판단하고, 관련 있는 것만 채널에 올린다. 올리기에 실패한 것은 다음 실행에 다시 올린다. */
export async function triageInbox() {
  const user = process.env.MAIL_TRIAGE_USER?.trim();
  if (!user) return { skipped: "MAIL_TRIAGE_USER not set" };

  const last = await prisma.dhMailTriage.findFirst({ orderBy: { receivedAt: "desc" }, select: { receivedAt: true } });
  const since = last ? last.receivedAt.getTime() - OVERLAP_MS : Date.now() - FIRST_LOOKBACK_MS;
  const ids = await listInboxSince(user, Math.floor(since / 1000));
  const seen = new Set(
    (await prisma.dhMailTriage.findMany({ where: { messageId: { in: ids } }, select: { messageId: true } })).map((r) => r.messageId),
  );
  const team = await externalTeam();
  let judged = 0;
  for (const id of ids.filter((id) => !seen.has(id))) {
    const mail = parseMessage(await getMessage(user, id));
    // 우리가 보낸 메일(받은편지함에 남은 자기 발신)은 판단하지 않는다.
    const own = emailOf(mail.from) === user.toLowerCase();
    const verdict = own ? { relevant: false, reason: "보낸 메일" } : await judge(mail, team);
    await prisma.dhMailTriage.create({
      data: {
        messageId: mail.id,
        threadId: mail.threadId,
        receivedAt: mail.receivedAt,
        sender: mail.from.slice(0, 500),
        subject: mail.subject.slice(0, 500),
        relevant: verdict.relevant,
        reason: verdict.reason.slice(0, 500),
      },
    });
    judged += 1;
  }

  // 관련 있는데 아직 못 올린 메일(이번에 판단한 것 + 지난번 실패한 것)을 받은 순서대로 올린다.
  const pending = await prisma.dhMailTriage.findMany({
    where: { relevant: true, slackTs: null },
    orderBy: { receivedAt: "asc" },
    take: 20,
  });
  let posted = 0;
  for (const row of pending) {
    const mail = parseMessage(await getMessage(user, row.messageId));
    const res = (await slackApi("chat.postMessage", { channel: CHANNEL, text: slackText(mail, user), unfurl_links: false, unfurl_media: false })) as {
      ok: boolean;
      ts?: string;
    };
    if (!res.ok || !res.ts) continue;
    await prisma.dhMailTriage.update({ where: { messageId: row.messageId }, data: { slackTs: res.ts } });
    posted += 1;
  }
  return { judged, posted };
}
