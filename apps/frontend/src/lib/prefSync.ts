// 화면 설정을 바꿨다고 계정 동기화(lib/accountPrefs.ts)에 알리는 통로.
// theme.ts·season.ts가 accountPrefs(→ supabase)를 직접 불러오지 않게 사이에 둔다.
export type DecoChoice = { theme: string; on: string };
export type PrefPatch = {
  theme?: "light" | "dark" | "system";
  deco?: DecoChoice | null;
  decoSeen?: string[];
};

let sink: ((patch: PrefPatch) => void) | null = null;

export function setPrefSink(fn: (patch: PrefPatch) => void) {
  sink = fn;
}

/** 사용자가 직접 바꾼 값만 보낸다(서버에서 받아 적용한 값은 보내지 않는다). */
export function reportPref(patch: PrefPatch) {
  sink?.(patch);
}
