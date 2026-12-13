# hr 도메인 (그핵드인)

알럼나이 디렉토리(프로필·수정 요청)와 그 주변 hr 기능(프로젝트 백서, 퀘스트 보관함, 지원자 검토, 생일)의 API. 코드는 `src/hr`, 라우트는 `app/api/v1/...`. 화면은 [apps/frontend/README.md](../../frontend/README.md). 실행·환경 변수·배포는 [apps/backend/README.md](../README.md).

## 시작하기 전에 — 필독

**[DB 공유 규칙](../../../docs/db/conventions.md)을 먼저 읽어주세요.** 최소한 §2(스키마 구조), §5(`members` 규칙), §7(마이그레이션 위치).

- `hr` 스키마는 hr 소유다(`profiles`, `edit_requests`, `people_cache`, `quest_drafts`, `recruit_*`).
- `core`(회원·신원)는 portal 소유다. 읽기만 한다 — `role`/`active`를 바꾸지 않는다.
- `dh` 테이블은 직접 읽지 않는다. 프로젝트 등록·Gmail 읽기처럼 필요한 건 `src/dh/lib`의 함수를 부른다.

## 프로필·수정 요청 API

모두 `Authorization: Bearer <Supabase access token>` 필요. 모든 role(admin·acting·alumni)이 통과하고(`src/hr/lib/auth.ts`에 `deny` 없음), 승인 큐는 admin과 PR 팀(팀장·팀원)만 — 라우트에서 `requireReviewer`로 막는다. 본인이 낸 요청은 승인·반려할 수 없다.

| API | 설명 |
|---|---|
| `GET /api/v1/people/me` | `{role, canReview, notionPageId}` — "내 프로필" 카드, side pane·승인 큐 탭 노출 판단용. portal의 `GET /api/v1/me`(로그인 후 이동 경로)와 용도가 달라 경로를 분리했다 |
| `GET /api/v1/people` | 디렉토리 전체 목록(경량 요약). 검색·필터는 프론트가 메모리에서 한다 |
| `GET /api/v1/people/:notionPageId` | 프로필 상세. 로그인한 누구나 서로의 프로필을 볼 수 있다 |
| `GET /api/v1/field-options` | 수정 폼 드롭다운 값(Notion select 옵션 그대로) |
| `POST /api/v1/edit-requests` | 본인 프로필 수정 요청 제출. 대기 중인 요청이 있으면 덮어쓴다(그래서 멱등성 키 없이도 안전) |
| `GET /api/v1/edit-requests/mine` | 내가 낸 요청 전체(최신순) |
| `GET /api/v1/admin/edit-requests` | (admin·PR 팀) 승인 큐 |
| `POST /api/v1/admin/edit-requests/:id/approve` | (admin·PR 팀) 승인 — `hr.profiles`를 바꾸고 Notion 페이지에도 복사한다(단방향, Notion 실패해도 승인은 된다) |
| `POST /api/v1/admin/edit-requests/:id/reject` | (admin·PR 팀) 반려, 사유 필요 |

## Slack 알림·버튼

수정 요청이 들어오면 그핵드인 Slack 앱(`slack-app-ghedin`)이 #pr-알럼-업데이트에 알림을 올린다(`src/hr/lib/slack.ts`). 알림의 **승인**(확인 창 후 바로 반영)·**반려**(사유 모달) 버튼은 `POST /api/slack/ghedin/interactions`가 받아 승인 큐와 같은 `approveEditRequest`/`rejectEditRequest`를 부른다 — 결과가 어드민 화면에 그대로 보이고, 메시지의 버튼은 "승인됨/반려됨 · 처리한 사람"으로 바뀐다.

- 누른 사람은 Slack 계정 이메일로 회원을 찾는다. 권한은 승인 큐와 같다(admin·PR 팀, 본인 요청 불가). 안 되면 누른 사람에게만 보이는 메시지로 알린다.
- 어드민 화면에서 먼저 처리된 요청의 버튼을 누르면 메시지를 지금 상태로 맞춘다(화면에서 처리해도 Slack 메시지가 바로 바뀌지는 않는다).
- 요청 검증은 Signing Secret 서명으로 한다. 환경 변수 `SLACK_GHEDIN_BOT_TOKEN`, `SLACK_GHEDIN_SIGNING_SECRET`. 봇 토큰이 없으면 알림을 보내지 않는다.

## 데이터 흐름

- 원본은 `hr.profiles`다(2026-12부터. 키는 그 사람의 Notion 페이지 ID). Notion People DB는 승인된 수정을 복사해 두는 사본이다. 처음 채우기는 `npm run profiles:import -w apps/backend`(`scripts/hr/importProfiles.ts`).
- `hr.profiles`가 비어 있으면 `src/hr/lib/peopleCache.ts`가 예전처럼 Notion에서 바로 읽는다. 그래서 서버 런타임에 `NOTION_API_KEY`, `NOTION_PEOPLE_DATABASE_ID`가 필요하다(사진 동기화·생일도 Notion을 읽는다).
- 프로필 사진은 Supabase Storage에 있다. 일회성 이전은 `npm run images:migrate -w apps/backend`(`scripts/hr/migrateProfileImages.ts`), 이후 동기화는 `profileImageSync.ts`가 `SUPABASE_SERVICE_ROLE_KEY`로 한다(없으면 건너뜀).

## 그 밖의 hr 기능

| 기능 | 라우트 | 코드 | 권한 |
|---|---|---|---|
| 프로젝트 백서(`/projects`) | `/api/v1/whitepapers*` | `whitepapers.ts`, `whitepaperBody.ts`, `publicProjects.ts` | 로그인한 누구나. alumni는 참여한 프로젝트만 본문 |
| 퀘스트 보관함(`/hr/quests`) | `/api/v1/quests*` | `quests.ts`, `questDrafts.ts` | admin·acting. 드라이브는 서비스 계정으로 읽는다 |
| 지원자 검토(`/hr/recruit`) | `/api/v1/recruit*` | `recruit.ts`, `recruitAi.ts`, `recruitSchedule.ts` | admin·acting. 설정은 admin·HR 팀장 |
| 생일 | `/api/v1/birthdays` | `birthdays.ts`, `birthdayDm.ts` | 조회는 로그인한 누구나, 테마 켜기(POST)는 마스터 계정 |

백서 캐시·홈페이지 소개 복사는 [README](../README.md)의 `whitepapers:warm`, `public-projects:import`.

## 파일

| 파일 | 내용 |
|---|---|
| `src/hr/lib/auth.ts` | 인증 진입점(`@dhbot/auth`에 Prisma·ApiError 주입), `requireAdmin` |
| `src/hr/lib/apiHandler.ts`, `errors.ts` | requestId·인증·에러 봉투 |
| `src/hr/lib/notion.ts` | Notion 클라이언트·속성 추출·rate limit |
| `src/hr/lib/peopleCache.ts` | 프로필 읽기(`hr.profiles`, 비었으면 Notion) |
| `src/hr/lib/fieldOptions.ts` | 수정 폼 선택지 |
| `src/hr/lib/editRequests.ts`, `editRequestApproval.ts` | 수정 요청 저장·승인(Notion 반영) |

Prisma Client는 전체 공유(`@/lib/prisma`, `packages/db/schema.prisma`에서 생성). hr 테이블을 추가하려면 `packages/db/schema.prisma`에 `@@schema("hr")` 모델을 추가하고 `packages/db`에서 마이그레이션한 뒤 `npm run db:generate -w apps/backend`.
