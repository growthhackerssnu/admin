// admin의 "다른 권한으로 보기". 고른 권한을 이 브라우저에 기억하고, 우리 API로 가는 모든 요청에
// X-View-As 헤더로 붙인다. 백엔드는 진짜 admin일 때만 이 헤더를 따르므로(packages/auth),
// 다른 계정이 값을 넣어도 아무 일도 없다. 화면 role은 /me가 바뀐 role을 돌려주는 것으로 따라온다.

const KEY = "admin:view-as";

// 권한이 실제로 갈리는 조합만. 판정 위치는 apps/backend의 hasOpsRole 호출부.
export const VIEW_AS_OPTIONS = [
  { value: "alumni", label: "알럼나이", hint: "그핵드인·프로젝트(참여한 것만 본문)·슬랙 백업(19기 이후)" },
  { value: "acting", label: "액팅 회원 (직책 없음)", hint: "NUT·출석체크 보기만, 대협봇 검토 불가, 홈페이지 편집 가능" },
  { value: "acting:president", label: "회장·부회장", hint: "출석체크 수정" },
  { value: "acting:treasurer", label: "총무", hint: "NUT 수정·청구서 계좌번호, 출석체크 수정" },
  { value: "acting:external_lead", label: "대외협력 팀장", hint: "대협봇 전체 + 템플릿·운영 설정" },
  { value: "acting:external_member", label: "대외협력 팀원", hint: "대협봇 검토·발송" },
  { value: "acting:pr_member", label: "PR 팀원", hint: "그핵드인 수정 요청 승인 큐" },
  { value: "acting:hr_member", label: "HR 팀원", hint: "퀘스트 작성(교육팀도 같음)" },
] as const;

export function getViewAs(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

// 바꾸면 새로고침한다 — /me·화면별 캐시가 모두 새 권한으로 다시 읽힌다.
export function setViewAs(value: string | null) {
  try {
    if (value) localStorage.setItem(KEY, value);
    else localStorage.removeItem(KEY);
  } catch {
    return;
  }
  window.location.reload();
}

export function viewAsLabel(value: string) {
  return VIEW_AS_OPTIONS.find((option) => option.value === value)?.label ?? value;
}

// 앱 시작 때 한 번. API 주소로 가는 fetch에만 헤더를 붙인다(Supabase·Slack 요청은 그대로).
export function installViewAsHeader() {
  const base = (import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const viewAs = getViewAs();
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!viewAs || !url.startsWith(base)) return original(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set("X-View-As", viewAs);
    return original(input, { ...init, headers });
  };
}
