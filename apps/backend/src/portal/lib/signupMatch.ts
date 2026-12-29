type Entry = { knownEmail: string; claimedByMemberId: string | null };

const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// 기수·이름이 같은 명단 항목 가운데 가입하려는 사람을 이메일로 가린다.
// - 적은 이메일이 명단 이메일과 같은 항목이 있으면 그 사람이다(같은 사람이 두 줄이면 가입된 줄이 먼저).
// - 없으면 아직 가입하지 않은 사람이 한 명일 때만 그 사람으로 본다. 코드는 그 사람의 명단 이메일로 간다.
// - 그래도 못 가리면 null: 화면에서 명단 이메일을 물어본다.
// 명단 이메일을 적었는데(listedEmail) 맞는 항목이 없으면 짐작하지 않는다.
export function pickSignupPerson<T extends Entry>(matches: T[], emails: { desiredEmail: string; listedEmail?: string }): T | null {
  if (matches.length === 1) return matches[0]!;
  const email = emails.listedEmail || emails.desiredEmail;
  const byEmail = matches.filter((m) => sameEmail(m.knownEmail, email));
  if (byEmail.length) return byEmail.find((m) => m.claimedByMemberId) ?? byEmail[0]!;
  if (emails.listedEmail) return null;
  const open = matches.filter((m) => !m.claimedByMemberId);
  return open.length === 1 ? open[0]! : null;
}

type InviteEntry = Entry & { cohortNormalized: string; nameNormalized: string };

// 일괄 초대할 사람이 이미 명단에 있는지 찾는다.
// - 이메일이 명단 이메일과 같으면 이름·기수와 상관없이 그 사람이다(가입된 줄이 먼저).
// - 없으면 기수·이름이 같고 아직 가입하지 않은 사람. 단, 그 줄의 이메일을 같이 초대하는 다른 사람이
//   쓰고 있으면(batchEmails) 그 사람 몫이라 뺀다. 가입된 사람은 이메일이 다르면 동명이인으로 본다.
// - 그런 사람이 둘 이상이면 "ambiguous": 짐작하지 않는다.
export function pickInviteEntry<T extends InviteEntry>(
  entries: T[],
  invitee: { email: string; cohortNormalized: string; nameNormalized: string },
  batchEmails: string[],
): T | "ambiguous" | null {
  const byEmail = entries.filter((e) => sameEmail(e.knownEmail, invitee.email));
  if (byEmail.length) return byEmail.find((e) => e.claimedByMemberId) ?? byEmail[0]!;
  const open = entries.filter(
    (e) =>
      !e.claimedByMemberId &&
      e.cohortNormalized === invitee.cohortNormalized &&
      e.nameNormalized === invitee.nameNormalized &&
      !batchEmails.some((email) => sameEmail(email, e.knownEmail)),
  );
  return open.length > 1 ? "ambiguous" : (open[0] ?? null);
}
