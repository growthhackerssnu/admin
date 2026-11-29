const WIP = /\s*\(\s*wip\s*\)\s*$/i;
const key = (name: string) => name.replace(/\s+/g, "").toLocaleLowerCase();

export type WipPlan =
  | { kind: "merge"; source: { id: string; name: string }; target: { id: string; name: string } }
  | { kind: "rename"; source: { id: string; name: string }; name: string }
  | { kind: "ambiguous"; source: { id: string; name: string }; matches: { id: string; name: string }[] };

/**
 * 이름이 "(WIP)"로 끝나는 기업마다 할 일을 정한다. "(WIP)"를 뺀 이름(앞뒤 공백·대소문자·띄어쓰기 무시)과
 * 같은 기업이 하나 있으면 그 기업으로 합치고, 없으면 "(WIP)"만 떼어 이름을 바꾼다. 둘 이상이면 손으로 정하게 둔다.
 */
export function planWipCleanup(companies: { id: string; name: string }[]): WipPlan[] {
  const plain = companies.filter((c) => !WIP.test(c.name));
  return companies
    .filter((c) => WIP.test(c.name))
    .map((source) => {
      const name = source.name.replace(WIP, "").trim();
      const matches = plain.filter((c) => key(c.name) === key(name));
      if (matches.length === 1) return { kind: "merge", source, target: matches[0]! };
      if (matches.length > 1) return { kind: "ambiguous", source, matches };
      return { kind: "rename", source, name };
    });
}
