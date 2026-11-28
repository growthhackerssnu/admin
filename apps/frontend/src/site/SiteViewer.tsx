import { Button } from "antd";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import "./editor.css";
import { PageHeader } from "@/components/ui/page-header";

// /pr/site — 홈페이지(ghsnu.com 복제본)를 편집 없이 그대로 본다. 공개 주소는 /site/index.html.
export default function SiteViewer() {
  const role = useAppRole();
  return (
    <AppShell role={role} current="siteView">
      <main className="pr-viewer">
        <PageHeader
          title="사이트 보기"
          subtitle="로그인 없이 누구나 보는 홈페이지 그대로입니다. 고치려면 '홈페이지 편집'으로 가세요."
          actions={
            <Button href="/site/index.html" target="_blank">
              새 창에서 열기
            </Button>
          }
        />
        <iframe className="pr-viewer__frame" title="홈페이지" src="/site/index.html" />
      </main>
    </AppShell>
  );
}
