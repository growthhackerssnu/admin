import { prisma } from "@/lib/prisma";
import { loadOperatingCohort } from "@/pr/site";
import { randomUUID } from "node:crypto";
import { asForward, getMessage, getRaw, listInboxSince, smtpSend, trashSentCopy } from "./gmail";
import { parseMessage, type ParsedMail } from "./parse";
import { applyReplyToDeal, applySentToDeal } from "./replyToDeal";
import { FREE_MAIL, isAutomatedSender, ruleVerdict, threadVerdict, type TriageContext } from "./rules";

// admin@ghsnu.com 받은편지함 → 대외협력 수주와 관련 있는 메일만 #대외협력-수주-메일함에 원문 그대로 올린다.
// 관련 메일 판단은 규칙(rules.ts, LLM 없음). 이어진 컨택의 확정·무산 판단만 Gemini(dealOutcome.ts). 근거(지금 대외협력팀 이름, 우리가 연락한 기업 주소·도메인)는 DB에서 그때그때 읽어서
// 팀장이 바뀌어도 고칠 일이 없다. MAIL_TRIAGE_USER(읽을 계정, 예: admin@ghsnu.com)가 없으면 아무것도 하지 않는다.

// 그 채널의 이메일 주소(슬랙 채널 설정 > 이메일 보내기). 예전 Gmail 필터도 이 주소로 전달했다.
const FORWARD_TO = process.env.MAIL_TRIAGE_FORWARD_TO ?? "x-aaaavlpk4gkujpgzx4uuyfb43e@growthhackerssnu.slack.com";
const FIRST_LOOKBACK_MS = 6 * 60 * 60 * 1000; // 처음 켤 때는 최근 6시간만 본다(지난 메일이 한꺼번에 올라가지 않게).
const OVERLAP_MS = 60 * 60 * 1000; // 늦게 색인되는 메일을 놓치지 않게 마지막 메일 1시간 전부터 다시 본다(이미 본 건 건너뛴다).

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



/**
 * 원문을 채널 이메일 주소로 전달한다(슬랙이 예전 Gmail 필터 때와 같은 이메일 카드로 보여 준다 — 이력·첨부 포함).
 * 예전엔 봇이 @dhm 한 줄을 따로 붙였는데 메시지가 둘로 나뉘어 뺐다(2026-12-03). 올린 표시로 "forwarded"를 돌려준다.
 */
export async function forwardMail(mail: ParsedMail, user: string, target: { email: string }) {
  // 원래 To·Cc를 그대로 보여 주고 실제로는 채널 주소에만(SMTP). 원래 Cc에 있던 사람에게는 가지 않는다.
  const messageId = `fwd-${randomUUID()}@ghsnu.com`;
  await smtpSend(user, target.email, asForward(await getRaw(user, mail.id), { user, to: target.email, keepRecipients: true, messageId }));
  // 보낸편지함에 남는 사본(bcc: x-…)은 지운다. 못 지워도 전달은 된 것이니 기록만 남긴다.
  const trashed = await trashSentCopy(user, messageId).catch((error) => (console.error("[mail-triage] sent copy trash failed", mail.id, error), -1));
  if (trashed === 0) console.warn("[mail-triage] sent copy not found", mail.id, messageId);
  return "forwarded";
}

const SENT_REASON = "보낸 메일(컨택 기록)";

/** 보낸편지함: 우리가 보낸 회신·후속 메일을 수주 관리 컨택 활동으로 남긴다. 채널에는 올리지 않는다(relevant=false). */
async function logSentMail(user: string) {
  const last = await prisma.dhMailTriage.findFirst({ where: { reason: SENT_REASON }, orderBy: { receivedAt: "desc" }, select: { receivedAt: true } });
  const since = last ? last.receivedAt.getTime() - OVERLAP_MS : Date.now() - FIRST_LOOKBACK_MS;
  const ids = await listInboxSince(user, Math.floor(since / 1000), 30, "sent");
  const seen = new Set(
    (await prisma.dhMailTriage.findMany({ where: { messageId: { in: ids } }, select: { messageId: true } })).map((r) => r.messageId),
  );
  let logged = 0;
  for (const id of ids.filter((id) => !seen.has(id))) {
    const mail = parseMessage(await getMessage(user, id));
    await prisma.dhMailTriage.create({
      data: { messageId: mail.id, threadId: mail.threadId, receivedAt: mail.receivedAt, sender: mail.from.slice(0, 500), subject: mail.subject.slice(0, 500), relevant: false, reason: SENT_REASON },
    });
    if (await applySentToDeal(mail).catch((error) => (console.error("[mail-triage] sent → deal failed", mail.id, error), null))) logged += 1;
  }
  return logged;
}

/** 한 번 실행: 새 메일을 판단하고, 관련 있는 것만 채널에 올린다. 올리기에 실패한 것은 다음 실행에 다시 올린다. */
export async function triageInbox() {
  const user = process.env.MAIL_TRIAGE_USER?.trim();
  if (!user) return { skipped: "MAIL_TRIAGE_USER not set" };

  const last = await prisma.dhMailTriage.findFirst({ where: { NOT: { reason: SENT_REASON } }, orderBy: { receivedAt: "desc" }, select: { receivedAt: true } });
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
    // 연락한 기업에서 온 회신이면 수주 관리 컨택을 '회신 받음'(확정·무산을 말하면 그 단계)으로 옮기고 상대 담당자를 채운다(replyToDeal.ts).
    if (verdict.relevant && !isAutomatedSender(mail.from))
      await applyReplyToDeal(mail).catch((error) => console.error("[mail-triage] reply → deal failed", mail.id, error));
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
    const ts = await forwardMail(mail, user, { email: FORWARD_TO }).catch((error) => {
      console.error("[mail-triage] forward failed", row.messageId, error);
      return null;
    });
    if (!ts) continue;
    await prisma.dhMailTriage.update({ where: { messageId: row.messageId }, data: { slackTs: ts } });
    posted += 1;
  }
  const sentLogged = await logSentMail(user).catch((error) => (console.error("[mail-triage] sent scan failed", error), 0));
  return { judged, posted, sentLogged };
}
