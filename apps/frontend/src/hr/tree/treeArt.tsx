import type { ReactNode } from "react";
import type { TreePaper, TreeWrap } from "../lib/api";

// 19·20기 트리 꾸미기 그림. 생일 장식과 같은 굵은 검은 테두리의 카툰체(INK).
// 트리 배경은 남색 밤하늘(시안 A, Jay 2026-12-17).
export const INK = "#2b2522";

/** 장면 크기(트리·배경 SVG의 viewBox). 달린 것들의 자리 x·y(0~1)는 이 상자 기준이다. */
export const SCENE_W = 390;
export const SCENE_H = 720;

/** 남색 밤하늘, 눈 쌓인 언덕, 세 층 트리, 별. */
export function TreeScene() {
  return (
    <svg viewBox={`0 0 ${SCENE_W} ${SCENE_H}`} className="tree-scene__art" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <rect width={SCENE_W} height={SCENE_H} fill="#13203d" />
      <g fill="#fff" opacity=".85">
        {[[40, 60], [330, 40], [90, 200], [352, 230], [22, 340], [372, 380], [210, 30], [150, 130], [300, 150], [60, 460], [340, 520]].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={1.4 + (i % 3) * 0.5} />
        ))}
      </g>
      <path d="M0 590 Q100 568 195 590 T390 590 V720 H0 Z" fill="#f6f1e7" />
      {/* 테두리는 언덕 윗선에만(데스크톱에서 양옆 바닥과 이어지게). */}
      <path d="M0 590 Q100 568 195 590 T390 590" fill="none" stroke={INK} strokeWidth="3" />
      <rect x="178" y="548" width="34" height="56" rx="4" fill="#8a5a3b" stroke={INK} strokeWidth="3" />
      <path d="M195 120 L310 340 Q195 358 80 340 Z" fill="#2f8a5c" stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M195 220 L340 450 Q195 472 50 450 Z" fill="#2f8a5c" stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M195 330 L362 562 Q195 588 28 562 Z" fill="#2f8a5c" stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M120 332 Q195 348 270 332 M95 442 Q195 462 295 442 M70 554 Q195 578 320 554" stroke="#f6f1e7" strokeWidth="7" fill="none" strokeLinecap="round" opacity=".9" />
      <path d="M195 80 l11 22 24 3 -18 16 5 24 -22 -12 -22 12 5 -24 -18 -16 24 -3 z" fill="#ffd166" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}

const GIFT_COLORS = [
  ["#d64541", "#ffd166"],
  ["#5b8fd9", "#fff4d6"],
  ["#3f8f5f", "#ffcf5c"],
  ["#f2a7b5", "#fff"],
  ["#ffd166", "#d64541"],
];
const hash = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);

/** 트리에 달린 편지: 편지봉투(빨간 하트 봉인) 또는 선물상자(색은 편지마다). */
export function WrapArt({ wrap, seed, size = 44 }: { wrap: TreeWrap; seed: string; size?: number }) {
  if (wrap === "envelope") {
    return (
      <svg viewBox="0 0 48 40" width={size} height={(size * 40) / 48} aria-hidden="true">
        <rect x="3" y="6" width="42" height="30" rx="4" fill="#fffaf0" stroke={INK} strokeWidth="2.6" />
        <path d="M4 8 L24 24 L44 8" fill="none" stroke={INK} strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M24 20 c-3 -4 -8 -1 -5 3 l5 5 5 -5 c3 -4 -2 -7 -5 -3z" fill="#d64541" stroke={INK} strokeWidth="1.6" />
      </svg>
    );
  }
  const [box, ribbon] = GIFT_COLORS[hash(seed) % GIFT_COLORS.length];
  return (
    <svg viewBox="0 0 48 46" width={size} height={(size * 46) / 48} aria-hidden="true">
      <rect x="6" y="18" width="36" height="25" rx="3" fill={box} stroke={INK} strokeWidth="2.6" />
      <rect x="3" y="12" width="42" height="9" rx="2" fill={box} stroke={INK} strokeWidth="2.6" />
      <path d="M24 12 v31" stroke={ribbon} strokeWidth="5" />
      <path d="M24 12 c-5 -9 -14 -7 -10 -2 c2 3 7 2 10 2 c3 0 8 1 10 -2 c4 -5 -5 -7 -10 2z" fill={ribbon} stroke={INK} strokeWidth="2" />
    </svg>
  );
}

