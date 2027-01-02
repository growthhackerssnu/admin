# DB 공유 규칙 — portal · dh · hr · nut · pr

기준일: 2026-12-11(처음 2026-09-23). `admin.ghsnu.com`의 업무 영역(portal·dh·hr·nut·pr — 백엔드는 `apps/backend` 하나, 코드는 `src/<영역>`)이 **Supabase 프로젝트 하나, Postgres 하나**를 같이 쓴다. 아래에서 "앱"은 이 영역 하나(화면 + `src/<영역>` 코드)를 뜻한다. 이 문서는 그 DB에서 어느 테이블이 누구 것이고, 누가 무엇을 바꿀 수 있고, 바꿀 때 어떤 절차를 밟는지를 정한다.

앱을 어떻게 나누고 경로로 연결하는지는 [라우팅 구조](../admin/routing.md)에, 업무 정책은 [docs/admin](../admin/README.md)에 있다. 이 문서는 **데이터 계층만** 다룬다.

---

## 0. 이 문서는 읽고 시작한다 (필수)

**아래에 해당하면 작업 전에 이 문서를 끝까지 읽는다.**

- `packages/db/schema.prisma`나 마이그레이션을 건드리는 사람
- 테이블·컬럼·enum을 새로 만들거나 이름을 바꾸거나 지우는 사람
- `members`, `people_directory` 등 **다른 앱과 공유하는 테이블**을 읽거나 쓰는 코드를 짜는 사람
- **프론트엔드에서 `supabase.from()`으로 테이블을 직접 조회하려는 사람** — §6이 이 경우를 다룬다. 권한 검사가 백엔드에서 DB로 넘어가므로 규칙이 다르다.
- hr·nut 등 새 도메인을 `apps/backend`에 추가하는 사람 — **특히 이 경우 필수다.** 새로 합류하는 도메인은 이미 정해진 경계를 모르고 시작하면 dh/portal 쪽을 깨뜨리기 쉽다.

**읽었다는 확인 방법**: DB 구조를 바꾸는 PR(= `packages/db/`를 건드리는 PR)에는 설명에 아래 체크리스트를 붙이고, 해당 항목에 체크한다.

```markdown
- [ ] docs/db/conventions.md를 읽었다
- [ ] 추가·변경한 테이블을 §4 데이터 딕셔너리에 반영했다
- [ ] 새 테이블을 만들었다면 RLS를 켰다 (§6.2)
- [ ] 다른 앱이 읽는 테이블을 건드렸다면 해당 앱 담당자의 리뷰를 받았다
```

딕셔너리(§4)가 갱신되지 않은 스키마 변경 PR은 머지하지 않는다. 표가 실제와 달라지는 순간 이 문서는 아무도 안 믿는 문서가 되고, 그때부터는 규칙이 없는 것과 같다.

---

## 1. 왜 규칙이 필요한가

DB를 공유하는 건 **데이터를 공유하려고** 한 선택이다. 회원 명단(`members`)이 앱마다 따로 있으면 누굴 승인했는지가 어긋나고, 로그인 한 번으로 `/dh`와 `/hr`을 오가는 지금 구조 자체가 성립하지 않는다.

문제는 DB를 공유하면 **경계가 눈에 안 보인다**는 점이다. API는 없는 endpoint를 부르면 404가 나지만, DB는 남의 테이블을 SELECT해도 UPDATE해도 아무 일 없이 성공한다. 그래서 다음 두 가지가 조용히 일어난다.

| 사고 | 어떻게 생기나 |
|---|---|
| 주인 없는 쓰기 | 두 앱이 같은 테이블을 각자 UPDATE해서, 정책을 바꿀 때 한쪽만 고치고 다른 쪽에 구멍이 남는다. |
| 정체불명 테이블 | 반년 뒤 `temp_list` 같은 테이블이 나오는데 누가 만들었는지, 지워도 되는지 아무도 모른다. |

이 문서의 규칙은 전부 저 두 가지를 막기 위한 것이다.

---

## 2. 스키마 구조

Postgres의 **스키마(schema)**로 앱별 영역을 나눈다. 테이블 이름 앞에 `dh_`, `hr_`을 붙이는 방식이 아니라, `dh.companies`처럼 진짜 네임스페이스를 쓴다.

```
Supabase Postgres (프로젝트 1개)
│
├── core   ← 모든 앱이 공유하는 신원·회원 데이터.  소유자: portal
│           members, member_ops_roles, people_directory, signup_requests, ...
│           ※ Data API에 노출하지 않는다 (§6.6)
│
├── dh     ← 대협봇·수주 관리 업무 데이터.      소유자: dh
│           companies, outreaches, engagements, past_projects, ...
│
├── hr     ← 그핵드인·퀘스트·지원자 검토.        소유자: hr
│           profiles, edit_requests, recruit_*, ...
│
├── geo    ← AI 검색(GEO) 노출 측정 결과.      소유자: pr
│           AI 답변에 GH가 나오는지 크롤링한 질문·답변·인용
│           ※ 쓰기는 scripts/geo/import_ghsnu.py뿐. 프론트 직접 조회 안 함
│
├── nut    ← NUT 내부 운영팀 재무·출석 데이터.   소유자: nut
│           예산안, 회계, 계약, 청구·세금, 출석체크
│
├── pr     ← 홈페이지(ghsnu.com) 내용.          소유자: pr
│
├── ghbot  ← MCP 접근 토큰·OAuth 상태.          소유자: portal
│
├── public ← 쓰지 않는다. 새 테이블을 여기 만들지 않는다(`_prisma_migrations`만 예외, §11.2).
└── auth   ← Supabase가 소유. 직접 건드리지 않는다.
```

2026-12-11 현재 Data API에 노출한 스키마는 없다. 모든 접근은 백엔드 API를 거친다.

**접두사가 아니라 스키마를 쓰는 이유**는 세 가지다.

1. 접두사는 규칙일 뿐이라 안 지켜도 아무도 모르지만, 스키마는 `GRANT`와 Data API 노출 설정으로 접근 자체를 제어할 수 있다 (§6, §11.3).
2. 소속이 이름에 섞여 들어가지 않는다. `dh.companies`는 dh 밖으로 나가면 `companies`라는 원래 이름을 유지한다.
3. Prisma 스키마 파일에서 `@@schema("dh")` 한 줄로 소속이 보인다.

### public 스키마를 비워두는 이유

Supabase는 기본적으로 `public`에 테이블을 만들고, Data API(PostgREST)도 기본값이 `public`이다. 그래서 `public`은 "아무 생각 없이 만든 테이블이 자동으로 인터넷에 노출될 수 있는 위치"다. 여기를 비워두면 그 사고 경로 자체가 없어진다.

노출 여부는 스키마 단위로 **의도적으로** 결정하고, 그 결정과 필수 조건을 §6에 적는다.

---

## 3. 소유권 규칙

### 원칙: 쓰는 쪽은 하나, 읽는 쪽은 여럿 (one writer, many readers)

모든 테이블에는 **소유 앱이 정확히 하나** 있다. 소유 앱만 그 테이블의 구조와 내용을 바꾼다.

| 대상 | 규칙 |
|---|---|
| **자기 스키마** (dh → `dh.*`) | 읽기·쓰기·구조 변경 전부 자유. 다른 앱에 알릴 필요 없음. |
| **`core` 스키마** | **읽기는 모든 앱 자유.** 쓰기는 §5의 제한을 따른다. 구조 변경은 portal 담당자 리뷰 필수. |
| **남의 업무 스키마** (dh ↔ nut 등) | **읽기는 자유.** 쓰기와 구조 변경은 소유 앱만 한다. |

여기서 "앱"은 프론트와 백엔드를 묶은 단위다. 브라우저에서 직접 읽는 것은 경로가 달라서 §6의 추가 규칙을 탄다.

