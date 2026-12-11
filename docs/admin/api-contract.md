# 대협(dh) API 공통 규약

`apps/backend`의 dh 도메인(`src/dh`)이 내려주는 응답의 공통 규약이다. 라우트별 내용은 [백엔드 dh 문서](../../apps/backend/docs/dh.md)와 `apps/backend/app/api/v1/` 아래 코드에 있다.

> 설계 근거는 [리스트업 명세 v0.4](listup/spec-v0.4.md)다. 코드 주석의 `v0.4 §…`가 이 문서를 가리킨다.
>
> v0.4 §8.3이 "v0.1 응답 봉투와 기존 대협봇 응답 봉투를 표기법 변경에 편승해 통합하지 않는다"고 정했다. 한때 하나로 합쳤다가 되돌렸으니 **다시 합치지 말 것.**

## 1. 공통 규약

- JSON 키는 **camelCase**. 요청 본문·응답 본문·쿼리 파라미터 모두 해당한다.
- **enum 값은 snake_case다.** 바뀌는 건 키뿐이다: `{ "effectiveFit": "not_assessed" }`, `{ "type": "company_discovery" }`.
- DB 컬럼은 snake_case이고, 변환은 Prisma와 serializer가 맡는다(`docs/db/conventions.md` §8).
- 모든 ID는 CUID 형식의 불투명 문자열이다. UUID 형식을 가정하지 않는다.
- 시각은 UTC ISO 8601 문자열. null은 생략하지 않고 명시적으로 내려준다.
- 인증은 `Authorization: Bearer <supabase access token>`. `alumni` 역할은 dh 접근이 막혀 있다.
- 이력·작업을 만드는 쓰기 요청에는 `Idempotency-Key` 헤더가 필요하다(`src/dh/lib/idempotency.ts`). 같은 키에 다른 경로·본문이면 `IDEMPOTENCY_CONFLICT`.
- 동시 수정이 있는 리소스는 기대 버전을 같이 보낸다(`expectedVersion` 또는 `expectedRevision`).
- 목록은 `limit` 기본 20·최대 100이고 `cursor`는 서버가 발급하는 불투명 문자열이다.

### 성공 응답 — 봉투가 둘이다

기능마다 포장이 다르다(v0.4 §6.1). 프론트 API 계층에서 정규화한다.

```jsonc
// 리스트업 봉투 — withListupApiHandler (src/dh/lib/listup/)
// search-runs, candidates, tasks, target-quarters, company-research, evidence,
// acquisition-rounds, review-*, contact-history, collaboration-history, pipeline 등 새로 만든 라우트
{ "data": { "id": "clx...", "effectiveFit": "not_assessed" } }
{ "data": [ ... ], "page": { "nextCursor": "Y2x4...", "hasMore": true } }

// 발송 봉투 — withApiHandler (src/dh/lib/)
// outreaches, drafts, sends, members, template-bindings, search-options 등 초기 라우트
{ "data": { ... }, "requestId": "dc5f19a1-..." }
{ "data": { "items": [ ... ], "nextCursor": null }, "requestId": "dc5f19a1-..." }
```

리스트업 봉투는 성공에 `requestId`가 없다(오류 안에만 있다). 새 라우트는 리스트업 봉투를 쓴다.

### 오류 응답 — 역시 둘이다

```jsonc
// 리스트업: details, requestId가 error 안
{ "error": { "code": "FIT_REQUIRED", "message": "...",
             "details": { "effectiveFit": "pending" }, "requestId": "..." } }

// 발송: fieldErrors·retryable, requestId가 바깥
{ "error": { "code": "VALIDATION_ERROR", "message": "...",
             "fieldErrors": { "limit": "1 이상의 정수" }, "retryable": false },
  "requestId": "..." }
```

오류 "값"(코드 표)은 `src/dh/lib/errors.ts` 한 벌을 같이 쓰고, 봉투만 `src/dh/lib/listup/errors.ts`와 나뉜다.

## 2. 오류 코드

전체 목록과 HTTP 상태는 `src/dh/lib/errors.ts`의 `ErrorCode`·`STATUS_BY_CODE`가 원본이다. 자주 보는 것:

