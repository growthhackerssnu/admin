# dh 도메인 (대협봇)

`docs/admin/api-contract.md`의 API 계약 구현. 코드는 `src/dh`, 라우트는 `app/api/v1/...`와 Inngest `app/api/inngest`. 화면은 [apps/frontend/README.md](../../frontend/README.md). 실행·환경 변수·배포는 [apps/backend/README.md](../README.md).

## 스택

Next.js 14 (App Router, Route Handlers만 사용) · Prisma + Supabase Postgres · Supabase Auth(Google OAuth) · Inngest(비동기 작업) · Gemini API(리서치·초안 생성) · Cloud Run 배포(서버 전체가 하나).

## 준비

1. 서버 공통 설정은 [apps/backend/README.md](../README.md). dh에 필요한 값: `GEMINI_API_KEY`(리서치·초안 생성, `GOOGLE_GENAI_USE_VERTEXAI=true`면 대신 Vertex AI 사용), `INNGEST_EVENT_KEY`/`INNGEST_SIGNING_KEY`(로컬은 비워도 됨), 선택 `LISTUP_*`.
   - `DIRECT_URL`은 **Session pooler**(5432)다 — 대시보드의 "Direct connection" 탭 값은 IPv6 전용이라 일반 네트워크에서 `prisma migrate`가 "Can't reach database server"로 막힌다.
2. 스키마가 최신인지 확인 — 마이그레이션은 `packages/db`가 소유한다(`cd packages/db && npm run db:status`). 규칙은 [DB 공유 규칙](../../../docs/db/conventions.md) §7
3. `npm run db:seed -w apps/backend` — 샘플 8개 기업 시딩(`scripts/dh/seed.ts`)
4. 비동기 작업이 필요하면 `npm run dev:inngest -w apps/backend`(Inngest dev 서버 → `http://localhost:3000/api/inngest`)

`db:seed`는 `dotenv-cli`로 `.env.local`을 로드한다(`prisma` CLI와 `tsx` 둘 다 `.env.local`을 자동으로 읽지 않기 때문 — `npm run dev`의 `next dev`만 자동으로 읽는다). 새 스크립트를 추가할 때도 이 패턴을 따른다.

## 역할(Role)

`admin.ghsnu.com` 전체에 걸친 권한이다. 로그인·가입·회원 관리(admin API)는 portal 도메인 책임이다.

| role | 범위 |
|---|---|
| `admin` | 공유 계정 `admin@ghsnu.com`과 마스터 계정. 전 영역 접근·편집, 회원 role 변경/삭제(portal의 관리자 API로) |
| `acting` | 현재 액팅 회원. dh·hr·NUT 업무 권한 전부 동일(PM 서브권한 없음 — 차수 시작도 누구나) |
| `alumni` | 가입한 알럼나이. **dh API 접근 자체가 막힌다** — `src/dh/lib/auth.ts`의 `getAuthenticatedMember`가 곧바로 403. hr은 사용 가능, NUT은 불가 |

가입 직후에는 **무조건 `alumni`로 등록된다.** `people_directory`는 "이 사람이 진짜 명단에 있는 사람인지"만 확인하는 용도이고, 거기엔 액팅/알럼나이 구분이 없다 — admin이 portal의 관리자 API로 개별/일괄로 `acting`으로 승격시킨다. `admin`으로 올리는 건 마스터 계정의 `promote` API나 CLI로만 한다([portal.md](portal.md)).

## dh가 하지 않는 것

`core` 스키마(회원·신원)는 portal 소유다([DB 공유 규칙](../../../docs/db/conventions.md) §4). 노션 People DB 동기화(`people:import`)와 회원 등록·회수(`members:add`/`members:remove`) 스크립트는 `scripts/portal/`, 마이그레이션은 `packages/db`에 있다.

dh 코드는 `core.members`를 **읽기만** 한다(요청마다 "이 사람이 명단에 있나" 확인). `role`이나 `active`를 바꾸는 코드는 갖지 않는다.

## 인증·접근 권한

모든 `/api/v1/*` 요청은 `Authorization: Bearer <Supabase access token>` 헤더가 필요하다. 토큰은 Supabase Auth(Google OAuth)로 로그인한 뒤 발급받는다 — 백엔드는 로그인 화면을 제공하지 않는다(프론트의 `/login`이 로그인·가입 UI를, Supabase 클라이언트가 OAuth 플로우를 처리한다).