### 3.1 남이 읽는 컬럼을 바꿀 때

다른 영역이 내 테이블을 읽을 수 있으니, 컬럼 이름·의미를 바꾸거나 지우기 전에 `git grep`으로 읽는 곳을 찾아 같이 고친다.
예: `dh.past_projects`는 nut 계약·회계(`past_project_id`)와 MCP가 읽는다.

---

## 4. 데이터 딕셔너리

**DB 구조를 바꾸는 PR은 이 표를 같이 고친다.** (§0)

### core — 소유자: portal

| 테이블 | 내용 | 쓰기 | 읽기 | 개인정보 |
|---|---|---|---|---|
| `members` | 접근 허용 회원 화이트리스트. role·활성 여부. (`ops_role`은 옛 1인 1직책 컬럼 — 아무도 읽지 않고, expand-contract 축소 단계에서 지운다) | portal (§5) | portal, dh, hr, nut 백엔드 | 이메일, 이름 |
| `member_ops_roles` | 운영팀 직책 배정(acting에게만). 한 사람이 직책(임원·팀장) 하나까지 + 팀원 여럿. 직책은 운영팀 기수(`cohort`)와 함께 — 같은 직책은 기수마다 한 명 | portal | portal, dh, hr, nut 백엔드 | — |
| `people_directory` | 노션 People DB에서 동기화한 "신뢰 이메일" 원장. 가입 시 본인 확인용. 다른 앱이 사람을 가리킬 때 이 `id`를 FK로 쓴다(nut 청구인·환급 계좌·출석 기록) | portal | portal, dh, hr, nut 백엔드 | 이메일, 기수, 이름, 전화번호(`phone`. dh가 대외협력 메일의 팀장 연락처로 읽는다) |
| `signup_requests` | 가입 신청 + OTP 상태. 수명이 짧은 레코드 | portal | portal | 이메일, OTP 해시 |
| `member_events` | 회원 활동 기록(페이지 조회·성공한 저장 요청). 마스터만 회원 관리에서 본다. 180일 지난 행은 매일 지운다(§8 "삭제하지 않는다"의 예외) | portal | portal(마스터) | 회원별 접속 경로·시각 |
| `member_preferences` | 회원별 화면 설정 JSON(라이트·다크, 장식 테마). 폰·컴퓨터에서 같게 보이도록 계정에 둔다(`/api/v1/me/preferences`) | portal | portal | — |
| `app_settings` | 앱 전체 설정 한 줄씩(key → JSON). 지금은 `birthday-override`(마스터가 켠 생일 테마) | hr(생일 API) | hr | — |
| `idempotency_keys` | portal 쓰기 API의 멱등성 키 (§4.1) | portal | portal | — |

`core`는 어느 테이블도 브라우저에 직접 노출하지 않는다 (§6.6).

> `core`를 쓰는 CLI(`members:add` / `members:remove` / `members:sync` / `people:import`)는 전부 `apps/backend/scripts/portal/`에 있다 — 소유 도메인과 일치한다.

### dh — 소유자: dh

| 테이블 | 내용 | 프론트 직접 조회 |
|---|---|---|
| `target_quarters`, `outreach_target_quarter_changes` | 컨택 건의 목표 분기와 발송 전 목표 분기 이동 이력(append-only). 실제 발송 시기가 아니다 | 미정 |
| `companies`, `contacts`, `contact_endpoints`, `prelaunch_contacts` | 기업과 관계자(화면의 "상대 담당자". 직접 등록한 사람은 `contacts.phone`에 전화번호) | **예정** (§6) |
| `outreaches` | 컨택 건 (기업·수주 회차당 1건). 회차 연결 전의 과거 행은 `acquisition_round_id`가 NULL이다 | **예정** (§6) |
| `engagements`, `engagement_activities` | 컨택(기업과의 한 건의 논의)과 그 활동 기록(메모·미팅·통화·메일·단계 변경). 출처는 대협봇·인바운드·소개·재수주·기타. 대협봇 컨택은 발송된 outreach 한 건과 이어지고(`outreach_id` unique) `stage`가 NULL이면 outreach 결과로 단계를 계산한다. 참석자는 id 목록(`text[]`, 회원·상대 담당자)이다 | 아니오 |
| `acquisition_rounds`, `outreach_outcome_events` | 수주 회차(진행 중은 한 건, 수기 부분 unique 인덱스)와 수주 결과 변경 이력(append-only) | 아니오 |
| `review_assignment_batches`, `review_assignment_items` | 팀장이 확정한 배정 회차와 그 회차의 기업·담당자 스냅샷 | 아니오 |
| `outreach_insights` | 분기 회고: 답장이 온 곳의 특징. 배정 순서와 초안 예시에 쓴다 | 아니오 |
| `sales_settings` | 수주 관리 설정(팔로업 간격, 시즌 목표, 킥오프 날짜). `id="default"` 한 행 | 아니오 |
| `scheduled_sends` | 메일 보내기 예약(업무 하나에 하나, 보내면 지운다) | 아니오 |
| `mail_triage` | admin@ghsnu.com 받은편지함에서 수주 메일을 골라 슬랙에 올린 기록 | 아니오 (메일 내용) |
| `templates`, `message_draft_revisions` | 템플릿과 초안 리비전 | 미정 |
| `message_templates`, `message_template_versions` | 사람 검토 경로의 메일 양식과 수정 이력(버전은 append-only). 팀장·관리자가 설정 페이지에서 고친다 | 아니오 |
| `sent_messages`, `responses` | 발송 기록과 응답 확인 | 미정 |
| `past_projects` | 협업 프로젝트 이력(기업, 한줄 설명, Notion 원본, 진행 분기, 기술·산업 분류) + 수동 관리 필드(상태, 담당자, 관계자, 결과 링크, 수주 출처, version). 상태가 확인되지 않은 과거 행은 `status`가 NULL이다 | 미정 |
| `jobs` | 비동기 작업(발송 쪽) | 아니오 |
| `idempotency_keys` | 멱등성 키. `dh` 스키마 전용이며 portal 것과 별개다 (§4.1) | 아니오 |

#### 리스트업(기업 발견·판단·연락처)

| 테이블 | 내용 | 프론트 직접 조회 |
|---|---|---|
| `search_runs` | 탐색 실행. 소스·필터·한도는 생성 후 불변이라 Json 컬럼이다 | 미정 |
| `evidence` | 수집 근거. append-only이며 지우지 않는다 | 아니오 (출처 URL·발췌) |
| `company_researches`, `research_claims` | 기업 조사 버전과 그 안의 주장 | 미정 |
| `candidates` | 탐색별 기업 상태. `effective_fit`·`contact_status`·창구 카운터는 저장 컬럼이다 | 미정 |
| `fit_assessments`, `intervention_assessments` | 시스템의 적합 판단과 개입 영역별 평가 | 미정 |
| `human_fit_decisions` | 사람의 판단 이력. append-only | 미정 |
| `contact_option_assessments` | 조사 건별 연락 창구(`contacts`·`contact_endpoints`) 사용 가능 평가 | 아니오 (연락처) |
| `research_tasks` | 비동기 조사 작업. error는 재시도 필터를 위해 세 컬럼으로 펴뒀다 | 미정 |
| `ai_usage_events` | Gemini 호출별 토큰·검색 사용량(append-only). portal 관리자 비용 화면은 이 표를 직접 읽지 않고 `src/dh/lib/listup/aiUsage.ts`의 합계 함수만 쓴다 | 아니오 |
| `ai_usage_settings` | LLM 월 사용 한도(USD, NULL이면 제한 없음)와 50% 알림을 보낸 달. `id="dh"` 한 행만 쓴다. 관리자 [비용] 탭이 `aiUsage.ts`의 함수로 읽고 쓴다 | 아니오 |

