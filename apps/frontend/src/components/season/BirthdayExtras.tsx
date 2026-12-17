import { useMemo } from "react";
import type { BirthdayPerson } from "@/components/ui/birthday-hat";

// 생일 테마에서 그날 생일인 사람마다 덧붙는 장식(이름으로 고른다). 모양·움직임은 season-decor.css의 "생일 덧붙임".
//   조용은: 하늘을 나는 용   이예성: 통나무째 자면서 떨어지는 나무늘보
//   성민준: 아래를 오가며 농구공을 튀기는 땃쥐   여재욱: 아래에서 풀을 뜯어 먹는 기린
//   양기서: 빙글빙글 떨어지는 바나나   최한결: 아래를 깡총깡총 오가는 토끼
//   박지윤: 오른쪽 아래에서 오뚝이처럼 흔들리는 마자용(슬랙 :jiyun-mazayong: 이모지 그림, public/bday)   송태수: 왼쪽 아래에서 코가 자랐다 줄었다 하는 나무 인형
//   김민주: 빙글빙글 떨어지는 칼(슬랙 :hocho: 🔪 이모지 글자)   한지원: 오른쪽 아래에서 바벨을 머리 위로 들어 올리는 역도 선수(여자)
//   조민성: 아래를 아장아장 오가는 정규분포 곡선 캐릭터(안경, 가운데 평균선)
//   최서현·이수정: 마자용처럼 흔들리고 떨어지는 각자의 동숲 캐릭터(노션 People 페이지 아이콘 그림, public/bday)
//   김용걸: 아래를 폴짝폴짝 뛰어다니는 무지(Jay가 준 이모티콘 그림, public/bday/yonggeol-muzi.png)
// 그림은 굵은 검은 테두리의 카툰체(나무늘보 레퍼런스에 맞춤). 몸의 움직임은 SVG 안의 SMIL이라 배경 그림으로도 돈다.
type Extra = "dragon" | "sloth" | "shrew" | "giraffe" | "banana" | "rabbit" | "jelly" | "puppet" | "hocho" | "lifter" | "stat" | "muzi" | "seohyun" | "sujeong";
export const BIRTHDAY_EXTRA: Record<string, Extra> = {
  조용은: "dragon",
  이예성: "sloth",
  성민준: "shrew",
  여재욱: "giraffe",
  양기서: "banana",
  최한결: "rabbit",
  박지윤: "jelly",
  송태수: "puppet",
  김민주: "hocho",
  한지원: "lifter",
  조민성: "stat",
  김용걸: "muzi",
  최서현: "seohyun",
  이수정: "sujeong",
};

