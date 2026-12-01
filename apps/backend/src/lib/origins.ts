// 로컬 프론트(5173)와 운영 admin.ghsnu.com만 허용한다. 배포 프리뷰 URL 등은
// ALLOWED_ORIGINS(콤마 구분)로 덮어쓴다. CORS(middleware.ts)와 슬랙 백업 OAuth redirect가 같이 쓴다.
export const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? "http://localhost:5173,https://admin.ghsnu.com")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

// 공개 홈페이지(ghsnu.com)는 로그인 없는 공개 데이터 GET /api/v1/site* 만 읽는다. 다른 API는 열지 않는다.
// staging.ghsnu.com: staging 브랜치 사이트(Vercel 브랜치 도메인). 보통 staging 백엔드를 보지만 운영 API도 읽을 수 있게 둔다.
const PUBLIC_SITE_ORIGINS = ["https://ghsnu.com", "https://www.ghsnu.com", "https://staging.ghsnu.com"];

export function allowOrigin(origin: string | null, pathname: string, method: string): boolean {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  return PUBLIC_SITE_ORIGINS.includes(origin) && (method === "GET" || method === "OPTIONS") && /^\/api\/v1\/site(\/|$)/.test(pathname);
}