#### 수집(Collection) — human review 파이프라인

| 테이블 | 내용 | 프론트 직접 조회 |
|---|---|---|
| `collection_sources` | 수집원 설정(종류·설정·파서 버전). `kind`는 `web_archive`\|`gmail`\|`public_api`. 인증 비밀은 넣지 않고 서버 환경에서 읽는다 | 미정 |
| `collection_intake_controls` | 대협봇 파이프라인 수도꼭지: 수집(`paused`)·자동 제외(`exclusion_paused`)·조사(`research_paused`, 하루 한도 `research_daily_limit`). `id="dh"` 한 행만 쓰며 개별 소스의 `enabled`와 별개다 | 아니오 |
| `collection_items` | 웹 아카이브 글 하나(또는 페이지 하나) 단위. `source_id`+`external_key`가 재실행 방지 키다 | 아니오 |
| `collected_companies` | 원문에서 뽑아낸 기업 1건과 한 줄 설명. 중복이어도 추출 사실은 남긴다 | 아니오 |
| `company_name_keys` | 같은 소스에서 재등장한 이름을 이미 저장된 기업에 연결하는 키 | 아니오 |
| `candidate_review_decisions` | 사람의 리뷰 판단 이력. 이전 결정을 덮어쓰지 않고 이어서 쌓는다 (append-only) | 미정 |

**`companies`의 컬럼 소유권은 둘로 나뉜다.** 발견 쪽은 `name`, `legal_name`, `aliases`, `website_url`, `canonical_domain`, `created_at`, `updated_at`만 읽고 쓴다. 발송 쪽은 `product`, `domain`, `name_en`(영문명. 프로젝트를 만들 때 적고 Slack 프로젝트 그룹·공개 소개 기본값에 쓴다), `email_domains`(이 기업 사람들이 메일에 쓰는 다른 도메인. 수주 메일함이 회신을 기업에 이을 때 쓰고, 처음 보는 도메인으로 이은 회신에서 배운다. 기업 정보 수정에서 사람도 고친다), `permanently_excluded*`, `is_prelaunch_only`, `version`, `pipeline_stage*`(기업 관리 보드에서 사람이 옮긴 퍼널 단계와 옮긴 사람·시각, NULL이면 자동 단계)를 쓴다. 서로 상대 영역을 건드리지 않는다. 예외: 기업 관리에서 사람이 기업명·별칭을 고치거나(`PATCH /companies/{id}`) 두 기업을 합칠 때(`POST /companies/{id}/merge`, 관리자·대외협력 팀장)는 `name`·`aliases`도 쓴다. 합치면 없어지는 기업의 이름이 남는 기업의 별칭으로 남는다. `product`·`domain`은 발견 단계에서 채울 수 없어 nullable이다.

**evidence 참조는 FK가 아니라 `text[]`다.** `research_claims.evidence_ids`, `candidates.discovery_evidence_ids`, `intervention_assessments.*_evidence_ids`, `contacts.evidence_ids`, `contact_endpoints.evidence_ids`가 그렇다. 구조가 같은 join 테이블 다섯 개를 만들 값이 없고 읽기는 항상 id 목록으로 한 번에 가져오기 때문이며, `evidence`가 append-only라 끊긴 참조가 생기지 않는다. **참조 무결성은 DB가 아니라 앱이 보장한다.**

`companies.aliases`의 GIN 인덱스(`companies_aliases_idx`)와 `companies.email_domains`의 GIN 인덱스(`companies_email_domains_idx`)는 Prisma 스키마로 표현할 수 없어 마이그레이션 SQL에 직접 썼다(§7.3). `prisma migrate diff`는 이 인덱스들을 지우려 하니 생성문을 그대로 붙여넣지 말 것.

"프론트 직접 조회" 칸은 실제로 열 때 **뷰 이름과 함께** 갱신한다. 프론트가 어느 데이터에 직접 닿는지가 곧 공격 표면이라, 이 칸이 보안 검토의 시작점이 된다.

### geo — 소유자: pr

AI 엔진(Claude·Gemini·Google AI 개요·네이버 AI 브리핑)에 GH 관련 질문을 던지고 답변을 모은 결과.
크롤러(gh-x-infocz)는 인포시즈 DB의 `ghsnu` 스키마에 쓰고, `scripts/geo/import_ghsnu.py`가
id를 그대로 이 스키마로 옮긴다(다시 돌려도 같은 결과). 앱 코드는 아직 읽지 않는다.

| 테이블 | 내용 | 프론트 직접 조회 |
|---|---|---|
| `queries` | 질문. `origin` seed(측정)·control(GH 이름 직접)·fanout(엔진이 내부 검색한 말, `parent_query_id`). `block`·`market`(지원자/기업)·`stage`·`anchor`·`focus`·`term`은 질문 설계 축 | 아니오 |
| `responses` | 답변 한 건(엔진·모델·회차 `batch`·반복 `run_no`). `gh_mentioned`/`gh_rank`는 크롤러 이름 매칭, `gh_label`은 Haiku 판정(서울대 GH인지·무엇으로 소개했는지) | 아니오 |
| `citations` | 답변이 단 인용 URL. `domain`·`is_self`(ghsnu.com·GH 공식 SNS)는 import 때 계산 | 아니오 |
| `response_fanouts` | 답변이 내부 검색에 쓴 말 | 아니오 |
| `entities`, `response_mentions` | 답변에서 찾는 이름(GH·경쟁 학회·서울대·파트너사·알럼나이 회사)과 답변별 언급·순위 | 아니오 |

모든 테이블이 생성 마이그레이션에서 RLS를 켰고 정책은 없다.

### nut — 소유자: nut

NUT 내부 운영팀의 재무·출석 데이터. `src/nut` API만 접근하며, 프론트에서
Supabase Data API로 직접 노출하지 않는다.

| 테이블 | 내용 | 프론트 직접 조회 |
|---|---|---|
| `finance_periods` | 운영팀 임기·회계연도와 예산/실제 합계 | 아니오 |
| `finance_buckets` | 비과세 수익·과세 수익·손금산입/불산입 비용·세금 bucket | 아니오 |
| `budget_nodes` | 엑셀 예산안의 대/중/소분류 | 아니오 |
| `budget_parameters` | 산출식에 사용하는 환경설정 변수 | 아니오 |
| `income_lines` | 진행안 수입 항목과 결산안 실제 수입. `carry_auto`면 잔금 줄 계획 금액을 지난 반기 예상 잔액에서 가져온다 | 아니오 |
| `income_placeholders` | 수입 계획의 더미 프로젝트(아직 이을 계약이 없을 때 숫자만). `group_name` = 프로젝트 수입 줄 이름 | 아니오 |
| `monthly_flows` | 월별 진행안·결산안 흐름 | 아니오 |
| `ledger_entries` | 회계 상세 행. `overseas`·`pay_method`는 직접 적은 행만 쓰고, 청구서에서 온 행은 청구서(`claims`) 값을 쓴다. 청구인은 `claimant_id`(→ `core.people_directory`), 명단에 없는 사람만 `claimant_name` | 아니오 |
| `accounting_details` | 프로젝트별·운영팀별 상세 회계 | 아니오 |
| `accounting_summaries` | 프로젝트별·운영팀별 요약 회계 | 아니오 |
| `tax_summaries` | 법인세·원천징수세·부가세 계산 결과 | 아니오 |
| `claims` | Slack 청구서 요청과 상태. 청구인은 `claimant_id`(→ `core.people_directory`), 명단에 없는 사람만 `claimant_name` | 아니오 |
| `project_contracts` | 프로젝트 계약(발생 기준). `past_project_id`로 `dh.past_projects`를 잇는다 | 아니오 |
| `tax_inputs` | 세금 탭 입력값과 배분 규칙(`rule:*`) | 아니오 |
| `refund_accounts` | 회원 환급 계좌. 총무·admin만. 주인은 `person_id`(→ `core.people_directory`, 한 사람 한 계좌). `name`·`cohort`는 명단에 없는 사람만 쓴다 | 아니오 (계좌) |
| `attendance_records`, `attendance_resets`, `attendance_settings` | 출석체크 기록, 벌점 초기화, 반기별 벌점·벌금 기준과 쿼터 기간. 기록의 사람은 `person_id`(→ `core.people_directory`), 명단에 없는 사람만 `name` | 아니오 |

