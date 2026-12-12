# portal 도메인 (로그인·가입·회원 관리)

`admin.ghsnu.com` 루트 경험(로그인·가입·OTP 인증, 회원 관리)의 API. 코드는 `src/portal`, 라우트는 `app/api/auth/*`, `app/api/v1/me*`, `app/api/v1/admin/*`. MCP 서버(`app/api/mcp`, `src/portal/lib/mcp`)도 portal 코드다. 화면은 [apps/frontend/README.md](../../frontend/README.md). 실행·환경 변수·배포는 [apps/backend/README.md](../README.md).

같은 서버 안의 dh·hr·nut 업무 코드와는 분리돼 있다. portal 코드는 "이 사람이 누구고, 로그인 후 어디로 보내야 하는지", "회원 명단·권한을 누가 관리하는지"만 안다.

## DB

portal은 `core` 스키마(`members`, `member_ops_roles`, `member_events`, `people_directory`, `signup_requests`, `app_settings`, `idempotency_keys` — Prisma 모델명 `CoreIdempotencyKey`)와 `ghbot` 스키마(MCP 토큰·OAuth 상태)를 소유한다. Prisma Client는 서버 전체가 하나를 쓴다(`@/lib/prisma`, `packages/db/schema.prisma`에서 생성). 테이블 구조를 바꾸려면 `packages/db`에서 마이그레이션한다(`docs/db/conventions.md` §7).

도메인마다 `auth.ts`가 따로 있고 의도적으로 다르다: dh는 alumni를 완전히 막고, nut도 alumni를 막지만, portal은 **모든 role을 통과시킨다** — alumni도 로그인해서 `/me`로 자기 role을 알아야 `/hr`로 갈 수 있고, admin 화면 명단에도 나와야 하기 때문이다.

## 필요한 환경 변수

`RESEND_API_KEY`(OTP 메일), 선택 `RESEND_FROM_ADDRESS`. 노션 People DB 동기화(`npm run people:import -w apps/backend`)에는 `NOTION_API_KEY`, `NOTION_PEOPLE_DATABASE_ID`. 나머지(DB·Supabase)는 서버 공통이다.

## API

### 로그인 전(인증 불필요)

| API | 설명 |
|---|---|
| `POST /api/auth/signup-requests` | `{cohort, name, desiredEmail}` → `people_directory` 대조 → 매칭되면 그 사람의 노션 신뢰 이메일로 OTP 발송(Resend). `signupRequestId`와 마스킹된 발신 주소(`sentTo`) 응답 |
| `POST /api/auth/signup-requests/{id}/verify` | `{otp}` → 일치하면 `desiredEmail`로 `members` 행을 `role: alumni`로 생성, `people_directory.claimedByMemberId` 기록 |

노션 People DB → `core.people_directory` 동기화(`npm run people:import -w apps/backend`)도 portal 책임이다. 쓰는 쪽(동기화)과 읽는 쪽(가입 신청 대조)이 `src/portal/lib/normalize.ts`의 같은 정규화를 쓴다 — 둘이 어긋나면 명단에 있는 사람이 가입에 실패한다.

### 인증 필요 (`Authorization: Bearer <Supabase access token>`)

