import { prisma } from "@/lib/prisma";
import { slackApi } from "@/hr/lib/slack";
import { loadOperatingCohort } from "@/pr/site";
import { getMessage, listInboxSince } from "./gmail";
import { latestReply, parseMessage, type ParsedMail } from "./parse";
import { FREE_MAIL, isAutomatedSender, ruleVerdict, threadVerdict, type TriageContext } from "./rules";

// admin@ghsnu.com 받은편지함 → 대외협력 수주와 관련 있는 메일만 #대외협력-수주-메일함에 원문 그대로 올리고 @dhm을 부른다.
// 판단은 규칙(rules.ts, LLM 없음). 근거(지금 대외협력팀 이름, 우리가 연락한 기업 주소·도메인)는 DB에서 그때그때 읽어서
// 팀장이 바뀌어도 고칠 일이 없다. MAIL_TRIAGE_USER(읽을 계정, 예: admin@ghsnu.com)가 없으면 아무것도 하지 않는다.

const CHANNEL = process.env.MAIL_TRIAGE_CHANNEL_ID ?? "C0BMU2J809J"; // #대외협력-수주-메일함
const MENTION = "<!subteam^S0BDAEGF5L6>"; // @dhm(대외협력팀)
const FIRST_LOOKBACK_MS = 6 * 60 * 60 * 1000; // 처음 켤 때는 최근 6시간만 본다(지난 메일이 한꺼번에 올라가지 않게).
const OVERLAP_MS = 60 * 60 * 1000; // 늦게 색인되는 메일을 놓치지 않게 마지막 메일 1시간 전부터 다시 본다(이미 본 건 건너뛴다).
// 슬랙은 긴 글을 여러 메시지로 쪼갠다 — 한 메시지에 들어가게(인용은 빼고 최신 답장만).
const BODY_FOR_SLACK = 3000;

async function context(user: string): Promise<TriageContext> {
  const operating = await loadOperatingCohort(prisma);
  const [rows, endpoints, posted] = await Promise.all([
    prisma.memberOpsRole.findMany({
      where: { opsRole: { in: ["external_lead", "external_member"] }, member: { active: true } },
      select: { opsRole: true, cohort: true, member: { select: { displayName: true } } },
    }),
    // 우리가 메일을 보냈거나 보내려고 고른 기업 담당자 주소와 그 기업 도메인.
    prisma.contactEndpoint.findMany({
      where: { channel: "email", OR: [{ recipientOnSends: { some: {} } }, { recipientOnOutreaches: { some: {} } }] },
      select: { address: true, company: { select: { canonicalDomain: true, domain: true } } },
    }),
    prisma.dhMailTriage.findMany({ where: { relevant: true }, select: { sender: true } }),
  ]);
  const current = rows.filter((row) => row.cohort === operating);
  const team = current.length ? current : rows;
  const knownEmails = new Set(endpoints.map((e) => e.address.trim().toLowerCase()));
  const knownDomains = new Set(
    endpoints
      .flatMap((e) => [e.address.split("@")[1], e.company.canonicalDomain, e.company.domain])
      .map((d) => (d ?? "").trim().toLowerCase().replace(/^www\./, ""))
      .filter((d) => d && !FREE_MAIL.has(d)),
  );
  return {
    user,
    leads: team.filter((r) => r.opsRole === "external_lead").map((r) => r.member.displayName),
    members: team.filter((r) => r.opsRole === "external_member").map((r) => r.member.displayName),
    knownEmails,
    knownDomains,
    learnedDomains: new Set(
      posted
        .map((row) => (/<([^>]+)>/.exec(row.sender)?.[1] ?? row.sender).trim().toLowerCase().split("@")[1] ?? "")
        .filter((d) => d && !FREE_MAIL.has(d) && !/\.(ac|go|or)\.kr$|\.edu$|\.gov$|ghsnu\.com$/.test(d)),
    ),
  };
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * 채널 메시지 한 개: 예전 Gmail 전달(슬랙 Email 카드)처럼 짧게 — @dhm, 제목(누르면 Gmail), 보낸 사람·시각·첨부.
 * 본문(최신 답장, 이전 대화 인용 제외)은 그 메시지의 스레드 댓글로 따로 단다(postMail).
 */
export function slackCard(mail: ParsedMail, user: string) {
  const link = `https://mail.google.com/mail/u/${encodeURIComponent(user)}/#all/${mail.threadId}`;
  const when = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(mail.receivedAt);
  const sender = escape(mail.from.replace(/"/g, ""));
  const meta = [sender, when, ...(mail.attachments.length ? [`첨부 ${mail.attachments.length}개`] : [])].join("  ·  ");
  return {
    // 알림·검색에 쓰이는 글자(블록을 못 그리는 곳에서도 이게 보인다).
    text: `${MENTION} :email: ${escape(mail.subject)} — ${sender}`,
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: `${MENTION}  :email:  *<${link}|${escape(mail.subject)}>*` } },
      { type: "context", elements: [{ type: "mrkdwn", text: meta }] },
    ],
  };
}