RLS는 모든 테이블에 켜져 있고, 정책은 없다.
프론트 직접 조회를 열게 되면 `v_` 뷰와 `core.current_member_role()` 정책을 먼저 추가한다.

### hr — 소유자: hr

그핵드인(알럼나이 디렉토리)과 퀘스트 보관함·지원자 검토가 소유하는 테이블(`src/hr` API로만 접근).
회원 정보(`core.members`/`core.people_directory`)는 portal 소유를 읽기만 한다.

| 테이블 | 내용 | 프론트 직접 조회 |
|---|---|---|
| `profiles` | 그핵드인 프로필 원본(2026-12부터). 키는 Notion 페이지 ID. 승인된 수정은 Notion에 한 방향으로 복사한다 | 아니오 |
| `edit_requests` | 알럼나이 프로필 수정 승인 대기 큐(diff, 상태, 검토자) | 아니오 |
| `people_cache` | Notion 조회 결과 캐시(백서 본문 `whitepaper-body:<id>` 등) | 아니오 |
| `quest_drafts` | 앱에서 작성한 새 기수 퀘스트(기수·단계·트랙·유형·제목·마크다운 본문·첨부 경로·작성 중/완료). 첨부는 비공개 Storage 버킷 `hr-quest-files`의 `drafts/` 아래. 2026-12-01 추가 | 아니오 |
| `recruit_settings` | 지원자 검토(/hr/recruit) 기수별 설정: 서류·면접 비중, 단계별 평가 항목(JSON `[{id,name,max}]`). 가장 큰 기수가 지금 기수. 2026-12-03 추가 | 아니오 |
| `recruit_applicants` | recruit@ghsnu.com으로 지원한 사람(기수·메일 주소·이름). 기수+주소가 유일 | 아니오 |
| `recruit_mails` | 지원 메일 본문과 첨부 경로(Gmail 메시지 id 기준). 메일함을 지원 기간 뒤 지우므로 복사해 둔다. 첨부는 비공개 Storage 버킷 `hr-recruit-files` | 아니오 |
| `recruit_scores` | 채점자(`core.members`)별 지원자·단계(서류/면접) 항목 점수 JSON과 코멘트 | 아니오 |
| `recruit_interviews` | 면접 일정과 면접관(HR 팀장이 지원자마다 배정) | 아니오 |
| `recruit_forms` | 온라인 지원서(ghsnu.com/site/APPLY). 기수+인증한 메일 주소가 유일. `draft`는 쓰는 중인 내용, `submitted`는 마지막 제출 사본. 제출하면 `recruit_applicants`·`recruit_mails`(`message_id` = `form:<id>`)에도 넣는다. 개인정보(인적 사항·연락처). 기수 999는 미리보기 테스트. 2027-01-02 추가 | 아니오 |
| `recruit_form_files` | 지원서에 붙은 파일(칸마다 하나). 버킷 `hr-recruit-files`의 `<기수>/forms/` | 아니오 |
| `recruit_form_codes`, `recruit_form_sessions` | 지원서 이메일 인증 코드와 로그인 세션. 해시만 저장한다 | 아니오 |
| `tree_letters` | 19기 트리 꾸미기 편지(트리 주인 Notion 페이지 ID, 쓴 사람 `core.members`, 편지봉투/선물상자, 편지지, 본문, 트리 위 자리, 쓴 사람이 적은 서명 `signature`, 받는 사람이 연 시각 `opened_at`). 내용은 쓴 사람·마스터·받는 사람만 읽고, 받는 사람은 2027-01-16 18시 KST 전엔 하루에 한 통씩 연다. 지우면 `deleted_at`. 2026-12-17 추가 | 아니오 |
| `tree_decorations` | 19기 트리에 편지 없이 붙인 스티커(슬랙 커스텀 이모지·크리스마스 장식 키, 자리). 2026-12-17 추가 | 아니오 |

RLS는 모든 테이블에 켜져 있고, 정책은 없다.

### pr — 소유자: pr

| 테이블 | 내용 | 프론트 직접 조회 |
|---|---|---|
| `site_content` | 홈페이지(/site) 내용 전체를 JSON 문서 하나로(key `home`). 편집은 `/pr`(admin·acting), 보기는 로그인 없이 API로 | 아니오 |

### ghbot — 소유자: portal

| 테이블 | 내용 | 프론트 직접 조회 |
|---|---|---|
| `ghbot_access_tokens` | 예전에 발급한 MCP 접근 키(`ghbot_…`)의 해시. 새로 발급하지 않고, MCP가 기존 키를 대조할 때만 읽는다 | 아니오 |
| `oauth_entries` | MCP OAuth 상태(클라이언트 등록, 인가 코드, 토큰 해시). 원문 토큰은 저장하지 않는다 | 아니오 |

### 4.1 `idempotency_keys`는 앱마다 따로 만든다

예전에는 portal과 dh가 **같은 물리 테이블**을 공유했는데, 이건 설계가 아니라 사고에 가까웠다. 이 테이블은 공유 도메인 데이터가 아니라 **각 앱의 내부 구현 디테일**이다(재시도 요청을 걸러내는 용도). 소유자가 없는 테이블이었고, 두 앱의 키가 한 네임스페이스에 섞여서 우연히 같은 `Idempotency-Key`를 받으면 남의 응답을 돌려줄 수 있었다.

지금은 스키마마다 자기 테이블을 갖는다 — **`core.idempotency_keys`(portal용, Prisma 모델 `CoreIdempotencyKey`) / `dh.idempotency_keys`(`IdempotencyKey`)**. 다른 영역이 멱등성 키가 필요해지면 자기 스키마에 새로 만든다. 물리 테이블 이름은 `idempotency_keys`로 같고 스키마만 다르다(이게 multiSchema의 용도다).

---

## 5. `members` 특별 규칙

`members`는 모든 앱이 만지는 테이블이라 별도로 정한다.

### 5.1 무엇을 누가 하나

| 동작 | 누가 | 비고 |
|---|---|---|
| **읽기** (`findUnique` 등) | portal, dh, hr, nut **백엔드** 전부 | 요청마다 "이 사람이 명단에 있나"를 확인해야 하므로 직접 읽는다 |
| `role` 변경, `active` 변경, 행 생성·삭제 | **portal만** | 회원 관리 화면. dh/hr/nut은 이 코드를 아예 갖지 않는다 |
| `last_login_at`, `supabase_user_id` 갱신 | 모든 앱 | 단, **`packages/auth` 공유 코드를 통해서만** (§5.2) |
| 브라우저에서 직접 조회 | **아무도 안 함** | 자기 정보는 `GET /api/v1/me`로 받는다 (§6.6) |

읽기를 막지 않는 이유는, 모든 영역이 같은 서버(`apps/backend`)에 있어서 portal을 거쳐 읽을 이득이 없기 때문이다. 대신 읽는 방법은 `packages/auth` 하나로 모은다(§5.2).

### 5.2 인증 로직은 한 벌만 존재한다

