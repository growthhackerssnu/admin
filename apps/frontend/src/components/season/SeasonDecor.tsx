import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import type { BirthdayPerson } from "@/components/ui/birthday-hat";
import type { ThemeId } from "@/lib/season";
import { ChristmasDecor } from "./ChristmasDecor";
import { burst, play } from "./fx";
import "./season-decor.css";

// 테마 장식(lib/season.ts가 고른 테마). 화면 가장자리(위 가랜드, 오른쪽 아래 그림)에만 두고, 장식 자체만 마우스를 받는다
// (가랜드에 대면 흔들리고, 그림을 누르면 움직인다). 나머지 영역은 클릭을 막지 않는다(pointer-events: none).
// 앱 화면은 작게, 첫 화면(로그인·앱 고르기)은 조금 더 크게.
const AUTH_PATHS = ["/", "/login", "/index"];

const svg = (body: string, box = "0 0 20 20") =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='${box}'>${body}</svg>`)}")`;

const PETAL = (c: string) => svg(`<path d='M10 2 C15 6 15 13 10 18 C5 13 5 6 10 2 Z' fill='${c}'/><path d='M10 2 L10 7' stroke='white' stroke-opacity='.6'/>`);
const LEAF = (c: string) =>
  svg(`<path d='M10 1 L12 6 L17 4 L15 9 L19 11 L14 12 L15 17 L10 14 L5 17 L6 12 L1 11 L5 9 L3 4 L8 6 Z' fill='${c}'/><path d='M10 6 V19' stroke='${c}' stroke-width='1.4'/>`);
const CONFETTI = (c: string) => svg(`<rect x='6' y='2' width='8' height='16' rx='2' fill='${c}'/>`);
const DROP = svg(`<path d='M10 2 Q16 11 10 18 Q4 11 10 2 Z' fill='#5bb8ee'/>`);
const STAR = (c: string) => svg(`<path d='M10 1 L12.6 7.4 L19 8 L14 12.2 L15.6 19 L10 15.4 L4.4 19 L6 12.2 L1 8 L7.4 7.4 Z' fill='${c}'/>`);
const MUGUNGHWA_PETAL = (c: string) => svg(`<path d='M10 2 C16 4 17 12 10 18 C3 12 4 4 10 2 Z' fill='${c}'/><path d='M10 18 L10 12' stroke='#b3263a' stroke-width='2'/>`);

const PETALS = [PETAL("#f7b8c9"), PETAL("#f3a2b8"), PETAL("#fbd3de")];
const LEAVES = [LEAF("#d9572b"), LEAF("#e88b2e"), LEAF("#b8402a"), LEAF("#e3b23c")];
const CONFETTIS = ["#ff6b6b", "#ffd93d", "#6bcb77", "#4d96ff", "#c77dff", "#ff9f1c"].map(CONFETTI);
const MUGUNGHWA_PETALS = [MUGUNGHWA_PETAL("#f2a7c3"), MUGUNGHWA_PETAL("#ec8fb3"), MUGUNGHWA_PETAL("#f8d0de")];
const GOLD_STARS = [STAR("#ffd34d"), STAR("#fff1a8"), STAR("#f2b632")];

const FALLING: Partial<Record<ThemeId, string[]>> = {
  spring: PETALS,
  autumn: LEAVES,
  birthday: CONFETTIS,
  liberation: MUGUNGHWA_PETALS,
};

/** 위에서 천천히 떨어지는 것들. 위치·속도는 처음 한 번만 정한다. */
function Falling({ shapes, count }: { shapes: string[]; count: number }) {
  const items = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        left: `${(i * 97) % 100}%`,
        size: 10 + ((i * 7) % 9),
        duration: 11 + ((i * 13) % 9),
        delay: -((i * 1.7) % 18),
        shape: shapes[i % shapes.length]!,
      })),
    [shapes, count],
  );
  return (
    <div className="ssn-fall" aria-hidden>
      {items.map((p, i) => (
        <span
          key={i}
          style={{
            left: p.left,
            width: p.size,
            height: p.size,
            backgroundImage: p.shape,
            animationDuration: `${p.duration}s, ${p.duration / 3}s`,
            animationDelay: `${p.delay}s, ${p.delay}s`,
          }}
        />
      ))}
    </div>
  );
}

