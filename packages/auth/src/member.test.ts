import { describe, expect, it, vi } from "vitest";
import { createGetAuthenticatedMember, type AuthRole } from "./member";

// 앱의 ApiError 자리. code를 보존해서 어떤 이유로 거부됐는지 검증할 수 있게 한다.
class FakeError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

type FakeMember = {
  id: string;
  role: AuthRole;
  active: boolean;
  email: string;
  supabaseUserId: string | null;
  lastLoginAt: Date | null;
};

const ACTING: FakeMember = {
  id: "m1", role: "acting", active: true, email: "a@ghsnu.com",
  supabaseUserId: null, lastLoginAt: null,
};
const ALUMNI: FakeMember = {
  id: "m2", role: "alumni", active: true, email: "b@ghsnu.com",
  supabaseUserId: null, lastLoginAt: null,
};
const INACTIVE: FakeMember = {
  id: "m3", role: "acting", active: false, email: "c@ghsnu.com",
  supabaseUserId: null, lastLoginAt: null,
};

function build(opts: {
  member?: FakeMember | null;
  deny?: readonly AuthRole[];
  supabase?: "ok" | "invalid" | "throws";
}) {
  const markLogin = vi.fn(async (id: string, supabaseUserId: string) => {
    const base = opts.member ?? ACTING;
    return { ...base, id, supabaseUserId, lastLoginAt: new Date() } as FakeMember;
  });
  const findByEmail = vi.fn(async () => opts.member ?? null);

  const getSupabaseClient = () => ({
    auth: {
      getClaims: async () => {
        if (opts.supabase === "throws") throw new Error("네트워크 끊김");
        if (opts.supabase === "invalid") return { data: null, error: { message: "bad" } };
        return { data: { claims: { sub: "sb-1", email: "a@ghsnu.com" } }, error: null };
      },
    },
  });

  const get = createGetAuthenticatedMember<FakeMember>({
    findByEmail,
    markLogin,
    toError: (code, message) => new FakeError(code, message),
    getSupabaseClient,
    deny: opts.deny,
    messages: { notMember: "명단에 없음", deniedRole: "이 앱은 못 씀" },
  });

  return { get, markLogin, findByEmail };
}

const req = (auth?: string) => ({ headers: { get: () => auth ?? null } });

async function codeOf(p: Promise<unknown>) {
  try {
    await p;
    return "성공";
  } catch (e) {
    return (e as FakeError).code;
  }
}

