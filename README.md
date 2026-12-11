# admin

`admin.ghsnu.com` 통합 어드민 포털(로그인·회원 관리, 대외협력 `/dh`, 그핵드인 `/hr`, NUT `/nut`, 홈페이지 편집 `/pr`, 슬랙 백업 `/slack`)의 모노레포입니다. 배포 단위는 두 개입니다.

- **프론트 — `admin.ghsnu.com`, Vercel 프로젝트 하나**(`apps/frontend`, 루트 `vercel.json`). 모든 화면이 라우터 하나를 쓰는 단일 SPA라 화면 간 이동에 새로고침이 없습니다. `main`에 머지하면 자동 배포됩니다.
- **백엔드 — `admin-backend-ebyvikzkma-du.a.run.app`, Cloud Run 서비스 하나**(`apps/backend`, 루트 `Dockerfile`, `.github/workflows/deploy-backend.yml`). 모든 API가 `/api/...` 아래에 있습니다.

공유 디자인 토큰·스타일은 `packages/ui-shell`, 인증 헬퍼는 `packages/auth`, DB 스키마·마이그레이션(Supabase Postgres, Prisma)은 `packages/db`에 있습니다. 화면을 만들거나 고치기 전에 [style.md](style.md)를 읽습니다.

- [프론트 실행·배포](apps/frontend/README.md)
- [백엔드 실행·배포](apps/backend/README.md)
- 백엔드 도메인별 안내: [포털](apps/backend/docs/portal.md) · [대협](apps/backend/docs/dh.md) · [그핵드인](apps/backend/docs/hr.md) · [NUT](apps/backend/docs/nut.md)
- [공유 UI 패키지](packages/ui-shell/README.md)
- [DB 패키지(스키마·마이그레이션 원본)](packages/db/README.md)
- [라우팅 구조 — 화면·API 주소와 새 화면 추가 순서](docs/admin/routing.md)
- [DB 공유 규칙 — 스키마 작업 전 필독](docs/db/conventions.md)
- [그 밖의 문서(대협 API 규약, 리스트업 업무 규칙)](docs/admin/README.md)

[Slack 봇 시절 구현](https://github.com/growthhackerssnu/dhbot/tree/ecccb287947b9c266d74f02b356463dc03dc4c21)은 Git 이력에 남아 있습니다.