/** 위쪽 가랜드: 줄에 매단 것들. 마우스를 대면 그 장식이 흔들린다. */
function Garland({ item, colors, string = "#8a6a3a" }: { item: (color: string, i: number) => string; colors: string[]; string?: string }) {
  const count = 40;
  return (
    <svg className="ssn-garland" viewBox={`0 0 ${count * 72} 34`} preserveAspectRatio="xMinYMin slice" aria-hidden>
      <path
        d={Array.from({ length: count }, (_, i) => `${i === 0 ? "M0 2" : ""} Q${i * 72 + 36} 18 ${(i + 1) * 72} 2`).join(" ")}
        fill="none"
        stroke={string}
        strokeWidth="1.6"
      />
      {Array.from({ length: count }, (_, i) => (
        <g key={i} transform={`translate(${i * 72 + 36} 10)`}>
          <g
            className="ssn-item"
            style={{ animationDelay: `${(i % 9) * 0.37}s` }}
            onMouseEnter={(event) => play(event.currentTarget, "ssn-swing")}
            dangerouslySetInnerHTML={{ __html: item(colors[i % colors.length]!, i) }}
          />
        </g>
      ))}
    </svg>
  );
}

// 복주머니.
const POUCH = (c: string) =>
  `<path d='M-2 0 L-4 4 M2 0 L4 4' stroke='#c9a227' stroke-width='1.2'/><path d='M-7 6 Q-10 17 0 19 Q10 17 7 6 Q0 3 -7 6 Z' fill='${c}'/><path d='M-7 6 Q0 9 7 6' stroke='#c9a227' stroke-width='1.6' fill='none'/><circle cx='0' cy='13' r='2.2' fill='#f2d16b'/>`;
// 청사초롱: 위아래 빨강·파랑 등, 안에서 불이 깜빡인다(ssn-glow).
const LANTERN = (_: string, i: number) =>
  `<path d='M0 0 V3' stroke='#6b4a2b'/><rect x='-4' y='3' width='8' height='2' fill='#c9a227'/><path d='M-7 5 H7 V12 H-7 Z' fill='#d9344a'/><path d='M-7 12 H7 V19 Q0 22 -7 19 Z' fill='#2f4fb0'/><ellipse class='ssn-glow' style='animation-delay:${(i % 5) * 0.6}s' cx='0' cy='12' rx='4' ry='5' fill='#ffe08a' opacity='.55'/><path d='M0 21 V27' stroke='#d9344a' stroke-width='1.4'/>`;
// 작은 태극기.
const MINI_FLAG = () =>
  `<path d='M0 0 V4' stroke='#6b4a2b'/><rect x='-9' y='4' width='18' height='12' rx='1' fill='#fff' stroke='#c8ced8' stroke-width='.6'/><circle cx='0' cy='10' r='3.4' fill='#cd2e3a'/><path d='M-3.4 10 A3.4 3.4 0 0 0 3.4 10 A1.7 1.7 0 0 0 0 10 A1.7 1.7 0 0 1 -3.4 10 Z' fill='#0047a0' transform='rotate(34 0 10)'/><path d='M-7.5 6 l2 1.6 M-7.5 7.4 l2 1.6 M5.5 12.2 l2 1.6 M5.5 13.6 l2 1.6 M5.5 6.6 l2 -1.6 M5.5 8 l2 -1.6 M-7.5 13.6 l2 -1.6 M-7.5 15 l2 -1.6' stroke='#1b1f27' stroke-width='.9'/>`;
// 삼각 깃발.
const PENNANT = (c: string) => `<path d='M-9 0 L9 0 L0 17 Z' fill='${c}'/>`;

/** 오른쪽 아래 그림 하나. 누르면 onClick(움직임·터짐). */
function Corner({ className, label, onClick, children }: { className: string; label: string; onClick: (event: MouseEvent<HTMLButtonElement>) => void; children: ReactNode }) {
  return (
    <button type="button" className={`ssn-corner ${className}`} aria-label={label} title={label} onClick={onClick}>
      {children}
    </button>
  );
}

