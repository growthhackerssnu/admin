import { useEffect, useState } from "react";
import { LogOut, Monitor, Moon, Sun } from "lucide-react";
import type { Role } from "@dhbot/ui-shell";
import { useTheme, type ThemePreference } from "@/lib/theme";
import {
  SidebarMenu,
  SidebarMenuItem,
} from "./sidebar";
import "./sidebar-account.css";

const ROLE_LABEL: Record<Role, string> = {
  admin: "관리자",
  acting: "액팅",
  alumni: "알럼나이",
};

const THEMES: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: "light", label: "라이트", Icon: Sun },
  { value: "dark", label: "다크", Icon: Moon },
  { value: "system", label: "시스템", Icon: Monitor },
];

// supabase는 여기서 불러오지 않고 쓸 때 불러온다 — 사이드바를 그리는 테스트·개발 화면이
// supabase 설정 없이도 돌게(설정이 없으면 계정 줄만 비고 나머지는 그대로).
async function loadSupabase() {
  return import("@/lib/supabase");
}

function useAccount() {
  const [account, setAccount] = useState<{ name: string; email: string }>();
  useEffect(() => {
    let alive = true;
    loadSupabase()
      .then(({ supabase }) => supabase.auth.getSession())
      .then(({ data }) => {
        const user = data.session?.user;
        if (!alive || !user) return;
        const meta = user.user_metadata as { full_name?: string; name?: string };
        const email = user.email ?? "";
        setAccount({ name: meta.full_name ?? meta.name ?? email, email });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return account;
}

async function logout() {
  try {
    const { signOut } = await loadSupabase();
    await signOut();
  } finally {
    window.location.assign("/login");
  }
}

/** 사이드바 맨 아래: 화면 테마, 로그인한 계정, 로그아웃. 모든 앱 화면이 같은 자리에서 쓴다. */
export function SidebarAccount({ role }: { role: Role }) {
  const account = useAccount();
  const { preference, setPreference } = useTheme();
  return (
    <SidebarMenu className="ds-sidebar-account">
      <SidebarMenuItem className="ds-theme-row group-data-[collapsible=icon]:hidden">
        <div className="ds-theme-switch" role="radiogroup" aria-label="화면 테마">
          {THEMES.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={preference === value}
              title={label}
              onClick={() => setPreference(value)}
            >
              <Icon aria-hidden />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <div className="ds-account" title={account?.email}>
          <span className="ds-account__avatar" aria-hidden>
            {(account?.name ?? ROLE_LABEL[role]).slice(0, 1).toUpperCase()}
          </span>
          <span className="ds-account__text group-data-[collapsible=icon]:hidden">
            <strong>{account?.name ?? "내 계정"}</strong>
            <small>{ROLE_LABEL[role]}</small>
          </span>
          <button
            type="button"
            className="ds-account__logout group-data-[collapsible=icon]:hidden"
            onClick={() => void logout()}
          >
            <LogOut aria-hidden />
            <span>로그아웃</span>
          </button>
        </div>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