| API | 설명 |
|---|---|
| `GET /api/v1/me` | `{userId, email, displayName, role, redirectPath}`. (hr의 "내 정보"는 별도 경로 `GET /api/v1/people/me`) `redirectPath`는 role로 고정 결정(admin→`/admin`, acting→`/dh`, alumni→`/hr`) — 프론트가 로그인 직후 이 값으로만 리다이렉트하면 된다 |
| `GET /api/v1/me/notifications` | 사이드바 화면별 알림 개수 |
| `POST /api/v1/me/events` | 내 활동 기록(페이지 조회·저장 요청)을 쌓는다. 다른 권한으로 보기 중에는 안 쌓는다 |
| `GET /api/v1/admin/members` | (admin 전용) 전체 명단 — id, displayName, cohort, email, role, opsRoles(`[{opsRole, cohort}]`, 직책 → 팀원 순), active, createdAt, lastLoginAt |
| `PATCH /api/v1/admin/members/role` | (admin 전용, acting이면 노션 직책·소속팀에도 씀) `{memberIds, role: "acting", teams, office}`(한 명) · `{memberIds, role: "acting", addTeams, removeTeams}`(여럿) · `{memberIds, role: "alumni"}` — role과 운영팀 직책을 함께 변경. 한 명: `teams`로 팀원 목록을 통째로 바꾸고 `office`는 직책 이름(기수는 그 사람의 기수)·`null`(뺀다)·생략(유지). 여럿: 바꾼 팀만 넣고 빼며 각자 직책·다른 팀은 그대로(통째로 바꾸는 `teams`는 거절). admin 대상 포함 시 전체 거부 |
| `POST /api/v1/admin/members` | (admin·HR 팀장) 일괄 초대 — 사람마다 그핵드인 프로필(DB 원본 + Notion 사본 페이지)과 회원을 만들고 Supabase 초대 메일을 보낸다(`registerMember.ts`) |
| `POST /api/v1/admin/members/promote` | (마스터 계정만) admin으로 올린다. 직책·팀은 지운다 |
| `GET /api/v1/admin/members/:memberId/events` | (마스터만) 그 회원의 활동 기록, 최신순 |
| `GET·PUT /api/v1/admin/costs` | (admin) 그 달 서버(GCP)·LLM 추정 비용, LLM 월 한도 변경(`costs.ts`) |
| `POST /api/v1/admin/members/deactivate` | (admin 전용) `{memberIds}` — 일괄 비활성화("삭제", 실제 행은 안 지움). admin 대상·본인 계정 거부 |
| `POST /api/v1/admin/members/reactivate` | (admin 전용) `{memberIds}` — 비활성화를 되돌림 |

쓰기 API(role/deactivate/reactivate)는 `Idempotency-Key` 헤더가 필수다.

## 운영팀 직책 (`core.member_ops_roles`)

`acting`에게는 직책이나 팀이 하나 이상 있고, `alumni`·`admin`에게는 없다. `alumni`로 내리면 전부 지워지고, `alumni`를 `acting`으로 올릴 때는 하나 이상 지정해야 한다. 값 목록과 한국어 이름은 `src/portal/lib/opsRoles.ts` 한 곳에 있다(`core.OpsRole` enum과 같은 값). 권한 판정은 `hasOpsRole(member, ...)`로만 한다 — 로그인한 `member`에 `opsRoles`가 같이 실려 온다.

| 그룹 | 값 | 규칙 |
|---|---|---|
| 임원 | `president`(회장), `vice_president`(부회장), `treasurer`(총무) | 직책 |
| 팀장 | `external_lead`(대외협력), `hr_lead`(HR), `pr_lead`(PR), `edu_lead`(에듀) | 직책 |
| 팀원 | `external_member`, `hr_member`, `pr_member`, `edu_member` | 여러 명, 한 사람이 여러 팀 |

- **한 사람은 직책을 하나만** 가진다. 팀원은 직책과 함께, 여러 팀을 동시에 할 수 있다(예: 총무이면서 대외협력·에듀 팀원, 회장이면서 PR 팀원).
- **같은 직책은 기수마다 한 명**이다. 인수인계 기간엔 19기 회장과 20기 회장이 함께 있을 수 있다. 직책의 기수(`cohort`)는 따로 받지 않고 그 사람의 기수(그핵드인 명단)를 쓴다 — 19기는 19기 회장만 될 수 있다.

두 규칙은 DB의 부분 유니크 인덱스(`member_ops_roles_one_office_key`, `member_ops_roles_office_cohort_key`)와 API 양쪽에서 막는다. 비활성(`active: false`) 회원도 자리를 차지한다(비활성화는 role을 바꾸지 않기 때문이다).

예전 `members.ops_role`(1인 1직책)에서 옮겨온 직책 중 그핵드인 명단에서 기수를 찾지 못한 것은 기수가 `null`이다(기수 없이 직책 이름만 보인다). 기수를 모르는 같은 직책은 한 명만 둘 수 있다. `members.ops_role` 컬럼은 이제 읽지 않으며 다음 마이그레이션에서 지운다.

## 노션 동기화 (자동 가입·운영팀 직책)

Inngest가 10분마다 `syncNotionMembers`(`src/portal/inngest.ts` → `src/portal/lib/notionMemberSync.ts`)를 돌린다. 손으로는 `npm run members:sync -w apps/backend`(`-- --dry-run`이면 쓰지 않고 바뀔 것만 보여준다).

