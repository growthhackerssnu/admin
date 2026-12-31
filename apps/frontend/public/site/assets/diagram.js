// 공개 소개의 머메이드 다이어그램. 홈페이지(site.js)와 admin의 승인 화면(PublicDiagram.tsx)이 같이 쓴다.
// 머메이드는 다이어그램이 있는 페이지에서만 받는다. 색은 늘 그로스해커스 남색(#01397c) 계열이다:
// 기본 테마를 남색으로 두고, 글쓴이가 정한 색도 남색 계열로 바꾼다(회색·흰색은 그대로).
const MERMAID = "https://cdn.jsdelivr.net/npm/mermaid@11.17.2/dist/mermaid.esm.min.mjs";
const NAVY_HUE = 213;

// 색이 여러 개 필요한 그림(파이·타임라인)도 무지개가 아니라 남색 농도로.
const TINTS = Array.from({ length: 12 }, (_, i) => ["#cddaeb", "#e6edf6", "#a9c0dc", "#f4f7fb"][i % 4]);

const CONFIG = {
  startOnLoad: false,
  securityLevel: "strict",
  suppressErrorRendering: true,
  theme: "base",
  // 홈페이지의 Bootstrap .label(작고 굵은 글자)이 다이어그램 글자에 섞이지 않게.
  themeCSS: ".label{padding:0;font-size:inherit;font-weight:400;line-height:1.5;border-radius:0}",
  themeVariables: {
    fontFamily: 'Pretendard, "Noto Sans KR", sans-serif',
    fontSize: "15px",
    background: "#ffffff",
    primaryColor: "#e6edf6",
    primaryTextColor: "#01274f",
    primaryBorderColor: "#01397c",
    secondaryColor: "#cddaeb",
    tertiaryColor: "#f4f7fb",
    lineColor: "#01397c",
    textColor: "#01274f",
    clusterBkg: "#f4f7fb",
    clusterBorder: "#c3d1e4",
    edgeLabelBackground: "#ffffff",
    noteBkgColor: "#f4f7fb",
    noteBorderColor: "#c3d1e4",
    noteTextColor: "#01274f",
    ...Object.fromEntries(TINTS.flatMap((tint, i) => [[`pie${i + 1}`, tint], [`cScale${i}`, tint], [`cScaleLabel${i}`, "#01274f"]])),
  },
};

// [색조, 채도, 밝기]. 회색·흰색·검정은 채도가 0에 가깝다.
function hsl(hex) {
  const full = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, "$&$&") : hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  return { s: max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1)), l };
}

// 같은 밝기의 남색. 중간 밝기는 채도를 눌러 하늘색으로 튀지 않게 한다.
function navy(hex) {
  const { s, l } = hsl(hex);
  if (s < 0.1) return hex;
  const sat = l > 0.35 && l < 0.85 ? Math.min(s, 0.45) : s;
  const channel = (n) => {
    const k = (n + NAVY_HUE / 30) % 12;
    const value = l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{3})$/i;
const NEUTRAL = /^(?:none|transparent|white|black|gr[ae]y)$/i;
const isNeutral = (color) => (HEX.test(color) ? hsl(color).s < 0.1 : NEUTRAL.test(color));

// classDef·style 한 줄. 색을 채운 상자는 옅은 남색 또는 남색으로 하고 글자색도 읽히게 같이 맞춘다. 흰색·회색 상자는 그대로.
function styleLine(line) {
  const COLOR = "(rgba?\\([^)]*\\)|hsla?\\([^)]*\\)|[^,;\\s]+)";
  const fill = new RegExp(`\\bfill\\s*:\\s*${COLOR}`, "i").exec(line)?.[1];
  let out = line.replace(new RegExp(`\\bstroke\\s*:\\s*${COLOR}`, "gi"), (all, color) =>
    isNeutral(color) ? all : `stroke:${HEX.test(color) && hsl(color).l > 0.8 ? "#c3d1e4" : "#01397c"}`,
  );
  const text = new RegExp(`(^|[\\s,;])color\\s*:\\s*${COLOR}`, "i");
  if (!fill || isNeutral(fill)) return out.replace(text, (all, before, color) => (isNeutral(color) ? all : `${before}color:#01397c`));
  const light = HEX.test(fill) && hsl(fill).l >= 0.8;
  out = out.replace(fill, light ? "#e6edf6" : "#01397c");
  const ink = light ? "#01274f" : "#ffffff";
  return text.test(out) ? out.replace(text, `$1color:${ink}`) : out.replace(/;?\s*$/, `,color:${ink}`);
}

/** 색을 정하는 곳(%%{init}%%, 머리말, classDef·style·linkStyle 줄)만 바꾼다. 글자 속 "#123"은 건드리지 않는다. */
export function ghColors(code) {
  const recolor = (part) => part.replace(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi, navy);
  return code
    .replace(/%%\{[\s\S]*?\}%%/g, (init) => recolor(init).replace(/(["']?theme["']?\s*:\s*)["'][\w-]+["']/, '$1"base"'))
    .replace(/^\s*---\n[\s\S]*?\n---/, (front) => recolor(front).replace(/^(\s*theme:\s*).+$/m, "$1base"))
    .replace(/^[ \t]*(?:classDef|style|linkStyle)[ \t].*$/gm, styleLine);
}

let mermaid;
let queue = Promise.resolve();
let count = 0;
const drawn = new Map(); // 코드 → SVG. 미리보기는 글자마다 다시 그려서, 그대로인 그림은 다시 만들지 않는다.

export const drawnDiagram = (code) => drawn.get(code);

/** SVG 글을 돌려준다. 문법이 틀리면 던진다. */
export function drawDiagram(code) {
  const next = queue.then(async () => {
    if (drawn.has(code)) return drawn.get(code);
    mermaid ??= (await import(/* @vite-ignore */ MERMAID)).default;
    mermaid.initialize(CONFIG);
    await document.fonts?.load('15px Pretendard', "가").catch(() => undefined); // 글자 폭을 재서 상자를 그린다.
    const { svg } = await mermaid.render(`ghs-diagram-${++count}`, ghColors(code));
    // 글자가 읽히는 크기까지만 줄이고 더 좁으면 옆으로 민다(max-width가 원래 폭).
    const width = parseFloat(/max-width:\s*([\d.]+)px/.exec(svg)?.[1] ?? "0");
    const html = svg.replace(/style="/, `style="min-width:${Math.round(width * 0.7)}px;`);
    // 같은 그림을 한 페이지에 두 번 넣어도 id가 겹칠 뿐 모양은 같다.
    drawn.set(code, html);
    return html;
  });
  queue = next.catch(() => undefined);
  return next;
}
