# apps/backend(Next.js API) Cloud Run 이미지. 빌드는 러너에서 끝내고(.github/workflows/deploy-backend.yml),
# 여기엔 실행에 필요한 파일만 담는다. 로컬에서 만들려면 먼저 `npm run build -w apps/backend`.
FROM node:24-slim
WORKDIR /app/apps/backend

# Prisma 엔진이 openssl을 찾는다.
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1

COPY apps/backend/.next/standalone /app
COPY apps/backend/scripts/start.mjs scripts/start.mjs
# Prisma 쿼리 엔진(.node)은 파일 추적에 안 잡힐 수 있어 따로 넣는다.
COPY apps/backend/src/generated/prisma src/generated/prisma

# Cloud Run이 PORT(기본 8080)를 넣어준다.
CMD ["node", "scripts/start.mjs"]