describe("createGetAuthenticatedMember", () => {
  it("Authorization 헤더가 없으면 UNAUTHENTICATED", async () => {
    const { get } = build({});
    expect(await codeOf(get(req()))).toBe("UNAUTHENTICATED");
  });

  it("Bearer 형식이 아니면 UNAUTHENTICATED", async () => {
    const { get } = build({});
    expect(await codeOf(get(req("Basic abc")))).toBe("UNAUTHENTICATED");
  });

  it("토큰이 유효하지 않으면 UNAUTHENTICATED", async () => {
    const { get } = build({ supabase: "invalid" });
    expect(await codeOf(get(req("Bearer x")))).toBe("UNAUTHENTICATED");
  });

  // try 안에서 throw하면 catch가 "내 오류"와 "예기치 못한 오류"를 구분 못 해서
  // TypeError 같은 게 그대로 새어나간다. 그래서 검증 실패는 null로 표현한다.
  it("인증 서비스가 예외를 던져도 UNAUTHENTICATED로 흡수한다", async () => {
    const { get } = build({ supabase: "throws" });
    expect(await codeOf(get(req("Bearer x")))).toBe("UNAUTHENTICATED");
  });

  it("members 화이트리스트에 없으면 FORBIDDEN", async () => {
    const { get, markLogin } = build({ member: null });
    expect(await codeOf(get(req("Bearer x")))).toBe("FORBIDDEN");
    expect(markLogin).not.toHaveBeenCalled();
  });

  it("비활성 계정이면 FORBIDDEN", async () => {
    const { get, markLogin } = build({ member: INACTIVE });
    expect(await codeOf(get(req("Bearer x")))).toBe("FORBIDDEN");
    expect(markLogin).not.toHaveBeenCalled();
  });

  it("deny에 걸린 role은 FORBIDDEN", async () => {
    const { get } = build({ member: ALUMNI, deny: ["alumni"] });
    expect(await codeOf(get(req("Bearer x")))).toBe("FORBIDDEN");
  });

  // ★ 순서 계약: 관리자 명단의 "최근 접속일"이 alumni에게도 의미 있으려면,
  // deny로 막히는 계정이라도 접속 시도 자체는 기록돼야 한다.
  it("deny로 거부되더라도 최근 접속 기록은 먼저 남긴다", async () => {
    const { get, markLogin } = build({ member: ALUMNI, deny: ["alumni"] });
    await codeOf(get(req("Bearer x")));
    expect(markLogin).toHaveBeenCalledWith("m2", "sb-1");
  });

  it("deny를 지정하지 않은 앱에서는 alumni도 통과한다", async () => {
    const { get } = build({ member: ALUMNI });
    expect(await codeOf(get(req("Bearer x")))).toBe("성공");
  });

  it("정상 통과하면 갱신된 회원을 돌려준다", async () => {
    const { get, markLogin } = build({ member: ACTING });
    const member = (await get(req("Bearer x"))) as FakeMember;
    expect(member.role).toBe("acting");
    expect(markLogin).toHaveBeenCalledWith("m1", "sb-1");
  });

  it("최근에 같은 supabaseUserId로 이미 기록됐으면 markLogin을 건너뛴다", async () => {
    const fresh = { ...ACTING, supabaseUserId: "sb-1", lastLoginAt: new Date() };
    const { get, markLogin } = build({ member: fresh });
    const member = (await get(req("Bearer x"))) as FakeMember;
    expect(markLogin).not.toHaveBeenCalled();
    expect(member).toEqual(fresh);
  });

  it("마지막 기록이 스로틀 윈도(5분)를 지났으면 다시 markLogin을 호출한다", async () => {
    const stale = {
      ...ACTING,
      supabaseUserId: "sb-1",
      lastLoginAt: new Date(Date.now() - 6 * 60 * 1000),
    };
    const { get, markLogin } = build({ member: stale });
    await get(req("Bearer x"));
    expect(markLogin).toHaveBeenCalledWith("m1", "sb-1");
  });

  it("supabaseUserId가 바뀌었으면 최근 기록이 있어도 markLogin을 호출한다", async () => {
    const otherDevice = { ...ACTING, supabaseUserId: "other-sb-id", lastLoginAt: new Date() };
    const { get, markLogin } = build({ member: otherDevice });
    await get(req("Bearer x"));
    expect(markLogin).toHaveBeenCalledWith("m1", "sb-1");
  });

  it("스킵 경로여도 deny 판정은 정상 작동한다", async () => {
    const freshAlumni = { ...ALUMNI, supabaseUserId: "sb-1", lastLoginAt: new Date() };
    const { get, markLogin } = build({ member: freshAlumni, deny: ["alumni"] });
    expect(await codeOf(get(req("Bearer x")))).toBe("FORBIDDEN");
    expect(markLogin).not.toHaveBeenCalled();
  });

  describe("X-View-As", () => {
    const ADMIN: FakeMember = { ...ACTING, id: "m9", role: "admin", supabaseUserId: "sb-1", lastLoginAt: new Date() };
    const headers = (viewAs?: string) => ({
      headers: { get: (name: string) => (name === "authorization" ? "Bearer x" : name === "x-view-as" ? viewAs ?? null : null) },
    });
    const withViewAs = (member: FakeMember, deny?: AuthRole[]) =>
      createGetAuthenticatedMember<FakeMember>({
        findByEmail: async () => member,
        markLogin: async () => member,
        toError: (code, message) => new FakeError(code, message),
        getSupabaseClient: () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: "sb-1", email: "a@ghsnu.com" } }, error: null }) } }),
        deny,
        viewAs: (m, value) => (value === "alumni" || value === "acting" ? { ...m, role: value } : null),
      });

    it("admin은 헤더의 role로 바뀌고 deny도 그 role로 판단한다", async () => {
      expect(((await withViewAs(ADMIN)(headers("acting"))) as FakeMember).role).toBe("acting");
      expect(await codeOf(withViewAs(ADMIN, ["alumni"])(headers("alumni")))).toBe("FORBIDDEN");
    });

    it("admin이 아니거나 값이 이상하면 무시한다", async () => {
      expect(((await withViewAs(ACTING)(headers("alumni"))) as FakeMember).role).toBe("acting");
      expect(((await withViewAs(ADMIN)(headers("superuser"))) as FakeMember).role).toBe("admin");
    });
  });
});
