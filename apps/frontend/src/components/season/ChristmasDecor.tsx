import { useLocation } from "react-router-dom";
import { burst, play } from "./fx";
import "./christmas-decor.css";
import "./season-decor.css";

// 크리스마스 장식(12월 1~26일, lib/season.ts). 모두 클릭을 막지 않고(pointer-events: none) 화면 가장자리에만 둔다.
// 앱 화면: 눈 + 위쪽 가랜드 + 로고 산타 모자(CSS). 첫 화면(로그인·앱 고르기): 거기에 썰매·눈사람·양초·양말까지.
const AUTH_PATHS = ["/", "/login", "/index"];

const SNOWFLAKE = `url("data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'><g stroke='white' stroke-width='2' stroke-linecap='round'><path d='M10 1V19M2 5.5L18 14.5M2 14.5L18 5.5'/></g></svg>")}")`;

const BULBS = ["#d9344a", "#f2b632", "#2f9e5f", "#e8eef5", "#d9344a", "#4a90d9", "#f2b632"];

function Garland() {
  // 72px마다 한 번 늘어지는 줄과 전구. 화면 폭만큼 반복한다.
  const count = 40;
  return (
    <svg className="xmas-garland" viewBox={`0 0 ${count * 72} 26`} preserveAspectRatio="xMinYMin slice" aria-hidden>
      <path
        d={Array.from({ length: count }, (_, i) => `${i === 0 ? "M0 2" : ""} Q${i * 72 + 36} 22 ${(i + 1) * 72} 2`).join(" ")}
        fill="none"
        stroke="#1d5a37"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {Array.from({ length: count }, (_, i) => (
        <g key={i} transform={`translate(${i * 72 + 36} 12.5)`}>
          {/* 마우스를 대면 전구가 흔들린다(season-decor.css .ssn-item). */}
          <g className="ssn-item" style={{ animationDelay: `${(i % 9) * 0.37}s` }} onMouseEnter={(event) => play(event.currentTarget, "ssn-swing")}>
          <rect x="-2.5" y="-2" width="5" height="4" rx="1" fill="#9aa5a0" />
          <ellipse
            className="xmas-bulb"
            style={{ animationDelay: `${(i % 7) * 0.45}s` }}
            cx="0"
            cy="7"
            rx="4.2"
            ry="6"
            fill={BULBS[i % BULBS.length]}
          />
          </g>
        </g>
      ))}
    </svg>
  );
}

function Snow() {
  return (
    <div className="xmas-snow" aria-hidden>
      <div className="xmas-snow__layer xmas-snow__layer--far" />
      <div className="xmas-snow__layer xmas-snow__layer--mid" />
      <div className="xmas-snow__layer xmas-snow__layer--near" />
    </div>
  );
}

function Sleigh() {
  // 루돌프(빨간 코) 둘이 산타 썰매를 끌고 화면 위를 가로지른다.
  const deer = (x: number, lead: boolean) => (
    <g transform={`translate(${x} 0)`}>
      <path d="M8 14 l-4 -9 M8 14 l2 -10 M5 8 l-4 -2 M9 7 l4 -3" stroke="#6b4a2b" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      <ellipse cx="22" cy="26" rx="13" ry="7" fill="#8a5a33" />
      <path d="M12 30 l-3 10 M16 31 l-1 10 M28 31 l2 10 M32 30 l4 9" stroke="#6b4a2b" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M12 23 Q8 18 9 14" stroke="#8a5a33" strokeWidth="5" strokeLinecap="round" fill="none" />
      <ellipse cx="7" cy="14" rx="5.5" ry="4.5" fill="#8a5a33" />
      <circle cx="6" cy="12.5" r="0.9" fill="#1b1f27" />
      <circle className={lead ? "xmas-nose" : undefined} cx="1.6" cy="15" r={lead ? 2.6 : 2} fill={lead ? "#ff3b3b" : "#3a2a1c"} />
    </g>
  );
  return (
    <svg className="xmas-sleigh" viewBox="0 0 230 60" aria-hidden>
      {deer(0, true)}
      {deer(44, false)}
      <path d="M34 25 C70 22 100 26 128 30 M78 25 C100 26 115 28 128 31" stroke="#c9a54a" strokeWidth="1.2" fill="none" />
      {/* 산타 */}
      <circle cx="160" cy="16" r="7" fill="#f3d2b8" />
      <path d="M152 14 Q160 0 172 10 L168 13 Z" fill="#d9344a" />
      <circle cx="172" cy="10" r="2.4" fill="#fff" />
      <path d="M153 18 Q160 30 167 18 Z" fill="#fff" />
      <rect x="150" y="22" width="22" height="16" rx="6" fill="#d9344a" />
      {/* 썰매와 선물 */}
      <rect x="176" y="18" width="12" height="12" rx="1.5" fill="#2f9e5f" />
      <rect x="181" y="18" width="2.4" height="12" fill="#f2b632" />
      <rect x="186" y="23" width="10" height="9" rx="1.5" fill="#4a90d9" />
      <path d="M134 30 H200 Q206 30 204 38 L198 46 H140 Q132 46 132 38 Z" fill="#b3263a" />
      <path d="M128 52 H204 Q214 52 214 44" stroke="#c9a54a" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <path d="M146 46 V52 M190 46 V52" stroke="#c9a54a" strokeWidth="2" />
    </svg>
  );
}

