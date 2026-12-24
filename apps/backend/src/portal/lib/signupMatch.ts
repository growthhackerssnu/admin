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
