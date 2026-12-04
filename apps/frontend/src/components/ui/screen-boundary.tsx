import { Component, type ReactNode } from "react";
import { AppButton as Button } from "@/components/ui/app-button";

// 화면 하나가 그리다 오류를 내도 앱 전체가 사라지지 않게 잡는다(오류 경계가 없으면 React가 화면을 통째로 지워서
// 다크 모드·데스크톱 앱에서는 까맣게 보였다). 사이드바는 남기고 본문 자리에만 안내를 띄운다.
//
// 배포 직후 흔한 원인: 열어 둔 화면이 아직 안 받은 다음 화면 코드(옛 파일 이름)를 요청하면 새 배포엔 그 파일이 없다.
// 그때는 한 번 새로고침해서 새 버전을 받는다(1분 안에 또 나면 무한 새로고침 대신 안내를 띄운다).
const STALE_CODE = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|not a valid JavaScript MIME type|ChunkLoadError/i;
const KEY = "gh-reloaded-for-new-version";

export function reloadForNewVersion(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* 저장소를 못 써도 한 번은 새로고침한다 */
  }
  window.location.reload();
  return true;
}

export class ScreenBoundary extends Component<{ resetKey?: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error("[screen]", error);
    if (STALE_CODE.test(String(error?.message))) reloadForNewVersion();
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    // 다른 화면으로 옮기면 다시 그려 본다.
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="ds-screen-error" role="alert">
        <h2>화면을 여는 중에 문제가 생겼어요</h2>
        <p>새로고침하면 대부분 해결돼요. 계속되면 관리자에게 알려 주세요.</p>
        <Button type="primary" onClick={() => window.location.reload()}>
          새로고침
        </Button>
      </div>
    );
  }
}
