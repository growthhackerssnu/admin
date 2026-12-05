import { useEffect, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import "./birthday-hat.css";

// 오늘 생일인 acting 회원의 사진에 작은 파티 모자. 모자를 누르면 스프링클이 떨어진다.
// 생일인 사람은 GET /api/v1/birthdays(한국 시간 오늘)에서 한 번만 받는다. 사진 주소에 그 사람의
// 그핵드인 페이지 ID가 들어 있어서(hr-profile-photos/<id>.jpg) 주소로 알아본다.

export type BirthdayPerson = { notionPageId: string; name: string; photo: string | null };
let birthdays: Promise<BirthdayPerson[]> | null = null;
/** 오늘 생일인 사람들(한 번만 받는다). 생일 테마(lib/season.ts)도 쓴다. */
export function loadBirthdayPeople(): Promise<BirthdayPerson[]> {
  birthdays ??= supabase.auth
    .getSession()
    .then(async ({ data }) => {
      if (!data.session) {
        birthdays = null; // 로그인 전이면 다음에 다시 받는다
        return [];
      }
      const res = await fetch(`${import.meta.env.VITE_API_BASE_URL}/api/v1/birthdays`, {
        headers: { Authorization: `Bearer ${data.session.access_token}` },
      });
      if (!res.ok) return [];
      const json = (await res.json()) as { data?: BirthdayPerson[] };
      return json.data ?? [];
    })
    .catch(() => {
      birthdays = null;
      return [];
    });
  return birthdays;
}
/** 캐시를 버리고 다시 받는다. */
export function reloadBirthdayPeople() {
  birthdays = null;
  return loadBirthdayPeople();
}
const loadBirthdays = () => loadBirthdayPeople().then((people) => people.map((p) => p.notionPageId.replace(/-/g, "")));

/** 사진 주소가 오늘 생일인 사람의 것인지. */
export function useIsBirthday(src: string | null | undefined): boolean {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    if (!src) return;
    let alive = true;
    void loadBirthdays().then((list) => alive && setIds(list));
    return () => {
      alive = false;
    };
  }, [src]);
  if (!src || !ids.length) return false;
  const flat = src.replace(/-/g, "");
  return ids.some((id) => flat.includes(id));
}

const COLORS = ["#ff6b6b", "#ffd93d", "#6bcb77", "#4d96ff", "#c77dff", "#ff9f1c"];

function sprinkle(from: HTMLElement) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const r = from.getBoundingClientRect();
  for (let i = 0; i < 16; i++) {
    const s = document.createElement("span");
    s.className = "bday-sprinkle";
    s.style.left = `${r.left + r.width / 2}px`;
    s.style.top = `${r.top + r.height / 2}px`;
    s.style.background = COLORS[i % COLORS.length]!;
    s.style.setProperty("--dx", `${(Math.random() - 0.5) * 120}px`);
    s.style.setProperty("--dy", `${40 + Math.random() * 90}px`);
    s.style.setProperty("--rot", `${Math.random() * 540 - 270}deg`);
    s.style.animationDelay = `${Math.random() * 80}ms`;
    s.addEventListener("animationend", () => s.remove());
    document.body.appendChild(s);
  }
}

/** 생일이면 children(동그란 사진) 위에 모자를 얹는다. 아니면 children 그대로. */
export function BirthdayHat({ src, size, children }: { src: string | null | undefined; size: number; children: ReactNode }) {
  const birthday = useIsBirthday(src);
  if (!birthday) return <>{children}</>;
  const pop = (e: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => {
    // 사진이 링크·버튼 안에 있어도 모자 누르기는 이동하지 않는다.
    e.preventDefault();
    e.stopPropagation();
    sprinkle(e.currentTarget);
  };
  const hat = Math.max(10, Math.round(size * 0.45));
  return (
    <span className="bday" style={{ width: size, height: size }}>
      {children}
      <span
        className="bday-hat"
        role="button"
        tabIndex={0}
        aria-label="생일 축하해요"
        title="오늘 생일이에요"
        style={{ width: hat, height: hat }}
        onClick={pop}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && pop(e)}
      >
        <svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden>
          <path d="M12 2 L20 21 Q12 24 4 21 Z" fill="#ff6b8a" />
          <path d="M8.1 11.6 L15.9 11.6 L17.4 15.2 L6.6 15.2 Z" fill="#ffd93d" />
          <circle cx="12" cy="2.6" r="2.4" fill="#4d96ff" />
          <circle cx="9.5" cy="18.5" r="1" fill="#fff" />
          <circle cx="14.5" cy="18.5" r="1" fill="#fff" />
        </svg>
      </span>
    </span>
  );
}