**접근은 화이트리스트 방식이다.** 학회원 계정 도메인이 `ghsnu.com`/`gmail.com`/`snu.ac.kr` 등으로 섞여 있어 도메인 검사로는 거를 수 없다. Google OAuth 동의 화면은 **External**로 설정한다(Internal은 단일 Workspace 도메인 소속 계정만 로그인 자체가 가능해서, 도메인이 섞인 이 상황과 맞지 않는다). 로그인 자체는 어떤 Google 계정이든 시도할 수 있지만, `core.members` 테이블(Supabase Auth의 사용자 목록과는 별개다)에 이메일이 등록돼 있지 않으면 접근이 403으로 막힌다. 보통은 가입 흐름으로 자동 등록되고, admin이나 예외 케이스만 수동으로 등록한다 — 저장소 루트에서 실행한다:

```sh
npm run members:add -w apps/backend -- person@ghsnu.com "표시 이름" admin   # 등록 (acting이면 운영팀 직책 인자 필수)
npm run members:remove -w apps/backend -- person@ghsnu.com                  # 회수 (행은 남기고 비활성화만)
```

이 사람이 처음 로그인하는 순간 Supabase user id가 자동으로 연결된다.

## CORS

서버 공통 `middleware.ts`가 `/api/*` 전체에 적용된다. 기본 허용 출처는 로컬 프론트(`http://localhost:5173`)와 운영(`https://admin.ghsnu.com`) — `ALLOWED_ORIGINS`(콤마 구분)로 덮어쓴다. 라우트별로 따로 설정할 필요 없다.

## 처음 계약 경로와 발송

