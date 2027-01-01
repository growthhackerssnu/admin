# backend

`admin-backend-ebyvikzkma-du.a.run.app`(Cloud Run 기본 주소)의 API 서버 하나. Next.js(App Router) API 전용 앱이고 Cloud Run에 배포한다.

모든 라우트가 `app/api/...`(→ `/api/...`)에 있고, 업무 코드는 도메인별로 나뉜다.

| 도메인 | 대표 경로 | 코드 | 상세 |
|---|---|---|---|
| portal (로그인·가입·회원 관리·알림·비용) | `/api/auth/*`, `/api/v1/me*`, `/api/v1/admin/members*`, `/api/v1/admin/costs` | `src/portal` | [docs/portal.md](docs/portal.md) |
| dh (대협봇·수주 관리) | `/api/v1/companies`, `/review-*`, `/engagements`, `/pipeline`, `/search-runs`…, Inngest `/api/inngest` | `src/dh` | [docs/dh.md](docs/dh.md) |
| hr (그핵드인·프로젝트·퀘스트·지원자 검토) | `/api/v1/people*`, `/api/v1/edit-requests`, `/api/v1/whitepapers*`, `/api/v1/quests*`, `/api/v1/recruit*` | `src/hr` | [docs/hr.md](docs/hr.md) |
| nut (재무·출석) | `/api/v1/finance/*`, `/api/v1/attendance*`, `/api/v1/ping`, Slack `/api/slack/events` | `src/nut` | [docs/nut.md](docs/nut.md) |
| pr (홈페이지) | `/api/v1/site/*` | `src/pr` | |
| MCP (claude.ai 커넥터) | `/api/mcp`, `/mcp`(예전 주소), `/api/mcp/oauth/*`, `/.well-known/oauth-*` | `src/portal/lib/mcp` | |
| 슬랙 백업 | `/api/v1/slack-export/*` | `src/slackExport` | |
| 헬스체크 | `/api/health` (인증 없음, `SELECT 1`로 DB 커넥션도 데운다) | `app/api/health` | |

hr의 "내 정보"는 portal의 `/api/v1/me`와 겹치지 않도록 `/api/v1/people/me`다.

Prisma Client는 `packages/db/schema.prisma`에서 `src/generated/prisma`로 생성되고(`postinstall`), 모든 도메인이 `@/lib/prisma` 하나를 쓴다. 마이그레이션은 `packages/db`에서만 만든다.

## 로컬

```sh
cp .env.example .env.local
npm install                          # 저장소 루트에서
npm run dev -w apps/backend          # http://localhost:3000
npm run dev:inngest -w apps/backend  # 대협봇 비동기 작업이 필요할 때
npm test -w apps/backend
```

## 환경 변수

전체 목록과 설명은 [.env.example](.env.example).

**Cloud Run(서버 런타임)에 넣는 값**

