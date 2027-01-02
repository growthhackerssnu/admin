// 로컬 프론트(5173)와 운영 admin.ghsnu.com만 허용한다. 배포 프리뷰 URL 등은
// ALLOWED_ORIGINS(콤마 구분)로 덮어쓴다. CORS(middleware.ts)와 슬랙 백업 OAuth redirect가 같이 쓴다.
export const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? "http://localhost:5173,https://admin.ghsnu.com")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

// 공개 홈페이지(ghsnu.com)는 로그인 없는 공개 데이터 GET /api/v1/site* 만 읽는다. 다른 API는 열지 않는다.
// staging.ghsnu.com: staging 브랜치 사이트(Vercel 브랜치 도메인). 보통 staging 백엔드를 보지만 운영 API도 읽을 수 있게 둔다.
const PUBLIC_SITE_ORIGINS = ["https://ghsnu.com", "https://www.ghsnu.com", "https://staging.ghsnu.com"];

// 지원서(ghsnu.com/site/APPLY)는 로그인 토큰을 헤더로 보내는 공개 API라 사이트에서 쓰기도 연다.
// Vercel 브랜치 미리보기 주소는 트래픽 0% 리비전(PREVIEW_REVISION=1)에서만 받는다.
const APPLY_PATH = /^\/api\/v1\/apply(\/|$)/;
const VERCEL_PREVIEW = /^https:\/\/[a-z0-9-]+\.vercel\.app$/;

export function allowOrigin(origin: string | null, pathname: string, method: string): boolean {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  if (APPLY_PATH.test(pathname)) return PUBLIC_SITE_ORIGINS.includes(origin) || (process.env.PREVIEW_REVISION === "1" && VERCEL_PREVIEW.test(origin));
  return PUBLIC_SITE_ORIGINS.includes(origin) && (method === "GET" || method === "OPTIONS") && /^\/api\/v1\/site(\/|$)/.test(pathname);
}
