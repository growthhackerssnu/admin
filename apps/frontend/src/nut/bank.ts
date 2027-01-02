// 계좌는 한 칸에 "신한 110-..."처럼 자유롭게 적는다. 그 글자에서 은행을 찾아 로고로 바꿔 보여 준다.
// 증권사("토스증권")나 모르는 은행은 찾지 않고 적힌 글자를 그대로 둔다.
export interface Bank {
  name: string;
  logo: string;
}

const BANKS: [logo: string, name: string, aliases: string[]][] = [
  ["toss", "토스뱅크", ["토스", "toss"]],
  ["kakao", "카카오뱅크", ["카카오", "카뱅", "kakao"]],
  ["kbank", "케이뱅크", ["케이뱅크", "케뱅", "k뱅크", "kbank"]],
  ["kb", "국민은행", ["국민", "kb"]],
  ["shinhan", "신한은행", ["신한"]],
  ["woori", "우리은행", ["우리"]],
  ["hana", "하나은행", ["하나", "외환"]],
  ["nh", "농협은행", ["농협", "nh"]],
  ["ibk", "기업은행", ["기업", "ibk"]],
  ["im", "iM뱅크", ["대구", "아이엠", "im뱅크"]],
  ["mg", "새마을금고", ["새마을금고", "새마을", "mg"]],
  ["sc", "SC제일은행", ["제일", "sc"]],
  ["post", "우체국", ["우체국"]],
  ["cu", "신협", ["신협"]],
  ["suhyup", "수협은행", ["수협"]],
  ["busan", "부산은행", ["부산"]],
  ["kyongnam", "경남은행", ["경남"]],
  ["gwangju", "광주은행", ["광주"]],
  ["jeonbuk", "전북은행", ["전북"]],
  ["jeju", "제주은행", ["제주"]],
  ["citi", "씨티은행", ["씨티", "citi"]],
  ["kdb", "산업은행", ["산업", "kdb"]],
];

/** 고르는 칸에 보일 은행 목록. */
export const BANK_LIST: Bank[] = BANKS.map(([logo, name]) => ({ name, logo: `/banks/${logo}.png` }));

const PREFIX = "(?:nh|kb|ibk|mg|sc|bnk|dgb|kdb|한국|지역|단위)?\\s?";
const PATTERNS = BANKS.map(([, , aliases], i) => ({
  bank: BANK_LIST[i]!,
  // 앞뒤에 다른 글자가 붙은 낱말(사람 이름, 증권사)은 은행으로 보지 않는다.
  pattern: new RegExp(`(?<![가-힣a-z])${PREFIX}(?:${aliases.join("|")})\\s?(?:은행|뱅크|bank)?(?![가-힣a-z])`, "i"),
}));

/** 적힌 계좌에서 은행과 나머지(계좌번호, 예금주)를 나눈다. */
export function splitBank(account: string): { bank: Bank | null; rest: string } {
  for (const { bank, pattern } of PATTERNS) {
    const found = pattern.exec(account);
    if (!found) continue;
    const rest = (account.slice(0, found.index) + " " + account.slice(found.index + found[0].length))
      .replace(/\(\s*\)/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^[\s:,/-]+|[\s:,/-]+$/g, "");
    if (/\d/.test(rest)) return { bank, rest };
  }
  return { bank: null, rest: account };
}

/** 고른 은행과 계좌번호를 저장할 글자로 합친다. 은행 없이 번호만 있으면 아직 덜 적은 것이라 빈 값이다. */
export function joinBank(bank: string, number: string): string {
  const text = number.trim();
  if (!text) return "";
  if (bank) return `${bank} ${text}`;
  return /[가-힣a-z]/i.test(text) ? text : "";
}