| 이름 | 어디서 | 쓰는 곳 |
|---|---|---|
| `DATABASE_URL` | Supabase → Project Settings → Database → Connect → **Transaction pooler**(포트 6543), 끝에 `?pgbouncer=true` | 전체 |
| `DIRECT_URL` | 같은 화면 → **Session pooler**(포트 5432) | Prisma 스키마가 참조(마이그레이션용) |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API → Project URL | 전체(토큰 검증) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 같은 화면 → `anon` `public` 키 | 전체(토큰 검증) |
| `GEMINI_API_KEY` | aistudio.google.com → Get API key | dh 리서치·초안 생성 |
| `GOOGLE_GENAI_USE_VERTEXAI`, `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION` | 선택. `true`, Google Cloud 프로젝트 ID, 지역(기본 `global`) | 켜면 dh AI 호출이 API 키 대신 Vertex AI로 간다. 실행 계정에 `roles/aiplatform.user` 필요 |
| `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY` | Inngest 대시보드 → 앱 → Event Keys / Signing Key | 비동기 작업·정기 작업(노션 동기화 등) |
| `RESEND_API_KEY` | resend.com → API Keys | portal 가입 OTP 메일 |
| `SLACK_GHEDIN_BOT_TOKEN`, `SLACK_GHEDIN_SIGNING_SECRET` | 그핵드인 Slack 앱 설정 | 수정 요청·신규 회원 알림, 승인 버튼. 없으면 알림을 보내지 않는다 |
| `NOTION_API_KEY` | notion.so/my-integrations → integration 토큰 | hr 디렉토리·승인(Notion 읽기/쓰기) |
| `NOTION_PEOPLE_DATABASE_ID` | Notion People DB의 database ID(integration에 공유 필요) | hr 디렉토리 |
| `NOTION_PROJECTS_DATABASE_ID` | Notion Projects DB의 database ID(integration에 공유 필요) | 프로젝트 앱(`/projects`)·프로필 Projects 링크 |
| 선택: `SUPABASE_SERVICE_ROLE_KEY` | Supabase → API → `service_role` | hr 프로필 사진·프로젝트 썸네일 자동 동기화(없으면 건너뜀) |
| 선택: `MAIL_TRIAGE_USER`, `MAIL_TRIAGE_SERVICE_ACCOUNT`, `DH_SEND_USER` | Gmail 주소와 그 메일함에 접근하는 서비스 계정(기본 `admin-backend-run@…`) | 수주 메일 분류, 대협 메일 발송, 지원 메일 읽기 |
| 선택: `GITHUB_STAGING_TOKEN` | 이 저장소 contents 읽기·쓰기만 가진 fine-grained 토큰 | `/pr` 운영 반영 버튼(없으면 꺼짐) |
| 선택: `SLACK_EXPORT_CLIENT_ID`, `SLACK_EXPORT_CLIENT_SECRET` | 슬랙 백업용 Slack 앱 | 슬랙 백업 |
| 선택: `RESEND_FROM_ADDRESS`, `LISTUP_*`, `ALLOWED_ORIGINS` | `.env.example` 참고. `ALLOWED_ORIGINS` 기본값은 `http://localhost:5173,https://admin.ghsnu.com` | |

**로컬 스크립트에만 필요한 값** (Cloud Run엔 불필요)

| 이름 | 스크립트 |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` (Supabase → API → `service_role`, 절대 프론트에 넣지 않음) | `images:migrate`, `public-projects:import` |
| `NOTION_PROJECTS_DATABASE_ID`, `NOTION_PROJECT_*` | `past-projects:import`, `public-projects:import` |
| `NOTION_COHORT_PROPERTY` 등 | `people:import` |

스크립트 목록은 `package.json`의 `scripts`. 일회성·관리 스크립트는 `dotenv -e .env.local`로 값을 읽는다.

### 홈페이지 프로젝트 소개 복사 (`public-projects:import`)

프로젝트 앱(`/projects`)이 누구에게나 보여주는 홈페이지 공개 소개는 서버가 홈페이지를 읽지 않고, 저장해 둔 복사본(`src/hr/data/publicProjects.json`, 이미지는 Storage `hr-profile-photos/public-projects/`)을 쓴다. 홈페이지(ghsnu.com/PROJECT)에 프로젝트가 추가·수정되면 `npm run public-projects:import`(먼저 `-- --dry-run`으로 Notion 프로젝트와의 매칭 확인)를 돌리고 바뀐 JSON을 커밋한다.

### 백서 상세 미리 만들기 (`whitepapers:warm`)

백서 상세는 처음 열 때 Notion을 수십 번 읽어 ~10초가 걸리고, 한 번 만들면 Notion에서 수정될 때까지 캐시(`hr.people_cache`의 `whitepaper-body:<id>`)를 쓴다. 본문 이미지는 비공개 버킷 `hr-whitepaper-images`에 복사되고(처음 쓸 때 자동 생성), 볼 수 있는 사람에게만 1시간짜리 서명 URL로 나간다. 서버가 목록을 갱신할 때 몇 개씩 미리 만들지만, 배포 직후나 Notion에서 백서를 많이 고친 뒤엔 `npm run whitepapers:warm`으로 한 번에 채운다.

## Cloud Run 배포 (`admin-backend-ebyvikzkma-du.a.run.app`)

`main`에 백엔드 관련 변경(`apps/backend`, `packages/auth`, `packages/db/schema.prisma`, `package-lock.json`, `Dockerfile`)이 push되면 `.github/workflows/deploy-backend.yml`이 러너에서 빌드하고(의존성·컴파일 결과는 캐시, 타입 검사는 빌드와 동시에), 실행에 필요한 파일(`.next/standalone`)만 루트의 `Dockerfile`로 이미지에 담아 Artifact Registry에 올리고 Cloud Run 서비스 `admin-backend`에 배포한다. GCP 인증은 Workload Identity Federation이다(저장소 변수 `GCP_PROJECT_ID`·`GCP_REGION`·`GCP_WIF_PROVIDER`·`GCP_DEPLOY_SA`). 수동 배포는 Actions에서 `workflow_dispatch`. main이 아닌 브랜치에서 돌리면 트래픽 0%인 `preview` 태그 주소로만 올라간다.

`staging` 브랜치에 push하면 같은 서비스에 트래픽 0%·`staging` 태그 리비전으로 올라간다(`https://staging---<서비스 주소>`, staging.ghsnu.com이 본다). 운영 DB·시크릿을 같이 쓴다.