예전에는 `apps/dh-backend/src/lib/auth.ts`와 `apps/portal-backend/src/lib/auth.ts`의 `getAuthenticatedMember()`가 거의 같은 코드로 복사돼 있었다. hr까지 만들면 세 벌이 됐을 것이다. "회원이 비활성화되면 세션도 끊는다" 같은 정책을 추가할 때 **한 군데를 빠뜨리면 그 앱에만 구멍이 남고, 세 파일이 비슷하게 생겨서 리뷰로 안 잡힌다.**

그래서 인증 진입점은 `packages/auth`에 **한 벌만** 둔다.

```
packages/auth/  ← getAuthenticatedMember() 원본 1벌
      ↑              ↑              ↑
src/portal      src/dh     src/hr, src/nut   (apps/backend 안의 도메인별 auth.ts)
```

도메인마다 다른 것 — `ApiError`(에러 코드 집합이 다르다), 거부 대상, 거부 문구 — 은 주입한다(Prisma 클라이언트는 이제 서버 전체가 하나다). 정책(검사 순서, 거부 조건, 최근 접속 갱신 시점)만 패키지가 갖는다.

```ts
// apps/backend/src/dh/lib/auth.ts — alumni는 대협봇 접근 불가 (src/nut도 같음)
export const getAuthenticatedMember = createGetAuthenticatedMember<Member>({
  findByEmail: (email) => prisma.member.findUnique({ where: { email } }),
  markLogin: (id, supabaseUserId) =>
    prisma.member.update({ where: { id }, data: { supabaseUserId, lastLoginAt: new Date() } }),
  toError: (code, message) => new ApiError(code, message),
  getSupabaseClient: getSupabaseAuthClient,
  deny: ["alumni"],
  messages: { /* 앱별 거부 문구 */ },
});

// apps/backend/src/portal/lib/auth.ts — deny 없음(src/hr도 같음). alumni도 /me로 자기 목적지를 알아야 한다.
```

**지켜야 하는 순서 계약이 하나 있다**: `deny`로 거부되는 계정이라도 최근 접속 기록은 **먼저** 남긴다. 관리자 명단 화면의 "최근 접속일"이 alumni에게도 의미 있으려면 그래야 한다. `packages/auth/src/member.test.ts`가 이 순서를 테스트로 고정해 뒀다.

**엄밀히 말하면 물리적 writer는 여전히 여럿이다**(영역마다 `auth.ts`가 `markLogin`을 넘긴다). 대신 **정책이 사는 곳을 하나로** 만들어서 실무 사고의 대부분을 막는 절충이다. 이 절충을 택했다는 걸 알고 쓴다 — 누군가 `packages/auth`를 우회해서 `prisma.member.update()`를 직접 부르면 규칙이 무너진다.

프론트가 테이블을 직접 조회하기 시작하면 **같은 권한 판정이 SQL 쪽에도 한 벌 생긴다.** 그쪽도 함수 하나로 모으는 게 §6.3이다.

### 5.3 `members`에 컬럼을 추가하고 싶을 때

dh나 hr이 자기 업무용 정보를 회원별로 저장하고 싶어도 **`core.members`에 컬럼을 추가하지 않는다.** 자기 스키마에 `member_id`를 참조하는 별도 테이블을 만든다.

```
core.members  ←─ 참조 ─  dh.member_preferences  (dh 소유)
              ←─ 참조 ─  hr.member_profiles     (hr 소유)
```

이렇게 하면 dh가 자기 컬럼을 마음대로 추가·삭제해도 portal·hr·nut은 영향받지 않는다. `core.members`는 **모든 앱이 의미를 합의한 필드만** 갖는다.

FK 방향은 항상 **업무 스키마 → core**다. `core`에서 `dh`나 `hr`을 참조하는 FK는 만들지 않는다 — 공유 영역이 특정 앱에 의존하게 되면 그 앱 없이는 core를 못 고친다.

---

## 6. 프론트엔드에서 테이블 직접 조회하기

프론트가 백엔드 API를 거치지 않고 `supabase.from()`으로 테이블을 직접 읽는 것은 **아직 하지 않는다**(§12). 열게 될 때를 위한 규칙이다. 나중에 붙이면 이미 노출된 테이블을 되돌려야 해서 훨씬 비싸다.

### 6.0 무엇이 달라지나

지금은 모든 DB 접근이 백엔드를 거친다.

```
브라우저 → 백엔드 API → Prisma → Postgres
           └─ getAuthenticatedMember()가 여기서 검사:
              ① 명단에 있나  ② active인가  ③ alumni 아닌가
```

직접 조회는 백엔드가 빠진다.

```
브라우저 → PostgREST(Data API) → Postgres
           └─ 백엔드가 없으므로 위 세 가지 검사를 아무도 안 한다
```

그래서 **그 검사를 DB 안에서 다시 해야 한다.** 그게 RLS(Row Level Security)다. 즉 직접 조회를 켜는 순간 **권한 판정이 TypeScript와 SQL 두 곳에 존재**하게 되고, 둘이 어긋나면 그게 곧 보안 구멍이다. 이 섹션의 규칙은 전부 그 두 벌을 어긋나지 않게 관리하기 위한 것이다.

### 6.1 읽기만 직접, 쓰기는 반드시 API

| | 프론트 직접 (`supabase.from()`) | 백엔드 API |
|---|---|---|
| **읽기** (SELECT) | 허용 — 단 §6.2~6.4를 지킨다 | 계속 허용 |
| **쓰기** (INSERT/UPDATE/DELETE) | **금지** | **필수** |

쓰기에는 업무 규칙이 붙어 있기 때문이다. 동시 수정 방지(`version` 비교), 멱등성 키 처리, 차수 규칙, 워크플로 단계 전이, 발송 스냅샷 기록 — 전부 앱 코드에 있는 규칙들이다. 이걸 RLS로 옮기는 건 사실상 불가능하고, 옮긴다 해도 업무 로직이 SQL에 흩어져서 아무도 못 고치는 상태가 된다.

**읽기만 빠른 길을 열고, 쓰기는 지금 구조 그대로 둔다.**

### 6.2 RLS를 안 켠 채 노출하면 그 테이블은 전 세계에 공개된다

가장 중요한 항목이다. Data API에 `dh` 스키마를 노출하는 순간:

- 그 스키마의 테이블은 **anon key만 있으면 누구나** PostgREST로 요청할 수 있다.
- anon key는 프론트 번들에 들어 있는 **공개된 값**이다. 비밀이 아니다.
- RLS를 켜지 않은 테이블은 **인터넷 전체에 공개된 것과 같다.**

그래서 다음을 규칙으로 못박는다.

> **노출한 스키마의 모든 테이블은 RLS를 켠다. RLS를 켜는 것은 테이블 생성 절차의 일부다 (§9.1).**

```sql
alter table dh.companies enable row level security;
```

**모든 테이블에 RLS가 켜져 있고 정책은 하나도 없다**(`20260923052424_enable_rls`, `20261231170000_enable_rls_rest`와
이후 테이블 생성 마이그레이션들). 즉 비특권 역할에는 전부 거부다. 아직 노출한
스키마가 없어서 지금 달라지는 동작은 없지만, 나중에 열 때 테이블 하나를 빠뜨려 생기는 사고를 미리 막는 것이다.
앱은 영향받지 않는다 — 접속 역할 `postgres`가 `rolbypassrls`이고 모든 테이블의 소유자다.

RLS를 켜면 기본이 **전부 거부**다. 정책(policy)을 명시적으로 추가한 것만 통과한다. 새 테이블이 실수로 열려 있는 상태가 되지 않는 게 핵심이다.

`packages/db`의 마이그레이션에 RLS 활성화와 정책을 **같이** 넣는다. 대시보드에서 손으로 켜면 마이그레이션 파일과 실제 DB가 어긋나고(§10), 새 환경에 배포할 때 재현되지 않는다.

### 6.3 권한 판정은 함수 하나로 모은다 (RLS판 `packages/auth`)

