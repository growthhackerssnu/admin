import markUrl from "@/design-system/assets/brand/GH_APP_ICON_BLACK.png";

// 장식 테마가 켜지면 브라우저 탭 아이콘도 테마 색 바탕 + 흰 GH로 바꾼다(사이드바 아이콘과 같은 모양).
// 검정 바탕 GH 아이콘의 밝기를 글자 모양으로 써서, 바탕은 테마 브랜드 색(--ds-brand-500)으로 칠한다. 끄면 원래 아이콘.
const SIZE = 64;
let original: string | null = null;
let mark: Promise<HTMLImageElement> | null = null;

function link(): HTMLLinkElement | null {
  return document.querySelector<HTMLLinkElement>('link[rel="icon"]');
}

function loadMark() {
  mark ??= new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = markUrl;
  });
  return mark;
}

// CSS 변수(color-mix 포함)를 실제 색으로: 잠깐 붙인 요소의 계산된 배경색.
function brandColor(): string {
  const probe = document.createElement("span");
  probe.style.cssText = "position:absolute;width:0;height:0;background:var(--ds-brand-500)";
  document.body.appendChild(probe);
  const color = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return color;
}

export async function applyThemeFavicon(theme: string | null) {
  const el = link();
  if (!el || typeof document === "undefined") return;
  original ??= el.href;
  if (!theme) {
    el.href = original;
    return;
  }
  try {
    const img = await loadMark();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, SIZE, SIZE);
    // 밝기 → 흰 글자의 투명도.
    const pixels = ctx.getImageData(0, 0, SIZE, SIZE);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const light = (pixels.data[i]! + pixels.data[i + 1]! + pixels.data[i + 2]!) / 3;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = 255;
      pixels.data[i + 3] = light;
    }
    ctx.putImageData(pixels, 0, 0);
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = brandColor();
    ctx.beginPath();
    ctx.roundRect(0, 0, SIZE, SIZE, 14);
    ctx.fill();
    el.href = canvas.toDataURL("image/png");
  } catch {
    el.href = original;
  }
}