function Snowman() {
  return (
    <svg className="xmas-snowman" viewBox="0 0 70 90" aria-hidden>
      <ellipse cx="35" cy="86" rx="30" ry="3.5" fill="rgb(255 255 255 / 0.25)" />
      <circle cx="35" cy="65" r="21" fill="#fbfdff" />
      <circle cx="35" cy="34" r="14" fill="#fbfdff" />
      <circle cx="35" cy="58" r="1.8" fill="#2a2f38" />
      <circle cx="35" cy="66" r="1.8" fill="#2a2f38" />
      <circle cx="35" cy="74" r="1.8" fill="#2a2f38" />
      <circle cx="30" cy="31" r="1.6" fill="#2a2f38" />
      <circle cx="40" cy="31" r="1.6" fill="#2a2f38" />
      <path d="M35 35 L46 37 L35 38 Z" fill="#f08a24" />
      <path d="M22 44 Q35 50 48 44 L48 48 Q35 54 22 48 Z" fill="#d9344a" />
      <path d="M42 47 L46 60 L41 60 L39 48 Z" fill="#b3263a" />
      <rect x="24" y="18" width="22" height="3" rx="1" fill="#1f2329" />
      <rect x="27" y="4" width="16" height="15" rx="1.5" fill="#1f2329" />
      <rect x="27" y="14" width="16" height="3" fill="#d9344a" />
      <path d="M15 60 L2 50 M6 53 L2 56 M56 58 L68 48 M64 51 L68 54" stroke="#6b4a2b" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function Candle({ height }: { height: number }) {
  return (
    <svg className="xmas-candle" viewBox={`0 0 16 ${height + 18}`} style={{ height: height + 18 }} aria-hidden>
      <path className="xmas-flame" d="M8 1 Q12 8 8 13 Q4 8 8 1 Z" fill="#ffc94a" />
      <path d="M8 6 Q10 10 8 12 Q6 10 8 6 Z" fill="#fff4c2" />
      <rect x="7.4" y="12" width="1.2" height="3" fill="#2a2f38" />
      <rect x="3" y="15" width="10" height={height} rx="2" fill="#f6efe4" />
      <path d={`M3 ${15 + height * 0.3} h10 M3 ${15 + height * 0.6} h10`} stroke="#d9344a" strokeWidth="2" />
    </svg>
  );
}

function Stocking({ flip }: { flip?: boolean }) {
  return (
    <svg className={`xmas-stocking${flip ? " xmas-stocking--flip" : ""}`} viewBox="0 0 34 64" aria-hidden>
      <path d="M17 0 V10" stroke="#c9a54a" strokeWidth="1.4" />
      <path d="M8 18 H26 V44 Q26 50 20 54 L12 60 Q4 64 2 56 Q1 50 8 46 Z" fill="#d9344a" />
      <path d="M8 34 h18 M8 40 h18" stroke="#fff" strokeOpacity="0.5" strokeWidth="2" strokeDasharray="3 3" />
      <rect x="6" y="9" width="22" height="10" rx="3" fill="#fbfdff" />
      <circle cx="24" cy="12" r="2.6" fill="#2f9e5f" />
      <circle cx="27" cy="15" r="2" fill="#b3263a" />
    </svg>
  );
}

export function ChristmasDecor() {
  const { pathname } = useLocation();
  const stage = AUTH_PATHS.includes(pathname);
  return (
    <div className={`xmas${stage ? " xmas--stage" : ""}`} aria-hidden>
      <Snow />
      <Garland />
      {!stage && (
        <button
          type="button"
          className="ssn-corner xmas-corner"
          aria-label="눈사람"
          title="눈사람"
          onClick={(event) => (play(event.currentTarget, "ssn-shake"), burst(event, [SNOWFLAKE], 20))}
        >
          <Snowman />
        </button>
      )}
      {stage && (
        <>
          <Stocking />
          <Stocking flip />
          <Sleigh />
          <div className="xmas-scene">
            <Candle height={22} />
            <Candle height={32} />
            <Candle height={16} />
            <Snowman />
          </div>
        </>
      )}
    </div>
  );
}