정책을 테이블마다 따로 쓰면 §5.2에서 막으려던 문제가 SQL 쪽에서 똑같이 반복된다. 판정 로직은 `core`의 함수 하나에 모으고, 정책은 그 함수만 부른다.

```sql
-- 현재 요청자의 role을 돌려준다. 명단에 없거나 비활성이면 null.
-- SECURITY DEFINER: 호출자에게 core 접근 권한이 없어도 이 함수 안에서는 읽을 수 있다
--                   → core 스키마를 노출하지 않고도 판정이 가능하다 (§6.6)
create or replace function core.current_member_role()
returns text
language sql
stable
security definer
set search_path = core, pg_temp
as $$
  select role::text
  from core.members
  where email = (auth.jwt() ->> 'email')
    and active
  limit 1
$$;
```

이메일을 키로 쓰는 이유는 `members.email`이 이 프로젝트의 실제 화이트리스트 키이기 때문이다(`getAuthenticatedMember`도 이메일로 조회한다). `supabase_user_id`는 첫 로그인 전까지 `null`이라 판정 키로 쓰면 신규 회원이 막힌다.

정책은 이 함수만 부른다. 백엔드의 `deny: ["alumni"]`와 같은 규칙이 SQL로 표현된 것이다.

```sql
-- dh는 admin·acting만. alumni는 대협봇 접근 불가 (백엔드 규칙과 동일)
create policy dh_read_for_staff on dh.companies
  for select to authenticated
  using (core.current_member_role() in ('admin', 'acting'));
```

**`packages/auth`의 정책을 바꾸면 이 함수도 같이 본다.** 둘은 같은 규칙의 두 가지 구현이다 — 한쪽만 고치면 어긋난다.

### 6.4 프론트가 읽는 건 테이블이 아니라 뷰

프론트에 테이블을 그대로 열지 않고 `v_` 뷰를 만들어 그것만 연다. 내부 컬럼을 바꿔도 뷰만 유지하면 프론트는 안 깨진다.

```sql
create view dh.v_company_list
with (security_invoker = true)   -- ★ 반드시 필요
as select id, name, product, domain, created_at
   from dh.companies
   where not permanently_excluded;
```

두 가지 이유가 있다.

1. **컬럼을 고를 수 있다.** `permanently_excluded_reason` 같은 내부 메모를 브라우저로 내보내지 않는다.
2. **테이블 구조를 바꿔도 프론트가 안 깨진다.** 뷰만 유지하면 된다.

`security_invoker = true`를 빼면 뷰가 **소유자 권한으로 실행돼서 밑에 깔린 테이블의 RLS를 통째로 우회한다.** RLS를 열심히 걸어놓고 뷰로 전부 무력화하는 흔한 사고다. Supabase의 Postgres 15+에서 지원하므로 항상 붙인다.

### 6.5 프론트에서 쓰는 법

`supabase-js`는 기본적으로 `public` 스키마를 본다. 다른 스키마는 명시해야 한다.

```ts
// apps/frontend (예시)
const { data, error } = await supabase
  .schema("dh")
  .from("v_company_list")
  .select("id, name, product, domain");
```

클라이언트를 만들 때 기본 스키마를 고정할 수도 있다.

```ts
export const dhDb = createClient(url, anonKey, { db: { schema: "dh" } });
```

repository 계층(예: `apps/frontend/src/dh/listup/review/liveRepository.ts`) 안에서만 호출한다 — 화면 컴포넌트가 `supabase.from()`을 직접 부르면, 나중에 API 경유로 되돌리거나 뷰 이름을 바꿀 때 전부 뒤져야 한다.

### 6.6 `core`는 노출하지 않는다

회원 명단·이메일·기수·OTP 해시는 브라우저에서 직접 조회할 수 있게 열지 않는다. Data API의 Exposed schemas에 `core`를 넣지 않는다.

- 로그인한 본인의 정보는 `GET /api/v1/me`(portal)로 받는다. 이미 있는 경로다.
- 회원 명단은 admin 화면에서 portal API로 받는다. 이미 있는 경로다.
- RLS 정책이 `core.members`를 읽어야 하는 건 §6.3의 `SECURITY DEFINER` 함수가 해결한다 — **스키마를 노출하지 않아도 함수 안에서는 읽힌다.**

`people_directory`는 특히 주의한다. 학회원 전체의 이름·기수·이메일이 들어 있어서, 노출되면 한 번의 요청으로 전부 빠져나간다.

### 6.7 테이블을 프론트에 여는 절차

1. 읽을 컬럼만 담은 `v_` 뷰를 만든다 (`security_invoker = true`)
2. 밑에 깔린 **모든** 테이블에 RLS를 켜고 정책을 건다 (§6.2, §6.3)
3. `authenticated` role에 `usage`/`select` 권한을 준다

   ```sql
   grant usage on schema dh to authenticated;
   grant select on dh.v_company_list to authenticated;
   ```

   RLS는 행을 거르는 것이고 `GRANT`는 테이블에 닿을 수 있는지다 — **둘 다 필요하다.**
4. Dashboard → Project Settings → API → **Exposed schemas**에 스키마를 추가한다
5. **로그아웃 상태에서, 그리고 alumni 계정으로** 요청을 날려 거부되는지 직접 확인한다
6. §4 딕셔너리의 "프론트 직접 조회" 칸에 뷰 이름을 적는다

5번을 건너뛰지 않는다. RLS는 걸었다고 믿기 쉽고, 틀렸을 때 조용히 성공하는 종류의 실수다.

---

## 7. 마이그레이션은 `packages/db`가 소유한다

### 7.1 구조

```
packages/db/
├── schema.prisma     ← DB 구조의 유일한 원본 (모든 스키마)
└── migrations/       ← 마이그레이션 = DB 이력

apps/backend          ← schema.prisma에서 Prisma Client만 생성 (src/generated/prisma)
```

| 구분 | `packages/db` | `apps/backend` |
|---|---|---|
| 실행하는 명령 | `db:status` / `db:deploy` / (리허설에만) `db:migrate` | `prisma generate`만 (`postinstall`, `db:generate`) |
| 마이그레이션 파일 | 있음 | **없음** |

### 7.2 앱 디렉토리에서 `migrate`를 돌리지 않는다

`apps/backend`에는 `db:migrate` 스크립트가 없다. 마이그레이션은 배포에 묶여 있지 않으므로, 새 컬럼을 읽는 코드를 push하기 **전에** `packages/db`에서 `db:deploy`로 적용한다(`apps/backend/README.md` 끝).

### 7.3 Prisma가 모르는 것들은 마이그레이션 SQL에 직접 쓴다

RLS 정책, 뷰, 함수, 부분 유니크 인덱스는 Prisma 스키마 문법으로 표현할 수 없다. 이것들은 `prisma migrate dev --create-only`로 빈 마이그레이션을 만든 뒤 SQL을 직접 써넣는다.

**대시보드에서 손으로 만들지 않는다.** 대시보드 변경은 마이그레이션 파일에 안 남아서, 나중에 DB를 다시 만들면 RLS 정책만 조용히 사라진다. 그 상태가 바로 §6.2의 "전 세계에 공개"다.

### 7.4 이력은 DB에 있다

어디까지 적용했는지는 DB 안의 `_prisma_migrations` 테이블이 갖고 있다. `packages/db`에서 `npm run db:status`가 "up to date"면 정상이다.

### 7.5 리셋 프롬프트가 뜨면 `y`를 누르지 않는다

`npm run db:migrate`(= `prisma migrate dev`)를 돌렸을 때 이런 창이 뜰 수 있다.

```
Drift detected: Your database schema is not in sync with your migration history.
We need to reset the "core, dh" schemas at "aws-0-ap-northeast-2.pooler.supabase.com"
Do you want to continue? All data will be lost. > (y/N)
```

