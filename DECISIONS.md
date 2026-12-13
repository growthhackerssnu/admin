# DECISIONS

- 2026-12-12 — ghbot 저장소를 admin 모노레포 `apps/ghbot`으로 합친다(git subtree, 이력 유지). 배포는 `.github/workflows/deploy-ghbot.yml`, Cloud Run `ghbot`(asia-northeast1), admin WIF provider + 같은 `gh-deployer` SA.
- 2026-12-12 — 위 병합을 되돌린다. ghbot은 이미 admin 백엔드 MCP(#289~)로 대체됐고, Cloud Run `ghbot`은 admin-backend로 보내는 Caddy 프록시다(2026-12-04~). `deploy-ghbot.yml`이 이 프록시를 Python 이미지로 덮으려다 실패했다(트래픽은 기존 리비전 유지). Python 코드는 보관된 `growthhackerssnu/ghbot` 저장소와 이 저장소 이력(91bee0d)에 남는다.
- 2026-12-13 — (Jay 확정) 홈페이지 INTRODUCTION "총 N개의 기업" = 노션 Projects에 이어진 기업(dh.past_projects.company_id, 중복·GH X GH 제외) 59곳 + 노션 이전 유실분 6곳 = 65. 유실분 근거: 25-2Q까지 노션 53개 vs PR 기준 64개 → 유실 프로젝트 11개(유실 기업 ≤ 11). 옛 사이트의 "Projects 77 · 기업 57"이 26-2Q 기록(78·51)과 맞는다고 보고 6. 값은 `src/pr/site.ts` COMPANIES_BEFORE_NOTION.
- 2026-12-13 — (Jay 확정) 수주 메일함이 받은·보낸 메일에서 확정·무산을 분명히 읽으면 슬랙으로 묻지 않고 바로 컨택 단계를 옮긴다(근거 문장은 컨택 메모로). 계기: 인포시즈 "겨울 프로젝트 참여 확정"(12/10) 메일이 infocz.co.kr ↔ 기업 도메인 infocz.ai 불일치로 기업에 안 이어졌고, 자동화는 원래 회신 받음까지만 옮겼다. 기업은 메일 도메인 여러 개(`dh.companies.email_domains`)를 가질 수 있다.
- 2026-12-13 — (Jay 확정) 메일에 나온 기업 사람(보낸 사람·받는 사람·참조, 같은 회사 도메인)은 자동으로 그 기업 관계자로 등록하고 메일 주소를 붙인다. 상대 담당자가 비어 있으면 채운다(사람이 정한 상대 담당자는 바꾸지 않는다). 예: 서윤영 → 인포시즈, 이용석 → 에이아이지먼트.
- 2026-12-13 — (Jay 확정) 프로젝트는 무산될 수 있다(`dh.past_projects.status = cancelled`, admin·대외협력 팀장이 프로젝트 상세에서 처리·취소). 무산은 홈페이지 프로젝트·협업 기업 수와 수주 목표 확정 기업에서 빠진다. 첫 무산: PWC (26.4Q-S).
- 2026-12-13 — (Jay 확정) 프로젝트 상세는 탭 백서 · 공개 소개 · 예산 현황. NUT > 프로젝트에서 백서가 있는 줄을 누르면 그 프로젝트 페이지의 예산 현황 탭으로 간다.
- 2026-12-13 — (Jay 확정) NUT 프로젝트 줄의 팀·기술 지원비는 쓴 돈 대신 남은 금액(`○원 남음`/`○원 초과`)을 보여 준다. 막대는 줄 끝까지 채워 막대 끝 = 예산.
