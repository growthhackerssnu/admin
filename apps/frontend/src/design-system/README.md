# GH 어드민 디자인 시스템

## 사용

운영 앱은 `main.tsx`에서 `@/design-system/globals.css`를 한 번 가져온다. 모든 라우트와 Ant 팝업은 루트 `ConfigProvider`의 공통 테마를 사용한다. 화면별 테마를 새로 설치하지 않는다. 기본 컴포넌트는 `@/components/ui`에서 개별 파일을 가져온다. 컴포넌트를 추가할 때는 `apps/frontend`에서 `npx shadcn@latest add <component> --yes`를 실행한다.

개발 서버에서 `/design-system.html`을 열면 색상, 글씨 위계, 설치한 컴포넌트를 확인할 수 있다. 이 페이지는 작업용 미리보기이며 기본 앱 경로에 연결하지 않았다.

미리보기 왼쪽에는 설치된 shadcn Sidebar를 표시한다. `SidebarProvider`·`SidebarHeader`·`SidebarContent`·`SidebarMenu`·`SidebarInset`·`SidebarTrigger`를 조합하며 그핵드인·NUT·대협 링크와 대협 선택 상태를 보여준다. 상단 토글로 아이콘 접힘을 확인하고 좁은 화면에서는 Sheet로 연다. 메뉴 간격과 선택·hover 처리는 shadcn 기본 규칙과 sidebar 색상 토큰을 사용한다.

## 색상

- 선택된 B안의 Brand/Action 기준: `#01397C` (`--ds-brand-300`, `--ds-brand-base`). 브랜드 스케일은 `--ds-brand-0`부터 `--ds-brand-900`까지이며 숫자가 커질수록 밝아진다. 아래 스케일은 자체 제안값이다.
- 기본 버튼과 승인은 `--ds-action-primary`·`--ds-action-approval`을 통해 같은 브랜드 기준색을 사용한다. hover는 `--ds-action-primary-hover: #012957`, 글씨는 흰색이다. 비활성 opacity와 입력 검증 조건은 유지한다.
- `fit 부적합`처럼 명시적인 거절 행동은 `--ds-action-reject: #C52A2A`와 흰 글씨를 사용한다. 오류 표시용 원색 `--ds-danger`와 구분한다.
- Neutral: 푸른 회색 계열이다. Gray 100 `#F4F6FB`는 중립적인 강조 배경, Gray 200 `#E1E7F3`은 구분선, Gray 300은 입력 선, Gray 700–900은 보조·본문 글씨에 사용한다. 기본 작업 표면은 흰색이다.
- 검토 화면 표면: 목록 `--ds-surface-canvas: #F8FAFE`, 가운데 작업 영역과 기업 정보는 흰색, 선택 행 `--ds-surface-selected: #EEF3FF`를 사용한다. 선택 행 경계선은 `#C5D4F1`이다. 표면 색은 정보 영역을 구분하는 데 사용하고, 승인 행동은 브랜드 기준색 `#01397C`를 사용한다.
- 사이드바: 배경은 `--sidebar: #E1E7F3`, 선택·hover 메뉴 배경은 `--sidebar-accent: #F8FAFE`, 글씨·아이콘은 `--ds-text-strong: #00152E`이다. 선택은 shadcn 기본 굵기로 함께 구분한다. 작업 공간과 맞닿는 세로 경계선은 두지 않으며, 데스크톱과 모바일 Sidebar 모두 공통 컴포넌트에서 제거한다.
- Semantic 원색: success `#7EFF38`, danger `#FF3838`, warning `#F8FF38`, info `#3877FF`. 상태 의미는 화면 문맥에 따라 적용한다. 원색 위에 문자를 올릴 때는 어두운 글씨를 사용한다.
- `--background`, `--foreground`, `--primary` 등 shadcn/ui 토큰은 위 색상에 연결했다. Primary action에는 브랜드 컬러를 쓴다.

### 라이트·다크 모드

- 사이드바 맨 아래 `테마`(라이트/다크/시스템)에서 고른다. 값은 `localStorage`의 `gh-theme`, 적용은 `<html data-theme="light|dark">`이다(`src/lib/theme.ts`).
- 다크 값은 `tokens.ts`의 `darkTokens` 한 곳에서 정하고 `npm run tokens`가 `:root[data-theme="dark"]`로 만든다. 브랜드·회색 단계는 뒤집혀 "숫자가 클수록 바탕에 가깝다"는 뜻을 유지한다. 화면 CSS는 `#fff` 대신 `--background`, 연한 강조 배경은 `color-mix(…, var(--background))`를 쓴다.
- antd는 같은 토큰으로 `antdTheme(dark)`를 만들고 `theme.darkAlgorithm`을 얹는다. shadcn의 `dark:` 변형도 `data-theme="dark"`를 따른다.
- index 무대(브랜드 화면)는 다크 모드에서도 라이트 브랜드 램프를 유지한다. 개발 화면(`review-workspace-dev.html`, `design-system.html`)은 `?theme=dark`로 바로 확인할 수 있다.
- 화면 제목 줄은 `PageHeader`(eyebrow·제목·설명·오른쪽 actions), 계정·테마·로그아웃은 `AppSidebar` 아래 `SidebarAccount` 한 곳에만 둔다.
- 사이드바 접기 버튼(햄버거)은 모든 화면이 `ShellToolbar`(app-shell.tsx) 하나로 본문 맨 위 줄 같은 자리에 그린다. 대협처럼 화면 전체를 쓰는 작업 화면은 `PageHeader` 대신 이 줄 안에 제목을 넣는다.

### 선택한 팔레트와 역할

| 스케일 | 색상 |
|---|---|
| 0 / 100 / 200 | #000205 / #00152E / #012957 |
| 300 / 400 / 500 | #01397C / #0155B8 / #1671D9 |
| 600 / 700 / 800 / 900 | #498FE0 / #7DAFE8 / #B1CFF1 / #E5EFF9 |

