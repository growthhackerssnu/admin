# GH 어드민 디자인 시스템

무엇을 왜 그렇게 하는지는 저장소 루트의 [style.md](../../../../style.md)가 기준이다. 이 문서는 토큰이 어디 있고 어떻게 바꾸는지, 어떤 공용 컴포넌트가 있는지만 적는다.

## 사용

- `main.tsx`가 `globals.css`(와 `layout.css`·`workspace.css`·`lib/brand.css`)를 한 번 가져온다. 화면에서 다시 가져오지 않는다.
- 알림은 `main.tsx`의 전역 `Toaster`(`components/ui/sonner.tsx`) 하나로 띄운다. 화면에서는 `toast`(from "sonner")만 부른다.
- 기본 컴포넌트는 `@/components/ui`에서 파일별로 가져온다. shadcn 컴포넌트를 더할 때는 `apps/frontend`에서 `npx shadcn@latest add <component> --yes`, 그다음 `npm run typecheck -w apps/frontend`로 빠진 의존성을 확인한다. 생성된 파일은 우리 코드라 직접 고쳐도 된다.
- 개발 서버에서 `/design-system.html`을 열면 색·글씨·컴포넌트·로고를 볼 수 있다(`?theme=dark`로 다크 모드). 앱 경로에는 연결하지 않은 작업용 페이지다.

## 토큰

- 원본은 `tokens.ts` 한 곳이다. `tokens.css`는 생성 파일이라 직접 고치지 않는다. `npm run tokens -w apps/frontend`로 다시 만들고, `npm run tokens:check`로 둘이 맞는지 본다. `dev`·`build` 전에 자동으로 돈다.
- 다크 모드 값은 `tokens.ts`의 `darkTokens`에서 정하고 `:root[data-theme="dark"]`로 생성된다. 브랜드·회색 단계를 뒤집어 "숫자가 클수록 바탕에 가깝다"는 뜻을 지킨다. 화면 CSS는 `#fff` 대신 `--background`, 연한 강조 배경은 `color-mix(…, var(--background))`를 쓴다.
- 라이트·다크 선택은 사이드바 아래 테마 메뉴, 저장은 `localStorage`의 `gh-theme`, 적용은 `<html data-theme>`(`lib/theme.ts`). shadcn의 `dark:` 변형도 이 값을 따른다.
- 계절·명절·생일 장식 테마는 `<html data-season>`(`lib/season.ts`), 색은 `season.css`·`christmas.css`, 장식은 `components/season`. 저장 키는 `gh-deco`.
- `lib/brand.css`의 `--color-*`는 예전 이름을 위한 별칭이다. 새 코드는 `--ds-*`·`--layout-*`를 직접 쓴다.

| 묶음 | 토큰 | 값 |
|---|---|---|
| 브랜드 | `--ds-brand-0`…`900` | 숫자가 클수록 밝다. 기준 `--ds-brand-300` = `#01397C`(`--ds-brand-base`) |
| 역할 | `--ds-text-strong`, `--ds-action-primary`(`-hover`), `--ds-link`, `--ds-focus`, `--ds-action-reject` | 기본 행동·승인은 브랜드 기준색, 명시적 거절은 `--ds-action-reject` |
| 회색·표면 | `--ds-gray-100`…`900`, `--ds-surface-canvas`·`-details`·`-selected`(`-border`) | 기본 작업 표면은 `--background` |
| 상태 | `--ds-success`·`-warning`·`-danger`·`-info`, 각 `-foreground` | 칩 글씨는 `-foreground`를 쓴다 |
| 글꼴 | `--ds-font-family` | SF 계열 시스템 글꼴, 한글은 Apple SD Gothic Neo → Noto Sans KR Variable |
| 글자 크기 | `--ds-type-headline-1`…`6`, `-body-1`·`2`, `-subtitle-1`·`2`, `-button`, `-overline`, `-caption` | 34/28/24/22/20/17, 15/14, 15/13, 14, 11, 12px. `.ds-*` 클래스도 있다 |
| 간격 | `--ds-space-1`…`8` | 4·8·12·16·20·24·32px |
| 모서리 | `--ds-radius-xs`…`xl` | 6·8·10·14·20px |
| 그림자·움직임 | `--ds-shadow-card`·`-pop`, `--ds-ease`·`-spring` | |
| shadcn | `--background`, `--primary`, `--border`, `--sidebar*` 등 | 위 역할 토큰에 연결돼 있다 |

