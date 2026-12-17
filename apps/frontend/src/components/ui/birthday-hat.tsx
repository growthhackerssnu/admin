import { useEffect, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import "./birthday-hat.css";

// 오늘 생일인 acting 회원의 사진에 작은 파티 모자. 모자를 누르면 스프링클이 떨어진다.
// 생일인 사람은 GET /api/v1/birthdays(한국 시간 오늘)에서 한 번만 받는다. 사진 주소에 그 사람의
// 그핵드인 페이지 ID가 들어 있어서(hr-profile-photos/<id>.jpg) 주소로 알아본다.

export type BirthdayPerson = { notionPageId: string; name: string; photo: string | null };

// 받은 목록을 날짜와 함께 이 브라우저에 둔다. 다음에 열 때 받기 전부터 오늘 목록으로 그려서,
// 생일인 날 크리스마스 같은 다른 테마가 잠깐 보였다가 바뀌지 않게(lib/season.ts).
const CACHE_KEY = "gh-birthdays";
const kstToday = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

/** 이 브라우저에 오늘 날짜로 받아 둔 생일자 목록. 없거나 다른 날 것이면 null. */
export function cachedBirthdayPeople(): BirthdayPerson[] | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const saved = raw ? (JSON.parse(raw) as { date?: string; people?: BirthdayPerson[] }) : null;
    return saved?.date === kstToday() && Array.isArray(saved.people) ? saved.people : null;
  } catch {
    return null;
  }
}
function saveBirthdayPeople(people: BirthdayPerson[]) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ date: kstToday(), people }));
  } catch {
    // 저장이 막혀도 이번 화면엔 그대로 쓴다.
  }
}

// 받은 생일자 목록과 받은 시각. 10분이 지나면 다시 받는다(마스터가 생일 지정을 켜고 끈 게 다른 화면에도 반영되게).
// 바뀌면 모자를 쓴 사진·생일 테마(lib/season.ts)가 함께 다시 그려진다.
const TTL = 10 * 60 * 1000;
let birthdays: Promise<BirthdayPerson[]> | null = null;
let fetchedAt = 0;
let current: BirthdayPerson[] = (typeof window !== "undefined" && cachedBirthdayPeople()) || [];
const listeners = new Set<() => void>();

/** 오늘 생일인 사람들. 받은 지 10분이 안 됐으면 받아 둔 걸 쓴다. 생일 테마(lib/season.ts)도 쓴다. */
export function loadBirthdayPeople(): Promise<BirthdayPerson[]> {
  if (birthdays && Date.now() - fetchedAt < TTL) return birthdays;
  fetchedAt = Date.now();
  birthdays = supabase.auth
    .getSession()
    .then(async ({ data }) => {
      if (!data.session) {
        birthdays = null; // 로그인 전이면 다음에 다시 받는다
        return [];
      }
      const res = await fetch(`${import.meta.env.VITE_API_BASE_URL}/api/v1/birthdays`, {
        headers: { Authorization: `Bearer ${data.session.access_token}` },
      });
      if (!res.ok) return current;
      const json = (await res.json()) as { data?: BirthdayPerson[] };
      const next = json.data ?? [];
      saveBirthdayPeople(next);
      // 사람이 바뀌었을 때만 새 배열로 바꾸고 알린다(그대로면 다시 그리지 않는다).
      if (next.map((p) => p.notionPageId).join() !== current.map((p) => p.notionPageId).join()) {
        current = next;
        listeners.forEach((listener) => listener());
      }
      return current;
    })
    .catch(() => {
      birthdays = null;
      return current;
    });
  return birthdays;
}
/** 캐시를 버리고 다시 받는다. */
export function reloadBirthdayPeople() {
  birthdays = null;
  return loadBirthdayPeople();
}

/** 사진 주소가 오늘 생일인 사람의 것인지. 생일자가 바뀌면(지정 해제 등) 모자도 바로 따라 바뀐다. */
export function useIsBirthday(src: string | null | undefined): boolean {
  const [people, setPeople] = useState<BirthdayPerson[]>(current);
  useEffect(() => {
    if (!src) return;
    let alive = true;
    const update = () => alive && setPeople(current);
    listeners.add(update);
    void loadBirthdayPeople().then(update);
    return () => {
      alive = false;
      listeners.delete(update);
    };
  }, [src]);
  if (!src || !people.length) return false;
  const flat = src.replace(/-/g, "");
  return people.some((p) => flat.includes(p.notionPageId.replace(/-/g, "")));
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
