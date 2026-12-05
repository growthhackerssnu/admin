import { useEffect, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { ArrowLeftRight, LogOut, Moon, Snowflake, Sparkles, Sun, UserRoundCog } from "lucide-react";
import type { Role } from "@dhbot/ui-shell";
import { useTheme, type ResolvedTheme } from "@/lib/theme";
import { THEME_LABEL, useSeason } from "@/lib/season";
import { BirthdayPicker } from "@/components/season/BirthdayPicker";
import {
  SidebarMenu,
  SidebarMenuItem,
} from "./sidebar";
import { RoundAvatar } from "./person-avatar";
import { MemberPicker, ViewAsSubMenu } from "./view-as";
import appIcon from "@/design-system/assets/brand/GH_APP_ICON.png";
import masterIcon from "@/design-system/assets/brand/GH_APP_ICON_BLACK.png";
import "./sidebar-account.css";

const ROLE_LABEL: Record<Role, string> = {
  admin: "관리자",
  acting: "액팅",
  alumni: "알럼나이",
};

const THEMES: { value: ResolvedTheme; label: string; Icon: typeof Sun }[] = [
  { value: "light", label: "라이트", Icon: Sun },
  { value: "dark", label: "다크", Icon: Moon },
];

// supabase는 여기서 불러오지 않고 쓸 때 불러온다 — 사이드바를 그리는 테스트·개발 화면이
// supabase 설정 없이도 돌게(설정이 없으면 계정 줄만 비고 나머지는 그대로).
async function loadSupabase() {
  return import("@/lib/supabase");
}

// 구글 이름은 "김주형/학생/산업공학과"처럼 붙어 오기도 해서 "/" 앞만 쓴다.
const shortName = (name: string) => name.split("/")[0]!.trim() || name;

type Account = { name: string; email: string; photo?: string | null; titles?: string[] };
type Profile = Pick<Account, "photo" | "titles"> & { name?: string | null };

// 그핵드인 이름·사진·직책은 사람마다 한 번만 읽는다(사이드바는 화면마다 다시 그려진다).
let profileCache: { userId: string; value: Promise<Profile> } | undefined;
// 마지막으로 그린 계정 줄. 탭을 옮기면 사이드바가 새로 그려지는데, 빈 칸("내 계정")에서 시작하면 깜빡인다.
let lastAccount: Account | undefined;

export function useAccount() {
  const [account, setAccountState] = useState<Account | undefined>(lastAccount);
  const setAccount = (next: Account) => setAccountState((lastAccount = next));
  useEffect(() => {
    let alive = true;
    loadSupabase()
      .then(({ supabase }) => supabase.auth.getSession())
      .then(async ({ data }) => {
        const session = data.session;
        const user = session?.user;
        if (!alive || !user || !session) return;
        const meta = user.user_metadata as { full_name?: string; name?: string };
        const email = user.email ?? "";
        const googleName = shortName(meta.full_name ?? meta.name ?? email);
        if (lastAccount?.email !== email) setAccount({ name: googleName, email });
        if (profileCache?.userId !== user.id)
          profileCache = {
            userId: user.id,
            value: import("@/hr/lib/api")
              .then(({ getMe }) => getMe(session.access_token))
              .then(
                (me) => ({ name: me.name, photo: me.photo ?? null, titles: me.opsRoles ?? [] }),
                () => ({}),
              ),
          };
        const profile = await profileCache.value;
        if (alive) setAccount({ email, photo: profile.photo, titles: profile.titles, name: profile.name || googleName });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return account;
}

// 이 브라우저에서 로그인했던 계정 중 지금 계정을 뺀 것(메뉴를 열 때마다 새로 읽는다).
function useOtherAccounts(currentEmail?: string) {
  const [others, setOthers] = useState<{ userId: string; email: string; name: string }[]>([]);
  useEffect(() => {
    loadSupabase()
      .then(({ savedAccounts }) => setOthers(savedAccounts().filter((a) => a.email !== currentEmail)))
      .catch(() => undefined);
  }, [currentEmail]);
  return others;
}

async function logout() {
  try {
    const { signOut } = await loadSupabase();
    await signOut();
  } finally {
    window.location.assign("/login");
  }
}

async function switchTo(userId: string) {
  try {
    const { switchToSaved } = await loadSupabase();
    await switchToSaved(userId);
  } catch {
    window.location.assign("/login");
  }
}

async function switchToOtherAccount() {
  try {
    const { switchAccount } = await loadSupabase();
    await switchAccount();
  } catch {
    // 구글 로그인을 띄우지 못했으면 로그인 화면에서 다시 고르게 한다.
    window.location.assign("/login");
  }
}

/** 사이드바 맨 아래 한 줄: 로그인한 계정 · 화면 테마 · 로그아웃. 모든 앱 화면이 같은 자리에서 쓴다. */
export function SidebarAccount({ role }: { role: Role }) {
  const account = useAccount();
  const [pickingMember, setPickingMember] = useState(false);
  const others = useOtherAccounts(account?.email);
  // 누를 때마다 지금 보이는 것의 반대로(라이트 ↔ 다크). 예전엔 라이트 → 다크 → 시스템을 돌아서,
  // OS가 다크면 다크 → 시스템이 화면상 그대로라 두 번 눌러야 바뀌었다. 처음(아무것도 안 고름)은 시스템을 따른다.
  const { resolved, setPreference } = useTheme();
  const current = THEMES.find((t) => t.value === resolved)!;
  const next = THEMES.find((t) => t.value !== resolved)!;
  const season = useSeason();
  // 마스터 계정은 아무나의 생일 테마를 오늘 하루 모두에게 켤 수 있다.
  const master = Boolean(account?.email.startsWith("master@"));
  const [pickingBirthday, setPickingBirthday] = useState(false);
  return (
    <SidebarMenu className="ds-sidebar-account">
      <SidebarMenuItem>
        {/* 진짜 admin만: 계정 메뉴 안의 "다른 권한으로 보기"에서 고른 회원 찾기 창(다른 권한으로 보는 중이면 role이 바뀌어 안 보이고, 화면 아래 막대로 돌아간다). */}
        {role === "admin" && <MemberPicker open={pickingMember} onOpenChange={setPickingMember} />}
        {master && <BirthdayPicker open={pickingBirthday} onOpenChange={setPickingBirthday} />}
        <div className="ds-account">
          {/* 계정(아바타·이름)을 누르면 메뉴: 지금 이메일 · 다른 계정으로 로그인 · 로그아웃. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
            <button type="button" className="ds-account__trigger" title={account?.email} aria-label="계정 메뉴 열기">
              {/* admin(공용 계정)은 GH 앱 아이콘, 그 밖엔 그핵드인 프로필 사진, 사진이 없으면 이름 첫 글자 */}
              {role === "admin" ? (
                // 마스터 계정은 검정 바탕 GH 아이콘(공용 관리자 계정과 구분).
                <img className="ds-account__avatar" src={account?.email.startsWith("master@") ? masterIcon : appIcon} alt="" aria-hidden />
              ) : account?.photo ? (
                <RoundAvatar src={account.photo} size={28} />
              ) : (
                <span className="ds-account__avatar" aria-hidden>
                  {(account?.name ?? ROLE_LABEL[role]).slice(0, 1).toUpperCase()}
                </span>
              )}
              <span className="ds-account__text">
                <strong>{account?.name ?? "내 계정"}</strong>
                {/* 운영팀 직책(여럿이면 · 로 잇는다), 없으면 회원 구분(관리자·액팅·알럼나이) */}
                <small>{account?.titles?.length ? account.titles.join(" · ") : ROLE_LABEL[role]}</small>
              </span>
            </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="min-w-60">
              {account?.email && (
                <>
                  <DropdownMenuLabel className="font-normal text-muted-foreground">{account.email}</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                </>
              )}
              {/* 이 브라우저에서 로그인했던 다른 계정 — 누르면 바로 바뀐다. */}
              {others.map((a) => (
                <DropdownMenuItem key={a.userId} onSelect={() => void switchTo(a.userId)}>
                  <ArrowLeftRight aria-hidden />
                  {`${shortName(a.name)} (${a.email})`}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onSelect={() => void switchToOtherAccount()}>
                <UserRoundCog aria-hidden />
                {others.length ? "다른 계정 추가" : "다른 계정으로 로그인"}
              </DropdownMenuItem>
              {role === "admin" && (
                <>
                  <DropdownMenuSeparator />
                  <ViewAsSubMenu onPickMember={() => setPickingMember(true)} />
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem onSelect={() => void logout()}>
                <LogOut aria-hidden />
                로그아웃
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {/* 사이드바 아래쪽 자리를 아끼려고 테마·로그아웃은 아이콘 버튼 두 개로 둔다. 테마는 누를 때마다 라이트 ↔ 다크. */}
          <button
            type="button"
            className="ds-account__icon"
            title={`화면 테마: ${current.label} (눌러서 바꾸기)`}
            aria-label={`화면 테마 ${current.label}, 눌러서 ${next.label}로 바꾸기`}
            onClick={() => setPreference(next.value)}
          >
            <current.Icon aria-hidden />
          </button>
          {/* 장식 테마(봄·여름·가을·크리스마스·명절·생일): 누르면 고르는 메뉴. 켜진 게 없어도 언제든 고를 수 있다. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="ds-account__icon"
                title={season.theme ? `장식 테마: ${THEME_LABEL[season.theme]}` : "장식 테마 고르기"}
                aria-label="장식 테마 고르기"
                aria-pressed={Boolean(season.theme)}
              >
                {season.theme === "christmas" ? <Snowflake aria-hidden /> : <Sparkles aria-hidden />}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="end">
              <DropdownMenuLabel>장식 테마</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={season.theme ?? "off"} onValueChange={(value) => season.choose(value as never)}>
                {season.options.map((id) => (
                  <DropdownMenuRadioItem key={id} value={id}>
                    {THEME_LABEL[id]}
                  </DropdownMenuRadioItem>
                ))}
                <DropdownMenuRadioItem value="off">끄기</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              {master && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setPickingBirthday(true)}>누구의 생일 테마 켜기…</DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <button
            type="button"
            className="ds-account__icon"
            title="로그아웃"
            aria-label="로그아웃"
            onClick={() => void logout()}
          >
            <LogOut aria-hidden />
          </button>
        </div>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
