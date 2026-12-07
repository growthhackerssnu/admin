import { useEffect, useRef, useState } from "react";
import { FileText, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { AcquisitionQuarterApi, Brochure } from "./acquisitionQuarter";

// 학회소개서(PDF) 하나. 이메일 수신자에게 '메일 보내기'를 하면 첨부된다. 새로 올리면 이전 파일은 지워진다.
export function BrochureSettings({ api }: { api: AcquisitionQuarterApi }) {
  const [brochure, setBrochure] = useState<Brochure | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    api.brochure().then(setBrochure, (failure: Error) => setError(failure.message));
  }, [api]);
  const run = async (action: () => Promise<Brochure>) => {
    setBusy(true);
    setError("");
    try {
      setBrochure(await action());
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "요청에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="uw-ops-section" aria-labelledby="ops-brochure-title">
      <div className="uw-ops-section-head">
        <div>
          <h2 id="ops-brochure-title">학회소개서</h2>
        </div>
      </div>
      <div className="uw-brochure">
        {brochure?.url ? (
          <a href={brochure.url} target="_blank" rel="noreferrer" className="uw-brochure__file">
            <FileText size={16} aria-hidden />
            {brochure.name}
          </a>
        ) : (
          brochure ? <span className="hw-muted">아직 없어요.</span> : <Spinner aria-label="불러오는 중" />
        )}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
          <Upload size={14} aria-hidden />
          {brochure?.url ? "바꾸기" : "올리기"}
        </Button>
        {brochure?.url && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => api.removeBrochure())}>
            빼기
          </Button>
        )}
        <input
          ref={input}
          type="file"
          accept="application/pdf"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void run(() => api.uploadBrochure(file));
          }}
        />
      </div>
      {error && <p className="uw-ops-error" role="alert">{error}</p>}
    </section>
  );
}