function Sun() {
  return (
    <svg viewBox="0 0 120 120" aria-hidden>
      <g className="ssn-sun__rays">
        {Array.from({ length: 12 }, (_, i) => (
          <rect key={i} x="57" y="4" width="6" height="18" rx="3" fill="#ffc83d" transform={`rotate(${i * 30} 60 60)`} />
        ))}
      </g>
      <circle cx="60" cy="60" r="28" fill="#ffd34d" stroke="#ffb020" strokeWidth="3" />
      <circle cx="50" cy="56" r="3" fill="#7a4b00" />
      <circle cx="70" cy="56" r="3" fill="#7a4b00" />
      <path d="M48 68 Q60 78 72 68" stroke="#7a4b00" strokeWidth="3" fill="none" strokeLinecap="round" />
    </svg>
  );
}

function Waves({ onClick }: { onClick: (event: MouseEvent) => void }) {
  return (
    <svg className="ssn-waves" viewBox="0 0 2400 40" preserveAspectRatio="none" onClick={onClick}>
      <path className="ssn-waves__a" d="M0 22 Q75 8 150 22 T300 22 T450 22 T600 22 T750 22 T900 22 T1050 22 T1200 22 T1350 22 T1500 22 T1650 22 T1800 22 T1950 22 T2100 22 T2250 22 T2400 22 V40 H0 Z" fill="#4fb3e8" opacity="0.35" />
      <path className="ssn-waves__b" d="M0 28 Q100 16 200 28 T400 28 T600 28 T800 28 T1000 28 T1200 28 T1400 28 T1600 28 T1800 28 T2000 28 T2200 28 T2400 28 V40 H0 Z" fill="#1f8fd1" opacity="0.4" />
    </svg>
  );
}

function Branch() {
  return (
    <svg viewBox="0 0 160 90" aria-hidden>
      <path d="M0 10 Q50 18 90 40 Q120 56 150 60" stroke="#6b4a3a" strokeWidth="4" fill="none" strokeLinecap="round" />
      <path d="M60 26 Q70 8 92 4 M100 46 Q112 70 108 86" stroke="#6b4a3a" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      {[
        [40, 16], [70, 30], [92, 6], [104, 50], [128, 56], [108, 80], [150, 60], [20, 10],
      ].map(([x, y], i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          <g className="ssn-bloom" style={{ animationDelay: `${i * 0.4}s` }}>
            {Array.from({ length: 5 }, (_, k) => (
              <ellipse key={k} cx="0" cy="-5" rx="4" ry="5.5" fill={i % 2 ? "#f7b8c9" : "#fbd3de"} transform={`rotate(${k * 72})`} />
            ))}
            <circle r="2" fill="#e2688c" />
          </g>
        </g>
      ))}
    </svg>
  );
}

function MapleTwig() {
  return (
    <svg viewBox="0 0 120 100" aria-hidden>
      <path d="M10 95 Q50 60 110 20" stroke="#6b4a2b" strokeWidth="4" fill="none" strokeLinecap="round" />
      {[
        [40, 66, "#d9572b", -20], [62, 48, "#e88b2e", 15], [84, 34, "#b8402a", -8], [104, 22, "#e3b23c", 30], [52, 76, "#e3b23c", 40],
      ].map(([x, y, c, r], i) => (
        <g key={i} transform={`translate(${x} ${y}) rotate(${r})`}>
          <g className="ssn-flutter" style={{ animationDelay: `${i * 0.5}s` }}>
            <path d="M0 -12 L3 -5 L10 -7 L7 0 L13 3 L6 4 L7 11 L0 7 L-7 11 L-6 4 L-13 3 L-7 0 L-10 -7 L-3 -5 Z" fill={c as string} />
          </g>
        </g>
      ))}
    </svg>
  );
}

function Kite() {
  // 방패연: 가운데 둥근 구멍(방구멍)과 태극 무늬, 꼬리.
  return (
    <svg viewBox="0 0 80 120" aria-hidden>
      <rect x="10" y="6" width="60" height="72" rx="3" fill="#fdf8ee" stroke="#8a6a3a" strokeWidth="2" />
      <path d="M10 6 L70 78 M70 6 L10 78 M40 6 V78 M10 42 H70" stroke="#8a6a3a" strokeWidth="1.2" />
      <circle cx="40" cy="42" r="11" fill="#f4ead7" stroke="#8a6a3a" strokeWidth="1.2" />
      <path d="M22 14 A18 18 0 0 1 58 14" fill="#d9344a" />
      <path className="ssn-kite__tail" d="M28 78 Q20 92 30 104 Q40 116 30 120 M52 78 Q60 92 50 104 Q42 116 52 120" stroke="#2f6fd1" strokeWidth="3" fill="none" />
    </svg>
  );
}

