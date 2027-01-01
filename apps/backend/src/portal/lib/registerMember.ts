// 어드민에서 회원을 일괄 초대한다(POST /api/v1/admin/members). 그핵드인의 원본은 이제 어드민 DB라서
// Notion에 페이지를 먼저 만들게 하지 않는다. 명단(core.people_directory)에 이미 있는데 가입만 안 한 사람이면
// 회원만 만들어 그 줄에 연결하고(linkMember), 없는 사람이면 여기서 한 사람마다:
//   ① Notion People DB에 사본 페이지(이름·기수·이메일 + Careers/Activities/Projects 제목)를 만든다 — 그 페이지 ID가
//      그핵드인 프로필 ID다(백서 참여인원 relation이 이 페이지를 가리킨다)
//   ② 회원(core.members) · 명단(core.people_directory, 바로 그 회원 것으로 표시) · 빈 프로필(hr.profiles)을 만든다
//   ③ Supabase 초대 메일을 보낸다. 링크로 들어와 로그인하면 빈 프로필을 채워 수정 요청을 올리고 PR팀이 승인한다
// DB에 쓰다가 실패하면 방금 만든 Notion 페이지를 보관함으로 옮겨 반쪽 등록을 남기지 않는다.
import { prisma } from "@/lib/prisma";
import { getNotionClient } from "@/portal/lib/notion";
import { normalizeCohort, normalizeName } from "@/portal/lib/normalize";
import { pickInviteEntry } from "@/portal/lib/signupMatch";
import { notifyNewMember } from "@/portal/lib/newMemberNotice";
import { ensurePeriodOption } from "@/hr/lib/notionOptions";
import { DEFAULT_PERSON_ICON } from "@/hr/lib/personIcons";
import { invalidatePeople } from "@/hr/lib/peopleCache";
import { invalidateFieldOptions } from "@/hr/lib/fieldOptions";
import { getStorageAdminClient } from "@/hr/lib/profileImage";

export type Invitee = { email: string; name: string; cohort: number };
export type InviteResult = Invitee & {
  status: "invited" | "registered" | "exists" | "failed";
  message?: string;
};

const INVITE_REDIRECT = `${process.env.ADMIN_APP_URL ?? "https://admin.ghsnu.com"}/hr`;

const heading = (text: string) => ({ type: "heading_1" as const, heading_1: { rich_text: [{ text: { content: text } }] } });

export async function registerMember({ name, cohort, email }: Invitee, role: "acting" | "alumni") {
  const databaseId = process.env.NOTION_PEOPLE_DATABASE_ID;
  if (!databaseId) throw new Error("NOTION_PEOPLE_DATABASE_ID가 설정되지 않았습니다.");
  const notion = getNotionClient();
  // 기수는 노션에서 선택(select) 속성이다. 새 기수면 쓰던 색 순서대로 선택지를 먼저 만든다.
  await ensurePeriodOption(databaseId, process.env.NOTION_COHORT_PROPERTY ?? "기수", String(cohort));
  const page = await notion.pages.create({
    parent: { database_id: databaseId },
    icon: DEFAULT_PERSON_ICON, // 사진을 올리면 다음 동기화가 사진으로 바꾼다
    properties: {
      [process.env.NOTION_NAME_PROPERTY ?? "Name"]: { title: [{ text: { content: name } }] },
      [process.env.NOTION_COHORT_PROPERTY ?? "기수"]: { select: { name: String(cohort) } },
      [process.env.NOTION_EMAIL_PROPERTY ?? "이메일"]: { email },
    },
    children: [heading("Careers"), heading("Activities"), heading("Projects")],
  });

  try {
    const created = await prisma.$transaction(async (tx) => {
      const added = await tx.member.create({ data: { email, displayName: name, role } });
      await tx.peopleDirectory.create({
        data: {
          notionPageId: page.id,
          cohort: String(cohort),
          cohortNormalized: normalizeCohort(String(cohort)),
          name,
          nameNormalized: normalizeName(name),
          knownEmail: email,
          claimedByMemberId: added.id,
          claimedAt: new Date(),
          // 방금 만든 노션 페이지엔 직책·소속팀이 없다 — 운영팀 직책 동기화의 기준값(opsRoleSync.ts).
          notionOpsRoles: [],
          opsRolesSyncedAt: new Date(),
        },
      });
      await tx.profile.create({ data: { notionPageId: page.id, name, cohort, email } });
      return added;
    });
    invalidatePeople();
    invalidateFieldOptions(); // 새 기수면 Notion 기수 옵션이 생겼다 — 기수 드롭다운에 바로 보이게
    await notifyNewMember({ name, cohort: String(cohort), email, role: created.role, source: "admin" });
    return { id: created.id, notionPageId: page.id };
  } catch (error) {
    await notion.pages.update({ page_id: page.id, archived: true }).catch(() => undefined);
    throw error;
  }
}