/** 스레드 댓글로 다는 본문: 최신 답장만, 한 메시지 길이로. */
export function slackBody(mail: ParsedMail) {
  const reply = latestReply(mail.text);
  const trimmed = reply.length > BODY_FOR_SLACK ? `${reply.slice(0, BODY_FOR_SLACK)}\n…(이하 생략)` : reply;
  const quoted = reply.length < mail.text.trim().length ? "\n\n_이전 대화는 Gmail에서 보기_" : "";
  const files = mail.attachments.length ? `\n\n:paperclip: ${escape(mail.attachments.join(", "))}` : "";
  return `${escape(trimmed) || "(본문 없음)"}${files}${quoted}`;
}

/** 카드를 올리고 본문을 스레드에 단다. 카드의 ts를 돌려준다(못 올리면 null). */
export async function postMail(channel: string, mail: ParsedMail, user: string) {
  const card = (await slackApi("chat.postMessage", { channel, ...slackCard(mail, user), unfurl_links: false, unfurl_media: false })) as { ok: boolean; ts?: string };
  if (!card.ok || !card.ts) return null;
  await slackApi("chat.postMessage", { channel, thread_ts: card.ts, text: slackBody(mail), unfurl_links: false, unfurl_media: false });
  return card.ts;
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
  const ctx = await context(user);
  let judged = 0;
  for (const id of ids.filter((id) => !seen.has(id))) {
    const mail = parseMessage(await getMessage(user, id));
    // 이미 관련으로 올린 대화의 후속 메일은 관련(우리가 보낸 것·자동 발송 제외).
    const threadRelevant = await prisma.dhMailTriage.findFirst({ where: { threadId: mail.threadId, relevant: true }, select: { messageId: true } });
    let verdict = threadRelevant ? threadVerdict(mail, ctx) : ruleVerdict(mail, ctx);
    // 같은 자동 알림이 두 통씩 오는 경우(전자계약 서명완료 등): 하루 안에 같은 보낸 사람·제목으로 올린 게 있으면 건너뛴다.
    if (verdict.relevant && isAutomatedSender(mail.from)) {
      const twin = await prisma.dhMailTriage.findFirst({
        where: { relevant: true, sender: mail.from.slice(0, 500), subject: mail.subject.slice(0, 500), receivedAt: { gte: new Date(mail.receivedAt.getTime() - 86_400_000) } },
        select: { messageId: true },
      });
      if (twin) verdict = { relevant: false, reason: "같은 알림 중복" };
    }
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
    const ts = await postMail(CHANNEL, mail, user);
    if (!ts) continue;
    await prisma.dhMailTriage.update({ where: { messageId: row.messageId }, data: { slackTs: ts } });
    posted += 1;
  }
  return { judged, posted };
}
