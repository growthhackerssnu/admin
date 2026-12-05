import { useEffect, useMemo } from "react";
import { useLocation } from "react-router-dom";
import type { BirthdayPerson } from "@/components/ui/birthday-hat";
import type { ThemeId } from "@/lib/season";
import { ChristmasDecor } from "./ChristmasDecor";
import { burst, play } from "./fx";
import "./season-decor.css";

// 테마 장식(lib/season.ts가 고른 테마). 위쪽 가랜드와 떨어지는 것만 두고(화면을 가리는 모서리 그림은 없다),
// 가랜드 장식만 마우스를 받는다(대면 흔들리고, 누르면 그 테마 조각이 터진다). 나머지는 클릭을 막지 않는다.
// 생일은 아래 가운데에 이름 띠가 하나 더 있다. 첫 화면(로그인·앱 고르기)은 조금 더 크게.
const AUTH_PATHS = ["/", "/login", "/index"];

const svg = (body: string, box = "0 0 20 20") =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='${box}'>${body}</svg>`)}")`;

const PETAL = (c: string) => svg(`<path d='M10 2 C15 6 15 13 10 18 C5 13 5 6 10 2 Z' fill='${c}'/><path d='M10 2 L10 7' stroke='white' stroke-opacity='.6'/>`);
const LEAF = (c: string) =>
  svg(`<path d='M10 1 L12 6 L17 4 L15 9 L19 11 L14 12 L15 17 L10 14 L5 17 L6 12 L1 11 L5 9 L3 4 L8 6 Z' fill='${c}'/><path d='M10 6 V19' stroke='${c}' stroke-width='1.4'/>`);
const CONFETTI = (c: string) => svg(`<rect x='6' y='2' width='8' height='16' rx='2' fill='${c}'/>`);
const DROP = svg(`<path d='M10 2 Q16 11 10 18 Q4 11 10 2 Z' fill='#5bb8ee'/>`);
const COIN = svg(`<circle cx='10' cy='10' r='8' fill='#f2c94c' stroke='#c9a227' stroke-width='1.5'/><rect x='8' y='8' width='4' height='4' fill='#c9a227'/>`);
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
function Garland({
  item,
  colors,
  pop,
  string = "#8a6a3a",
}: {
  item: (color: string, i: number) => string;
  colors: string[];
  // 장식을 누르면 터지는 조각.
  pop: string[];
  string?: string;
}) {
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
            onClick={(event) => (play(event.currentTarget, "ssn-swing"), burst(event, pop))}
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

// 벚꽃 한 송이.
const BLOSSOM = (c: string) =>
  `<path d='M0 0 V3' stroke='#6b4a3a'/>` +
  Array.from({ length: 5 }, (_, k) => `<ellipse cx='0' cy='4' rx='3.6' ry='5' fill='${c}' transform='translate(0 9) rotate(${k * 72}) translate(0 -4)'/>`).join("") +
  `<circle cx='0' cy='9' r='2' fill='#e2688c'/>`;
// 비치볼.
const BALL = (c: string) =>
  `<path d='M0 0 V3' stroke='#6b4a3a'/><circle cx='0' cy='11' r='8' fill='#fff' stroke='#d8dde6' stroke-width='.6'/><path d='M0 3 Q-6 11 0 19 Q-2 11 0 3 Z' fill='${c}'/><path d='M0 3 Q6 11 0 19 Q2 11 0 3 Z' fill='#ffd34d'/><path d='M-8 11 Q0 7 8 11' stroke='#4fb3e8' stroke-width='2' fill='none'/>`;
// 단풍잎.
const MAPLE = (c: string) =>
  `<path d='M0 0 V3' stroke='#6b4a2b'/><path transform='translate(0 12)' d='M0 -9 L2.4 -4 L7.5 -5.5 L5.5 0 L10 2.4 L4.6 3.2 L5.4 8.4 L0 5.2 L-5.4 8.4 L-4.6 3.2 L-10 2.4 L-5.5 0 L-7.5 -5.5 L-2.4 -4 Z' fill='${c}'/>`;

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
    <div className={`ssn ssn--${theme}${stage ? " ssn--stage" : ""}`}>
      {falling && <Falling shapes={falling} count={stage ? 28 : 14} />}
      {theme === "spring" && <Garland item={BLOSSOM} colors={["#f7b8c9", "#fbd3de", "#f3a2b8"]} pop={PETALS} />}
      {theme === "summer" && <Garland item={BALL} colors={["#e2557a", "#2f9e5f", "#3f7fd9", "#e07a1f"]} pop={[DROP]} />}
      {theme === "autumn" && <Garland item={MAPLE} colors={["#d9572b", "#e88b2e", "#b8402a", "#e3b23c"]} pop={LEAVES} />}
      {theme === "seollal" && <Garland item={POUCH} colors={["#d9344a", "#2f6fd1", "#e0a21b", "#2f9e5f", "#b03aa8"]} pop={[COIN]} />}
      {theme === "chuseok" && (
        <>
          <Garland item={LANTERN} colors={["#d9344a"]} string="#6b4a2b" pop={GOLD_STARS} />
          <Falling shapes={GOLD_STARS} count={stage ? 16 : 8} />
        </>
      )}
      {theme === "liberation" && <Garland item={MINI_FLAG} colors={["#fff"]} pop={MUGUNGHWA_PETALS} />}
      {theme === "birthday" && (
        <>
          <Garland item={PENNANT} colors={["#ff6b6b", "#ffd93d", "#6bcb77", "#4d96ff", "#c77dff"]} pop={CONFETTIS} />
          <BirthdayBanner people={people} />
        </>
      )}
    </div>
  );
}