- **자동 가입** — 노션 People DB에 새로 생긴 행 중 이름·기수·이메일이 다 있는 사람은 노션 이메일로 `members` 행을 만들고 명단 행을 그 회원 것으로 표시한다(`peopleDirectorySync.ts`). role은 노션의 가장 최근 기수면 `acting`, 아니면 `alumni`. 그 이메일의 회원이 이미 있으면 연결만 한다. 이미 명단에 있던(가입 안 한) 사람은 건드리지 않는다. 가입 신청 흐름이 노션을 다시 읽을 때도 같은 일이 일어나서, 그 사람은 "이미 가입" 안내와 함께 노션 이메일로 로그인하라는 문구를 본다.
- **운영팀 직책 양방향** — 노션 `직책`(select)·`소속팀`(multi_select) ↔ `core.member_ops_roles`(`opsRoleSync.ts`, 짝은 `notionOpsRoles.ts`). `회장/부회장/총무 / 내부운영팀장/대외협력팀장/HR팀장/PR팀장/교육팀장` ↔ 직책, `DH/HR/PR/EDU` ↔ 팀원. 짝이 없는 `NUT`는 무시하고 노션에 쓸 때도 남긴다. 노션은 팀장도 소속팀에 자기 팀을 넣고 어드민은 팀장만 두므로, 팀장의 자기 팀은 노션 소속팀에만 둔다(읽을 땐 빼고 쓸 땐 넣는다).
  - acting 회원만 맞춘다. 노션 직책·소속팀은 알럼나이에게도 이력으로 남아 있어서, alumni로 내려도 노션은 지우지 않고 alumni의 노션 값은 옮기지 않는다. role 자체는 동기화로 바뀌지 않는다.
  - 어느 쪽이 바뀌었는지는 `people_directory.notion_ops_roles`(마지막으로 맞춘 노션 값)로 가른다. 노션이 그 값에서 바뀌었으면 노션을, 아니면 어드민을 따른다. `PATCH /admin/members/role`(acting)은 저장 직후 노션에도 쓰고, 실패하면 다음 주기가 다시 쓴다.
  - 처음 도는 행(`ops_roles_synced_at` NULL)은 노션의 지금 값을 기준으로 삼아서 어드민 쪽이 이긴다.
  - 같은 기수의 같은 직책을 다른 회원이 이미 맡고 있으면 반영하지 않고 실패로 남긴다(다음 주기에 다시 시도).

## 신규 회원 Slack 알림

회원이 생기는 세 경로(직접 가입 OTP 인증, 관리자 등록 `POST /admin/members`, 노션 자동 가입) 모두 그핵드인 Slack 앱으로 #pr-알럼-업데이트(수정 요청 알림과 같은 채널)에 알린다(`src/portal/lib/newMemberNotice.ts`). `SLACK_GHEDIN_BOT_TOKEN`이 없으면 보내지 않는다.

## 접근 제어

화이트리스트 방식(`members` 테이블) — Google 로그인 자체는 성공해도 `members`에 이메일이 없거나 `active: false`면 403이다. 등록은 위 가입 흐름으로 자동(`alumni`로) 되거나, 노션 자동 가입, 관리자 일괄 초대, CLI(`npm run members:add -w apps/backend`)로 한다(`acting`으로 등록할 때는 운영팀 직책 인자가 필수 — `... acting hr_lead`, 여럿은 쉼표로 `... acting treasurer,external_member`). `admin`으로 올리는 건 마스터 계정의 `promote` API나 CLI로만 한다.

마스터 계정(`members.is_master`)은 공유 계정 `admin@ghsnu.com`보다 위의 관리자다. role은 admin이고, 회원 목록·다른 회원으로 보기·MCP 명단에 안 나온다. admin은 `X-View-As` 헤더로 다른 권한으로 볼 수 있다(`packages/auth`, 권한을 낮추기만 한다).

## CORS

서버 공통 `middleware.ts`가 `/api/*` 전체에 적용된다. 기본 허용 출처는 로컬 프론트(`http://localhost:5173`)와 운영(`https://admin.ghsnu.com`) — `ALLOWED_ORIGINS`(콤마 구분)로 덮어쓸 수 있다.