function Moon() {
  return (
    <svg viewBox="0 0 120 120" aria-hidden>
      <defs>
        <radialGradient id="ssn-moon-glow" cx="40%" cy="38%" r="70%">
          <stop offset="0" stopColor="#fffbe6" />
          <stop offset="1" stopColor="#f2d98a" />
        </radialGradient>
      </defs>
      <circle cx="60" cy="60" r="44" fill="url(#ssn-moon-glow)" />
      <g fill="#d9bf6e" opacity="0.7">
        <circle cx="40" cy="44" r="7" />
        <circle cx="78" cy="74" r="9" />
        <circle cx="70" cy="38" r="4" />
      </g>
    </svg>
  );
}

function Rabbit() {
  return (
    <svg viewBox="0 0 60 50" aria-hidden>
      <ellipse cx="30" cy="34" rx="16" ry="12" fill="#fbfbf7" stroke="#d8d2c0" />
      <circle cx="44" cy="24" r="8" fill="#fbfbf7" stroke="#d8d2c0" />
      <ellipse cx="42" cy="9" rx="3" ry="10" fill="#fbfbf7" stroke="#d8d2c0" transform="rotate(-12 42 9)" />
      <ellipse cx="48" cy="9" rx="3" ry="10" fill="#fbfbf7" stroke="#d8d2c0" transform="rotate(10 48 9)" />
      <ellipse cx="42" cy="10" rx="1.2" ry="6" fill="#f6b8c8" transform="rotate(-12 42 10)" />
      <circle cx="47" cy="23" r="1.4" fill="#2a2f38" />
      <circle cx="51" cy="26" r="1.2" fill="#f08aa6" />
      <circle cx="14" cy="32" r="4" fill="#fbfbf7" stroke="#d8d2c0" />
      {/* 송편 */}
      <path d="M2 46 Q8 38 14 46 Z" fill="#a8d5a2" />
      <path d="M12 47 Q18 40 24 47 Z" fill="#f2c6d4" />
    </svg>
  );
}

function Flag() {
  const bar = (x: number, y: number, r: number, broken: boolean[]) => (
    <g transform={`translate(${x} ${y}) rotate(${r})`}>
      {broken.map((b, i) =>
        b ? (
          <g key={i}>
            <rect x="-9" y={i * 5 - 6} width="8" height="3" fill="#1b1f27" />
            <rect x="1" y={i * 5 - 6} width="8" height="3" fill="#1b1f27" />
          </g>
        ) : (
          <rect key={i} x="-9" y={i * 5 - 6} width="18" height="3" fill="#1b1f27" />
        ),
      )}
    </g>
  );
  return (
    <svg viewBox="0 0 130 100" aria-hidden>
      <rect x="2" y="0" width="3" height="100" rx="1.5" fill="#8a6a3a" />
      <g className="ssn-flag__cloth">
        <rect x="5" y="2" width="120" height="80" rx="2" fill="#fff" stroke="#d8dde6" />
        <circle cx="65" cy="42" r="20" fill="#cd2e3a" />
        <path d="M45 42 A20 20 0 0 0 85 42 A10 10 0 0 0 65 42 A10 10 0 0 1 45 42 Z" fill="#0047a0" transform="rotate(34 65 42)" />
        {bar(27, 18, -56, [false, false, false])}
        {bar(103, 66, -56, [true, true, true])}
        {bar(103, 18, 56, [false, true, false])}
        {bar(27, 66, 56, [true, false, true])}
      </g>
    </svg>
  );
}

