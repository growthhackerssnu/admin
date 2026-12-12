# admin.ghsnu.com 라우팅 구조

배포 단위는 두 개다.

```
admin.ghsnu.com  (Vercel, apps/frontend — 단일 SPA, 라우터 하나)
  /  /login  /index  /mcp/connect       portal(로그인·앱 선택·MCP 연결)
  /mypage                               내 정보
  /admin/members  /admin/costs          관리자
  /dh/discovery  /dh/sales(/pipeline·/recontact·/deal)  /dh/settings   대외협력
  /dh/projects  /dh/projects/:id        프로젝트(백서 — 모든 role, 본문 범위는 백엔드가 정한다)
  /hr/directory  /hr/people/:id  /hr/requests  /hr/recruit  /hr/quests   그핵드인
  /nut/*  /nut/attendance               NUT·출석체크
  /pr/edit  /pr/publish                 홈페이지 편집·미리보기·공개
  /slack/backup  /slack/callback        슬랙 백업
  /site/*.html                          홈페이지(ghsnu.com 복제본 — 정적 파일 public/site, 로그인 없이 공개)
        │  fetch + Authorization: Bearer <supabase access token>
        ▼
admin-backend-ebyvikzkma-du.a.run.app  (Cloud Run, apps/backend — Next.js API 전용)
  /api/v1/*  /api/auth/*  /api/mcp  /api/slack/*  /api/inngest  /api/health
```

- **프론트**: 모든 화면이 `apps/frontend/src/main.tsx`의 라우트 하나에 들어 있다. 화면 간 이동은 전부 React Router 내부 이동이라 새로고침이 없다. 루트 `vercel.json`이 `assets/` 밖의 모든 경로를 `index.html`로 돌린다(SPA fallback).
- **섹션 뿌리 주소**: `/hr`·`/admin`·`/nut`·`/pr`·`/slack`은 첫 화면 경로로 옮긴다. 예전 주소도 옮긴다 — `/projects/*` → `/dh/projects/*`, `/attendance` → `/nut/attendance`, `/hr/admin` → `/pr/publish?tab=profiles`.
- **대외협력**: `/dh` 아래 경로와 예전 `/dh?view=…` 주소의 변환은 `apps/frontend/src/dh/dhRoutes.ts` 한 곳에 있다. `/dh`, `/dh/listup`은 `/dh/discovery`로 간다.
- **백엔드**: 접두사 없이 `/api/...`. 경로가 겹치지 않게 hr의 "내 정보"는 `/api/v1/people/me`(portal은 `/api/v1/me`), 프로젝트 앱의 API는 `/api/v1/whitepapers`다.
- **CORS**: 허용 출처는 `apps/backend/src/lib/origins.ts`가 정한다. 기본은 `https://admin.ghsnu.com`과 `http://localhost:5173`(`ALLOWED_ORIGINS`로 덮어쓴다). 공개 홈페이지(`ghsnu.com`·`staging.ghsnu.com`)는 `GET /api/v1/site*`만 읽는다.

## 세션

Supabase 클라이언트는 `apps/frontend/src/lib/supabase.ts` 하나다. 세션은 `admin.ghsnu.com`의 localStorage에 있고, 로그인은 portal(`/login`)이 전담한다. 다른 화면은 세션이 없으면 `/login`으로 보낸다. 앱별 접근은 `RequireApp`이 막는다.

## 로그인 후 리다이렉트

`GET /api/v1/me`(portal)가 role별 `redirectPath`를 준다(`admin` → `/admin/members`, `acting` → `/dh/discovery`, `alumni` → `/hr/directory`). alumni는 곧장 그리로, acting·admin은 `/index`(앱 선택)로 간다. 분기는 portal의 `Login` 한 곳에만 있다.

## 새 화면을 추가할 때

1. `apps/frontend/src/<name>/`에 코드를 두고 `src/main.tsx`에 `/<name>` 라우트를 추가한다(lazy import).
2. 전역 선택자(`body`, `button` 등) CSS는 쓰지 않는다 — 한 페이지에 모든 화면의 CSS가 같이 로드된다. 필요하면 `.scope :where(button)`처럼 감싼다.
3. 역할별 이동 패널에 넣으려면 `packages/ui-shell/src/roleNav.ts`에 추가한다.
4. API는 `apps/backend/app/api/v1/...`, 업무 코드는 `apps/backend/src/<name>/`. 인증은 `@dhbot/auth`로 직접 검증한다(`src/hr/lib/auth.ts` 참고).
5. 테이블은 `packages/db/schema.prisma`에 추가하고 마이그레이션한다([DB 공유 규칙](../db/conventions.md)).
6. 화면을 만들기 전에 루트 `style.md`를 읽는다.