- 처음 계약(`api-contract.md`)의 조회(`GET /search-options, /companies, /companies/{id}, /outreaches/{id}, /outreaches/{id}/contacts, /sends/{id}, /template-bindings, /members`)와 검토·초안 쓰기(`/outreaches/{id}/approval`, `/skip`, `/recipient`, `/recipient-review`, `/draft-review`, `/response-checks`, `/drafts/{outreachId}`, `/companies/{id}/exclusion`)가 남아 있다. 쓰기는 전부 `Idempotency-Key` 필수 + 낙관적 락(`expectedVersion`/`expectedRevision`). `GET /me`와 회원 관리 API는 portal에 있다.
- 지금 화면이 주로 쓰는 건 아래 사람 검토 경로(`/review-*`, `/contact-history`, `/pipeline`, `/engagements`)다.
- 발송: 이메일 수신자는 `POST /review-outreaches/{id}/email-sends`로 admin@ghsnu.com Gmail에서 바로 보내거나 `scheduled-send`로 예약한다(그 시각에 Inngest가 보낸다, `dh.scheduled_sends`). 링크드인 수신자는 복사해서 보내고 `send-records`로 기록한다. 보내는 주소는 `DH_SEND_USER`(없으면 `MAIL_TRIAGE_USER`).
- 수주 관리(컨택·활동, `/engagements*`, `src/dh/lib/crm`)와 수주 메일 분류(`src/dh/lib/mailTriage`, Inngest 5분마다 → 슬랙 #대외협력-수주-메일함)는 코드 주석을 본다.

`api-contract.md`와 다르게 구현한 지점: **draftId는 별도 엔티티가 아니라 outreachId를 그대로 쓴다** — 우리 스키마는 outreach당 초안 스레드가 하나뿐이고(`message_draft_revisions`는 리비전 이력일 뿐), 계약 문서의 "draftId + revision" 중 draftId에 대응하는 안정적인 식별자가 outreachId다.

## 수주 회차·연락 이력 (human-review 계열)

팀장·관리자(`requireExternalLead`)가 목표 분기를 정하면 수주 회차가 시작된다. 회차는 `endedAt = null`인 한 건뿐이고, 분기를 바꾸면 이전 회차 종료 · 발송 후 결과 대기(`sent`+`pending`)의 `unresolved` 전환 · 새 회차 시작이 한 트랜잭션이다. 새 라우트는 모두 `{data}` / `{data, page}` / `{error:{code,message,details,requestId}}` 봉투(`withListupApiHandler`)와 `Idempotency-Key`(쓰기)를 쓴다.

| 라우트 | 권한 | 내용 |
|---|---|---|
| `GET /acquisition-rounds/current`, `POST /acquisition-rounds` | 조회 / 팀장·관리자 | 현재 회차, 분기 변경(`expectedActiveRoundId`) |
| `GET /contact-history` | 대외협력 | 기업당 한 행: 이전 연락 요약 + 현재 회차 작업 + `projectCount`·`hasWon`. 기본(`projects=none`)은 수주·프로젝트 이력 없는 기업만, `projects=all`은 협업 이력 기업까지 전부(기업 관리 화면). 검색·필터·정렬은 SQL, 커서는 정렬값(발송 없으면 epoch)+companyId |
| `GET /companies/{id}/history` | 대외협력 | drawer: 기업·관계자·저장 조사 요약·전 회차 발송/응답/결과 이력 |
| `POST /companies/{id}/outreaches` | 대외협력 | 현재 회차 작업을 만들거나(201) 기존 것을 그대로 반환(200). 후보·승인 이력을 만들지 않는다 |
| `PATCH /review-outreaches/{id}`, `PUT …/recipient` | 담당자 | 연락 목적, 후보 없이 수신자 선택·직접 입력 |
| `POST …/draft-generation` | 담당자 | 후보 없는 작업은 저장 조사·이전 연락 이력·목적으로 생성(웹 검색 없음), 근거는 `generationHistory`에 스냅샷 |
| `PATCH …/draft` | 담당자 | `contextFingerprint`(목적·수신자·회차·근거의 서버 토큰) 필수 |
| `POST …/send-records` | 담당자 | 발송 기록 + `pending` 결과 + 이력. 응답은 `{sentMessage, outreachVersion, outcomeStatus}` |
| `POST …/outcomes` | 담당자 또는 팀장·관리자 | 수주 완료/거절. 종료 회차·확정 결과의 정정은 `note` 필수 |
| `POST …/send-cancellation` | 담당자 또는 팀장·관리자 | 잘못 누른 발송 기록 취소. 열린 회차, 회신 대기, 사람이 남긴 상태 기록·응답이 없을 때만. 발송 기록을 지우고 작업을 발송 전으로 되돌리며 이력에 `send_cancel`을 남긴다 |

### 협업 이력·프로젝트

수주 완료 기업과 프로젝트가 있는 기업이 협업 이력에 나온다. 프로젝트(`past_projects`)는 팀장·관리자가 직접 등록·수정하며, 수주 완료를 기록해도 프로젝트 행이 자동으로 생기지 않는다. 상태가 확인되지 않은 과거 행은 `status = null`(미기록)이고 완료로 취급하지 않는다.

| 라우트 | 권한 | 내용 |
|---|---|---|
| `GET /collaboration-history` | 대외협력 | 기업당 한 행: 최신 프로젝트, 프로젝트 건수, 프로젝트 없는 수주 건수, 현재 회차 작업. 정렬은 최신 프로젝트/수주 분기 내림차순 |
| `GET /companies/{id}/projects` | 대외협력 | 프로젝트(최신순)와 아직 프로젝트가 입력되지 않은 수주 작업 |
| `GET /company-options` | 대외협력 | 프로젝트 등록용 기존 기업 검색. 같은 이름도 합치지 않음 |

기업을 내려보내는 응답(`/company-options`, `/collaboration-history`, `/engagements/sales`의 deals·meetings·rehire, `/projects?notionPageId=`, 배정 미리보기 `companyDomain`)은 로고용 웹 주소 `domain`을 같이 보낸다. `canonicalDomain` → `websiteUrl` → `emailDomains[0]` 순이고(`src/dh/lib/companyLogo.ts`), `Company.domain`은 업종이라 쓰지 않는다.
| `POST /projects`, `PATCH /projects/{id}` | 팀장·관리자 | 등록(기존 기업 또는 새 기업)·수정. `expectedVersion` 잠금, 수주 출처는 won·같은 기업·같은 분기·최신 version일 때만, 출처당 프로젝트 한 개 |
| `POST …/draft-generation` | 담당자 | 재협업은 `projectIds`로 근거 프로젝트를 고른다(생략=전체, `[]`=제외). 프로젝트 id·version·내용을 `generationHistory`에 스냅샷하고 생성 중 수정되면 409 |

### 기업 관리 보드 (퍼널 단계)

기업 관리 화면의 기본 보기. 발굴 → 연락함 → 논의 중 → 수주·진행 → 프로젝트 완료 → 보류·거절. 단계 계산과 재수주 후보 규칙은 `src/dh/lib/humanReview/pipeline.ts` 한 곳에 있다.

- 자동 단계: 진행 중(`won`·`in_progress`) 프로젝트 → 수주·진행. 프로젝트가 있고 그 분기가 끝난 뒤 발송이 없으면 프로젝트 완료(상태 미기록 예전 행 포함). 그 밖에는 최근 발송 결과(대기·미기록 → 연락함, `in_discussion` → 논의 중, `won` → 수주·진행, `rejected`·`unresolved` → 보류·거절). 기록이 없으면 발굴.
- 직접 옮긴 단계(`companies.pipeline_stage`·`_set_at`·`_set_by_id`)는 그 뒤에 사람의 새 기록(발송, `manual`·`send_record` 결과 기록, 프로젝트 등록)이 생기기 전까지만 쓴다. 회차 종료(`round_close`) 같은 자동 기록은 덮지 않는다. 기록 기준 단계로 다시 옮기면 저장값을 지운다.
- 재수주 후보: 최근 프로젝트가 2–4분기 전이고 진행 중 프로젝트가 없으며 이번 분기(KST) 발송이 없다.

| 라우트 | 권한 | 내용 |
|---|---|---|
| `GET /pipeline` | 대외협력 | 단계별 개수·카드(열마다 `limit`, `stage`+`offset`으로 한 열 더 보기), 상단 요약(`projects`·`active`·`recontact`), 산업 목록. `query`·`ownerId`·`industry`·`focus`. 연락한 적 없는 후보는 직접 올렸거나 검색했을 때만 |
| `PATCH /companies/{id}/pipeline-stage` | 대외협력 | `{stage}` 또는 `{stage: null}`(자동으로). 누구나 옮길 수 있고 누가·언제를 남긴다. 버전 검사 없음, 마지막 값이 남는다 |

정책(합의 전 임시): 종료됐거나 회차가 연결되지 않은 작업은 읽기 전용(`ROUND_CLOSED`), 종료 후 결과 정정 허용. 전이 표는 `src/dh/lib/humanReview/outcome.ts` 한 곳에서 바꾼다. 후보 승인 근거와 재연락 근거의 비교는 `src/dh/lib/humanReview/context.ts`가 맡는다.

## 후보 단계 (stage)

`GET /review-candidates`와 `/review-candidates/{id}` 응답에는 `stage`, `closeReason`, `researchProgress`가 들어 있다. 후보는 항상 단계 하나에만 속하고, 기준은 "다음에 누가 움직여야 하는가"다. 조사·검토·배정·자동 제외·발송·결과 필드를 조합하는 규칙은 `src/dh/lib/humanReview/stage.ts` 한 곳에만 둔다. 화면은 `researchStatus`·`reviewStatus`를 직접 조합하지 말고 이 값을 쓴다.

| `stage` | 뜻 | 다음 행동 주체 |
|---|---|---|
| `researching` | 조사 중: 조사 결과가 아직 없음 | 시스템 |
| `awaiting_assignment` | 배정 대기: 조사 완료, 담당자 없음 | 팀장 |
| `in_review` | 검토 중: 담당자가 판단하기 전 | 담당 팀원 |
| `preparing_send` | 발송 준비: 승인됨, 아직 보내지 않음 | 담당 팀원 |
| `awaiting_reply` | 회신 대기: 보냈고 결과 없음 | 기업 |
| `in_discussion` | 논의 중: 답이 왔고 이야기가 오가는 중 | 담당자·기업 |
| `won` | 수주. 이후 진행·완료는 프로젝트(`past_projects.status`)가 맡는다 | 없음 |
| `closed` | 종료: 이번에는 진행하지 않음 | 없음 |

`closeReason`은 `closed`일 때만 값이 있다: `domain_excluded`(업종 자동 제외), `unfit`(담당자가 부적합 판단), `no_contact`(연락처 없음), `company_declined`(기업이 거절), `no_response`(회차 종료까지 무응답).

`researchProgress`는 `researching`일 때만 값이 있다: `waiting`(대기), `running`(진행 중), `failed`(재시도 필요).

판정 순서는 자동 제외 → 발송·결과 → 검토 판단 → 조사 상태 → 담당자 유무다. 발송은 되돌릴 수 없는 사실이라 검토 상태보다 먼저 본다. 발송·결과는 그 후보로 만든 가장 최근 메시지 업무 기준이며, 후보 없이 시작한 재연락·재협업 작업은 반영하지 않는다(연락 이력 화면의 범위).

## 발송 뒤 상태 기록

발송한 작업에는 담당자나 팀장·관리자가 상태를 기록한다(`POST /review-outreaches/:id/outcomes`). 값은 회신 대기(`pending`), 논의 중(`in_discussion`), 수주(`won`), 기업 거절(`rejected`)이고 언제든 서로 바꿀 수 있다. 메모와 "다시 연락할 시기·조건"(`revisitCondition`)을 함께 남길 수 있다. 무응답(`unresolved`)은 수주 회차를 넘길 때 회신 대기에서 자동으로 바뀌며 사람이 고르지 않는다. 논의 중인 작업은 회차를 넘겨도 논의 중으로 남는다.

잘못 누른 발송 완료는 회신 상태를 기록하기 전까지 같은 사람들이 되돌릴 수 있다(`POST /review-outreaches/:id/send-cancellation`). 발송 기록(`sent_messages` 행)을 지우고 작업을 발송 전·초안 검토 단계로 돌린다. 수주 결과 변경 이력은 append-only라 지우지 않고, `source = send_cancel` 행을 하나 더 쌓는다(`to_status`가 NOT NULL이라 직전 값 `pending`을 적는다).

기록은 다음 회차의 과거 컨택 초안에 쓰인다. 기본 양식을 고르는 기준이 되고(무응답, 거절, 거절 + 다시 연락할 시기), AI가 양식의 담당자 입력 자리를 채우는 근거가 된다.

## 메일 양식 (설정 > 메일 양식)

사람 검토 경로의 메일 양식은 DB에 있고(`dh.message_templates`, 내용은 `dh.message_template_versions`), 팀장·관리자가 설정 페이지에서 고친다. 저장할 때마다 새 버전이 쌓이고 이후 만드는 초안부터 새 버전을 쓴다. 예전 자동 경로의 `dh.templates`와는 별개다.

경우는 셋이고 경우 아래에 양식을 여러 개 둘 수 있다. 작업이 어느 경우인지는 `templateKindOf`가 정한다.

| 경우 (`kind`) | 해당 작업 | 초기 양식 |
|---|---|---|
| 신규 발굴 (`new`) | 후보에서 시작한 작업 | 1개 |
| 과거 컨택 (`recontact`) | 후보 없는 작업 중 재수주가 아닌 것 | 3개 (답이 없었던 기업, 논의했지만 진행하지 못한 기업, 다시 논의하기로 한 기업) |
| 재수주 (`repeat_collaboration`) | `route`가 `repeat_collaboration`인 작업 | 빈 양식 1개. 채우기 전에는 초안을 만들 수 없다 |

본문과 제목 안의 자리는 세 종류다. 규칙의 원본은 `src/dh/lib/humanReview/messageTemplate.ts`다.

| 표기 | 종류 | 채우는 방법 |
|---|---|---|
| `{{기업명}}` | 자동 입력 | 서버가 채운다. 쓸 수 있는 이름은 `AUTO_FIELDS`에 있는 것뿐이고, 없는 이름은 저장 때 거절한다 |
| `{{AI:제안 동기}}` | AI 작성 | 구간 이름마다 기본 지시문이 있다. AI는 이 구간만 쓰고 고정 문장은 건드리지 않는다 |
| `{{입력:불발 사유}}` | 담당자 입력 | 저장된 이전 연락 기록에 명시돼 있으면 채우고, 아니면 `[입력 필요: 불발 사유]`로 남긴다 |

- 팀장 이름은 최근 기수의 대외협력 팀장이고, 팀장 전화번호는 노션 명단의 전화번호 속성(기본 이름 `전화번호`, `NOTION_PHONE_PROPERTY`로 변경)을 명단 동기화 때 `core.people_directory.phone`에 옮긴 값이다. 양식이 전화번호를 쓰는데 값이 없으면 초안 생성을 막는다.
- 담당자 의도는 작업의 연락 목적(`contactPurpose`)이다. 모든 경우에서 선택 입력이고, 적으면 AI 구간에 반영된다.
- 과거 컨택은 담당자가 양식을 고른다(`draft-generation`의 `templateId`). 생략하면 직전 연락의 결과로 기본값을 정한다: 무응답이면 "답이 없었던 기업", 기업 거절이면 "논의했지만 진행하지 못한 기업".
- 초안에 `[입력 필요:`가 남아 있으면 발송을 기록할 수 없다.

## 참고 문서

- [API 계약](../../../docs/admin/api-contract.md)
- [리스트업 업무 규칙](../../../docs/admin/listup/domain-freeze.md)
- [프론트 화면](../../frontend/README.md) — 대외협력 화면은 `apps/frontend/src/dh`. 프론트의 한국어 Stage enum ↔ 이 API의 영문 코드 변환은 프론트 쪽 책임이며 이 백엔드의 범위는 아니다.
- [portal 도메인](portal.md) — 로그인·가입·회원 관리(admin API).