/** 크리스마스 장식 스티커 여덟 가지. */
export const CLASSICS: { key: string; label: string }[] = [
  { key: "bauble", label: "빨간 방울" },
  { key: "star", label: "별" },
  { key: "candycane", label: "지팡이 사탕" },
  { key: "bell", label: "종" },
  { key: "gift", label: "선물" },
  { key: "stocking", label: "양말" },
  { key: "pinecone", label: "솔방울" },
  { key: "snowflake", label: "눈 결정" },
];

export function ClassicArt({ k, size = 40 }: { k: string; size?: number }) {
  const body: Record<string, ReactNode> = {
    bauble: (
      <>
        <rect x="26" y="6" width="12" height="9" rx="2" fill="#c9a26b" stroke={INK} strokeWidth="2.5" />
        <circle cx="32" cy="38" r="22" fill="#d64541" stroke={INK} strokeWidth="3" />
        <path d="M20 30 q4 -8 12 -9" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" opacity=".8" />
      </>
    ),
    star: <path d="M32 6 l8 16 18 3 -13 12 3 18 -16 -9 -16 9 3 -18 -13 -12 18 -3z" fill="#ffd166" stroke={INK} strokeWidth="3" strokeLinejoin="round" />,
    candycane: (
      <>
        <path d="M38 58 V22 a10 10 0 0 0 -20 0" stroke={INK} strokeWidth="13" fill="none" strokeLinecap="round" />
        <path d="M38 58 V22 a10 10 0 0 0 -20 0" stroke="#fff" strokeWidth="8" fill="none" strokeLinecap="round" />
        <path d="M38 58 V22 a10 10 0 0 0 -20 0" stroke="#d64541" strokeWidth="8" fill="none" strokeDasharray="5 5" />
      </>
    ),
    bell: (
      <>
        <path d="M32 8 c-12 0 -16 12 -16 24 c0 8 -6 12 -6 14 h44 c0 -2 -6 -6 -6 -14 c0 -12 -4 -24 -16 -24z" fill="#ffcf5c" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
        <circle cx="32" cy="52" r="5" fill="#c9a26b" stroke={INK} strokeWidth="2.5" />
        <path d="M24 8 q8 6 16 0" stroke="#d64541" strokeWidth="4" fill="none" />
      </>
    ),
    gift: (
      <>
        <rect x="10" y="24" width="44" height="32" rx="3" fill="#5b8fd9" stroke={INK} strokeWidth="3" />
        <rect x="7" y="18" width="50" height="10" rx="2" fill="#5b8fd9" stroke={INK} strokeWidth="3" />
        <path d="M32 18 v38" stroke="#ffd166" strokeWidth="6" />
        <path d="M32 18 c-6 -10 -16 -8 -12 -2 c2 3 8 2 12 2 c4 0 10 1 12 -2 c4 -6 -6 -8 -12 2z" fill="#ffd166" stroke={INK} strokeWidth="2.5" />
      </>
    ),
    stocking: (
      <>
        <path d="M22 6 h20 v30 l-4 6 c-4 6 -10 14 -20 14 c-8 0 -10 -10 -4 -14 l8 -6z" fill="#d64541" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
        <rect x="20" y="4" width="24" height="10" rx="3" fill="#fff" stroke={INK} strokeWidth="3" />
      </>
    ),
    pinecone: (
      <>
        <ellipse cx="32" cy="36" rx="16" ry="22" fill="#9c6b3f" stroke={INK} strokeWidth="3" />
        <path d="M20 28 q12 6 24 0 M18 38 q14 6 28 0 M21 48 q11 5 22 0" stroke="#6b4a2b" strokeWidth="2.5" fill="none" />
        <path d="M26 12 q6 -8 12 0" stroke="#3f8f5f" strokeWidth="5" fill="none" strokeLinecap="round" />
      </>
    ),
    snowflake: (
      <g stroke="#cfe0ff" strokeWidth="4.5" strokeLinecap="round">
        <path d="M32 6 v52 M9 19 l46 26 M9 45 l46 -26" />
        <path d="M26 12 l6 6 6 -6 M26 52 l6 -6 6 6" />
      </g>
    ),
  };
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      {body[k]}
    </svg>
  );
}