type DirectoryEntry = { id: string; notionPageId: string; cohort: string; name: string };

/** 이미 명단에 있는 사람을 회원으로 만들고 그 줄에 연결한다. 노션 페이지·명단의 이름·기존 프로필은 그대로 둔다. */
export async function linkMember(entry: DirectoryEntry, email: string, role: "acting" | "alumni") {
  const { notionPageId, name, cohort } = entry;
  const created = await prisma.$transaction(async (tx) => {
    const added = await tx.member.create({ data: { email, displayName: name, role } });
    // 그 사이 본인이 직접 가입했으면 조건에 안 맞아 실패하고, 만든 회원도 되돌린다.
    await tx.peopleDirectory.update({
      where: { id: entry.id, AND: { claimedByMemberId: null } },
      data: { claimedByMemberId: added.id, claimedAt: new Date() },
    });
    await tx.profile.upsert({
      where: { notionPageId },
      create: { notionPageId, name, cohort: Number(normalizeCohort(cohort)), email },
      update: {},
    });
    return added;
  });
  invalidatePeople();
  await notifyNewMember({ name, cohort, email, role: created.role, source: "admin" });
  return { id: created.id, notionPageId };
}

/** 한 줄 "이메일, 이름, 기수"씩 초대한다. 한 사람이 실패해도 나머지는 계속한다. */
export async function inviteMembers(people: Invitee[]): Promise<InviteResult[]> {
  // 가장 최근 기수(명단·이번 초대 중 큰 값)는 acting(새로 들어온 학회원), 그보다 옛 기수는 alumni —
  // 노션 명단 자동 가입(peopleDirectorySync.ts)과 같은 규칙.
  const known = await prisma.peopleDirectory.findMany({
    select: {
      id: true,
      notionPageId: true,
      cohort: true,
      cohortNormalized: true,
      name: true,
      nameNormalized: true,
      knownEmail: true,
      claimedByMemberId: true,
    },
  });
  const batchEmails = people.map((p) => p.email);
  const latest = Math.max(0, ...known.map((r) => Number(r.cohortNormalized) || 0), ...people.map((p) => p.cohort));
  const auth = getStorageAdminClient()?.auth.admin;

  const results: InviteResult[] = [];
  for (const person of people) {
    const email = person.email.trim().toLowerCase();
    const invitee = { ...person, email };
    if (await prisma.member.findFirst({ where: { email: { equals: email, mode: "insensitive" } } })) {
      results.push({ ...invitee, status: "exists", message: "이미 회원입니다." });
      continue;
    }
    const entry = pickInviteEntry(
      known,
      { email, cohortNormalized: normalizeCohort(String(person.cohort)), nameNormalized: normalizeName(person.name) },
      batchEmails,
    );
    if (entry === "ambiguous") {
      results.push({ ...invitee, status: "failed", message: "같은 기수에 이름이 같은 사람이 여럿 있어요. 명단에 적힌 이메일로 초대해 주세요." });
      continue;
    }
    if (entry?.claimedByMemberId) {
      results.push({ ...invitee, status: "exists", message: "이미 다른 이메일로 가입한 회원입니다." });
      continue;
    }
    const linked = entry ? `기존 명단(${normalizeCohort(entry.cohort)}기 ${entry.name})에 연결했어요.` : undefined;
    try {
      if (entry) {
        const added = await linkMember(entry, email, Number(entry.cohortNormalized) >= latest ? "acting" : "alumni");
        entry.claimedByMemberId = added.id;
      } else {
        await registerMember(invitee, person.cohort >= latest ? "acting" : "alumni");
      }
    } catch (error) {
      console.error(`[invite] ${email} 등록 실패`, error);
      results.push({ ...invitee, status: "failed", message: error instanceof Error ? error.message : "등록하지 못했습니다." });
      continue;
    }
    // 초대 메일. 이미 로그인 계정(구글)이 있는 이메일이면 Supabase가 거절한다 — 그 사람은 그냥 구글로 로그인하면 된다.
    const sent = auth ? await auth.inviteUserByEmail(email, { redirectTo: INVITE_REDIRECT }) : null;
    results.push(
      sent && !sent.error
        ? { ...invitee, status: "invited", message: linked }
        : {
            ...invitee,
            status: "registered",
            message: [linked, sent?.error?.message ?? "초대 메일 설정(SUPABASE_SERVICE_ROLE_KEY)이 없어 메일은 보내지 않았습니다."]
              .filter(Boolean)
              .join(" "),
          },
    );
  }
  return results;
}
