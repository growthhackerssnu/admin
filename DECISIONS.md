# DECISIONS

- 2026-12-12 — ghbot 저장소를 admin 모노레포 `apps/ghbot`으로 합친다(git subtree, 이력 유지). 배포는 `.github/workflows/deploy-ghbot.yml`, Cloud Run `ghbot`(asia-northeast1), admin WIF provider + 같은 `gh-deployer` SA.