const INK = "#2b2522";
const url = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
const svg = (box: string, body: string) => url(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='${box}'>${body}</svg>`);

// 용: 몸통이 물결친다(두 모양을 오간다). 머리는 오른쪽.
const BODY_A = "M8 34 C26 12 46 12 64 34 S102 56 124 34";
const BODY_B = "M8 34 C26 56 46 56 64 34 S102 12 124 34";
const wave = `<animate attributeName='d' dur='1.4s' repeatCount='indefinite' values='${BODY_A};${BODY_B};${BODY_A}'/>`;
export const DRAGON = svg(
  "0 0 160 68",
  `<g fill='none' stroke-linecap='round'>` +
    `<path d='${BODY_A}' stroke='#f2c94c' stroke-width='16' stroke-dasharray='2 7'>${wave}</path>` +
    `<path d='${BODY_A}' stroke='${INK}' stroke-width='12'>${wave}</path>` +
    `<path d='${BODY_A}' stroke='#3fae78' stroke-width='8'>${wave}</path>` +
    `<path d='${BODY_A}' stroke='#a6e3bf' stroke-width='2.2' stroke-dasharray='3 4'>${wave}</path>` +
    `</g>` +
    `<path d='M9 34 l-8 -7 l3 7 l-3 7 Z' fill='#f2c94c' stroke='${INK}' stroke-width='1.5' stroke-linejoin='round'/>` +
    `<path d='M124 26 Q120 16 112 13 M130 24 Q128 14 122 9' stroke='#f2c94c' stroke-width='2.4' fill='none' stroke-linecap='round'/>` +
    `<path d='M120 26 Q132 21 146 28 Q153 31 150 36 Q140 38 133 36 Q140 40 136 44 Q126 45 120 40 Z' fill='#3fae78' stroke='${INK}' stroke-width='2' stroke-linejoin='round'/>` +
    `<path d='M149 34 Q157 41 153 51 M146 36 Q150 47 142 53' stroke='#f2c94c' stroke-width='1.3' fill='none' stroke-linecap='round'/>` +
    `<circle cx='136' cy='29' r='2.6' fill='#fff' stroke='${INK}' stroke-width='1'/><circle cx='136.8' cy='29' r='1.2' fill='${INK}'/>` +
    `<path d='M118 40 l-4 6 M118 40 l0 7 M118 40 l3 6' stroke='#f2c94c' stroke-width='1.5' stroke-linecap='round'/>`,
);

// 나무늘보: 통나무에 엎드려 자는 모습(감은 눈, 늘어진 팔), 머리 위에 z.
export const SLOTH = svg(
  "0 0 62 54",
  `<rect x='3' y='33' width='50' height='15' rx='2' fill='#8a6a48' stroke='${INK}' stroke-width='2.6'/>` +
    `<path d='M12 41 h9 M15 44 h7 M36 40 h6' stroke='#6b5036' stroke-width='2' stroke-linecap='round'/>` +
    `<ellipse cx='41' cy='28' rx='14' ry='10' fill='#d6bf98' stroke='${INK}' stroke-width='2.6'/>` +
    `<rect x='41' y='29' width='10' height='18' rx='5' fill='#d6bf98' stroke='${INK}' stroke-width='2.6'/>` +
    `<path d='M44 47 v3 M48 47 v3' stroke='${INK}' stroke-width='2' stroke-linecap='round'/>` +
    `<ellipse cx='24' cy='24' rx='19' ry='16' fill='#d6bf98' stroke='${INK}' stroke-width='2.6'/>` +
    `<path d='M13 12 q2 -2 4 0 M20 10 q2 -2 4 0 M27 10 q2 -2 4 0 M33 12 q2 -2 4 0' stroke='#a88b62' stroke-width='1.8' fill='none' stroke-linecap='round'/>` +
    `<ellipse cx='23' cy='27' rx='15.5' ry='10.5' fill='#f4ead4'/>` +
    `<ellipse cx='15' cy='25' rx='5.5' ry='3.2' fill='#cdb187'/><ellipse cx='31' cy='25' rx='5.5' ry='3.2' fill='#cdb187'/>` +
    `<path d='M11 24 Q14 26.5 18 25.6 M35 24 Q32 26.5 28 25.6' stroke='${INK}' stroke-width='2' fill='none' stroke-linecap='round'/>` +
    `<ellipse cx='23' cy='28.6' rx='1.7' ry='1.3' fill='${INK}'/>` +
    `<path d='M20.6 32.6 q2.4 1.4 4.8 0' stroke='${INK}' stroke-width='1.6' fill='none' stroke-linecap='round'/>` +
    `<path d='M44 5 h6 l-6 6 h6 M53 1 h4 l-4 4 h4' stroke='#8fb3ff' stroke-width='1.6' fill='none' stroke-linejoin='round' stroke-linecap='round'/>`,
);

// 땃쥐: 오른쪽을 보고 농구공을 튀긴다(빨간 머리띠). 공과 팔이 함께 오르내리고, 뒷발이 종종거린다.
const step = (from: number, to: number) =>
  `<animateTransform attributeName='transform' type='translate' dur='.22s' repeatCount='indefinite' values='${from} 0;${to} 0;${from} 0'/>`;
// 공은 떨어질 땐 빨라지고 올라올 땐 느려지게(spline).
const DRIBBLE = `dur='.56s' repeatCount='indefinite' calcMode='spline' keyTimes='0;.5;1' keySplines='.5 0 1 1;0 0 .5 1'`;
const ARM_UP = "M34 30 Q44 30 50.5 25.5";
const ARM_DOWN = "M34 30 Q44 36 50.5 34.5";
export const SHREW = svg(
  "0 0 60 42",
  `<path d='M11 28 Q5 27 1 31' stroke='${INK}' stroke-width='1.6' fill='none' stroke-linecap='round'/>` +
    `<g stroke='${INK}' stroke-width='2' stroke-linecap='round'><g>${step(-1.5, 1.5)}<path d='M14 32 v8 M27 32 v8'/></g><g>${step(1.5, -1.5)}<path d='M19 32 v8'/></g></g>` +
    `<ellipse cx='22' cy='26' rx='13' ry='8' fill='#7d6c60' stroke='${INK}' stroke-width='1.8'/>` +
    `<path d='${ARM_UP}' stroke='${INK}' stroke-width='2.2' fill='none' stroke-linecap='round'><animate attributeName='d' ${DRIBBLE} values='${ARM_UP};${ARM_DOWN};${ARM_UP}'/></path>` +
    `<path d='M30 20 Q39 20 47 26.5 Q39 31 30 31 Z' fill='#7d6c60' stroke='${INK}' stroke-width='1.8' stroke-linejoin='round'/>` +
    `<path d='M31.5 21.6 Q35 20.2 38.6 22.4' stroke='#d9453b' stroke-width='2.4' fill='none' stroke-linecap='round'/>` +
    `<ellipse cx='31' cy='19.5' rx='2.6' ry='2.4' fill='#a8968a' stroke='${INK}' stroke-width='1.2'/>` +
    `<circle cx='36.5' cy='24.5' r='1.3' fill='${INK}'/><circle cx='47' cy='26.5' r='1.6' fill='#e59aa6' stroke='${INK}' stroke-width='.8'/>` +
    `<path d='M43 26.5 l4 -3 M43 27.5 l4 2' stroke='${INK}' stroke-width='.6'/>` +
    `<g><animateTransform attributeName='transform' type='translate' ${DRIBBLE} values='0 0;0 11;0 0'/>` +
    `<circle cx='54' cy='26' r='4' fill='#e8833a' stroke='${INK}' stroke-width='1.5'/>` +
    `<path d='M54 22 v8 M50 26 h8 M51.2 23.1 Q53 26 51.2 28.9 M56.8 23.1 Q55 26 56.8 28.9' stroke='${INK}' stroke-width='.8' fill='none'/></g>`,
);

// 기린: 왼쪽을 보고 서서, 목을 숙여 앞의 풀을 뜯고(우물우물) 다시 고개를 든다. 풀도 살랑인다.
const NECK = "52 80";
const graze = `<animateTransform attributeName='transform' type='rotate' dur='9s' repeatCount='indefinite' keyTimes='0;.14;.3;.42;.5;.58;.66;.8;1' values='0 ${NECK};0 ${NECK};-118 ${NECK};-118 ${NECK};-113 ${NECK};-118 ${NECK};-113 ${NECK};-118 ${NECK};0 ${NECK}'/>`;
const tuft = (x: number, delay: number) =>
  `<g><animateTransform attributeName='transform' type='rotate' dur='2.4s' begin='${delay}s' repeatCount='indefinite' values='-4 ${x} 148;4 ${x} 148;-4 ${x} 148'/>` +
  `<path d='M${x - 7} 148 Q${x - 6} 134 ${x - 10} 128 Q${x - 2} 136 ${x} 124 Q${x + 2} 136 ${x + 9} 129 Q${x + 5} 136 ${x + 7} 148 Z' fill='#5fae5a' stroke='${INK}' stroke-width='1.8' stroke-linejoin='round'/></g>`;
const SPOT = "#b86b2c";
export const GIRAFFE = svg(
  "0 0 122 150",
  `<path d='M104 76 Q112 90 110 104' stroke='${INK}' stroke-width='2' fill='none'/><path d='M108 102 l2 8 l4 -7 Z' fill='${INK}'/>` +
    [50, 61, 87, 98]
      .map((x) => `<rect x='${x}' y='90' width='8' height='54' rx='3' fill='#eab655' stroke='${INK}' stroke-width='2'/><rect x='${x}' y='140' width='8' height='6' rx='1.5' fill='${INK}'/>`)
      .join("") +
    `<rect x='44' y='66' width='66' height='32' rx='15' fill='#eab655' stroke='${INK}' stroke-width='2.2'/>` +
    `<path d='M58 72 l8 -2 l4 6 l-6 5 l-7 -3 Z M78 74 l9 -1 l2 7 l-8 4 l-5 -5 Z M96 72 l7 1 l1 7 l-7 2 Z M66 86 l7 0 l2 6 l-8 1 Z M88 86 l6 1 l-1 6 l-6 -1 Z' fill='${SPOT}'/>` +
    `<g>${graze}` +
    `<path d='M44 88 L62 76 L48 22 L36 25 Z' fill='#eab655' stroke='${INK}' stroke-width='2.2' stroke-linejoin='round'/>` +
    `<path d='M44 66 l6 -2 l2 6 l-6 3 Z M42 48 l5 -1 l1 6 l-5 2 Z M39 33 l4 0 l1 5 l-4 1 Z' fill='${SPOT}'/>` +
    `<path d='M38 15 L36 6 M44 15 L44 6' stroke='${INK}' stroke-width='2.4' stroke-linecap='round'/><circle cx='36' cy='5.5' r='2.4' fill='${SPOT}' stroke='${INK}' stroke-width='1.4'/><circle cx='44' cy='5.5' r='2.4' fill='${SPOT}' stroke='${INK}' stroke-width='1.4'/>` +
    `<ellipse cx='48' cy='17' rx='5' ry='2.4' fill='#eab655' stroke='${INK}' stroke-width='1.8' transform='rotate(-20 48 17)'/>` +
    `<path d='M46 14 Q40 12 30 15 Q20 18 18 23 Q20 28 30 28 Q40 28 46 24 Z' fill='#eab655' stroke='${INK}' stroke-width='2.2' stroke-linejoin='round'/>` +
    `<circle cx='37' cy='19' r='1.6' fill='${INK}'/><circle cx='22' cy='22' r='1' fill='${INK}'/><path d='M19 25 q4 2 8 1' stroke='${INK}' stroke-width='1.3' fill='none' stroke-linecap='round'/>` +
    `</g>` +
    tuft(10, 0) +
    tuft(26, 0.8) +
    tuft(116, 1.6),
);

// 바나나: 통통한 초승달 모양, 꼭지와 끝은 갈색.
export const BANANA = svg(
  "0 0 40 40",
  `<path d='M8 9 Q1 31 20 37 Q32 40 37.5 31 Q27 29.5 22.5 24 Q18.5 18 19.5 9 Z' fill='#f6d34a' stroke='${INK}' stroke-width='2.2' stroke-linejoin='round'/>` +
    `<path d='M12 15 Q12 29 26 33.5' stroke='#d9a92c' stroke-width='2' fill='none' stroke-linecap='round'/>` +
    `<path d='M15 13 Q16 22 21 27' stroke='#fff3b0' stroke-width='1.6' fill='none' stroke-linecap='round'/>` +
    `<path d='M9 9 L9 4 L16 4 L18.5 9 Z' fill='#8a6a48' stroke='${INK}' stroke-width='1.8' stroke-linejoin='round'/>` +
    `<circle cx='37' cy='31' r='1.8' fill='#6b5036'/>`,
);

// 토끼: 오른쪽을 보고 깡총 뛴다(몸 전체가 오르내리고, 그림자가 줄었다 커진다).
const HOP = `dur='.62s' repeatCount='indefinite' calcMode='spline' keyTimes='0;.5;1' keySplines='0 0 .5 1;.5 0 1 1'`;
const PINK = "#f4a7b5";
export const RABBIT = svg(
  "0 0 60 64",
  `<ellipse cx='30' cy='61' rx='16' ry='2.4' fill='${INK}' opacity='.18'><animate attributeName='rx' ${HOP} values='16;10;16'/></ellipse>` +
    `<g><animateTransform attributeName='transform' type='translate' ${HOP} values='0 0;0 -12;0 0'/>` +
    `<circle cx='10' cy='42' r='5' fill='#fbf7f0' stroke='${INK}' stroke-width='2'/>` +
    `<ellipse cx='26' cy='46' rx='16' ry='12' fill='#fbf7f0' stroke='${INK}' stroke-width='2.2'/>` +
    `<ellipse cx='23' cy='56' rx='9' ry='3.5' fill='#fbf7f0' stroke='${INK}' stroke-width='2'/>` +
    `<ellipse cx='40' cy='56' rx='4' ry='3' fill='#fbf7f0' stroke='${INK}' stroke-width='2'/>` +
    `<ellipse cx='37' cy='17' rx='4.2' ry='11' fill='#fbf7f0' stroke='${INK}' stroke-width='2' transform='rotate(-16 37 17)'/>` +
    `<ellipse cx='37' cy='18' rx='1.8' ry='7' fill='${PINK}' transform='rotate(-16 37 18)'/>` +
    `<ellipse cx='45' cy='17' rx='4.2' ry='11' fill='#fbf7f0' stroke='${INK}' stroke-width='2' transform='rotate(12 45 17)'/>` +
    `<ellipse cx='45' cy='18' rx='1.8' ry='7' fill='${PINK}' transform='rotate(12 45 18)'/>` +
    `<circle cx='42' cy='36' r='10.5' fill='#fbf7f0' stroke='${INK}' stroke-width='2.2'/>` +
    `<circle cx='45.5' cy='34' r='1.7' fill='${INK}'/><circle cx='52' cy='37.5' r='1.5' fill='${PINK}' stroke='${INK}' stroke-width='.8'/>` +
    `<circle cx='45' cy='40' r='2.3' fill='${PINK}' opacity='.7'/>` +
    `<path d='M50 39.5 q-1.5 2 -3 1' stroke='${INK}' stroke-width='1.1' fill='none' stroke-linecap='round'/>` +
    `</g>`,
);

// 나무 인형: 오른쪽을 보고 선 관절 인형(초록 고깔모자, 줄무늬 셔츠). 코가 길어졌다 줄어들고, 길 때 끝에 잎이 돋는다.
const NOSE_S = "M54 30 L60 31.5 L54 33.5 Z";
const NOSE_L = "M54 30 L90 31.5 L54 33.5 Z";
const NOSE_T = `dur='6s' repeatCount='indefinite' keyTimes='0;.35;.5;.85;1'`;
const WOOD = "#e2a86e";
export const PUPPET = svg(
  "0 0 100 110",
  `<rect x='34' y='80' width='7' height='22' rx='3' fill='${WOOD}' stroke='${INK}' stroke-width='2'/><rect x='46' y='80' width='7' height='22' rx='3' fill='${WOOD}' stroke='${INK}' stroke-width='2'/>` +
    `<ellipse cx='37' cy='104' rx='7' ry='3.5' fill='#5a3d2b' stroke='${INK}' stroke-width='1.8'/><ellipse cx='52' cy='104' rx='7' ry='3.5' fill='#5a3d2b' stroke='${INK}' stroke-width='1.8'/>` +
    `<rect x='31' y='68' width='26' height='16' rx='3' fill='#8a5a3b' stroke='${INK}' stroke-width='2'/>` +
    `<rect x='30' y='45' width='28' height='27' rx='7' fill='#fff' stroke='${INK}' stroke-width='2.2'/>` +
    `<path d='M31 53 h26 M31 60 h26 M31 67 h26' stroke='#5b8fd9' stroke-width='2.4'/>` +
    `<rect x='22' y='48' width='7' height='24' rx='3' fill='${WOOD}' stroke='${INK}' stroke-width='2'/><circle cx='25.5' cy='60' r='1.6' fill='${INK}'/>` +
    `<path d='M58 50 L67 60 L60 68' stroke='${INK}' stroke-width='8' fill='none' stroke-linecap='round' stroke-linejoin='round'/><path d='M58 50 L67 60 L60 68' stroke='${WOOD}' stroke-width='4.4' fill='none' stroke-linecap='round' stroke-linejoin='round'/><circle cx='67' cy='60' r='1.6' fill='${INK}'/>` +
    `<rect x='39' y='40' width='10' height='7' fill='${WOOD}' stroke='${INK}' stroke-width='2'/>` +
    `<circle cx='44' cy='29' r='13' fill='${WOOD}' stroke='${INK}' stroke-width='2.4'/>` +
    `<path d='M36 33 q2 3 0 6 M50 20 q3 1 4 4' stroke='#b9824c' stroke-width='1.3' fill='none' stroke-linecap='round'/>` +
    `<path d='M30 24 Q38 4 64 6 Q54 12 57 21 Q44 16 30 24 Z' fill='#4f9a5a' stroke='${INK}' stroke-width='2.2' stroke-linejoin='round'/><circle cx='64' cy='6' r='3' fill='#e8796b' stroke='${INK}' stroke-width='1.6'/>` +
    `<circle cx='49' cy='26' r='1.9' fill='${INK}'/><path d='M46 22 q3 -1.5 5 0' stroke='${INK}' stroke-width='1.3' fill='none' stroke-linecap='round'/>` +
    `<circle cx='47' cy='35' r='2.6' fill='#e8796b' opacity='.75'/><path d='M43 38 q4 3 8 0' stroke='${INK}' stroke-width='1.6' fill='none' stroke-linecap='round'/>` +
    `<path d='${NOSE_S}' fill='${WOOD}' stroke='${INK}' stroke-width='1.8' stroke-linejoin='round'><animate attributeName='d' ${NOSE_T} values='${NOSE_S};${NOSE_S};${NOSE_L};${NOSE_L};${NOSE_S}'/></path>` +
    `<g opacity='0'><animate attributeName='opacity' ${NOSE_T} values='0;0;1;1;0'/><animateTransform attributeName='transform' type='translate' ${NOSE_T} values='0 0;0 0;30 0;30 0;0 0'/>` +
    `<path d='M58 31 Q57 25 61 22 Q63 27 58 31 Z' fill='#6bcb77' stroke='${INK}' stroke-width='1.3' stroke-linejoin='round'/></g>`,
);

// 역도 선수(여자): 앞을 보고 서서 바벨을 어깨(랙)에서 머리 위로 들어 올리고, 잠깐 버틴 뒤 내린다.
// 들고 있는 동안은 눈을 질끈 감는다(><). 빨간 머리띠, 올림머리, 파란 싱글렛, 갈색 벨트.
const LIFT = `dur='3.4s' repeatCount='indefinite' keyTimes='0;.22;.36;.72;.88;1'`;
const SKIN = "#f3c9a8";
const HAIR = "#3b2a22";
const SUIT = "#5b8fd9";
const ARM_L_RACK = "M50 60 L37 68 L41 55";
const ARM_L_UP = "M50 60 L41 36 L41 12";
const ARM_R_RACK = "M70 60 L83 68 L79 55";
const ARM_R_UP = "M70 60 L79 36 L79 12";
const lift = (rack: string, up: string) => `<animate attributeName='d' ${LIFT} values='${rack};${rack};${up};${up};${rack};${rack}'/>`;
const arm = (rack: string, up: string) =>
  `<path d='${rack}' stroke='${INK}' stroke-width='9' fill='none' stroke-linecap='round' stroke-linejoin='round'>${lift(rack, up)}</path>` +
  `<path d='${rack}' stroke='${SKIN}' stroke-width='5' fill='none' stroke-linecap='round' stroke-linejoin='round'>${lift(rack, up)}</path>`;
export const LIFTER = svg(
  "0 -8 120 140",
  `<ellipse cx='60' cy='128' rx='30' ry='3' fill='${INK}' opacity='.18'/>` +
    // 다리(벌리고 선 자세)와 신발
    `<path d='M53 92 L46 124 M67 92 L74 124' stroke='${INK}' stroke-width='10' stroke-linecap='round'/>` +
    `<path d='M53 92 L46 124 M67 92 L74 124' stroke='${SKIN}' stroke-width='6' stroke-linecap='round'/>` +
    `<path d='M38 127 Q39 121 46 121 Q51 122 51 127 Z M69 127 Q69 122 74 121 Q81 121 82 127 Z' fill='#d9453b' stroke='${INK}' stroke-width='1.8' stroke-linejoin='round'/>` +
    // 몸통: 싱글렛과 벨트
    `<path d='M50 58 Q60 54 70 58 L69 84 Q72 92 68 98 L52 98 Q48 92 51 84 Z' fill='${SUIT}' stroke='${INK}' stroke-width='2.2' stroke-linejoin='round'/>` +
    `<path d='M54 58 Q60 64 66 58' stroke='${SKIN}' stroke-width='3' fill='none'/>` +
    `<rect x='49' y='80' width='22' height='7' rx='2' fill='#8a5a3b' stroke='${INK}' stroke-width='1.8'/><rect x='57' y='81.5' width='6' height='4' fill='#f2c94c'/>` +
    // 목과 머리
    `<rect x='56' y='48' width='8' height='9' fill='${SKIN}' stroke='${INK}' stroke-width='1.8'/>` +
    `<circle cx='60' cy='22' r='5' fill='${HAIR}' stroke='${INK}' stroke-width='1.8'><animate attributeName='cy' ${LIFT} values='22;22;24;24;22;22'/></circle>` +
    `<circle cx='60' cy='38' r='11' fill='${SKIN}' stroke='${INK}' stroke-width='2.2'/>` +
    `<path d='M49 37 Q49 26 60 26 Q71 26 71 37 Q66 31 60 31 Q54 31 49 37 Z' fill='${HAIR}' stroke='${INK}' stroke-width='1.6' stroke-linejoin='round'/>` +
    `<path d='M49.5 33 Q60 27.5 70.5 33' stroke='#d9453b' stroke-width='2.6' fill='none' stroke-linecap='round'/>` +
    `<circle cx='53.5' cy='42' r='2.2' fill='#e8796b' opacity='.7'/><circle cx='66.5' cy='42' r='2.2' fill='#e8796b' opacity='.7'/>` +
    `<g><animate attributeName='opacity' ${LIFT} values='1;1;0;0;1;1'/><circle cx='56' cy='38' r='1.5' fill='${INK}'/><circle cx='64' cy='38' r='1.5' fill='${INK}'/>` +
    `<path d='M57 43.5 q3 2 6 0' stroke='${INK}' stroke-width='1.4' fill='none' stroke-linecap='round'/></g>` +
    `<g opacity='0'><animate attributeName='opacity' ${LIFT} values='0;0;1;1;0;0'/>` +
    `<path d='M54 36.5 l2.6 1.6 l-2.6 1.6 M66 36.5 l-2.6 1.6 l2.6 1.6' stroke='${INK}' stroke-width='1.4' fill='none' stroke-linecap='round' stroke-linejoin='round'/>` +
    `<path d='M56.5 43 h7' stroke='${INK}' stroke-width='1.6' stroke-linecap='round'/>` +
    `<path d='M73 30 q2 3 0 5 q-2 -2 0 -5 Z' fill='#8fd0ff' stroke='${INK}' stroke-width='1'/></g>` +
    // 팔과 바벨(함께 오르내린다)
    arm(ARM_L_RACK, ARM_L_UP) +
    arm(ARM_R_RACK, ARM_R_UP) +
    `<g><animateTransform attributeName='transform' type='translate' ${LIFT} values='0 0;0 0;0 -43;0 -43;0 0;0 0'/>` +
    `<path d='M3 55 H117' stroke='${INK}' stroke-width='4.4' stroke-linecap='round'/><path d='M3 55 H117' stroke='#b9c0c8' stroke-width='2' stroke-linecap='round'/>` +
    `<rect x='9' y='39' width='9' height='32' rx='2.5' fill='#d9453b' stroke='${INK}' stroke-width='2'/><rect x='18' y='44' width='6' height='22' rx='2' fill='#f2c94c' stroke='${INK}' stroke-width='1.8'/>` +
    `<rect x='102' y='39' width='9' height='32' rx='2.5' fill='#d9453b' stroke='${INK}' stroke-width='2'/><rect x='96' y='44' width='6' height='22' rx='2' fill='#f2c94c' stroke='${INK}' stroke-width='1.8'/>` +
    `<circle cx='41' cy='55' r='3.4' fill='${SKIN}' stroke='${INK}' stroke-width='1.8'/><circle cx='79' cy='55' r='3.4' fill='${SKIN}' stroke='${INK}' stroke-width='1.8'/>` +
    `</g>`,
);

// 정규분포 곡선 캐릭터: 종 모양 몸에 가운데 평균선(점선), 동그란 안경. 통통 튀며 발을 종종거린다.
const STAT_BOB = `<animateTransform attributeName='transform' type='translate' dur='.44s' repeatCount='indefinite' calcMode='spline' keyTimes='0;.5;1' keySplines='.4 0 .6 1;.4 0 .6 1' values='0 0;0 -3;0 0'/>`;
export const STAT = svg(
  "0 0 64 54",
  `<ellipse cx='32' cy='51' rx='24' ry='2.4' fill='${INK}' opacity='.18'/>` +
    `<g stroke='${INK}' stroke-width='2.2' stroke-linecap='round'><g>${step(-1.5, 1.5)}<path d='M24 43 v6'/></g><g>${step(1.5, -1.5)}<path d='M40 43 v6'/></g></g>` +
    `<g>${STAT_BOB}` +
    `<path d='M3 45 C14 45 19 7 32 7 C45 7 50 45 61 45 Z' fill='#79c2d0' stroke='${INK}' stroke-width='2.4' stroke-linejoin='round'/>` +
    `<path d='M32 9 V44' stroke='#fff' stroke-width='1.6' stroke-dasharray='2.4 2.6' stroke-linecap='round'/>` +
    `<circle cx='26' cy='25' r='4.6' fill='#fff' stroke='${INK}' stroke-width='1.8'/><circle cx='38' cy='25' r='4.6' fill='#fff' stroke='${INK}' stroke-width='1.8'/>` +
    `<path d='M30.6 25 h2.8' stroke='${INK}' stroke-width='1.6'/>` +
    `<circle cx='26.6' cy='25.6' r='1.6' fill='${INK}'/><circle cx='38.6' cy='25.6' r='1.6' fill='${INK}'/>` +
    `<circle cx='21' cy='32' r='2.2' fill='#e8796b' opacity='.6'/><circle cx='43' cy='32' r='2.2' fill='#e8796b' opacity='.6'/>` +
    `<path d='M29 33 q3 2.4 6 0' stroke='${INK}' stroke-width='1.5' fill='none' stroke-linecap='round'/>` +
    `</g>`,
);

/** 용들이 화면을 가로질러 난다(반은 왼쪽으로). 높이·속도는 처음 한 번만 정한다. */
function Dragons({ count }: { count: number }) {
  const items = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        top: `${12 + ((i * 29) % 66)}%`,
        width: 120 + ((i * 37) % 70),
        duration: 13 + ((i * 7) % 8),
        delay: -((i * 4.3) % 16),
        reverse: i % 2 === 1,
      })),
    [count],
  );
  return (
    <div aria-hidden>
      {items.map((d, i) => (
        <span
          key={i}
          className={d.reverse ? "ssn-dragon ssn-dragon--rev" : "ssn-dragon"}
          style={{
            top: d.top,
            width: d.width,
            height: d.width * 0.425,
            backgroundImage: DRAGON,
            animationDuration: `${d.duration}s, 3.2s`,
            animationDelay: `${d.delay}s, ${d.delay}s`,
          }}
        />
      ))}
    </div>
  );
}

/** 나무늘보가 아주 천천히, 살짝 기울며 떨어진다. */
function Sloths({ count }: { count: number }) {
  const items = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        left: `${(i * 61 + 7) % 90}%`,
        size: 48 + ((i * 11) % 24),
        duration: 22 + ((i * 7) % 12),
        delay: -((i * 3.9) % 30),
      })),
    [count],
  );
  return (
    <div aria-hidden>
      {items.map((p, i) => (
        <span
          key={i}
          className="ssn-sloth"
          style={{
            left: p.left,
            width: p.size,
            height: p.size * 0.87,
            backgroundImage: SLOTH,
            animationDuration: `${p.duration}s, ${p.duration / 4}s`,
            animationDelay: `${p.delay}s, ${p.delay}s`,
          }}
        />
      ))}
    </div>
  );
}

/** 땃쥐들이 화면 아래를 오가며 공을 튀긴다(끝에 닿으면 돌아선다). */
function Shrews({ count }: { count: number }) {
  const items = useMemo(
    () => Array.from({ length: count }, (_, i) => ({ duration: 14 + ((i * 5) % 9), delay: -((i * 7.1) % 20) })),
    [count],
  );
  return (
    <div aria-hidden>
      {items.map((p, i) => (
        <span
          key={i}
          className="ssn-shrew"
          style={{ backgroundImage: SHREW, animationDuration: `${p.duration}s`, animationDelay: `${p.delay}s` }}
        />
      ))}
    </div>
  );
}

/** 바나나가 빙글빙글 돌며 떨어진다. */
function Bananas({ count }: { count: number }) {
  const items = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        left: `${(i * 47 + 5) % 94}%`,
        size: 30 + ((i * 7) % 16),
        duration: 9 + ((i * 5) % 7),
        delay: -((i * 2.7) % 14),
      })),
    [count],
  );
  return (
    <div aria-hidden>
      {items.map((p, i) => (
        <span
          key={i}
          className="ssn-banana"
          style={{
            left: p.left,
            width: p.size,
            height: p.size,
            backgroundImage: BANANA,
            animationDuration: `${p.duration}s, ${p.duration / 3}s`,
            animationDelay: `${p.delay}s, ${p.delay}s`,
          }}
        />
      ))}
    </div>
  );
}

/** 칼(🔪)이 빙글빙글 돌며 떨어진다. 바나나와 같은 움직임. */
function Hochos({ count }: { count: number }) {
  const items = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        left: `${(i * 53 + 11) % 94}%`,
        size: 26 + ((i * 7) % 14),
        duration: 8 + ((i * 5) % 7),
        delay: -((i * 2.9) % 13),
      })),
    [count],
  );
  return (
    <div aria-hidden>
      {items.map((p, i) => (
        <span
          key={i}
          className="ssn-banana ssn-hocho"
          style={{
            left: p.left,
            fontSize: p.size,
            animationDuration: `${p.duration}s, ${p.duration / 3}s`,
            animationDelay: `${p.delay}s, ${p.delay}s`,
          }}
        >
          🔪
        </span>
      ))}
    </div>
  );
}

const MAZAYONG = "url(/bday/jiyun-mazayong.png)";
/** 사람이 쓰는 그림(마자용, 동숲 캐릭터 등): 아래 줄에 여러 마리가 제각각 흔들리고, 위에서도 몇 마리가 돌며 떨어진다. */
function Mazayongs({ stage, image = MAZAYONG }: { stage: boolean; image?: string }) {
  const row = useMemo(
    () =>
      Array.from({ length: stage ? 9 : 6 }, (_, i) => ({
        left: `${(i / ((stage ? 9 : 6) - 1)) * 90 + ((i * 13) % 5) - 2}%`,
        size: 56 + ((i * 17) % 34),
        duration: 1.1 + ((i * 3) % 5) * 0.15,
        delay: -((i * 0.37) % 1.4),
      })),
    [stage],
  );
  const falling = useMemo(
    () =>
      Array.from({ length: stage ? 10 : 6 }, (_, i) => ({
        left: `${(i * 37 + 9) % 92}%`,
        size: 34 + ((i * 11) % 22),
        duration: 9 + ((i * 5) % 7),
        delay: -((i * 2.3) % 14),
      })),
    [stage],
  );
  return (
    <div aria-hidden>
      {falling.map((p, i) => (
        <span
          key={`f${i}`}
          className="ssn-banana"
          style={{
            left: p.left,
            width: p.size,
            height: p.size,
            backgroundImage: image,
            animationDuration: `${p.duration}s, ${p.duration / 3}s`,
            animationDelay: `${p.delay}s, ${p.delay}s`,
          }}
        />
      ))}
      {row.map((p, i) => (
        <span
          key={`r${i}`}
          className="ssn-jelly"
          style={{
            left: p.left,
            right: "auto",
            width: p.size,
            height: p.size,
            backgroundImage: image,
            animationDuration: `${p.duration}s`,
            animationDelay: `${p.delay}s`,
            scale: i % 2 ? "-1 1" : undefined,
          }}
        />
      ))}
    </div>
  );
}

/** 토끼들이 화면 아래를 깡총깡총 오간다(끝에 닿으면 돌아선다). */
function Rabbits({ count }: { count: number }) {
  const items = useMemo(
    () => Array.from({ length: count }, (_, i) => ({ duration: 16 + ((i * 6) % 9), delay: -((i * 6.3) % 22) })),
    [count],
  );
  return (
    <div aria-hidden>
      {items.map((p, i) => (
        <span
          key={i}
          className="ssn-rabbit"
          style={{ backgroundImage: RABBIT, animationDuration: `${p.duration}s`, animationDelay: `${p.delay}s` }}
        />
      ))}
    </div>
  );
}

/** 정규분포 캐릭터들이 화면 아래를 오간다(끝에 닿으면 돌아선다). */
function Stats({ count }: { count: number }) {
  const items = useMemo(
    () => Array.from({ length: count }, (_, i) => ({ duration: 18 + ((i * 7) % 9), delay: -((i * 5.7) % 24) })),
    [count],
  );
  return (
    <div aria-hidden>
      {items.map((p, i) => (
        <span
          key={i}
          className="ssn-stat"
          style={{ backgroundImage: STAT, animationDuration: `${p.duration}s`, animationDelay: `${p.delay}s` }}
        />
      ))}
    </div>
  );
}

const MUZI = "url(/bday/yonggeol-muzi.png)";
/** 무지(Jay가 준 이모티콘 그림): 화면 아래를 폴짝거리며 오간다. 그림이 왼쪽을 보고 있어 방향을 뒤집어 쓴다. */
function Muzis({ count }: { count: number }) {
  const items = useMemo(
    () => Array.from({ length: count }, (_, i) => ({ duration: 15 + ((i * 6) % 8), delay: -((i * 6.1) % 20) })),
    [count],
  );
  return (
    <div aria-hidden>
      {items.map((p, i) => (
        <span
          key={i}
          className="ssn-muzi"
          style={{ backgroundImage: MUZI, animationDuration: `${p.duration}s, .5s`, animationDelay: `${p.delay}s, ${p.delay}s` }}
        />
      ))}
    </div>
  );
}

/** 기린: 아래 왼쪽에서 풀을 뜯는다. 첫 화면엔 오른쪽에 한 마리 더(마주 보게). */
function Giraffes({ stage }: { stage: boolean }) {
  return (
    <div aria-hidden>
      <span className="ssn-giraffe" style={{ backgroundImage: GIRAFFE }} />
      {stage && <span className="ssn-giraffe ssn-giraffe--rev" style={{ backgroundImage: GIRAFFE}} />}
    </div>
  );
}

export function BirthdayExtras({ people, stage }: { people: BirthdayPerson[]; stage: boolean }) {
  const extras = new Set(people.map((p) => BIRTHDAY_EXTRA[p.name.trim()]).filter(Boolean));
  return (
    <>
      {extras.has("giraffe") && <Giraffes stage={stage} />}
      {extras.has("dragon") && <Dragons count={stage ? 5 : 3} />}
      {extras.has("sloth") && <Sloths count={stage ? 9 : 6} />}
      {extras.has("shrew") && <Shrews count={stage ? 4 : 3} />}
      {extras.has("banana") && <Bananas count={stage ? 14 : 8} />}
      {extras.has("rabbit") && <Rabbits count={stage ? 4 : 3} />}
      {extras.has("hocho") && <Hochos count={stage ? 14 : 8} />}
      {extras.has("jelly") && <Mazayongs stage={stage} />}
      {extras.has("seohyun") && <Mazayongs stage={stage} image="url(/bday/seohyun-acnh.png)" />}
      {extras.has("sujeong") && <Mazayongs stage={stage} image="url(/bday/sujeong-acnh.png)" />}
      {extras.has("muzi") && <Muzis count={stage ? 3 : 2} />}
      {extras.has("stat") && <Stats count={stage ? 4 : 3} />}
      {extras.has("lifter") && <span className="ssn-lifter" style={{ backgroundImage: LIFTER }} aria-hidden />}
      {extras.has("puppet") && <span className="ssn-puppet" style={{ backgroundImage: PUPPET }} aria-hidden />}
    </>
  );
}
