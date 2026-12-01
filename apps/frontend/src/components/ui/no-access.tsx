import { Lock } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { AppButton as Button } from "./app-button";
import "./no-access.css";

// 권한 없음 안내 — 모든 화면이 같은 모양·같은 말로. 누가 쓸 수 있는지(audience)만 화면마다 다르다.
// 사이드바에서 이미 숨기므로 주소를 직접 쳤을 때만 보인다. 데이터는 백엔드가 따로 막는다.
export function NoAccess({ what, audience }: { what: string; audience: string }) {
  const navigate = useNavigate();
  return (
    <main className="no-access" role="alert">
      <Lock size={28} aria-hidden />
      <h1>권한이 없습니다</h1>
      <p>
        {what}은(는) {audience}만 볼 수 있습니다.
      </p>
      <Button onClick={() => navigate("/hr/directory", { replace: true })}>그핵드인으로 가기</Button>
    </main>
  );
}