/** 슬랙 커스텀 이모지(Jay 큐레이션): 19기 15개(2026-12-17), 20기 13개(2026-12-21). 순서는 ghsnu.com 기수 순서(임원 → 이름순)대로
 *  그 사람 이모지. 그림은 public/tree/emoji/<key>.png(슬랙 이모지 그대로, 128px). */
export const EMOJIS_19: { key: string; label: string }[] = [
  { key: "waang-jiwon", label: "와앙지원" }, // 한지원
  { key: "rabbit-giseo", label: "토끼서" }, // 양기서
  { key: "celeb-juhyung", label: "셀럽주형" }, // 김주형
  { key: "jaewook-princess", label: "재욱공주" }, // 여재욱
  { key: "haircut-minseong", label: "돈받고머리자른민성" }, // 조민성
  { key: "ming-mole", label: "밍두더지" }, // 김민주
  { key: "yoyo-seohyun", label: "yoyo-서현" }, // 최서현
  { key: "juicy-yonggeol", label: "과즙-용걸" }, // 김용걸
  { key: "jiyun-mazayong", label: "jiyun-mazayong" }, // 박지윤
  { key: "tired-shrew", label: "피곤땃쥐" }, // 성민준
  { key: "ignore-taesu", label: "외면태수" }, // 송태수
  { key: "happy-sujeong", label: "해피-수정" }, // 이수정
  { key: "sloth-yeseong", label: "늘보예성" }, // 이예성
  { key: "awaken-yongeun", label: "각성용은" }, // 조용은
  { key: "miffy", label: "miffy" }, // 최한결
];
export const EMOJIS_20: { key: string; label: string }[] = [
  { key: "catch-minjae", label: "월척-민재" }, // 최민재
  { key: "busy-yunju", label: "바쁜여성윤주" }, // 차윤주
  { key: "moist-narim", label: "촉촉나림" }, // 유나림
  { key: "zzz-youngseo", label: "쿨쿨영서" }, // 조영서
  { key: "scream-taeyoung", label: "절규-태영" }, // 한태영
  { key: "duck-yunseo", label: "윤서-duck" }, // 이윤서
  { key: "combat-mingi", label: "전투기계김민기" }, // 김민기
  { key: "waang-minjun", label: "와앙-민준" }, // 김민준
  { key: "punch-jiwon", label: "지원-펀치" }, // 김지원
  { key: "cute-hojun", label: "귀척호준" }, // 성호준
  { key: "gomyam-miyoung", label: "고먐-미영" }, // 이미영
  { key: "chicken-jaehun", label: "닭재훈" }, // 정재훈
  { key: "union-chaeyeon", label: "노조-채연" }, // 홍채연
];
export const emojiSrc = (key: string) => `/tree/emoji/${key}.png`;

/** 편지지 여덟 장. 각 종이의 장식은 CSS(.tree-paper--<id>)와 아래 PaperDeco가 그린다. */
export const PAPERS: { id: TreePaper; label: string }[] = [
  { id: "snowman", label: "눈사람 체크" },
  { id: "candy", label: "사탕 테두리" },
  { id: "ginger", label: "진저브레드" },
  { id: "airmail", label: "항공우편" },
  { id: "holly", label: "호랑가시" },
  { id: "starry", label: "별밤" },
  { id: "manuscript", label: "원고지" },
  { id: "knit", label: "니트 스웨터" },
];

/** 편지지 한 장: 종이 장식 + 안쪽 글자 자리(children). */
export function Paper({ paper, children, className = "" }: { paper: TreePaper; children: ReactNode; className?: string }) {
  return (
    <div className={`tree-paper tree-paper--${paper} ${className}`}>
      <PaperDeco paper={paper} />
      <div className="tree-paper__inner">{children}</div>
    </div>
  );
}

