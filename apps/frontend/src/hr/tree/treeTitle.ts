// "양기서" → "기서의 트리", "김재욱" → "재욱이의 트리": 성을 떼고, 받침으로 끝나면 "이"를 붙인다(Jay 2026-12-20).
// 한글 이름만: 4글자는 두 글자 성(남궁·선우 등)으로 보고 둘을 뗀다. 한글이 아니면 이름 그대로.
export function treeTitle(name: string) {
  const n = name.trim();
  const given = /^[가-힣]{2,4}$/.test(n) ? n.slice(n.length === 4 ? 2 : 1) : n;
  const last = given.charCodeAt(given.length - 1);
  const batchim = last >= 0xac00 && last <= 0xd7a3 && (last - 0xac00) % 28 !== 0;
  return `${given}${batchim ? "이" : ""}의 트리`;
}
