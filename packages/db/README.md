# @dhbot/db — DB 구조의 원본

`admin.ghsnu.com` 백엔드(`apps/backend`의 portal·dh·hr·nut·pr)가 공유하는 Supabase Postgres의 **스키마와 마이그레이션을 소유하는 패키지**입니다. 앱이 import하는 코드는 없습니다 — 마이그레이션을 만들고 적용할 때만 쓰는 도구 패키지입니다.

**작업 전에 [DB 공유 규칙](../../docs/db/conventions.md)을 반드시 읽어주세요.** 어느 테이블이 어느 앱 소유이고, 테이블을 추가·변경할 때 어떤 절차를 밟는지가 거기 있습니다.

## 스키마와 Prisma Client

- `schema.prisma`가 DB 구조의 유일한 원본입니다. 스키마는 `core`·`dh`·`ghbot`·`hr`·`nut`·`pr`.
- Prisma Client는 `apps/backend`의 `postinstall`(또는 `npm run db:generate -w apps/backend`)이 이 파일에서 `apps/backend/src/generated/prisma`로 생성합니다. 이 패키지의 스크립트는 `--skip-generate`로 돕니다.
- **마이그레이션은 여기서만 만든다. `apps/backend`에서 `prisma migrate`를 실행하지 마세요.**

## 설정

```sh
cp .env.example .env.local   # 값은 apps/backend/.env.local과 같은 Supabase 프로젝트
npm install
```

## 명령

| 명령 | 용도 |
|---|---|
| `npm run db:status` | 어디까지 적용됐는지 확인 |
| `npm run db:migrate` | 새 마이그레이션 생성·적용. **로컬 리허설 전용** |
| `npm run db:deploy` | 기존 마이그레이션만 적용. **운영은 이것만** |
| `npm run db:validate` | 스키마 문법 검증 (DB 연결 불필요) |

`db:migrate`(= `migrate dev`)는 drift를 감지하면 DB를 초기화하려 듭니다. 운영 DB에는 절대 쓰지 마세요.

## 운영 DB를 바꾸기 전에

개발용 Supabase 프로젝트가 따로 없습니다(무료 플랜 한도). 즉 **운영 DB가 유일한 DB입니다.** 위험한 마이그레이션은 이 순서로 합니다.

1. `pg_dump`로 백업을 받는다
2. 로컬 Postgres에 복원해서 `db:migrate`로 리허설한다
3. 검증되면 운영에 `db:deploy`로만 적용한다

자세한 절차는 [conventions.md §12](../../docs/db/conventions.md)에 있습니다.

## Prisma가 모르는 것

RLS 정책, 뷰, 함수, 부분 유니크 인덱스는 Prisma 스키마 문법으로 표현할 수 없습니다. `prisma migrate dev --create-only`로 빈 마이그레이션을 만든 뒤 SQL을 직접 써넣으세요.

**대시보드에서 손으로 만들지 마세요.** 마이그레이션 파일에 안 남아서 DB를 다시 만들면 조용히 사라집니다.
