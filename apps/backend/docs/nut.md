# nut 도메인 (NUT 재무·출석)

`/nut` 재무 화면의 API. 코드는 `src/nut`, 라우트는 `app/api/v1/finance/*`·`app/api/v1/attendance*`, Slack 워크플로 수신은 `app/api/slack/events`. 화면은 [apps/frontend/README.md](../../frontend/README.md). 실행·환경 변수·배포는 [apps/backend/README.md](../README.md).

공유 Supabase 세션을 검증하고 `admin`·`acting`만 통과시킨다(`src/nut/lib/auth.ts`가 `alumni`를 403). 보기(GET)는 NUT 회원 전원, 그 밖의 쓰기는 admin·총무만이다(`src/nut/lib/apiHandler.ts` 한 곳에서 판단). 데이터는 `nut` 스키마.

## 라우트

모두 `Authorization: Bearer <Supabase access token>` 필요(없으면 401).

- `GET /api/v1/ping` — 로그인한 회원(`{ ok, app, member: { id, displayName, role } }`). 사이드 패널·사이드바 접근 카드가 쓴다.
- `GET /api/v1/finance/overview` — 반기 재무 스냅샷: 진행안 예산, 결산안 실제, 잔액/차이, 거래 내역, 수입 줄.
- `POST /api/v1/finance/periods` — 새 반기 시작. 이전 반기의 예산 구조·변수·운영팀을 복사한다.
- `POST/PATCH/DELETE /api/v1/finance/budget-nodes`, `/parameters`, `/ledger`, `/income-lines`, `/income-placeholders`(계약이 아직 없는 더미 프로젝트), `/accounting`(프로젝트·운영팀 예산)
- `GET /api/v1/finance/budget-export?period=2026-2h` — 예산안 엑셀(`GH_<반기 이름>_예산안.xlsx`).
- `PATCH /api/v1/finance/claims` — 청구서 승인·반려·지급, 결제 수단 고치기. 청구서는 Slack 워크플로로 들어온다(아래).
- `GET/POST/PATCH/DELETE /api/v1/finance/refund-accounts` — 회원 환급 계좌. 보기도 총무·admin만.
- `GET/POST /api/v1/finance/tax?fy=2026` — 세금 탭(회계연도 2025-12-01 ~ 2026-11-30). 입력값은 `tax_inputs`.
- `POST/PATCH/DELETE/PUT /api/v1/finance/contracts`, `GET /contracts/projects`, `POST /contracts/receipt`(대금 분기), `POST /contracts/timing`(부가세·인건비 분기) — 프로젝트 계약(공급가액·유형·청구 일정·이은 거래 `ledgerIds`). `PUT { key, value }`는 배분 규칙(`rule:share:<type>`·`rule:withholding-rate`, null이면 기본값). 발생 기준 vs 현금 기준: [nut-contracts.md](./nut-contracts.md).
- `GET/POST/PATCH/DELETE /api/v1/attendance` — 출석체크 기록과 사람별 벌점·벌금(`src/nut/lib/attendance.ts`). GET은 NUT 회원 전원, 쓰기는 회장단(`president`·`vice_president`)·총무·admin만.
- `POST/DELETE /api/v1/attendance/resets` — 벌점 초기화(분기마다). POST `{ through }`까지의 기록을 합계에서 빼고(기록은 남는다), DELETE는 가장 최근 초기화를 되돌린다.
- `PATCH /api/v1/attendance/rules` — 반기별 벌점·벌금 기준 한 칸(`<규칙 id>.points`·`<규칙 id>.fine`·`session-minutes`). 저장 안 한 값은 벌점벌금 시트의 기본값(`DEFAULT_RULES`).
- `PATCH /api/v1/attendance/quarters` — 쿼터 기간(벌금 기간) `{ quarter, start }` 또는 `{ quarter, end }`. 쿼터는 끝 날짜만 저장하고(`attendance_settings`의 period_id `quarters`, key `26-3Q.end`, value `20261003`) 시작은 앞 쿼터 끝 다음 날이라 빈틈·겹침이 없다. 저장 안 한 쿼터는 `DEFAULT_QUARTER_ENDS`, 그다음 기본 규칙(1Q 4/15·2Q 6/30·3Q 10/3·4Q 12/31 — 방학 쿼터는 에듀세션까지).