컴포넌트는 스케일 번호 대신 역할을 참조한다. `--ds-text-strong`은 제목·입력·메뉴, `--ds-action-primary`는 기본 행동, `--ds-link`는 링크, `--ds-focus`는 포커스, `--ds-shadow`는 그림자다. 승인도 `--ds-action-primary`에 연결한다. 밝은 neutral 표면과 semantic 원색은 유지한다. 기존 조사·승인·발송 조건이나 필드는 바꾸지 않는다.

`/design-system.html#palette-draft`는 A(기존 승인색 #0042D1)와 선택한 B(승인 #01397C)의 비교 기록이다. 같은 기업·긴 설명·연락처·메모·640px 높이를 사용하고, 입력 중·관계자 없음·승인 가능·처리 완료·입력 오류를 함께 전환한다. 폭 1100px 이하는 같은 폭의 두 예시를 세로로 배치한다. 저장과 승인 버튼은 예시 상태만 전환한다. B는 실제 공통 토큰을 참조하며 A의 승인색만 과거값을 보존한다. 갤러리의 적용 색상은 공통 CSS 변수에서 읽어 표시한다.

업무 화면 적용: `unified-review.css`·`operations.css`와 공용 목록 필터의 텍스트·링크·포커스·그림자를 역할 토큰으로 연결했다. 정적 과거 시안은 공통 브랜드 기준에 연결하되 실제 업무 화면과 같은 검수 대상에 포함하지 않는다. shadcn 기본 Button의 hover 규칙은 공용 컴포넌트에서 관리한다.

### B안 검수 결과

| 구분 | 결과 | 근거 |
|---|---|---|
| 기능 · 타입 검사와 배포 빌드 | 통과 | tsc --noEmit / vite build. 기존 500KB 청크 경고는 남아 있다. |
| 기능 · 비교 상태·입력 동기화 | 통과 | 오류 시 양쪽 aria-invalid 및 승인 비활성, 관계자 추가 전환, A 직함 수정이 B에 반영됨. |
| 기능 · 업무 화면 입력·저장 | 통과 | 로컬 React 예시에서 이름·LinkedIn 링크 입력과 저장 후 승인 활성화 확인. |
| 시각 · 저장·승인 전경과 배경 | 통과 | 실제 계산값 배경 rgb(1,57,124), 글씨 rgb(255,255,255). 흰 글씨 대비 11.18:1. |
| 시각 · 제목·입력·포커스 | 통과 | 입력 글씨 rgb(0,21,46), 키보드 포커스 선 rgb(1,85,184). 흰 바탕 대비는 각각 18.31:1 / 7.02:1. |
| 작업 흐름 · 긴 내용과 행동 노출 | 통과 | 데스크톱 비교 패널은 양쪽 동일 452.33×640px, 본문 스크롤과 하단 행동 분리. 실제 화면의 메모와 하단 승인도 노출 확인. |
| 시안과 구현의 차이 설명 | 통과 | 색상 토큰은 동일. 비교 예시는 독립 640px 패널·간략 회사 설명·입력 상태 제어, 실제 화면은 기존 3칸·조사 정보·검증 로직을 유지. 업무 흐름을 대체하는 시안이 아님. |
| 모바일 시각 검수 | 미확인 | 이번 브라우저 세션에서 viewport override가 반영되지 않아 390px 결과를 확보하지 못함. CSS에 세로 배치 규칙은 구현. |
| 운영 화면 반영 | 미확인 | 개선 브랜치와 로컬 화면 반영. main 배포 이후 별도 확인. |

## 브랜드 로고

`/design-system.html#brand-assets`에서 원본 4종과 파랑 가로형 표시 버전을 배경별로 확인하고 원본 PNG를 받을 수 있다. 원본은 `design-system/assets/brand`에 보존하며 임포트 경로를 `components/ui/brand-logo.tsx`의 `brandLogos`에서 관리한다. Vite가 앱 배포 경로에 맞는 자산 URL을 만든다.

| 원본 | 컴포넌트 variant | 사용 위치 |
|---|---|---|
| `GH_INLINE_BLACK.png`의 투명도 마스크 | `inline-blue` (기본) | 밝은 배경의 펼친 사이드바, 로그인 헤더, 문서 상단 |
| `GH_INLINE_BLACK.png` | `inline-black` | 단색 인쇄, 흑백 문서 |
| `GH_INLINE_WHITE.png` | `inline-white` | 브랜드색·어두운 배경의 넓은 헤더, 표지 |
| `GH_OnlyLogo_SGNT_BLUE.png` | `signature-blue` | 밝은 배경의 축소 사이드바, 정사각형 브랜드 영역 |
| `GH_OnlyLogo_SGNT_WHITE.png` | `signature-white` | 어두운 배경의 작은 브랜드 영역, 표지 |

`<BrandLogo variant="inline-blue" width={160} />`의 너비는 실제 그림 영역 기준이다. 원본 비율을 유지하며 흰색 가로형의 투명 여백만 CSS 표시 영역에서 제외한다. 이 파일의 원본 853×306px 안에서 실제 그림은 `(78,60)–(783,221)`에 있어 다른 가로형과 동일한 표시 너비를 사용할 수 있다. 파일 자체를 잘라내거나 변경하지 않는다. 단독 로고의 대체 텍스트는 `Growth Hackers`이며 같은 이름이 주변에 이미 있을 때만 `decorative`로 숨긴다.

가로형 기본 너비 160px, 두 줄형 기본 너비 64px이며 일반 두 줄형은 48px 이상을 권장한다. 주변 여유 공간은 표시 높이의 ¼ 이상을 시작값으로 둔다. 크기와 여유 공간은 자체 제안값이며 기존 공식 브랜드 가이드에서 가져온 수치가 아니다. 로고와 UI의 브랜드 기준색은 `#01397C`로 통일한다. 승인한 가로형 파랑은 검정 원본의 alpha 마스크에 `--ds-logo-blue`를 적용한다. 두 줄형 원본의 파랑과 색을 맞추며, 검정·흰색 원본 버전도 보존한다. 로고를 상태 배지·행동 버튼·로딩 아이콘으로 쓰지 않는다. Favicon처럼 아주 작은 표시는 별도 자산이 필요하다.

`SidebarBrand`는 공통 66px 헤더와 로고의 상태별 크기·배치까지 관리한다. 펼침·모바일 Sheet에는 파랑 가로형 160px과 좌우 16px 여백, 축소에는 파랑 두 줄형 32px과 양축 중앙 정렬을 사용한다. 32px은 축소 사이드바의 공간 제약에 따른 예외다. 축소 시 기존 안쪽 여백을 중첩하지 않는다. 디자인 시스템 미리보기와 실제 `UnifiedReviewPanel`은 같은 컴포넌트를 사용한다.

검수: 원본·복사본 4종의 SHA256 일치, 타입 검사와 배포 빌드 통과. 1280×900px에서 미리보기와 업무 화면의 축소 로고 가로 중심 오차 0px, 세로 중심 오차 약 0.33px(브라우저 소수 픽셀 반올림)을 확인했다. 390×844px 모바일 Sheet에서는 가로형 160px 유지와 이미지 로딩을 확인했다. 네 가지 원본이 각 배경에서 보이는지도 시각 검수했다. 이번 변경은 개선 브랜치에 있으며 운영 배포는 별도다.

### 사이드바 커서 동작

미리보기와 업무 화면의 `<Sidebar collapsible="icon" expandOnHover>`는 데스크톱에서 축소된 사이드바에 마우스가 들어오면 펼치고 나가면 다시 접는다. 버튼이나 Ctrl/Cmd+B로 펼친 상태는 마우스가 나가도 유지한다. 커서로 잠시 펼친 상태는 저장하지 않는다. 헤더 로고·메뉴·작업 공간 너비는 같은 Sidebar 상태를 따른다. 모바일 Sheet는 버튼으로 여는 기존 동작을 유지한다. `expandOnHover`의 기본값은 false이며 다른 Sidebar에는 자동 적용하지 않는다.

검수: 타입 검사 통과. 1280×900px 미리보기에서 마우스 진입 시 expanded, 이탈 시 collapsed, 수동 펼침 뒤 이탈 시 expanded 유지와 가로형 로고 전환을 확인했다.

## 공통 레이아웃 규칙

`/design-system.html#layout-draft`에서 역할별 간격, 내용 정렬선, 패널 너비 조절 예시와 너비별 동작 표를 검토한다. `globals.css`의 공통 토큰을 실제 검토·메시지·배정 화면과 레이아웃 예시가 함께 사용한다. 모든 수치는 제품에 대한 자체 제안값이며 shadcn 공식 수치가 아니다.

| 역할 | 적용 값 |
|---|---|
| 라벨–입력, 아이콘–글자 | 8px |
| 같은 줄의 도구와 버튼 | 12px |
| 입력칸과 반복 정보 | 16px |
| 패널 좌우 내용 여백 | 20px |
| 같은 작업의 그룹 | 24px |
| 주요 영역 사이 | 32px |
| 세 패널 헤더 높이 | 66px |

제목·본문·입력·메모·하단 행동을 같은 내용 시작선에 맞춘다. 검토용 세로 정렬선은 패널 맨 위부터 맨 아래까지 이어지고, 가로 구분선에서 끊지 않는다. 가로 구분선은 영역을 나누고 세로 정렬선은 내용의 좌우 기준을 확인한다. 목록은 바깥 8px과 행 안쪽 12px을 합쳐 20px로 맞춘다. 간격은 부모 한 곳에서 관리한다. 스크롤바가 차지하는 너비를 헤더·하단 행동에도 예약해 오른쪽 정렬선이 어긋나지 않게 한다.

패널 너비가 변해도 내용 여백·글자 크기는 유지하고, 입력과 메모는 같은 부모 너비를 따른다. 입력은 패널 620px 이하에서 1열로 바뀌고 행동 버튼은 간격을 유지한 채 줄바꿈한다. 목록 필터는 패널 320px 이하에서 두 줄, 화면 전체는 900px 이하에서 한 칸씩 표시하는 기준을 사용한다. 목록 설명은 최대 240px이며 넘치면 말줄임한다. 패널별 container query로 전환하며, 모바일 기업 정보는 작업 칸 위에 열려 작성 중인 입력을 보존한다.

예시 조건: 같은 기업·관계자·긴 판단 메모, 패널 360/620/840px 및 슬라이더 320–840px, 입력 중·관계자 없음·입력 오류. 보기 영역이 좁으면 선택 너비를 영역에 맞추고 실제 너비를 표시한다. 본문만 스크롤하며 하단 행동은 별도 영역에 유지한다. 이 예시의 저장·승인 버튼은 배치 검토용이다.

초안 검수: 타입 검사 통과. 예시의 너비·상태 전환과 오류 접근성 표시(`aria-invalid`) 통과. 브라우저에서 360px 입력 1열, 840px 입력 2열, 입력 그룹과 메모의 좌우 끝점 일치를 확인했다. 시각 검수에서는 정렬선·긴 메모·하단 행동 노출을 확인했다. 실제 적용 검수는 아래 최신 적용 기록에 따로 정리한다.

## 글씨

영문은 Open Sans Variable, 한글은 Noto Sans KR Variable이다. 순서대로 폰트 스택을 선언했으므로 브라우저가 문자의 글리프에 따라 대체한다. 두 폰트는 Fontsource 패키지로 자체 제공한다.

MDC에서 전달받은 크기는 `--ds-type-*` 토큰과 `.ds-*` 클래스로 정의했다. Headline 1–6은 96/60/48/34/24/20px, Body 1–2와 Subtitle 1–2는 16/14px, Button 14px, Overline 10px, Caption 12px이다. **굵기와 행간은 시작값**이며 화면을 만들면서 검토한다.

## 컴포넌트

공식 shadcn/ui CLI로 Button, Badge, Input, Textarea, Label, Separator, Select, Sidebar, Navigation Menu, Input Group, Field, Empty, Resizable, Skeleton, Spinner를 `src/components/ui`에 생성했다. Sidebar의 의존 컴포넌트인 Sheet·Tooltip과 목록 필터에 사용하는 Dropdown Menu도 설치되어 있다. 색상은 CSS 토큰을 통해 맞춘다. 이 파일들은 프로젝트 소유 코드이므로 필요할 때 직접 수정할 수 있다. 새 컴포넌트를 추가한 뒤에는 `npm run typecheck -w apps/frontend`로 누락된 의존성을 확인한다.

### 공용 컴포넌트가 관리하는 범위

| 위치 | 관리하는 내용 |
|---|---|
| `design-system/tokens.ts` | 색상·폰트·글자 크기·간격·모서리의 원본 토큰. |
| `design-system/tokens.css` | 생성된 CSS 토큰. 직접 수정하지 않는다. `npm run tokens -w apps/frontend`로 갱신한다. |
| `design-system/antd-theme.ts` | Ant의 표·폼·모달을 같은 원본 토큰에 연결한다. |
| `components/ui/button.tsx` | Button의 variant, 크기, 여백, 아이콘 배치, hover·focus·disabled·invalid 스타일. 기본 Button은 `--primary` 배경과 `--primary-foreground` 글씨를 사용한다. |
| `components/ui/button.css` | 기존 전역 form reset이 단색 버튼의 글자색을 덮지 않도록 default·destructive·secondary 글자색을 보장한다. 색상 값은 토큰을 참조한다. |
| `components/ui/brand-logo.tsx`·`brand-logo.css` | 원본 4종 선택, 실제 그림 영역의 비율·표시 너비, 투명 여백 보정, 대체 텍스트. |
| `components/ui/sidebar-brand.tsx`·`sidebar-brand.css` | Sidebar 상태별 로고 선택과 크기, 헤더 높이와 중앙 정렬. |
| 화면 컴포넌트·화면 CSS | 버튼의 위치, 표시 여부, 라벨, 동작, 비활성 조건과 승인 버튼 같은 명시적인 화면 예외. |

shadcn 컴포넌트는 일반 DOM과 CSS를 사용하므로 외부 스타일로부터 자동 격리되지 않는다. `className`이나 화면 CSS도 공용 스타일을 덮을 수 있다. 같은 종류의 버튼에 공통으로 필요한 수정은 `components/ui`에 적용하고, 화면 예외는 디자인 토큰을 참조하는 화면 범위의 규칙으로 기록한다. 데이터 저장·승인 같은 업무 동작은 Button에 저장되지 않으며 부모 화면의 이벤트 처리로 전달된다.

### 연락 업무 화면 적용

| 컴포넌트 | 적용 위치와 규칙 |
|---|---|
| Sidebar | 그핵드인(`/hr`)·NUT(`/nut`)·대협(`/dh`)을 오가는 앱 탐색. shadcn 기본 배치를 유지하며 `#E1E7F3` 배경, `#F8FAFE` 선택 메뉴, `#00152E` 글씨·아이콘을 사용한다. 좁은 화면에서는 Sheet로 열린다. |
| ListFilter + Dropdown Menu | 기업 목록의 담당·상태 선택 메뉴. 클릭 또는 Enter·Space·방향키로 열고, 선택·Escape·바깥 클릭으로 닫는다. hover로 열리지 않는다. 여는 버튼 배경은 기본·hover·열림 상태 모두 투명하다. 펼쳐지는 목록은 흰색 `--popover` 배경이며, 너비는 버튼과 같고 윤곽선 없이 얕은 그림자로 구분한다. 실제 화면과 미리보기는 `components/ui/list-filter.tsx`·`list-filter.css`를 함께 사용한다. 버튼은 최소 96px이고 가장 긴 옵션에 맞춰 너비를 유지한다. |
| Input Group | 돋보기로 여는 기업명·설명 검색. |
| Field | 관계자 입력, 판단 메모, 메시지 제목·본문, 목표 분기. 라벨을 입력과 연결한다. |
| Empty | 관계자 정보가 없는 상태. 기본 아이콘·제목·행동 구성으로 보여주고, 추가를 누르면 Field 입력을 연다. |
| Badge | 기업 목록과 판단 결과의 상태 표시. 테두리·배경·글자는 중립색을 유지하고 작은 점에만 semantic 색을 사용한다. 이미 판단한 기업에서는 Empty 대신 배지와 판단 변경 행동을 바로 보여준다. |
| Resizable | 데스크톱의 목록·현재 작업·기업 정보 3칸. 가로로만 조절하고 폭에 하한을 둔다. 좁은 화면은 한 칸씩 표시한다. |
| Skeleton | React 검토 화면 첫 로딩 시 각 칸의 자리 표시. |
| Spinner | 저장·조사 진행 중 버튼과 상태 표시. |
| Button + Lucide | `workspace-icon-button.tsx`에서 햄버거, 검색, 좌우 칸 열기·닫기, 닫기 아이콘을 같은 크기·포커스 규칙으로 제공한다. |

관계자 입력 필드는 흰 배경, neutral 선, 낮은 그림자를 사용한다. `--ds-text-strong`을 제목·강조 텍스트의 기준색으로 사용한다. 관계자 입력 그룹에는 별도 카드 배경과 외곽선을 두지 않는다.

사용자 요청에 따라 검토 하단의 승인 조건 설명과 ‘관계자 입력’ 바로가기는 표시하지 않는다. 관계자 추가·수정은 본문에서 수행하며 기존 승인 조건은 유지한다.

필수 입력은 `<FieldLabel required>`로 라벨 뒤에 `--destructive` 색상의 `*`를 표시하고, 연결된 입력에 `aria-required="true"`를 지정한다. 표시 컴포넌트는 검증 로직을 수행하지 않는다. 관계자 폼에서는 이름과 프로필 링크·이메일 주소에 적용한다. 직함은 선택이며 채널은 기본값이 있어 별도 필수 표시를 두지 않는다.

연락 업무 화면은 전역 사이드바의 ‘대협’ 선택으로 위치를 알려준다. 목록 위의 중복 제목은 두지 않는다. 본문·기업명은 14px, 상태·보조 정보는 12px을 기준으로 하고, 10–11px의 상시 노출 글씨는 피한다.

대협 업무는 B안 네비게이션을 사용한다. 전역 아이콘 바 52px과 대협 내부 메뉴 176px을 나란히 두며, 내부 메뉴의 신규 발굴·연락 이력·협업 이력으로 이동한다. 전역 메뉴는 별도 버튼 없이 hover 또는 키보드 포커스로 228px까지 겹쳐 펼쳐지며 본문 위치를 밀지 않는다. 내부 메뉴의 대협봇 제목은 표시하지 않는다. 신규 발굴은 별도 페이지 제목 바와 기업 목록 제목 칸 없이 세 작업 패널을 화면 맨 위부터 사용한다. 목록의 검색·담당·상태 도구 아래에는 구분선을 두지 않는다. 내부 메뉴 버튼은 왼쪽 x=60px, y=17px에 하나만 고정한다(전역 메뉴를 표시할 수 없는 역할은 x=8px). 내부 메뉴·기업 목록을 접거나 이력 화면으로 이동해도 버튼 위치는 바뀌지 않는다. 이력 화면은 66px 헤더에 현재 페이지 제목을 둔다. 내부 메뉴를 접으면 전역 아이콘 바만 남으며, 모바일에서는 전역 앱과 내부 페이지를 하나의 Sheet에서 선택한다. 가운데 메시지 작성은 유지한다. 새로고침 버튼은 표시하지 않는다. 목록과 기업 정보의 내용은 패널 가장자리에서 20px 안쪽을 기준으로 정렬한다.

가운데 칸의 제목·관계자 상태·입력 폼·판단 메모는 같은 가변 너비를 사용한다. 칸이 620px 이하로 좁아지면 관계자 입력을 한 열로 배치한다. 기업 목록은 384px로 고정하며 검색·담당·상태를 한 줄에 둔다. 기존 900px 이하 화면에서는 목록을 전체 너비 패널로 열고, 아주 좁은 화면에서는 도구 영역만 가로 스크롤한다.

구현은 `src/dh/listup/review/UnifiedReviewPanel.tsx`와 `unified-review.css`에 있다. `/dh`는 인증된 앱의 React 검토 화면이며 기본 경로는 `LiveReviewWorkspace`를 통해 실데이터 repository를 사용하며, `reviewPreview=1`은 샘플 자료만 사용한다. 기존 `/dh/listup` 주소는 `/dh`로 이동한다. `/review-workspace-dev.html?view=review`는 로그인 없이 같은 React 코드를 검사하는 로컬 개발 진입점이다. 정적 HTML 시안은 별도로 남아 있다. 이번 변경은 기존 repository 호출과 업무 명령을 유지한다.

### 운영 React 적용과 검수

목록은 바깥 8px + 행 안쪽 12px로 내용 시작선 20px을 만든다. 행 안의 기업명과 설명 및 행 사이 간격은 4px, 담당·상태 필터 사이 간격은 공통 도구 간격 12px이다. 패널 너비가 바뀌어도 이 간격을 늘리지 않고 내용 영역만 확장한다. 상태 배지는 기업명과 세로 중앙으로 맞춘다.

검토·기존 기업 상세·메시지·배정 화면이 공통 색상, 폰트, Button, Field, Select, 상태 Badge와 레이아웃 토큰을 사용한다. repository 호출과 업무 명령은 유지한다. `workspace.css`는 공통 shell의 전역 main·form 규칙과 충돌하는 부분을 화면 범위에서 정리한다. 개발 진입점도 운영의 Ant reset과 ui-shell CSS를 불러와 같은 조건으로 검사한다.

메시지 작업은 선택한 기업의 **가운데 칸 전체**에서 진행한다. 승인 후 가운데 본문을 메시지 작업으로 전환한다. 상단에는 수신자와 목표 분기를 나란히 두고, 아래에는 제목 Input과 본문 Textarea를 직접 편집 가능하게 표시한다. 검토 영역 아래에 메시지 카드를 덧붙이거나 별도 편집 모드를 만들지 않는다. 좌측 목록과 우측 기업 정보, 패널 너비를 유지하며 기존 `view=messages&message=기업ID` 링크도 같은 작업 공간을 연다. 작업 버튼은 스크롤 본문 바깥의 가운데 하단 footer에 고정한다. 수정 중에는 취소·저장, 저장 후에는 다시 생성·복사·외부 발송 완료 기록을 표시한다. 추가 검색·자동 발송을 도입하지 않는다.

가운데 너비가 420px 이하이면 수신자·분기를 한 열로 배치한다. 입력은 패널의 공통 시작선 20px과 너비를 따른다. 메시지 footer는 기존 버튼의 `sm` 크기와 8px 간격을 사용하고 공간이 부족하면 줄을 바꾼다. 이는 여러 작업 버튼을 좁은 패널에서도 노출하기 위한 레이아웃 규칙이다.

저장하지 않은 수정의 취소·기업 이동과 발송 완료 기록은 `components/ui/confirmation-dialog.tsx`의 Radix AlertDialog 및 공통 Button으로 확인한다. 발송 완료는 외부 채널에서 전송한 사실을 사용자가 기록하는 행동이다. 완료 후에는 발송 당시 메시지와 분기를 이력으로 보여주며 두 번째 첫 발송 버튼은 제공하지 않는다.

| 검사 | 결과와 근거 |
|---|---|
| 기능 검사 | TypeScript 검사, 기존 검토 업무 테스트 11개, 운영 Vite 빌드 통과. |
| 색상·폰트 | 1280×900에서 지정한 Open Sans/Noto Sans KR, 브랜드 승인 버튼과 흰 글씨, 사이드바 선택 배경 확인. |
| 정렬·반응형 | 66px 공통 헤더, 390×844 입력 한 열 배치와 가변 너비 확인. 모바일 목록·기업 정보 전환 시 미저장 판단 메모 보존 확인. |
| 실데이터 쓰기 | 이번 디자인 검수에서는 실행하지 않음. 기존 저장·승인 명령을 변경하지 않음. |

각 화면의 배치 CSS는 정보 순서와 위치를 관리하고, 공통 컴포넌트의 variant와 토큰은 모양을 관리한다. 검수용 자료는 기존 preview repository이며 새 시안이나 업무 정책을 추가하지 않는다.

`public/human-review-unified-workspace.html`은 이 토큰과 `unified-workspace.css`를 불러오는 정적 시안이다. 뉴트럴 표면을 중심으로 브랜드 컬러를 탐색·선택 상태에 쓰고, 승인 행동에 `--ds-action-approval`을 쓴다. 해당 HTML은 Vite 개발 서버에서 확인한다.


## 연락·협업 이력 화면 적용 (2026-10-03)

신규 발굴·연락 이력·협업 이력은 내부 사이드 메뉴로 이동한다. 신규 발굴은 별도 상단 바 없이 기존 3칸과 가운데 메시지 작성을 유지한다. 이력 화면은 기업별 테이블과 우측 Sheet이며, 메시지 작성은 같은 Sheet가 480px에서 860px로 확장된다. 700px 이하에서는 전체 너비를 쓴다. 이력 페이지와 Sheet 헤더는 `--layout-header-height` 66px로 정렬한다.

Field·Input·Textarea·ListFilter·InputGroup·Button·WorkspaceStatus·Skeleton·Sidebar를 그대로 사용한다. 제목·본문 편집은 `MessageDraftEditor`를 공유하며 권한과 저장 동작은 부모 화면에 남긴다. Sheet의 `showOverlay=false`는 이력 화면에서만 사용해 표를 뒤에 남긴다. 다른 Sheet의 기본 overlay는 유지한다.

이력 표는 최소 960px, 기업 설명은 최대 2줄·320px, 프로젝트 제목은 최대 240px이다. 좁은 화면에서도 표의 열을 삭제하지 않고 가로 스크롤하며, drawer 본문과 고정 footer를 분리한다. 간격·색·글자 역할은 기존 공통 토큰을 사용한다. 수신자 입력 중의 primary는 저장, 입력을 닫은 뒤에는 생성/초안 저장/발송 완료로 상태에 맞춰 바뀐다.

자세한 상태·범위·검수 증거는 [이력 화면 구현 기록](../../../../docs/admin/listup/history-frontend.md)에 있다. 사용자 요청에 따라 운영의 두 이력 탭은 임시 목업으로 표시하며, 신규 발굴은 기존 실데이터를 사용한다. 목업 여부는 헤더와 상세 패널에 표시한다. 목업 쓰기는 사용자별 브라우저 저장소에만 반영하며 실제 AI·발송·DB 저장을 호출하지 않는다. 이후 실제 이력 API adapter를 연결해 교체한다.

### 표·선택·피드백 공통 컴포넌트

공식 shadcn CLI의 Radix 컴포넌트 `Table`, `Pagination`, `Command`, `Popover`, `Collapsible`, `Alert`, `Sonner`를 추가했다. Command의 의존 컴포넌트 Dialog도 함께 설치했다. 기존 Button은 덮어쓰지 않았다. 추가 런타임 의존성은 `cmdk`, `sonner`이며, 앱은 기존 밝은 테마를 사용한다.

| 공통 컴포넌트 | 시스템에서 관리하는 범위 | 화면에 남기는 범위 |
|---|---|---|
| `WorkspaceTable` | shadcn Table의 머리글·행·셀·접근 가능한 caption, 로딩 Skeleton, 빈 결과 Empty, 하나의 가로/세로 스크롤 영역, 고정 머리글 | 열 구성·조회·필터·정렬·선택·권한·행 동작 |
| `DataTablePagination` | shadcn Pagination과 실제 Button으로 이전/다음·disabled·결과 범위 표시 | 페이지/커서 값, 이동 가능 여부, 조회 호출 |
| `WorkspaceCombobox` | Command + Popover의 검색·키보드 선택·선택 표시·닫힘·빈 검색 결과 | 옵션 데이터와 선택값, 신규 기업 등록 등 선택 후 동작 |
| `WorkspaceDisclosure` | Collapsible의 기본 닫힘, 펼침 버튼과 상태 아이콘 | 당시 저장된 문안·자료 |
| `WorkspaceError` | Alert의 오류 메시지와 선택적인 재시도 행동 | 오류 원인, 입력 유지, 재시도 호출 |
| `Toaster` | Sonner의 밝은 표면·공통 폰트·작은 semantic 아이콘 | 성공한 저장·복사 후에만 알림 호출 |

공통 규칙은 `components/ui/workspace-data.css`에 있다. 사용자에게 받은 [shadcn Data Table 예제](https://ui.shadcn.com/docs/components/base/data-table)를 기준으로 흰 머리글, 얇은 neutral 테두리, 작은 모서리, 셀 8px 여백, 40px 머리글 높이를 사용한다. 행 높이는 내용에 따라 늘어나며 표 자체를 남은 화면 높이까지 늘리지 않는다. 표 선택은 `--ds-surface-selected`, hover는 `--ds-surface-canvas`, 선은 `--ds-gray-200`이다. 이전/다음 footer는 표 바깥에 두고 위 여백 16px, 결과 범위는 왼쪽·outline 버튼은 오른쪽에 둔다. 선택 버튼과 팝오버는 너비를 맞추고, 팝오버는 흰색·윤곽선 없이 기존 얕은 그림자를 사용한다.

표의 글씨 역할은 아래와 같다. 크기·색은 기존 토큰을 사용하고 모든 역할의 행간은 1.5다. 크기·굵기 조합은 우리 제품에서 정한 값이며 공식 예제의 수치가 아니다.

| 역할 | 크기 / 굵기 | 색 / 적용 |
|---|---|---|
| 기업명 | 14px / 600 | `--ds-text-strong`, `.ds-table-primary` |
| 날짜·분기·담당자·상태 등 일반 값 | 14px / 400 | `--ds-gray-800`, 기본 셀 |
| 열 제목 | 12px / 500 | `--ds-gray-700`, 기본 머리글 |
| 기업 설명·이번 작업 담당자 등 보조 값 | 12px / 400 | `--ds-gray-700`, `.ds-table-secondary` |

표 안의 WorkspaceStatus는 일반 값과 같은 14px·400으로 표시하고, 테두리·배경 없이 기존 semantic 색상 점만 사용한다. 표 밖의 상태 배지는 기존 표현을 유지한다. 날짜·숫자는 `tabular-nums`로 맞춘다. 이력 표에서 기업명과 설명, 이번 작업 상태와 담당자 사이에는 `--layout-label-gap`(8px)을 적용한다.

이력 화면은 검색·필터 → 표 → 페이지 이동 순서로 배치한다. 바깥 여백 24px(700px 이하 12px), 검색창 최대 384px, 표 위 도구 간격 16px이다. 검색창은 항상 표시하고 필터를 오른쪽에 둔다. 공간이 부족하면 도구를 다음 줄에 배치한다. 예제에서 가져온 것은 배치와 표 표현이며, 기존 열·필터·단일 기업 선택 및 상세 작업을 유지한다. 예제의 다중 선택·열 숨김·행 메뉴는 이력 업무에 필요한 동작이 정의되지 않아 도입하지 않는다. 이러한 간격·폭은 공식 수치로 인용하는 것이 아닌 우리 제품의 적용값이다.

Table에 `containerProps`를 추가해 ref·스크롤 기록·키보드 접근을 전달한다. **표 바깥에 별도 overflow wrapper를 중첩하지 않는다.** 머리글과 본문은 같은 스크롤 영역을 사용한다. 표 영역은 Tab으로 접근한 뒤 방향키/PageDown으로 스크롤할 수 있다. 버튼·Collapsible/Popover trigger는 Radix 합성으로 data-slot이 달라질 수 있으므로 공통 recipe 클래스에 스타일을 적용한다.

빈 결과 안내와 초기화 행동은 전체 표 너비가 아닌 현재 보이는 표 영역에 맞춘다. 공통 스크롤 컨테이너의 `container-type: inline-size`와 `100cqw`를 사용하고 좌우 20px을 유지한다. 가로 스크롤 후에도 안내가 화면 밖으로 사라지지 않도록 sticky 위치를 사용한다.

이력 표의 960px 최소 너비와 기업 설명 최대 320px/2줄·프로젝트 제목 240px은 기존 화면 규칙이다. 페이지당 15개는 부모 화면의 현재 값이며 공통 Table에 저장하지 않는다. TanStack Data Table은 조합 가이드이므로 이번에는 추가하지 않았다. 서버 커서와 총 개수는 후속 API adapter가 전달한다.

`/design-system.html#data-components`에서 **운영과 동일한 React 공통 컴포넌트**의 정상·로딩·빈 결과·오류와 페이지 이동, 검색 선택, 접힌 메시지, 알림을 확인한다. 갤러리 자료는 예시이며 저장하지 않는다.

## 전체 어드민 적용

- 공통 `AppShell`은 그핵드인·관리자·NUT의 사이드바와 본문 영역을 관리한다. 대협은 기존 3칸 작업 공간을 유지하며 같은 `AppSidebar`를 사용한다. 메뉴는 `@dhbot/ui-shell`의 `reachableApps(role)`에서 가져오므로 권한과 메뉴 기준이 분리되지 않는다.
- 기존 기본 `Button`·`Tag` 호출은 `AppButton`·`AppTag` 어댑터를 통해 공통 shadcn Button·상태 Badge로 표시한다. `htmlType`, `disabled`, `loading`, 이벤트 처리와 기존 검증은 화면에 남는다.
- Ant `Form`, `Table`, `Select`, `InputNumber`, `Modal`, `Descriptions` 등 복잡한 컴포넌트는 유지하고 공통 Ant 테마로 표시한다. 라이브러리 전면 교체는 이번 적용 범위에 포함하지 않는다.
- `brand.css`의 기존 변수명은 호환용 별칭이다. 별도 팔레트나 `installTokens()`를 설치하지 않는다. 새 코드는 역할 토큰을 직접 사용한다.
- 일반 페이지는 본문 최대 1400px, 가로 여백 20px, 그룹 간격 24px을 사용한다. 데이터 표는 기존 가로 스크롤을 유지한다. 대협의 전체 높이·패널 리사이즈와 각 모듈의 기존 모바일 전환 기준은 유지한다.
- 검수 및 작업 순서는 [전체 적용 기록](../../docs/design-system-rollout.md)을 따른다.

## B안 네비게이션과 작은 글씨 역할

- 근거: [Intercom 패널 접기](https://www.intercom.com/help/en/articles/7911926-customize-the-inbox-to-suit-you-and-how-you-work-best), [Slack 전역/내부 메뉴 구분](https://slack.com/help/articles/212596808-Adjust-your-sidebar-preferences), [shadcn 중첩 Sidebar 예제](https://ui.shadcn.com/blocks/sidebar#sidebar-09). 가져오는 것은 전역/내부 메뉴의 역할 구분과 내부 메뉴를 접어 본문 공간을 확보하는 방식이다. 메일 목록을 우리 내부 메뉴로 그대로 복사하지 않는다.
- `AppSidebar`의 `appearance="rail"`은 같은 앱 목록과 역할별 접근 경로를 아이콘으로 표시한다. 커서 또는 키보드 포커스가 들어오면 52→228px로 겹쳐 펼치고 나가면 접는다. 전역 메뉴에는 토글 버튼이 없고, 내부 메뉴의 접힘 상태와 독립적으로 동작한다. 다른 앱에서 사용하는 기본 Sidebar와 hover 펼침은 유지한다.
- `WorkspaceSectionSidebar`는 내부 메뉴·현재 페이지·모바일 앱 이동을 표시한다(접기 버튼은 `ShellToolbar`). 화면은 항목과 이동 콜백을 전달한다. `DhWorkspaceNavigation`은 대협의 세 페이지와 기존 권한에 따른 운영 링크를 조합한다.
- 내부 메뉴는 왼쪽에 고정한 버튼 하나로 접고 펼친다. 버튼은 메뉴 안쪽이 아닌 `WorkspaceSectionSidebar`의 고정 chrome에 속하며 화면별로 복제하지 않는다. 축소된 메뉴 링크는 숨김과 함께 키보드 접근도 막는다. 전역 앱 링크는 항상 accessible name과 shadcn Tooltip을 제공한다. 내부 페이지 선택에는 `aria-current="page"`를 표시한다. 이동 콜백이 false를 반환하면 모바일 메뉴도 유지한다. 모바일 Sheet를 열었을 때는 같은 왼쪽 위치의 닫기 버튼을 패널 안에 제공한다.
- 너비 52/176px과 66px 헤더는 우리 제품의 적용값이며 공식 수치가 아니다. 내부 메뉴를 접으면 본문 왼쪽 시작점은 52px이다. 모바일 메뉴는 shadcn 기본 Sheet 너비를 사용한다.
- 내부 메뉴의 제목 노출은 `showTitle`로 관리한다. 대협에서는 false를 전달한다. 신규 발굴은 별도 페이지 제목/목록 제목 칸을 제거하며 가운데·기업 정보 헤더만 유지한다. 목록 도구 아래 구분선은 사용하지 않는다.
- 신규 발굴의 기업 목록은 `--layout-company-list-width: 384px` 고정 너비이며 Resizable 대상에서 제외한다. 검색·담당·상태는 한 줄에 두고 가운데와 기업 정보 사이만 너비를 조절한다. 기존 900px 이하 화면에서는 목록을 전체 너비 패널로 연다. 아주 좁은 화면에서 도구가 들어가지 않으면 도구 영역만 가로 스크롤한다.
- `.dw-section-workspace`의 글씨 역할: 페이지·기업·상세 제목 16px/600, 섹션 제목·관계자·메시지 제목 14px, 본문·메뉴 14px, 보조 정보 12px. 기존 MDC 원본 스케일은 유지하고 `--workspace-title-size`, `--workspace-section-size`로 화면에서 사용하는 역할을 정한다. 12px 이하로 모든 글씨를 일괄 축소하지 않는다.
- 연락/협업 표의 14px/12px 역할과 두 줄 사이 8px 간격은 유지한다. `design-system.html#workspace-navigation`은 동일한 실제 컴포넌트로 이동과 접기, 글씨 역할을 확인하는 예시다.

### 신규 발굴 패널의 좌우 정렬

목록·가운데 작업·기업 정보의 스크롤 본문에는 `scrollbar-gutter: stable both-edges`를 적용한다. 스크롤바를 위한 예약 공간을 양쪽에 동일하게 둬 내용이 왼쪽으로 치우치지 않게 한다. 목록 행은 기존 8px 바깥 여백·12px 안쪽 여백, 가운데와 기업 정보는 20px 본문 여백을 유지한다.

`useAlignedScroll`로 측정한 전체 예약 공간의 절반을 헤더·하단 버튼의 양쪽 여백에도 반영한다. 중첩된 메시지 작성은 `.uw-center`에 측정값을 공유해 제목·본문·하단 버튼·패널 조절 버튼의 정렬선을 맞춘다. 내부 네비게이션의 비어 있는 상단에는 구분선을 표시하지 않는다. 900px 이하 목록의 필터 사이 간격은 8px로 하여 한 줄을 유지한다. 고정 내부 메뉴 버튼 공간은 기존 예외 규칙을 유지한다.


### 수주 분기 표시와 설정

수주 분기는 메시지 화면에서 수정 가능한 필드가 아닌 고정값이다. `MessageComposer`의 라벨은 caption, 값은 기존 section 글씨 역할을 사용하며 개인 선택 dropdown/필수 표시/추가 버튼을 두지 않는다. 미설정과 조회 실패는 구분해 팀장 설정 또는 재조회 경로를 제공한다. `AcquisitionQuarterSettings`는 기존 운영 화면에서만 Field/Input/Select/Button과 공통 Confirmation Dialog로 등록·적용을 제공한다. 새로운 팔레트/간격 스케일을 추가하지 않는다.


## 대외협력 설정 페이지 (2026-11-17)

`/dh?view=settings`(예전 주소 `view=operations`도 같은 페이지)는 수주 분기·검토 큐와 배정·메일 양식·발신 정보 네 구역을 shadcn Tabs(`components/ui/tabs.tsx`)로 나누고 `?section=`에 현재 구역을 둔다. 구역을 옮겨도 입력이 남도록 모든 구역을 마운트해 두고 숨기기만 한다. 본문 폭은 메일 양식만 `--layout-page-max`, 나머지 구역은 960px이다.

배치는 `operations.css`에 있고 색·간격은 공통 토큰만 참조한다. 오류는 `WorkspaceError`, 배정 미리보기와 양식 수정 이력은 `WorkspaceTable`, 확정·수정 버리기는 공통 Confirmation Dialog, 빈 양식과 누락된 발신 정보는 `WorkspaceStatus`(warning)로 표시한다. 메일 양식 구역은 목록 280px · 편집기 · 안내 280px 3열이며 컨테이너 폭 1100px 이하에서 안내가 아래로, 700px 이하에서 1열이 된다. 미리보기의 AI 구간은 `--ds-surface-selected`, 담당자 입력 자리는 warning 계열, 쓸 수 없는 이름은 `--destructive`로 구분한다. 초안 화면의 양식 선택은 기존 Select와 Field를 쓴다.