| 코드 | HTTP | 의미 |
|---|---|---|
| `UNAUTHENTICATED` | 401 | 토큰이 없거나 유효하지 않음 |
| `FORBIDDEN` | 403 | 권한 없음 |
| `OWNER_CONFLICT` | 403 | 다른 사람에게 배정된 후보 |
| `NOT_FOUND` | 404 | 리소스 없음 또는 접근 불가 |
| `REVISION_CONFLICT` | 409 | **조사 기록**(`expectedRevision`) 불일치 |
| `VERSION_CONFLICT` | 409 | **컨택 건·기업**(`expectedVersion`) 불일치 |
| `IDEMPOTENCY_CONFLICT` | 409 | 같은 키에 다른 경로·다른 본문 |
| `INVALID_STATE` · `STATE_CONFLICT` | 409 | 지금 상태에서 허용되지 않는 동작 |
| `ROUND_CLOSED` · `ROUND_CHANGED` · `NO_ACTIVE_ROUND` | 409 | 수주 회차가 끝났거나 바뀌었거나 없음 |
| `ALREADY_EXISTS` | 409 | 유일해야 하는 값의 중복(목표 분기 등) |
| `TEMPLATE_NOT_CONNECTED` | 409 | 경로별 지정 템플릿 미연결 |
| `VALIDATION_ERROR` | 422 | 필드·쿼리·커서 제약 위반 |
| `UNSUPPORTED_SOURCE` | 422 | 지원하지 않는 탐색 소스 |
| `RATE_LIMITED` | 429 | 요청 한도 초과 |
| `INTERNAL_ERROR` | 500 | 서버 내부 오류 |
| `SERVICE_UNAVAILABLE` | 503 | 일시적으로 접수 불가 |

**400 코드는 없다.** 잘못된 필드·쿼리 값·커서는 전부 422 `VALIDATION_ERROR`다.

## 3. 권한 (P-23)

**조회는 누구에게나 열려 있고, 변경만 담당자로 제한한다.** 구현은 `src/dh/lib/permissions.ts`다.

- 팀원은 본인 담당 업무만 변경한다. 타인 업무는 조회만 가능하다.
- 팀장은 전체를 변경한다. 팀장은 `admin` 계정, 또는 운영 직책 `external_lead`(대외협력 팀장)인 `acting` 회원이다.
- 담당자 판정: 컨택 건이 있으면 `Outreach.ownerId`, 아직 조사 단계면 원발견 배치의 `SearchRun.assignedMemberId`.
- 담당자를 모르는 과거 행은 소유권을 추정하지 않고 팀장만 변경한다.
- 권한 없는 단건 변경은 **403 `FORBIDDEN`**. 벌크는 항목별로 거절한다.
- 역할·사용자 ID는 서버가 인증 정보에서만 읽는다. 요청 본문의 `role`·`ownerId`로 권한을 얻거나 담당자를 덮어쓸 수 없다.
- 응답의 `allowedActions`는 UI 안내일 뿐이다. 변경 요청마다 서버가 다시 확인한다.

`src/dh/lib/auth.ts`의 capability 표는 **역할** 축이라 이 규칙과 별개이며 어느 라우트에도 연결돼 있지 않다.

## 4. 동시 수정

- 컨택 건·기업은 `version` 컬럼을 쓰고 요청에 `expectedVersion`을 보낸다. 어긋나면 `VERSION_CONFLICT`.
- 리스트업 후보(조사 기록)는 `revision` 컬럼을 쓰고 `expectedRevision`을 보낸다. 어긋나면 `REVISION_CONFLICT`.
- 클라이언트는 최신 상세를 다시 읽고, 사람의 변경을 임의로 덮어쓰지 않는다. 판정은 `src/dh/lib/revision.ts`.

## 5. 분기

- 차수(cycle)는 없다. 목표 분기는 `target_quarters`(`year`·`quarter` 정수)다. `GET /target-quarters`(최근 분기부터), `POST /target-quarters` `{ "year": 2026, "quarter": 4 }`. 이미 있으면 `ALREADY_EXISTS`.
- 목표 분기는 **담당자가 고른다** — 달력에서 계산하지 않는다.
- 진행 중인 수주 회차(`acquisition-rounds`)가 분기를 하나 들고 있다. 회차 규칙은 [백엔드 dh 문서](../../apps/backend/docs/dh.md)의 "수주 회차" 절.