### 레이아웃 토큰

| 토큰 | 값 | 쓰는 곳 |
|---|---|---|
| `--layout-label-gap` | 8px | 라벨–입력, 아이콘–글자 |
| `--layout-control-gap` | 12px | 같은 줄의 도구·버튼 |
| `--layout-field-gap` | 16px | 입력칸, 반복 정보 |
| `--layout-inset` | 20px | 패널·페이지 좌우 여백 |
| `--layout-group-gap` | 24px | 같은 작업의 묶음 |
| `--layout-section-gap` | 32px | 주요 영역 사이 |
| `--layout-header-height` | 66px | 패널 머리 높이 |
| `--layout-page-max` | 1400px | 일반 페이지 본문 최대 폭 |
| `--layout-company-list-width` | 384px | 신규 기업 발굴의 기업 목록 |
| `--layout-list-inset` / `-row-inset` / `-row-gap` | 8 / 12 / 4px | 목록 바깥·행 안쪽·행 사이(8+12로 20px 시작선) |

## 공용 컴포넌트

style.md 6절의 "같은 것은 같은 모양" 표가 언제 무엇을 쓰는지 정한다. 파일 위치는 아래와 같다(모두 `src/components/ui`, 따로 적은 것 제외).

| 컴포넌트 | 파일 |
|---|---|
| `AppShell`, `ShellToolbar` / `AppSidebar` / `SidebarBrand` / `SidebarAccount` | `app-shell.tsx` / `app-sidebar.tsx` / `sidebar-brand.tsx` / `sidebar-account.tsx` |
| `PageHeader`, `TabBar`, `SegmentedTabs` | `page-header.tsx`, `tab-bar.tsx`, `segmented-tabs.tsx` |
| `FacetButton`, `ListFilter` | `facet-filter.tsx`, `list-filter.tsx` |
| `LoadingScreen`, `NoAccess` | `src/lib/LoadingScreen.tsx`, `no-access.tsx` |
| `ConfirmDialog`, `useConfirmation` | `confirmation-dialog.tsx` |
| `AppButton`, `AppTag`, `TrackTag` | `app-button.tsx`, `app-tag.tsx`, `track-tag.tsx` |
| `InlineCell`, `InlineMenu` | `inline-edit.tsx` |
| `RoundAvatar`, `PersonName`, `PersonSelect`, `CompanyLogo` | `person-avatar.tsx`, `person-select.tsx`, `company-logo.tsx` |
| `LiveNumber` | `live-number.tsx` |
| `WorkspaceTable`, `DataTablePagination`, `WorkspaceCombobox`, `WorkspaceDisclosure`, `WorkspaceError`, `WorkspaceStatus` | `workspace-*.tsx`, `data-table-pagination.tsx`. 공통 표 규칙은 `workspace-data.css` |
| 블록 편집기 | `src/components/editor/BlockEditor.tsx` |

같은 종류에 공통으로 필요한 수정은 `components/ui`에 넣고, 화면에만 필요한 예외는 그 화면 CSS에서 토큰을 참조해 처리한다.

## 브랜드 로고

원본 PNG는 `assets/brand`에 두고 파일 자체는 고치지 않는다. `<BrandLogo variant=… width=… />`(`components/ui/brand-logo.tsx`)로 쓴다. `width`는 투명 여백을 뺀 실제 그림 너비 기준이다.

| variant | 원본 | 쓰는 곳 |
|---|---|---|
| `inline-blue`(기본) | `GH_INLINE_BLACK.png`에 `--ds-logo-blue` 마스크 | 밝은 배경의 펼친 사이드바, 로그인 |
| `inline-black` | `GH_INLINE_BLACK.png` | 흑백 인쇄 |
| `inline-white` | `GH_INLINE_WHITE.png` | 어두운·브랜드색 배경 |
| `signature-blue` / `signature-white` | `GH_OnlyLogo_SGNT_*.png` | 접힌 사이드바, 작은 정사각형 영역 |

가로형 기본 160px, 두 줄형 64px. 대체 텍스트는 `Growth Hackers`이고, 옆에 같은 이름이 있을 때만 `decorative`로 숨긴다. 로고를 상태 배지·버튼·로딩 아이콘으로 쓰지 않는다.