**`y`를 누르면 `DROP SCHEMA ... CASCADE`가 실행된다.** 회원·기업·컨택·발송 이력이 전부 사라지고 마이그레이션이 처음부터 다시 실행돼 빈 테이블만 남는다. 개발용 DB를 따로 두지 않기로 했으므로(§12) 이 DB가 곧 운영 데이터다 — 되돌리는 방법은 백업 복원뿐이다.

이 프롬프트는 **레포의 마이그레이션 폴더 목록과 DB의 `_prisma_migrations` 기록이 어긋날 때** 뜬다. 2026-09-27에 실제로 겪었다: `nut` 스키마의 마이그레이션 세 개가 DB에는 적용돼 있는데 `packages/db/migrations`에는 없어서(다른 브랜치에만 있었다) Prisma가 이력이 갈라졌다고 판단했다. 원인은 마이그레이션 파일을 `packages/db`에 두지 않은 것이다 — **DB에 적용한 마이그레이션 파일은 반드시 `packages/db`에 있어야 하고, 그 폴더가 곧 DB 이력이다.**

떴을 때 할 일:

1. **`N`을 누른다.** 이 프롬프트는 어떤 경우에도 정답이 아니다.
2. `npm run db:status`로 무엇이 어긋났는지 본다. `The migrations from the database are not found locally`가 있으면 누군가의 마이그레이션 파일이 레포에 없는 것이다 — 그 브랜치를 찾아 main에 합친다(누구에게 알리는지는 §9.4).
3. 이미 만들어진 마이그레이션을 적용만 하려면 `npm run db:deploy`(= `prisma migrate deploy`)를 쓴다. deploy는 드리프트 검사도, 리셋도 하지 않고 미적용 마이그레이션만 순서대로 적용한다. DB에만 있는 이력은 경고만 남기고 넘어간다.

한 Postgres를 여러 앱이 나눠 쓰는 동안은(§2) `migrate dev`보다 **§7.3처럼 폴더를 직접 만들고 `db:deploy`로 적용하는 쪽이 안전하다** — 자기 스키마만 아는 `migrate dev`가 남의 테이블을 삭제 대상으로 볼 일이 없다.

---

## 8. 네이밍 규칙

Postgres 쪽 이름은 전부 `snake_case`다. Prisma 모델은 camelCase로 쓰고 `@map` / `@@map`으로 연결한다 (현재 코드가 이미 이 방식이다).

| 대상 | 규칙 | 예 |
|---|---|---|
| 테이블 | 소문자 복수형 | `outreaches`, `members` |
| 컬럼 | 소문자 단수 | `display_name`, `work_stage` |
| 외래 키 | `<대상단수>_id` | `company_id`, `owner_id` |
| 시각 컬럼 | `_at` 접미사, `timestamptz` | `created_at`, `last_login_at` |
| 불리언 | 형용사 또는 `is_`/`has_` | `active`, `is_prelaunch_only` |
| 뷰 | `v_` 접두사 | `v_company_list` |
| RLS 정책 | `<스키마>_<동작>_<대상>` | `dh_read_for_staff` |
| enum | 소문자 단수, 값도 소문자 | `role`, `work_stage` |

- **PK는 `cuid()` 문자열**로 통일한다. 정수 자동증가는 쓰지 않는다 — 브라우저에 ID가 그대로 노출되는 구조(§6)에서 추측 가능한 순번은 피하는 게 낫고, 현재 모든 테이블이 이미 `cuid()`라 일관성도 유지된다.
- **삭제는 기본적으로 하지 않는다.** `active` 같은 플래그로 비활성화한다 (현재 `members`가 이 방식이다). 다른 앱이 참조하던 행이 사라지면 그 앱에서 원인 모를 오류가 난다.
- enum 값은 **추가만** 한다. 값을 지우거나 이름을 바꾸는 건 저장된 데이터를 무효화하므로 §9.2의 절차를 탄다.

---

## 9. 테이블을 추가·변경하는 절차

### 9.1 자기 스키마에 테이블을 추가할 때

1. `packages/db/schema.prisma`에 모델 추가, `@@schema("dh")` 명시
2. `packages/db/migrations/<타임스탬프>_add_xxx/migration.sql`을 만든다(로컬 리허설 DB에서 `npm run db:migrate -- --create-only --name add_xxx`로 뽑거나 직접 쓴다, §7.5)
3. **같은 마이그레이션에 RLS 활성화를 추가한다** (§6.2)

   ```sql
   alter table dh.xxx enable row level security;
   ```

   프론트에 열 계획이 없어도 켠다. 나중에 스키마를 노출할 때 이 테이블 하나가 빠져 있으면 그게 구멍이 된다.
4. `npm run db:generate -w apps/backend`로 클라이언트 재생성
5. **§4 딕셔너리에 한 줄 추가**
6. PR (같은 스키마 안의 새 테이블이면 다른 앱 담당자 리뷰는 불필요)

### 9.2 공유 테이블(`core.*`)을 바꿀 때

읽는 앱이 여럿이므로 **한 번에 바꾸지 않는다.** 확장 후 축소(expand-contract) 방식으로 나눠 배포한다.

컬럼 이름을 `display_name` → `full_name`으로 바꾸는 경우:

```
1단계 (확장)    full_name 컬럼을 nullable로 추가            → 배포. 기존 앱 안 깨짐
2단계 (이중쓰기) 쓰는 코드가 두 컬럼 다 채우게 함             → 배포
3단계 (이전)    기존 데이터 복사, 읽는 앱들을 full_name으로 전환 → 앱마다 배포
4단계 (확인)    display_name을 읽는 코드가 없는지 확인
5단계 (축소)    display_name 삭제                          → 배포
```

번거로워 보이지만, 각 단계 사이에 어떤 코드가 아직 배포 전이어도 안 깨진다는 게 핵심이다. 마이그레이션은 백엔드 배포보다 먼저 적용하고(§7.2), 백엔드(Cloud Run)와 프론트(Vercel)도 따로 배포되며, 열려 있는 브라우저 탭은 옛 코드로 돈다. **DB와 모든 코드가 동시에 새것이 되는 순간이 없다.** 한 번에 rename하면 배포 순서에 따라 반드시 무언가는 깨진다.

- 1·2단계는 portal 담당자 리뷰만 받으면 된다.
- **5단계(삭제)는 `core.*`를 읽는 모든 앱 담당자의 확인**을 받는다.

### 9.3 프론트가 직접 읽는 테이블을 바꿀 때

브라우저에 배포된 코드는 **되돌릴 수 없다.** 사용자가 열어둔 탭은 옛 코드 그대로 돈다. 그래서 `v_` 뷰의 컬럼을 지우거나 이름을 바꾸는 건 §9.2와 같은 단계를 밟는다. 뷰에 컬럼을 **추가**하는 건 안전하다.

밑에 깔린 테이블은 뷰만 유지하면 자유롭게 바꿔도 된다 — 그게 뷰를 쓰는 이유다 (§6.4).

### 9.4 `core`를 바꿀 때 누구에게 알리나

`core`를 읽는 영역은 현재 portal·dh·hr·nut이다. **읽는 쪽이 누군지는 §4 딕셔너리의 "읽기" 칸이 정답이다.** 표가 최신이어야 이게 작동하므로 §0의 규칙이 중요하다.

`packages/db/`와 `packages/auth/`에는 GitHub `CODEOWNERS`로 리뷰어를 걸어두는 걸 권장한다 — 사람이 기억해서 리뷰를 요청하는 방식은 언젠가 반드시 빠진다.

---

## 10. 하면 안 되는 것

