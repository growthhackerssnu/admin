# frontend

`admin.ghsnu.com` 전체를 담당하는 단일 Vite + React SPA. 라우터·Supabase 클라이언트가 하나라 화면 간 이동에 새로고침이 없고 로그인 상태도 그대로 유지된다.

## 화면

라우트 정의는 `src/main.tsx` 한 곳이다. 화면 코드는 처음 들어갈 때만 불러온다(lazy). 사이드바 메뉴와 섹션 뿌리 주소(`/hr` → `/hr/directory` 등)는 `@dhbot/ui-shell`의 `roleNav.ts`(`APP_PATH`·`reachableApps()`)가 정하고, 권한 확인은 `RequireApp`(`src/portal/components`)이 한다.

| 경로 | 화면 | 코드 |
|---|---|---|
| `/`, `/login`, `/index`, `/mcp/connect` | 로그인·가입(OTP)·앱 선택·MCP 연결 | `src/portal/pages` |
| `/mypage` | 마이페이지 | `src/portal/pages/MyPage.tsx` |
| `/admin/members`, `/admin/costs` | 관리자(회원 관리·비용) | `src/portal/pages`, 틀은 `src/portal/AdminLayout.tsx` |
| `/dh/discovery`, `/dh/sales(/pipeline·/recontact·/deal)`, `/dh/settings` | 대외협력(신규 기업 발굴·수주 관리·대협 설정) | `src/dh` — 주소↔보기 변환은 `src/dh/dhRoutes.ts`. 예전 `/dh?view=…`·`/dh/listup`은 새 주소로 옮긴다 |
| `/dh/projects`, `/dh/projects/:notionPageId` | 프로젝트(백서) | `src/projects` |
| `/hr/directory`, `/hr/people/:notionPageId`, `/hr/requests` | 그핵드인 | `src/hr` |
| `/hr/recruit`, `/hr/quests` | 지원자 검토·리크루팅 퀘스트 | `src/recruit`, `src/quest` |
| `/nut/overview`, `/nut/budget`, `/nut/tax` | NUT(학회비·예산·세금) | `src/nut` |
| `/nut/attendance` | 출석체크 | `src/attendance` |
| `/pr/edit`, `/pr/publish` | 홈페이지 편집·변경 승인 | `src/site` |
| `/slack/backup`, `/slack/callback` | 슬랙 백업 | `src/slack` |
| `/site` | ghsnu.com 복제본(정적 페이지 `public/site/`) | — |

로그인·세션은 `src/lib/supabase.ts`, `src/lib/useSession.ts`를 앱 전체가 같이 쓴다. API 설명은 [apps/backend/README.md](../backend/README.md)와 `apps/backend/docs/`. 화면을 고치기 전에 저장소 루트의 [style.md](../../style.md)를 읽는다. 토큰·공용 컴포넌트는 [src/design-system/README.md](src/design-system/README.md).

## 로컬

Node 24(`.nvmrc`).

```sh
cp .env.example .env.local        # 값은 아래 "환경 변수" 참고
npm install                       # 저장소 루트에서
npm run dev -w apps/frontend      # http://localhost:5173
npm test -w apps/frontend
npm run build -w apps/frontend    # tsc --noEmit + vite build
```

백엔드는 `npm run dev -w apps/backend`(http://localhost:3000).

## 환경 변수

| 이름 | 값 | 어디서 |
|---|---|---|
| `VITE_API_BASE_URL` | 운영 `https://admin-backend-ebyvikzkma-du.a.run.app`, 로컬 `http://localhost:3000` | — |
| `DEV_API_PROXY_TARGET` | 선택. 개발 서버가 API 요청을 전달할 실제 백엔드 origin | 로컬 `.env.local`에만 설정 |
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` | Supabase Dashboard → Project Settings → API → Project URL |
| `VITE_SUPABASE_ANON_KEY` | anon public 키 | 같은 화면 → Project API keys → `anon` `public` |
| `VITE_SLACK_EXPORT_CLIENT_ID` | 슬랙 백업용 GH Export 앱 Client ID(백엔드 `SLACK_EXPORT_CLIENT_ID`와 같은 값) | Slack 앱 설정 |

브라우저에 그대로 노출되는 값이다. `service_role` 키나 DB 접속 문자열은 절대 넣지 않는다.

운영 API를 로컬의 별도 포트에서 확인할 때는 `.env.local`의 `VITE_API_BASE_URL`을 현재 Vite origin(예: `http://127.0.0.1:5184`)으로, `DEV_API_PROXY_TARGET`을 `https://admin-backend-ebyvikzkma-du.a.run.app`으로 설정한다. 개발 서버의 `/api` 프록시가 인증 헤더를 그대로 전달한다. 운영 CORS·인증 정책을 변경하지 않는다. 이 프록시는 Vite 개발 서버에서만 사용하며 프로덕션 빌드에는 적용되지 않는다.

## Vercel 배포

`main`에 머지하면 Vercel이 자동으로 배포한다(다른 브랜치는 배포하지 않는다). `vercel deploy`는 쓰지 않는다 — 개인 계정에 엉뚱한 프로젝트가 생긴다.

- **admin.ghsnu.com**: 루트 `vercel.json`이 빌드 명령·출력 폴더·SPA fallback·보안 헤더를 정의한다. Root Directory는 비워 둔다(저장소 루트) — npm workspaces(`@dhbot/ui-shell`)를 설치해야 하기 때문이다. Environment Variables에 위 `VITE_` 값을 넣는다.
- **ghsnu.com**: 별도 Vercel 프로젝트. `apps/frontend/vercel.json`으로 `public/site`를 그대로 올리고 `api/`의 함수를 쓴다.
- Supabase Dashboard → Authentication → URL Configuration에서 Site URL은 `https://admin.ghsnu.com`, Redirect URLs에 `https://admin.ghsnu.com`과 `http://localhost:5173`을 둔다(Google 로그인 복귀 주소).