/** 생일 띠: 아래 가운데 이름·사진. 누르면 색종이가 터진다. 색은 사람마다 다르다. */
const BIRTHDAY_COLORS = ["#e2557a", "#7c5cd6", "#2f9e8f", "#e07a1f", "#3f7fd9", "#c2410c", "#9b3fb5"];
export const birthdayColor = (name: string) =>
  BIRTHDAY_COLORS[[...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % BIRTHDAY_COLORS.length]!;

function BirthdayBanner({ people }: { people: BirthdayPerson[] }) {
  if (!people.length) return null;
  const names = people.map((p) => p.name).join(", ");
  return (
    <button type="button" className="ssn-bday" onClick={(event) => burst(event, CONFETTIS, 28)}>
      <span className="ssn-bday__faces">
        {people.slice(0, 3).map((p) =>
          p.photo ? (
            <img key={p.notionPageId} src={p.photo} alt="" />
          ) : (
            <span key={p.notionPageId} className="ssn-bday__initial">{p.name.slice(0, 1)}</span>
          ),
        )}
      </span>
      <span>
        오늘은 <b>{names}</b>님의 생일이에요
      </span>
    </button>
  );
}

export function SeasonDecor({ theme, people }: { theme: ThemeId | null; people: BirthdayPerson[] }) {
  const { pathname } = useLocation();
  const stage = AUTH_PATHS.includes(pathname);
  // 토끼가 뛰는 중인지(누르면 화면 아래를 가로질러 갔다 온다).
  const [running, setRunning] = useState(false);
  // 생일 테마 색: 첫 생일자 이름으로 정한 색을 html에 건다(season.css가 브랜드 색으로 쓴다).
  const color = theme === "birthday" && people[0] ? birthdayColor(people[0].name) : null;
  useEffect(() => {
    const root = document.documentElement;
    if (color) root.style.setProperty("--season-birthday", color);
    else root.style.removeProperty("--season-birthday");
  }, [color]);
  if (!theme) return null;
  if (theme === "christmas") return <ChristmasDecor />;
  const falling = FALLING[theme];
  const shake = (event: MouseEvent<HTMLButtonElement>) => play(event.currentTarget, "ssn-shake");
  return (
    <div className={`ssn ssn--${theme}${stage ? " ssn--stage" : ""}`}>
      {falling && <Falling shapes={falling} count={stage ? 28 : 14} />}
      {theme === "spring" && (
        <Corner className="ssn-branch" label="벚꽃 가지 흔들기" onClick={(e) => (shake(e), burst(e, PETALS, 22))}>
          <Branch />
        </Corner>
      )}
      {theme === "summer" && (
        <>
          <Waves onClick={(e) => burst(e, [DROP], 16)} />
          <Corner className="ssn-sun" label="해" onClick={(e) => play(e.currentTarget, "ssn-spin-fast")}>
            <Sun />
          </Corner>
        </>
      )}
      {theme === "autumn" && (
        <Corner className="ssn-maple" label="단풍 흔들기" onClick={(e) => (shake(e), burst(e, LEAVES, 22))}>
          <MapleTwig />
        </Corner>
      )}
      {theme === "seollal" && (
        <>
          <Garland item={POUCH} colors={["#d9344a", "#2f6fd1", "#e0a21b", "#2f9e5f", "#b03aa8"]} />
          <Corner className="ssn-kite" label="연 날리기" onClick={(e) => play(e.currentTarget, "ssn-fly")}>
            <Kite />
          </Corner>
        </>
      )}
      {theme === "chuseok" && (
        <>
          <Garland item={LANTERN} colors={["#d9344a"]} string="#6b4a2b" />
          <Falling shapes={GOLD_STARS} count={stage ? 16 : 8} />
          <Corner className="ssn-moon" label="보름달" onClick={(e) => burst(e, GOLD_STARS, 20)}>
            <Moon />
          </Corner>
          <button
            type="button"
            className={`ssn-rabbit${running ? " ssn-rabbit--run" : ""}`}
            aria-label="토끼"
            title="토끼"
            onClick={() => setRunning(true)}
            onAnimationEnd={(e) => e.animationName === "ssn-run" && setRunning(false)}
          >
            <Rabbit />
          </button>
        </>
      )}
      {theme === "liberation" && (
        <>
          <Garland item={MINI_FLAG} colors={["#fff"]} />
          <Corner className="ssn-flag" label="태극기" onClick={(e) => (play(e.currentTarget, "ssn-flap"), burst(e, MUGUNGHWA_PETALS, 22))}>
            <Flag />
          </Corner>
        </>
      )}
      {theme === "birthday" && (
        <>
          <Garland item={PENNANT} colors={["#ff6b6b", "#ffd93d", "#6bcb77", "#4d96ff", "#c77dff"]} />
          <BirthdayBanner people={people} />
        </>
      )}
    </div>
  );
}
