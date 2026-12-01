import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { PageHeader } from "@/components/ui/page-header";
import SlackPage from "./SlackPage";

// /slack — 슬랙 백업. admin·acting과 19기 이후 알럼나이만(RequireApp이 /me의 slackBackup으로 막고,
// role은 RequireApp이 넣어 준다). 백엔드도 같은 규칙으로 막는다(src/slackExport/access.ts).
export default function Slack() {
  return (
    <AppShell role={useAppRole()} current="slack">
      <main>
        <PageHeader
          eyebrow="슬랙"
          title="슬랙 백업"
          subtitle="내가 볼 수 있는 모든 채널·비공개 채널·DM의 메시지, 스레드, 파일을 내 컴퓨터 폴더에 저장하고 여기서 읽기 전용으로 봅니다. 데이터는 서버에 저장되지 않습니다."
        />
        <SlackPage />
      </main>
    </AppShell>
  );
}
