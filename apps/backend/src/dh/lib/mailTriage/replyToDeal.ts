// 우리가 연락한 기업 담당자에게서 메일이 오면(수주 메일함 판단과 같은 근거) 그 기업의 열린 컨택을
// '연락함 → 회신 받음(논의 중)'으로 옮기고, 받은 메일을 활동 기록으로 남기고, 상대 담당자를 채운다.
// 이미 회신 뒤 단계(논의·확정·무산)면 단계는 그대로 두고 기록만 남긴다. 사람이 고친 값(이름·전화)은 덮지 않는다.
import { prisma } from "@/lib/prisma";
import { changeEngagementStage, engagementInclude, engagementStage, stageInputOf, visibleEngagementWhere } from "@/dh/lib/crm/engagement";
import { defaultActorId, queueNotionPush } from "@/dh/lib/crm/notionPipeline";
import { transitionOutcome } from "@/dh/lib/humanReview/outcome";
import { emailOf, type ParsedMail } from "./parse";
import { getThreadHeaders } from "./gmail";
import { FREE_MAIL } from "./rules";

/** "이은지 <ceo@plock.co>" → "이은지". 따옴표·주소뿐이면 null. */
export function senderName(from: string): string | null {
  const name = from.replace(/<[^>]*>/, "").replace(/["']/g, "").trim();
  return name && !name.includes("@") ? name.slice(0, 100) : null;
}

/** 서명의 첫 전화번호(휴대폰·지역번호). 인용된 이전 메일(> 로 시작하는 줄·"On … wrote:" 아래)은 보지 않는다. */
export function phoneIn(text: string): string | null {
  const own = text.split(/(?:^|\n)(?:On .+wrote:|20\d\d[.년].+작성:|-{2,} ?Original Message|> )/)[0] ?? "";
  const m = /(?<!\d)(01[016789]|0\d{1,2})[-. )]\s?(\d{3,4})[-. ](\d{4})(?!\d)/.exec(own);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** 주소 → 우리가 연락한 기업. 그 주소로 연락했던 담당자, 아니면 같은 회사 도메인(기업 도메인·그 기업에 연락한 다른 주소). */
async function companyOf(address: string) {
  const domain = address.split("@")[1] ?? "";
  // 이 주소로 연락했던 담당자 → 그 기업. 없으면 같은 회사 도메인의 기업(새 담당자가 처음 보낸 경우).
  const endpoint = await prisma.contactEndpoint.findFirst({
    where: { channel: "email", address: { equals: address, mode: "insensitive" } },
    select: { contactId: true, companyId: true },
  });
  // 같은 회사 도메인: 기업 도메인이나, 그 기업에 우리가 연락한 다른 주소(contact@ → lee@)의 도메인.
  const sameDomain = domain && !FREE_MAIL.has(domain);
  const companyId =
    endpoint?.companyId ??
    (sameDomain
      ? ((await prisma.company.findFirst({ where: { OR: [{ canonicalDomain: domain }, { domain }] }, select: { id: true } }))?.id ??
        (await prisma.contactEndpoint.findFirst({
          where: { channel: "email", address: { endsWith: `@${domain}`, mode: "insensitive" } },
          select: { companyId: true },
        }))?.companyId)
      : undefined);
  return { endpoint, companyId };
}

/**
 * 주소로 기업을 못 찾으면 같은 대화(스레드)에서 우리가 보낸 메일의 받는 사람으로 찾는다.
 * 예: 우리는 david@interviewbox.co.kr로 보냈는데 답장은 david@ablej.kr(같은 회사의 다른 도메인)에서 온 경우.
 */
async function companyFromThread(mail: ParsedMail, user: string | undefined) {
  if (!user || !mail.threadId) return undefined;
  const messages = await getThreadHeaders(user, mail.threadId).catch(() => []);
  for (const m of messages.filter((x) => x.sent && x.id !== mail.id))
    for (const to of addressesIn(m.to)) {
      const { companyId } = await companyOf(to);
      if (companyId) return companyId;
    }
  return undefined;
}

export async function applyReplyToDeal(mail: ParsedMail, user = process.env.MAIL_TRIAGE_USER?.trim()): Promise<{ engagementId: string; moved: boolean } | null> {
  const address = emailOf(mail.from);
  const found = await companyOf(address);
  const endpoint = found.endpoint;
  const companyId = found.companyId ?? (await companyFromThread(mail, user));
  if (!companyId) return null;

  const engagement = await prisma.engagement.findFirst({
    where: { AND: [visibleEngagementWhere, { companyId }] },
    include: engagementInclude,
    orderBy: [{ startedAt: "desc" }, { id: "desc" }],
  });
  if (!engagement) return null;
  const stage = engagementStage(stageInputOf(engagement));
  if (stage === "closed") return null; // 무산된 컨택은 사람이 다시 열게 둔다

  const actorId = await defaultActorId(prisma);
  const name = senderName(mail.from);
  const phone = phoneIn(mail.text);
  const moved = await prisma.$transaction(async (tx) => {
    // 상대 담당자: 연락했던 사람이면 그 사람, 아니면 새로 만든다. 이름이 비었거나 자리표시("담당자")일 때만 채운다.
    // 주소가 처음이어도 사람이 이미 상대 담당자로 같은 이름을 적어 뒀으면 그 사람에 주소를 붙인다(중복 관계자 방지).
    const sameNamed =
      !endpoint && name && engagement.counterpartContact?.name.trim() === name ? engagement.counterpartContact.id : null;
    if (sameNamed)
      await tx.contactEndpoint.create({
        data: { companyId, contactId: sameNamed, channel: "email", address, discoveryMethod: "user_provided", ownershipStatus: "supported" },
      });
    let contactId = endpoint?.contactId ?? sameNamed;
    if (contactId) {
      const contact = await tx.contact.findUnique({ where: { id: contactId }, select: { name: true, phone: true } });
      await tx.contact.update({
        where: { id: contactId },
        data: {
          ...(name && (!contact?.name.trim() || contact.name === "담당자") ? { name } : {}),
          ...(phone && !contact?.phone ? { phone } : {}),
        },
      });
    } else {
      contactId = (await tx.contact.create({ data: { companyId, name: name ?? "담당자", phone }, select: { id: true } })).id;
      await tx.contactEndpoint.create({
        data: { companyId, contactId, channel: "email", address, discoveryMethod: "user_provided", ownershipStatus: "supported" },
      });
    }
    if (!engagement.counterpartContactId)
      await tx.engagement.update({ where: { id: engagement.id }, data: { counterpartContactId: contactId } });
    await tx.engagementActivity.create({
      data: {
        engagementId: engagement.id,
        type: "email",
        body: `받은 메일: ${mail.subject}${name ? ` (${name})` : ""}`.slice(0, 2000),
        occurredAt: mail.receivedAt,
        authorId: actorId,
      },
    });
    // 대협봇 컨택이면 수주 진행상황(발송 결과)도 회신 대기 → 논의 중.
    if (engagement.outreachId) {
      const outreach = await tx.outreach.findUnique({ where: { id: engagement.outreachId }, select: { outcomeStatus: true, version: true } });
      if (outreach && (outreach.outcomeStatus ?? "pending") === "pending")
        await transitionOutcome(tx, {
          outreachId: engagement.outreachId,
          expectedVersion: outreach.version,
          from: outreach.outcomeStatus,
          to: "in_discussion",
          source: "manual",
          actorId,
          note: "회신 메일이 와서 자동으로 바꿈",
        });
    }
    if (stage !== "contacted") return false;
    await changeEngagementStage(tx, { id: engagement.id, ...stageInputOf(engagement) }, "discussing", actorId, mail.receivedAt);
    return true;
  });
  await queueNotionPush(engagement.id).catch((error) => console.error("[mail-triage] notion push", engagement.id, error));
  return { engagementId: engagement.id, moved };
}

/** 받는 사람 칸의 주소들(이름 포함 "a <x@y>, b <z@w>"). */
export const addressesIn = (header: string) =>
  [...header.matchAll(/[^\s<>,;"']+@[^\s<>,;"']+/g)].map((m) => m[0]!.toLowerCase());

/**
 * 우리가 admin 계정에서 보낸 메일(회신·후속 메일)을 받는 기업의 열린 컨택 활동으로 남긴다. 단계는 바꾸지 않는다.
 * 대협봇 첫 메일은 발송 기록(sent_messages)에 이미 있으니 그 시각 ±15분 발송이 있으면 건너뛴다.
 */
export async function applySentToDeal(mail: ParsedMail): Promise<string | null> {
  for (const address of addressesIn(mail.to)) {
    const { companyId } = await companyOf(address);
    if (!companyId) continue;
    const engagement = await prisma.engagement.findFirst({
      where: { AND: [visibleEngagementWhere, { companyId }] },
      include: { ...engagementInclude, counterpartContact: { select: { id: true, name: true, title: true } } },
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    });
    if (!engagement || engagementStage(stageInputOf(engagement)) === "closed") return null;
    const window = 15 * 60 * 1000;
    if (
      engagement.outreachId &&
      (await prisma.sentMessage.findFirst({
        where: { outreachId: engagement.outreachId, sentAt: { gte: new Date(mail.receivedAt.getTime() - window), lte: new Date(mail.receivedAt.getTime() + window) } },
        select: { id: true },
      }))
    )
      return null;
    await prisma.engagementActivity.create({
      data: {
        engagementId: engagement.id,
        type: "email",
        body: `보낸 메일: ${mail.subject}`.slice(0, 2000),
        occurredAt: mail.receivedAt,
        authorId: await defaultActorId(prisma),
      },
    });
    await queueNotionPush(engagement.id).catch((error) => console.error("[mail-triage] notion push", engagement.id, error));
    return engagement.id; // 한 메일은 한 컨택에만
  }
  return null;
}