| 금지 | 이유 |
|---|---|
| **RLS를 안 켠 테이블이 있는 스키마를 Data API에 노출** | anon key는 공개된 값이라 그 테이블이 인터넷에 열린다 (§6.2) |
| **`core` 스키마를 Data API에 노출** | 학회원 전체 명단·이메일이 한 번에 빠져나간다 (§6.6) |
| **`security_invoker` 없는 뷰를 프론트에 노출** | 밑에 깔린 테이블의 RLS를 통째로 우회한다 (§6.4) |
| **프론트에서 직접 INSERT/UPDATE/DELETE** | 버전 검사·멱등성·업무 규칙을 전부 건너뛴다 (§6.1) |
| RLS 정책·뷰·함수를 대시보드에서 손으로 만들기 | 마이그레이션에 안 남아서 DB를 재생성하면 조용히 사라진다 (§7.3) |
| `public` 스키마에 새 테이블 만들기 | 소유자가 불분명하고, Data API 기본 노출 대상이다 |
| `apps/backend` 안에서 `prisma migrate` 실행 | 마이그레이션 이력은 `packages/db`에만 있다 (§7.2) |
| 드리프트를 `migrate dev`의 리셋으로 "해결" | `All data will be lost` 프롬프트다. `N`을 누르고 §7.5를 따른다 |
| `prisma db push` | 마이그레이션 이력 없이 DB를 바꾼다. 무엇이 왜 바뀌었는지 기록이 안 남는다 |
| `packages/auth`를 우회한 `member.update()` | 인증 정책이 다시 여러 벌이 된다 (§5.2) |
| `core.members`에 앱 전용 컬럼 추가 | 자기 스키마의 별도 테이블로 (§5.3) |
| `core` → `dh`/`hr` 방향 외래 키 | 공유 영역이 특정 앱에 의존하게 된다 (§5.3) |
| 운영 DB에 수동 SQL로 구조 변경 | 마이그레이션 파일과 실제 DB가 어긋나고(drift), 다음 배포가 예측 불가능해진다 |
| `service_role` 키를 프론트에 넣기 | RLS를 전부 무시하는 키다. 백엔드 환경변수로만 쓴다 |

---

## 11. 실제 설정 방법

### 11.1 Prisma에서 스키마 나누기

Prisma 5에서 `multiSchema`는 preview 기능이라 명시적으로 켠다. `packages/db/schema.prisma`가 모든 스키마를 나열한다.

```prisma
generator client {
  provider        = "prisma-client-js"
  previewFeatures = ["multiSchema"]
  output          = "../../apps/backend/src/generated/prisma"
}

datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")
  directUrl = env("DIRECT_URL")
  schemas   = ["core", "dh", "ghbot", "hr", "nut", "pr"]
}

model Member {
  id    String @id @default(cuid())
  email String @unique
  // ...
  @@map("members")
  @@schema("core")   // ← 소속 스키마
}

enum Role {
  admin
  acting
  alumni
  @@schema("core")   // ← enum에도 필요하다. 빠뜨리기 쉬움
}
```

새 스키마를 만들면 `schemas` 목록에도 넣는다.

### 11.2 접속 문자열

`_prisma_migrations` 테이블은 접속 문자열의 `schema` 파라미터가 가리키는 스키마에 생긴다. `packages/db`는 기본값(`public`)을 쓰고, 이 테이블 하나만 `public`에 남는다 — Prisma가 관리하는 것이라 §10의 "public에 테이블 만들지 않기"의 예외로 둔다. Data API에 `public`을 노출하지 않으므로 외부에서 보이지는 않는다.

`DATABASE_URL`(포트 6543, transaction pooler)은 앱이, `DIRECT_URL`(포트 5432, session pooler)은 `prisma migrate`가 쓴다. `apps/backend/.env.example`, `packages/db/.env.example`의 설명을 참고한다.

### 11.3 앱별 DB 계정 분리 — 아직 안 함

**백엔드는 `postgres` 계정 하나로 접속한다.** 즉 §3의 소유권 규칙은 백엔드 쪽에서는 **문서로만 지켜지고 권한으로 강제되지 않는다.** `src/hr` 코드가 `dh.companies`를 SELECT해도 DB는 막지 않는다. 앱별 DB 계정을 나누려면 백엔드도 영역별 연결을 따로 가져야 한다.

진짜로 강제하려면 앱별 DB role을 만들고 GRANT를 나눠야 한다.

```sql
-- 예시 (아직 적용 안 함)
CREATE ROLE hr_app LOGIN PASSWORD '...';
GRANT USAGE ON SCHEMA hr TO hr_app;
GRANT ALL ON ALL TABLES IN SCHEMA hr TO hr_app;
GRANT USAGE ON SCHEMA core TO hr_app;
GRANT SELECT ON ALL TABLES IN SCHEMA core TO hr_app;   -- 읽기만
-- dh 스키마는 아예 GRANT하지 않는다 → 접근 불가
```

세 명이 만드는 지금 규모에서는 문서 규칙으로 충분하다고 보지만, **팀이 커지거나 외부 기여자가 생기면 이걸 먼저 한다.**

다만 **프론트 직접 조회(§6)는 사정이 다르다.** 거기는 브라우저가 `authenticated` role로 붙기 때문에 RLS와 GRANT가 유일한 방어선이고, 문서 규칙으로 대신할 수 없다. §6의 항목들은 "나중에"가 아니라 노출과 동시에 적용한다.

---

## 12. 적용 현황과 남은 과제

| 항목 | 상태 |
|---|---|
| `packages/db`로 마이그레이션 이전, 스키마 분리 | ✅ 완료 (2026-09-23) |
| `idempotency_keys` 앱별 분리 | ✅ 완료 (2026-09-23) |
| `packages/auth` 공유 인증 | ✅ 완료 — 정책 1벌 + 테스트 |
| `core` 쓰기 CLI를 portal로 이전 | ✅ 완료 — `members:add`/`members:remove`/`members:sync`/`people:import` |
| 테이블 RLS 활성화 (§6.2) | ✅ 완료 — 앱 스키마의 모든 테이블(2026-12-11, `20261231170000_enable_rls_rest`) |
| `core.current_member_role()` 함수 (§6.3) | ❌ 프론트 직접 조회 시작 시 필요 |
| 프론트용 `v_` 뷰 + Data API 노출 (§6.7) | ❌ 하지 않음 |
| 앱별 DB role 분리 (GRANT) | ❌ 전부 `postgres` 계정 (§11.3 — 당장은 안 함) |
| `CODEOWNERS`로 리뷰어 강제 | ❌ |

### 개발용 DB를 따로 두지 않는다 (결정)

Supabase 무료 플랜의 프로젝트 한도를 이미 다 써서, **개발과 운영이 같은 프로젝트·같은 DB를 본다.** 별도 개발 프로젝트는 만들지 않기로 했다.

대신 위험한 작업(스키마 분리처럼 전체 테이블을 옮기는 마이그레이션) 전에는 이렇게 한다.

1. **백업을 먼저 받는다.** `pg_dump`(또는 `supabase db dump`)로 스키마+데이터를 파일로 내려둔다. 이게 유일한 되돌리기 수단이다.
2. **로컬 Postgres에서 먼저 돌려본다.** Docker로 빈 Postgres를 띄우고 마이그레이션 전체를 적용해본다. Prisma는 어떤 Postgres에도 붙으므로 Supabase 프로젝트가 필요 없고, 비용도 슬롯도 들지 않는다.
3. **운영에는 검증된 마이그레이션만 `migrate deploy`로 적용한다.** 운영 DB에 대고 `migrate dev`를 돌리지 않는다 — 이 명령은 drift를 감지하면 DB를 초기화하려 든다.

### 미정 사항

- **프론트 직접 조회의 적용 범위** — 연다면 읽기 위주 화면부터. 어느 뷰를 여는지는 §4 딕셔너리의 "프론트 직접 조회" 칸으로 관리한다.