### 출석체크 Slack 연결

#출석체크의 그핵드인 봇 버튼이 기본이다(`src/nut/lib/rollCallSlack.ts`, 수신점 `/api/slack/ghedin/interactions`). 그룹 선택지를 `@gh`와 이번 쿼터 프로젝트에서 읽는다. 아래는 예전 워크플로 방식이다.

'출석핑' 워크플로의 시트 단계 두 개를 GH NUT 앱의 커스텀 단계로 바꾼다(`slack-app/manifest.json`, `cd slack-app && slack install --app A0C802VMHK2`로 반영):

- 출석체크 양식 다음: **NUT에 출석 기록**(`record_roll_call`) — 프로젝트명과 네 명단(사유결석·사유지각·무단결석·무단지각)을 넣는다. 사유는 일단 벌점 없음으로 들어가고, 부분 사유는 화면에서 고친다.
- '몇 분 늦으셨나요?' 양식 다음: **NUT에 지각 시간 기록**(`record_late_arrival`) — 늦은 사람(버튼 누른 사람)과 분. 그날 그 사람의 결석·지각 기록에 시간을 채우고, 없으면 무단지각으로 만든다.

이름은 환급 계좌 명단에서 Slack 이메일로 찾는다. 날짜는 실행한 날(한국 시간)이다.

### 청구서 Slack 연결

청구서 워크플로의 **NUT에 청구서 등록**(`register_nut_claim`) 단계에 두 칸을 더 넣는다(둘 다 선택):

- `biz_card` — 양식의 '청구 종류?' 드롭다운. '학회카드 사용 후 내용 기록'(또는 '법인'·`true`)이면 법인카드(`prepaid: false`, 돌려줄 돈 없음), '개인카드 혹은 계좌이체 후 청구'거나 비우면 개인 카드(`prepaid: true`, 영수증 필요). 잘못 들어온 건 청구서 탭의 카드 칩을 눌러 바꾼다.
- `thread_link` — 영수증이 있는 Slack 메시지 링크. 이 단계 앞의 '메시지 보내기' 단계 출력인 '메시지 링크'를 넣는다. `https://*.slack.com/` 링크만 저장한다.

청구서·거래 내역·세금 탭의 '분류 확인'에 결제 수단과 스레드 링크가 보이고, 세금 탭에서 법인카드/개인 카드로 거를 수 있다.

## 예산 계산

- 예산 항목의 `billing`: `every`(매 반기), `spring`/`fall`(1–6월/7–12월에 시작하는 반기에만 센다. 아니면 `budget`은 0이고 `amount`는 항목 값 그대로), `once`(`POST /periods`가 복사하지 않음).
- 새 반기는 시작 잔액 0으로 시작하고, 지난 반기 잔액은 '잔금' 수입 줄로 들어온다. 반기가 시작돼 거래 내역이 생기기 전까지 `carriedCash`는 지난 반기 잔액이다.
- 반기 예산은 겹친다. 거래·청구서의 `period_id`는 날짜가 아니라 어느 예산인지다. 잔금 줄이 자동 연동(`carry_auto`)이고 손으로 적은 잔금 수입이 없으면, 새 반기의 `currentCash`는 지난 반기 돈까지 합친 통장 잔액이고 `overlap.toPay`·`overlap.toCome`이 지난 반기 예산에서 더 나갈 돈·더 들어올 돈이다(`getFinanceOverview`의 overlap). 세금 탭의 회계연도 말 잔액(`cashAt`)도 같은 규칙이다.
- 쓰기가 성공하면 새로 계산한 `FinanceOverview`를 돌려준다. `remaining` = `budget - actual`, `variance` = `actual - budget`(지출 차이가 양수면 초과).

```sh
curl http://localhost:3000/api/v1/finance/overview -H "Authorization: Bearer <token>"
```

## 스키마 변경

`packages/db/schema.prisma`에 `@@schema("nut")` 모델을 추가하고 `packages/db`에서 마이그레이션한 뒤 `npm run db:generate -w apps/backend`. `apps/backend`에서 `prisma migrate`를 돌리지 않는다.
