import { useEffect, useMemo } from "react";
import { useLocation } from "react-router-dom";
import type { BirthdayPerson } from "@/components/ui/birthday-hat";
import type { ThemeId } from "@/lib/season";
import { ChristmasDecor } from "./ChristmasDecor";
import "./season-decor.css";

// 테마 장식(lib/season.ts가 고른 테마). 모두 클릭을 막지 않고(pointer-events: none) 화면 가장자리에만 둔다.
// 앱 화면은 작게(떨어지는 것 + 모서리 하나), 첫 화면(로그인·앱 고르기)은 조금 더 크게.
const AUTH_PATHS = ["/", "/login", "/index"];

const svg = (body: string, box = "0 0 20 20") =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='${box}'>${body}</svg>`)}")`;

const PETAL = (c: string) => svg(`<path d='M10 2 C15 6 15 13 10 18 C5 13 5 6 10 2 Z' fill='${c}'/><path d='M10 2 L10 7' stroke='white' stroke-opacity='.6'/>`);
const LEAF = (c: string) =>
  svg(`<path d='M10 1 L12 6 L17 4 L15 9 L19 11 L14 12 L15 17 L10 14 L5 17 L6 12 L1 11 L5 9 L3 4 L8 6 Z' fill='${c}'/><path d='M10 6 V19' stroke='${c}' stroke-width='1.4'/>`);
const CONFETTI = (c: string) => svg(`<rect x='6' y='2' width='8' height='16' rx='2' fill='${c}'/>`);

const FALLING: Partial<Record<ThemeId, string[]>> = {
  spring: [PETAL("#f7b8c9"), PETAL("#f3a2b8"), PETAL("#fbd3de")],
  autumn: [LEAF("#d9572b"), LEAF("#e88b2e"), LEAF("#b8402a"), LEAF("#e3b23c")],
  birthday: ["#ff6b6b", "#ffd93d", "#6bcb77", "#4d96ff", "#c77dff", "#ff9f1c"].map(CONFETTI),
};

/** 위에서 천천히 떨어지는 것들(꽃잎·낙엽·색종이). 위치·속도는 처음 한 번만 정한다. */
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

/** 위쪽 가랜드: 줄에 매단 작은 것들(복주머니·무궁화·삼각 깃발). */
function Garland({ item, colors }: { item: (color: string) => string; colors: string[] }) {
  const count = 40;
  return (
    <svg className="ssn-garland" viewBox={`0 0 ${count * 72} 30`} preserveAspectRatio="xMinYMin slice" aria-hidden>
      <path
        d={Array.from({ length: count }, (_, i) => `${i === 0 ? "M0 2" : ""} Q${i * 72 + 36} 18 ${(i + 1) * 72} 2`).join(" ")}
        fill="none"
        stroke="var(--ssn-string, #8a6a3a)"
        strokeWidth="1.6"
      />
      {Array.from({ length: count }, (_, i) => (
        <g key={i} transform={`translate(${i * 72 + 36} 10)`} dangerouslySetInnerHTML={{ __html: item(colors[i % colors.length]!) }} />
      ))}
    </svg>
  );
}

// 복주머니: 주름 잡힌 주머니와 끈.
const POUCH = (c: string) =>
  `<path d='M-2 0 L-4 4 M2 0 L4 4' stroke='#c9a227' stroke-width='1.2'/><path d='M-6 6 Q-9 16 0 18 Q9 16 6 6 Q0 3 -6 6 Z' fill='${c}'/><path d='M-6 6 Q0 9 6 6' stroke='#c9a227' stroke-width='1.6' fill='none'/><circle cx='0' cy='12' r='2' fill='#f2d16b'/>`;
// 무궁화: 다섯 잎 분홍 꽃, 가운데 붉은 단심.
const MUGUNGHWA = (c: string) =>
  Array.from({ length: 5 }, (_, k) => `<ellipse cx='0' cy='4' rx='3.4' ry='5' fill='${c}' transform='translate(0 8) rotate(${k * 72}) translate(0 -4)'/>`).join("") +
  `<circle cx='0' cy='8' r='2.6' fill='#b3263a'/>`;
// 삼각 깃발.
const PENNANT = (c: string) => `<path d='M-9 0 L9 0 L0 16 Z' fill='${c}'/>`;

function Sun() {
  return (
    <svg className="ssn-corner ssn-sun" viewBox="0 0 120 120" aria-hidden>
      <g className="ssn-sun__rays">
        {Array.from({ length: 12 }, (_, i) => (
          <rect key={i} x="57" y="4" width="6" height="18" rx="3" fill="#ffc83d" transform={`rotate(${i * 30} 60 60)`} />
        ))}
      </g>
      <circle cx="60" cy="60" r="28" fill="#ffd34d" />
      <circle cx="60" cy="60" r="28" fill="none" stroke="#ffb020" strokeWidth="3" />
    </svg>
  );
}

