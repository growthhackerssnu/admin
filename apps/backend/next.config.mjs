import { fileURLToPath } from "node:url";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // API-only app: no pages/UI are served from this project.
  reactStrictMode: true,
  // @dhbot/auth는 빌드 산출물 없이 TypeScript 소스를 그대로 내보낸다
  // (packages/ui-shell과 같은 방식). node_modules 안의 TS는 Next.js가 기본적으로
  // 트랜스파일하지 않으므로 명시해야 한다.
  transpilePackages: ["@dhbot/auth"],
  // 실행에 필요한 파일만 .next/standalone에 모은다 — 배포 이미지가 작아져 올리기·콜드 스타트가 빠르다(Dockerfile).
  output: "standalone",
  experimental: { outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)) },
  // 타입 검사는 `npm run typecheck`가 한다(배포에서 빌드와 동시에 돈다). 여기서 또 하면 10초가 더 든다.
  typescript: { ignoreBuildErrors: true },
};

export default nextConfig;
