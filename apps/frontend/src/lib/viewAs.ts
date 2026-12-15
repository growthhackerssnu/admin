// admin의 "다른 권한으로 보기". 고른 권한을 이 브라우저에 기억하고, 우리 API로 가는 모든 요청에
// X-View-As 헤더로 붙인다. 백엔드는 진짜 admin일 때만 이 헤더를 따르므로(packages/auth),
// 다른 계정이 값을 넣어도 아무 일도 없다. 화면 role은 /me가 바뀐 role을 돌려주는 것으로 따라온다.

const KEY = "admin:view-as";
// "member:<id>"로 볼 때 아래 막대에 보여 줄 이름(값만으로는 누구인지 모른다).
const LABEL_KEY = "admin:view-as-label";
// "member:<id>"로 볼 때 막대에 띄울 그 사람 사진.
const PHOTO_KEY = "admin:view-as-photo";
// 이 보기를 켠 계정. 다른 계정으로 바뀌면 보기를 끈다(계정 전환·로그아웃).
const OWNER_KEY = "admin:view-as-owner";
// "member:<id>"로 볼 때 그 사람 화면 설정(라이트·다크, 장식) 캐시. 새로고침 때 내 설정이 번쩍이지 않게(lib/accountPrefs.ts).
const PREFS_KEY = "admin:view-as-prefs";

// 권한이 실제로 갈리는 조합만(직책 없이 이름만 다른 에듀 팀장·팀원은 액팅 회원과 같아서 뺐다).
// 판정 위치는 apps/backend의 hasOpsRole 호출부와 packages/ui-shell TEAM_APPS.
export const VIEW_AS_OPTIONS = [
  { value: "alumni", label: "알럼나이", hint: "그핵드인·프로젝트(참여한 것만 본문)·슬랙 백업(19기 이후)" },
  { value: "acting", label: "액팅 회원 (직책 없음)", hint: "NUT·출석체크 보기만, 대협·PR 팀 화면 없음" },
  { value: "acting:president", label: "회장·부회장", hint: "출석체크 수정, NUT 세금" },
  { value: "acting:treasurer", label: "총무", hint: "NUT 수정·청구서 계좌번호, 세금, 출석체크 수정" },
  { value: "acting:external_lead", label: "대외협력 팀장", hint: "대협봇 전체 + 템플릿·운영 설정" },
  { value: "acting:external_member", label: "대외협력 팀원", hint: "대협봇 검토·발송" },
  { value: "acting:hr_lead", label: "HR 팀장", hint: "회원 명단 보기, 퀘스트 작성" },
  { value: "acting:hr_member", label: "HR 팀원", hint: "퀘스트 작성" },
  { value: "acting:pr_lead", label: "PR 팀장", hint: "홈페이지 편집 + 공개, 그핵드인 수정 요청 승인, 다른 사람 사진 바꾸기" },
  { value: "acting:pr_member", label: "PR 팀원", hint: "홈페이지 편집(공개는 못 함), 그핵드인 수정 요청 승인" },
] as const;

export function getViewAs(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

// 바꾸면 새로고침한다 — /me·화면별 캐시가 모두 새 권한으로 다시 읽힌다.
// label: 특정 회원("member:<id>")으로 볼 때 막대에 띄울 이름.
export function setViewAs(value: string | null, label?: string, photo?: string | null) {
  try {
    if (value) localStorage.setItem(KEY, value);
    else for (const key of [KEY, OWNER_KEY]) localStorage.removeItem(key);
    localStorage.removeItem(PREFS_KEY);
    if (value && label) localStorage.setItem(LABEL_KEY, label);
    else localStorage.removeItem(LABEL_KEY);
    if (value && photo) localStorage.setItem(PHOTO_KEY, photo);
    else localStorage.removeItem(PHOTO_KEY);
  } catch {
    return;
  }
  window.location.reload();
}

export function viewAsLabel(value: string) {
  if (value.startsWith("member:")) {
    try {
      return localStorage.getItem(LABEL_KEY) ?? "선택한 회원";
    } catch {
      return "선택한 회원";
    }
  }
  return VIEW_AS_OPTIONS.find((option) => option.value === value)?.label ?? value;
}

/** 특정 회원으로 볼 때 그 사람 사진(없으면 null). */
export function viewAsPhoto(): string | null {
  try {
    return localStorage.getItem(PHOTO_KEY);
  } catch {
    return null;
  }
}

/** 특정 회원으로 볼 때 그 사람 화면 설정 캐시(지금 보는 회원 것일 때만). */
export function getViewAsPrefs<T>(): T | null {
  try {
    const viewAs = localStorage.getItem(KEY);
    const raw = localStorage.getItem(PREFS_KEY);
    if (!viewAs || !raw) return null;
    const cached = JSON.parse(raw) as { for?: string; prefs?: T };
    return cached.for === viewAs ? (cached.prefs ?? null) : null;
  } catch {
    return null;
  }
}

export function setViewAsPrefs(prefs: unknown) {
  try {
    const viewAs = localStorage.getItem(KEY);
    if (viewAs) localStorage.setItem(PREFS_KEY, JSON.stringify({ for: viewAs, prefs }));
  } catch {
    /* 캐시를 못 하면 새로고침 때 잠깐 내 설정이 보일 뿐이다 */
  }
}

/** 보기를 끈다(새로고침 없이). 계정을 바꾸거나 로그아웃할 때 부른다. */
export function clearViewAs() {
  try {
    for (const key of [KEY, LABEL_KEY, PHOTO_KEY, OWNER_KEY, PREFS_KEY]) localStorage.removeItem(key);
  } catch {
    /* 저장소를 못 쓰면 보기도 원래 없다 */
  }
}

/** 로그인한 계정이 정해질 때마다 부른다. 보기를 켠 계정과 다르면 끄고 true를 돌려준다. */
export function syncViewAsOwner(userId: string | null): boolean {
  try {
    if (!localStorage.getItem(KEY)) return false;
    const owner = localStorage.getItem(OWNER_KEY);
    if (userId && (!owner || owner === userId)) {
      if (!owner) localStorage.setItem(OWNER_KEY, userId);
      return false;
    }
  } catch {
    return false;
  }
  clearViewAs();
  return true;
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
    // 호출한 쪽이 이미 정했으면 둔다(빙의할 회원 목록은 "off"로 진짜 admin 권한으로 읽는다).
    if (!headers.has("X-View-As")) headers.set("X-View-As", viewAs);
    return original(input, { ...init, headers });
  };
}