function Waves() {
  return (
    <svg className="ssn-waves" viewBox="0 0 1200 40" preserveAspectRatio="none" aria-hidden>
      <path d="M0 22 Q75 8 150 22 T300 22 T450 22 T600 22 T750 22 T900 22 T1050 22 T1200 22 V40 H0 Z" fill="#4fb3e8" opacity="0.35" />
      <path d="M0 28 Q100 16 200 28 T400 28 T600 28 T800 28 T1000 28 T1200 28 V40 H0 Z" fill="#1f8fd1" opacity="0.4" />
    </svg>
  );
}

function Blossom() {
  // 왼쪽 위에서 뻗은 벚나무 가지.
  return (
    <svg className="ssn-corner ssn-branch" viewBox="0 0 160 90" aria-hidden>
      <path d="M0 10 Q50 18 90 40 Q120 56 150 60" stroke="#6b4a3a" strokeWidth="4" fill="none" strokeLinecap="round" />
      <path d="M60 26 Q70 8 92 4 M100 46 Q112 70 108 86" stroke="#6b4a3a" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      {[
        [40, 16], [70, 30], [92, 6], [104, 50], [128, 56], [108, 80], [150, 60], [20, 10],
      ].map(([x, y], i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          {Array.from({ length: 5 }, (_, k) => (
            <ellipse key={k} cx="0" cy="-5" rx="4" ry="5.5" fill={i % 2 ? "#f7b8c9" : "#fbd3de"} transform={`rotate(${k * 72})`} />
          ))}
          <circle r="2" fill="#e2688c" />
        </g>
      ))}
    </svg>
  );
}

function Moon() {
  // 보름달과 그 안의 방아 찧는 토끼 그림자.
  return (
    <svg className="ssn-corner ssn-moon" viewBox="0 0 120 120" aria-hidden>
      <circle cx="60" cy="60" r="44" fill="#fff3c4" />
      <circle cx="60" cy="60" r="44" fill="url(#ssn-moon-glow)" />
      <defs>
        <radialGradient id="ssn-moon-glow" cx="40%" cy="38%" r="70%">
          <stop offset="0" stopColor="#fffbe6" />
          <stop offset="1" stopColor="#f2d98a" />
        </radialGradient>
      </defs>
      <g fill="#d9bf6e" opacity="0.75">
        <ellipse cx="52" cy="70" rx="12" ry="9" />
        <ellipse cx="46" cy="58" rx="3" ry="10" transform="rotate(-12 46 58)" />
        <ellipse cx="53" cy="57" rx="3" ry="10" transform="rotate(8 53 57)" />
        <rect x="70" y="58" width="5" height="22" rx="2" />
        <path d="M64 82 h18 l-3 8 h-12 Z" />
      </g>
    </svg>
  );
}

function Flag() {
  // 태극기: 흰 바탕, 가운데 태극, 네 귀 괘(간단히).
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
    <svg className="ssn-corner ssn-flag" viewBox="0 0 120 84" aria-hidden>
      <rect width="120" height="80" rx="3" fill="#fff" stroke="#d8dde6" />
      <circle cx="60" cy="40" r="20" fill="#cd2e3a" />
      <path d="M40 40 A20 20 0 0 0 80 40 A10 10 0 0 0 60 40 A10 10 0 0 1 40 40 Z" fill="#0047a0" transform="rotate(34 60 40)" />
      {bar(22, 16, -56, [false, false, false])}
      {bar(98, 64, -56, [true, true, true])}
      {bar(98, 16, 56, [false, true, false])}
      {bar(22, 64, 56, [true, false, true])}
    </svg>
  );
}

/** 생일: 위쪽 가운데 띠에 생일인 사람 사진·이름. 색은 그 사람 이름에서 정한다(사람마다 다른 테마 색). */
const BIRTHDAY_COLORS = ["#e2557a", "#7c5cd6", "#2f9e8f", "#e07a1f", "#3f7fd9", "#c2410c", "#9b3fb5"];
export const birthdayColor = (name: string) =>
  BIRTHDAY_COLORS[[...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % BIRTHDAY_COLORS.length]!;

function BirthdayBanner({ people }: { people: BirthdayPerson[] }) {
  if (!people.length) return null;
  const names = people.map((p) => p.name).join(", ");
  return (
    <div className="ssn-bday" role="status">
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
    </div>
  );
}

export function SeasonDecor({ theme, people }: { theme: ThemeId | null; people: BirthdayPerson[] }) {
  const { pathname } = useLocation();
  const stage = AUTH_PATHS.includes(pathname);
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
  return (
    <div className={`ssn ssn--${theme}${stage ? " ssn--stage" : ""}`} aria-hidden={theme !== "birthday"}>
      {falling && <Falling shapes={falling} count={stage ? 28 : 14} />}
      {theme === "spring" && <Blossom />}
      {theme === "summer" && (
        <>
          <Sun />
          <Waves />
        </>
      )}
      {theme === "seollal" && <Garland item={POUCH} colors={["#d9344a", "#2f6fd1", "#e0a21b", "#2f9e5f", "#b03aa8"]} />}
      {theme === "chuseok" && <Moon />}
      {theme === "liberation" && (
        <>
          <Garland item={MUGUNGHWA} colors={["#f2a7c3", "#ec8fb3", "#f6c3d6"]} />
          <Flag />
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