function PaperDeco({ paper }: { paper: TreePaper }) {
  switch (paper) {
    case "snowman":
      return (
        <>
          <div className="tree-paper__band" />
          <svg className="tree-paper__corner" width="58" height="70" viewBox="0 0 70 84" aria-hidden="true">
            <circle cx="35" cy="58" r="22" fill="#fff" stroke={INK} strokeWidth="3" />
            <circle cx="35" cy="26" r="15" fill="#fff" stroke={INK} strokeWidth="3" />
            <circle cx="30" cy="23" r="2" fill={INK} />
            <circle cx="40" cy="23" r="2" fill={INK} />
            <path d="M35 28 l9 3 -9 2z" fill="#f08c3a" />
            <path d="M22 38 h26" stroke="#d64541" strokeWidth="5" strokeLinecap="round" />
          </svg>
        </>
      );
    case "ginger":
      return (
        <svg className="tree-paper__corner" width="50" height="58" viewBox="0 0 54 62" aria-hidden="true">
          <path d="M27 4 a10 10 0 0 1 9 15 l12 6 a5 5 0 0 1 -4 9 l-8 -3 l4 22 a5 5 0 0 1 -9 3 l-4 -12 l-4 12 a5 5 0 0 1 -9 -3 l4 -22 l-8 3 a5 5 0 0 1 -4 -9 l12 -6 a10 10 0 0 1 9 -15z" fill="#b8794a" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="23" cy="12" r="1.5" fill={INK} />
          <circle cx="31" cy="12" r="1.5" fill={INK} />
          <circle cx="27" cy="28" r="2" fill="#fff" />
          <circle cx="27" cy="36" r="2" fill="#fff" />
        </svg>
      );
    case "airmail":
      return (
        <>
          <div className="tree-paper__stamp">
            <svg width="30" height="36" viewBox="0 0 36 44" aria-hidden="true">
              <path d="M18 4 L32 36 H4 Z" fill="#3f8f5f" />
              <rect x="15" y="36" width="6" height="6" fill="#8a5a3b" />
            </svg>
          </div>
          <div className="tree-paper__postmark">GH</div>
        </>
      );
    case "holly":
      return (
        <svg className="tree-paper__holly" width="96" height="60" viewBox="0 0 110 70" aria-hidden="true">
          <path d="M20 40 q8 -22 30 -18 q-4 6 2 10 q-8 2 -6 10 q-8 -6 -14 4 q-4 -8 -12 -6z" fill="#3f8f5f" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M90 40 q-8 -22 -30 -18 q4 6 -2 10 q8 2 6 10 q8 -6 14 4 q4 -8 12 -6z" fill="#56a872" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="50" cy="40" r="7" fill="#d64541" stroke={INK} strokeWidth="2.5" />
          <circle cx="62" cy="44" r="7" fill="#d64541" stroke={INK} strokeWidth="2.5" />
          <circle cx="55" cy="30" r="6" fill="#d64541" stroke={INK} strokeWidth="2.5" />
        </svg>
      );
    case "starry":
      return (
        <svg className="tree-paper__sky" viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <g fill="#ffd166">
            <path d="M262 250 l4 9 10 1 -8 6 2 10 -8 -5 -8 5 2 -10 -8 -6 10 -1z" />
            <path d="M120 372 l3 7 7 1 -6 4 2 7 -6 -4 -6 4 2 -7 -6 -4 7 -1z" />
          </g>
          <g fill="#fff" opacity=".7">
            <circle cx="210" cy="90" r="1.5" />
            <circle cx="270" cy="150" r="1.2" />
            <circle cx="30" cy="60" r="1.4" />
            <circle cx="120" cy="370" r="1.5" />
          </g>
          <path d="M28 352 a30 30 0 1 0 30 -37 a24 24 0 1 1 -30 37z" fill="#fdf3d8" opacity=".9" />
        </svg>
      );
    case "manuscript":
      return <div className="tree-paper__title">크리스마스 편지</div>;
    case "knit":
      return (
        <div className="tree-paper__knit">
          <svg width="100%" height="100%" viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden="true">
            <path d={`M0 20 ${Array.from({ length: 20 }, (_, i) => `l7.5 ${i % 2 ? 10 : -10}`).join(" ")} M150 20 ${Array.from({ length: 20 }, (_, i) => `l7.5 ${i % 2 ? 10 : -10}`).join(" ")}`} stroke="#fff" strokeWidth="4" fill="none" />
            {[30, 75, 120, 165, 210, 255].map((x) => (
              <circle key={x} cx={x} cy="42" r="4" fill="#fff" />
            ))}
            {[52, 97, 142, 187, 232, 277].map((x) => (
              <circle key={x} cx={x} cy="42" r="3" fill="#d64541" />
            ))}
          </svg>
        </div>
      );
    default:
      return null;
  }
}
