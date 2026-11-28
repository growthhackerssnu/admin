import { Empty } from "antd";
import { AppShell, useAppRole } from "@/components/ui/app-shell";

// /hr/quests — HR 과거 퀘스트(리크루팅 과제) 보관함. 원본은 official 계정 드라이브에 있고,
// 운영 서버 서비스 계정(admin-backend-run)으로 읽어 온다. 가져오기를 붙이기 전까지는 빈 화면이다.
export default function Quests() {
  const role = useAppRole();
  return (
    <AppShell role={role} current="quest">
      <main>
        <h1>퀘스트</h1>
        <Empty description="과거 퀘스트를 드라이브에서 가져오는 기능을 준비하고 있습니다." style={{ marginTop: 48 }} />
      </main>
    </AppShell>
  );
}
