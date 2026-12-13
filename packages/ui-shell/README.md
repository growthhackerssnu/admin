# @dhbot/ui-shell

프론트(`apps/frontend`)가 쓰는 앱 목록·권한 정의와 공통 CSS. 빌드 없이 TypeScript 소스를 그대로 내보내고, Vite가 직접 트랜스파일한다.

- `src/roleNav.ts`: `Role`, `AppKey`, `OpsRole`, 앱 경로(`APP_PATH`)·이름(`APP_LABEL`)·묶음(`APP_GROUPS`), 팀 전용 앱(`TEAM_APPS`), role·직책으로 갈 수 있는 앱(`reachableApps()`, `reachableGroups()`). 백엔드 알림의 화면 키도 이 `AppKey`를 따른다.
- `src/app.css`: 공통 리셋·레이아웃 클래스. `apps/frontend/src/main.tsx`에서 `import "@dhbot/ui-shell/src/app.css"`로 가져온다.

디자인 토큰·테마는 여기 없다. `apps/frontend/src/design-system`을 본다.
