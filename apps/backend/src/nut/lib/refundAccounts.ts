import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getPeopleList } from "@/hr/lib/peopleCache";

// 환급 계좌 입력 검증. 라우트와 테스트가 같이 쓴다.
export const refundAccountInput = z.object({
  // 그핵드인 페이지 ID. 있으면 이 사람, 없으면 이름·기수·이메일로 명단에서 찾는다.
  personId: z.string().trim().nullish(),
  name: z.string().trim().min(1, "이름을 입력하세요."),
  cohort: z.string().trim().nullish(),
  email: z.string().trim().email("이메일 형식이 아닙니다.").or(z.literal("")).nullish(),
  bankAccount: z.string().trim().min(1, "계좌를 입력하세요.").max(100),
});

// 한 사람(기존 방식) 또는 여러 사람('모두 저장')을 한 번에 저장한다.
export const refundSaveBody = z.union([
  z.object({
    periodId: z.string().optional(),
    accounts: z.array(refundAccountInput).min(1, "저장할 계좌가 없습니다.").max(300),
  }),
  refundAccountInput.extend({ periodId: z.string().optional() }),
]);

// 한 사람(id) 또는 한 기수 통째로(ids). 화면이 확인 창에 보여준 바로 그 행들만 지운다.
export const refundDeleteBody = z.union([
  z.object({ id: z.string().min(1), periodId: z.string().optional() }),
  z.object({
    ids: z
      .array(z.string().min(1))
      .min(1, "지울 계좌가 없습니다.")
      .max(500)
      .refine((ids) => new Set(ids).size === ids.length, "같은 계좌가 두 번 들어 있습니다."),
    periodId: z.string().optional(),
  }),
]);

// 빈 칸(아직 계좌가 없는 사람)을 만들 명단. 총무·admin에게만 준다(라우트에서 막는다).
// members: 지금 활동 중(acting)인 회원 — 그핵드인 프로필을 연결했으면 기수가 붙는다.
// people: 그핵드인 전체 명단(이름·기수) — '새 기수 불러오기'에서 기수를 골라 쓴다.
export async function getRefundCandidates() {
  const [members, people] = await Promise.all([
    prisma.member.findMany({
      where: { role: "acting", active: true },
      select: { email: true, displayName: true, claimedPersonEntry: { select: { cohort: true } } },
    }),
    // Notion이 잠깐 안 돼도 활동 회원 빈 칸은 보여준다.
    getPeopleList().catch((error) => {
      console.error("[refund-accounts] 그핵드인 명단을 불러오지 못했습니다.", error);
      return [];
    }),
  ]);
  return {
    members: members.map((member) => ({
      name: member.displayName,
      email: member.email.toLowerCase(),
      cohort: member.claimedPersonEntry ? `${member.claimedPersonEntry.cohort}기` : null,
    })),
    people: people.map((person) => ({ name: person.name, cohort: `${person.cohort}기` })),
  };
}
