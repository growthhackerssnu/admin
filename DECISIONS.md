# DECISIONS

- 2026-12-12 — ghbot 저장소를 admin 모노레포 `apps/ghbot`으로 합친다(git subtree, 이력 유지). 배포는 `.github/workflows/deploy-ghbot.yml`, Cloud Run `ghbot`(asia-northeast1), admin WIF provider + 같은 `gh-deployer` SA.
- 2026-12-12 — 위 병합을 되돌린다. ghbot은 이미 admin 백엔드 MCP(#289~)로 대체됐고, Cloud Run `ghbot`은 admin-backend로 보내는 Caddy 프록시다(2026-12-04~). `deploy-ghbot.yml`이 이 프록시를 Python 이미지로 덮으려다 실패했다(트래픽은 기존 리비전 유지). Python 코드는 보관된 `growthhackerssnu/ghbot` 저장소와 이 저장소 이력(91bee0d)에 남는다.
- 2026-12-13 — (Jay 확정) 홈페이지 INTRODUCTION "총 N개의 기업" = 노션 Projects에 이어진 기업(dh.past_projects.company_id, 중복·GH X GH 제외) 59곳 + 노션 이전 유실분 6곳 = 65. 유실분 근거: 25-2Q까지 노션 53개 vs PR 기준 64개 → 유실 프로젝트 11개(유실 기업 ≤ 11). 옛 사이트의 "Projects 77 · 기업 57"이 26-2Q 기록(78·51)과 맞는다고 보고 6. 값은 `src/pr/site.ts` COMPANIES_BEFORE_NOTION.
