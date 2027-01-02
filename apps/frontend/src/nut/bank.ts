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

// 은행별 하이픈 자리. 숫자 개수로 고르고, 앞자리로 더 나뉘면 그 줄을 먼저 둔다.
// 자릿수는 금융결제원 "참가기관별 CMS 계좌번호체계"(2026-12-07, cmsedi.or.kr 자료실)를 따르고,
// 국민·신한·우리·하나·농협·기업·토스·SC제일·우체국은 통장·앱에 찍히는 모양으로 묶는다.
const HYPHENS: Record<string, [groups: string, start?: RegExp][]> = {
  토스뱅크: [["2-10", /^1[79]/], ["4-4-4"]],
  카카오뱅크: [["4-2-7"]],
  케이뱅크: [["3-3-6"], ["3-4-3-4"]],
  국민은행: [["6-2-6"], ["3-2-4-3"]],
  신한은행: [["3-3-6"], ["3-2-6"], ["3-3-8"]],
  우리은행: [["4-3-6"], ["3-6-2-3"], ["3-2-7"], ["3-2-6"]],
  하나은행: [["3-6-5"], ["3-6-3"], ["3-2-6"]],
  농협은행: [["3-4-4-3", /^79/], ["3-4-4-2"], ["6-2-6"], ["4-2-6"], ["3-2-6"]],
  기업은행: [["3-4-4", /^0/], ["3-6-2-3"], ["3-2-7"], ["3-8"], ["8-2"]],
  iM뱅크: [["3-2-6-1"], ["3-2-6-3"], ["2-11"]],
  새마을금고: [["4-8-1", /^9/], ["4-2-6-1"]],
  SC제일은행: [["3-2-6"], ["3-2-8-1"]],
  우체국: [["6-2-6"], ["6-6-1"], ["3-8-1"]],
  신협: [["3-3-5-1"], ["5-2-5-1"], ["5-2-6-1"], ["3-4-4"], ["3-3-4"]],
  수협은행: [["3-2-6"], ["3-9"], ["3-11"]],
  부산은행: [["3-4-4-2"], ["3-2-6-1"]],
  경남은행: [["3-2-6-1"], ["3-9-1"]],
  광주은행: [["3-3-6"], ["1-3-8-1"]],
  전북은행: [["3-2-6-1"], ["1-3-2-6-1"]],
  제주은행: [["2-2-6"], ["3-8-1"]],
  씨티은행: [["1-6-1-2-2"], ["3-5-2-1-2"], ["3-5-2-1"]],
  산업은행: [["3-8-3", /^010/], ["3-7-1-3"], ["3-2-5-1"]],
};

/** 하이픈 없이 적힌 계좌번호에 은행별 자리대로 하이픈을 넣는다. 이미 있거나 아는 자릿수가 아니면 그대로 둔다. */
export function hyphenate(bank: string, number: string): string {
  if (/\d-\d/.test(number)) return number;
  return number.replace(/\d[\d ]{7,}\d/, (found) => {
    const digits = found.replace(/ /g, "");
    for (const [groups, start] of HYPHENS[bank] ?? []) {
      const sizes = groups.split("-").map(Number);
      if (sizes.reduce((a, b) => a + b) !== digits.length || (start && !start.test(digits))) continue;
      let at = 0;
      return sizes.map((size) => digits.slice(at, (at += size))).join("-");
    }
    return found;
  });
}

/** 적힌 계좌에서 은행과 나머지(계좌번호, 예금주)를 나눈다. */
export function splitBank(account: string): { bank: Bank | null; rest: string } {
  for (const { bank, pattern } of PATTERNS) {
    const found = pattern.exec(account);
    if (!found) continue;
    const rest = (account.slice(0, found.index) + " " + account.slice(found.index + found[0].length))
      .replace(/\(\s*\)/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^[\s:,/-]+|[\s:,/-]+$/g, "");
    if (/\d/.test(rest)) return { bank, rest: hyphenate(bank.name, rest) };
  }
  return { bank: null, rest: account };
}

/** 고른 은행과 계좌번호를 저장할 글자로 합친다. 은행 없이 번호만 있으면 아직 덜 적은 것이라 빈 값이다. */
export function joinBank(bank: string, number: string): string {
  const text = number.trim();
  if (!text) return "";
  if (bank) return `${bank} ${hyphenate(bank, text)}`;
  return /[가-힣a-z]/i.test(text) ? text : "";
}
