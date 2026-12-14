import { z } from "zod";

// 회원별 화면 설정(core.member_preferences.data). 어느 기기에서 열어도 같게 계정에 둔다.
// 프론트 lib/accountPrefs.ts가 읽고 쓴다. 보낸 키만 바꾸고 나머지는 그대로 둔다.
export const memberPreferencesSchema = z
  .object({
    theme: z.enum(["light", "dark", "system"]).optional(),
    deco: z
      .object({ theme: z.string().max(40), on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
      .nullable()
      .optional(),
    decoSeen: z.array(z.string().max(40)).max(40).optional(),
  })
  .strict();

export type MemberPreferences = z.infer<typeof memberPreferencesSchema>;

/** 저장된 값(형식이 어긋난 키는 버린다)에 바뀐 키만 덮어쓴다. */
export function mergePreferences(saved: unknown, patch: MemberPreferences): MemberPreferences {
  return { ...readPreferences(saved), ...patch };
}

export function readPreferences(saved: unknown): MemberPreferences {
  if (!saved || typeof saved !== "object") return {};
  const out: MemberPreferences = {};
  for (const [key, value] of Object.entries(saved)) {
    const one = memberPreferencesSchema.safeParse({ [key]: value });
    if (one.success) Object.assign(out, one.data);
  }
  return out;
}