- 환경 변수·시크릿은 Cloud Run 서비스에 직접 넣는다. 워크플로는 이미지만 바꾼다.
- 시크릿은 Secret Manager 시크릿 하나 `ADMIN_BACKEND_SECRETS`(`{"이름": "값"}` JSON)에 묶여 있고, `scripts/start.mjs`가 시작할 때 풀어 환경 변수로 넣는다. 시크릿 버전마다 월 요금이 붙어서(6개까지 무료) 따로 두지 않는다. 비밀이 아닌 값은 Cloud Run 일반 환경 변수로 둔다. 값을 더하거나 바꿀 때(값이 화면에 안 찍힌다):

  ```sh
  gcloud secrets versions access latest --secret=ADMIN_BACKEND_SECRETS \
    | python3 -c 'import json,sys; d=json.load(sys.stdin); d[sys.argv[1]]=sys.argv[2]; print(json.dumps(d), end="")' 이름 '값' \
    | gcloud secrets versions add ADMIN_BACKEND_SECRETS --data-file=-
  gcloud run services update admin-backend --region asia-northeast3 --update-secrets=ADMIN_BACKEND_SECRETS=ADMIN_BACKEND_SECRETS:latest  # 새 리비전으로 다시 읽게
  gcloud secrets versions destroy <이전 버전 번호> --secret=ADMIN_BACKEND_SECRETS  # 이전 버전도 요금이 붙는다
  ```
- `PORT`는 Cloud Run이 주입하고(기본 8080) standalone 서버(`scripts/start.mjs` → `server.js`)가 그대로 쓴다.
- Inngest 앱 URL은 `https://admin-backend-ebyvikzkma-du.a.run.app/api/inngest`다. 함수를 추가·변경해 배포한 뒤엔 `curl -X PUT https://admin-backend-ebyvikzkma-du.a.run.app/api/inngest`로 다시 등록한다(대시보드의 Sync와 같다). 키(`INNGEST_SIGNING_KEY`·`INNGEST_EVENT_KEY`)는 `ADMIN_BACKEND_SECRETS` 묶음에 있다.
- `api.ghsnu.com`은 ghbot 서비스(Caddy)가 이 서버로 중계한다. 예전 MCP 주소 `https://api.ghsnu.com/mcp`가 `app/mcp`로 와서 `/api/mcp`와 같은 서버를 연다.
- MCP 인증은 OAuth(claude.ai 커넥터)다. 예전에 발급한 `ghbot_…` 키도 당분간 받는다(`ghbot.ghbot_access_tokens`의 해시 대조). 새 키 발급 화면은 없다.

마이그레이션은 배포에 묶지 않았다. 새 컬럼을 읽는 코드를 push하기 **전에** 적용한다. `packages/db`에는 `.env.local`이 없으니 백엔드 것을 쓴다:

```sh
cd packages/db && npx dotenv -e ../../apps/backend/.env.local -- npx prisma migrate deploy --schema schema.prisma
```
