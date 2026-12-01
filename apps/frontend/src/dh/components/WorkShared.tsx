import { InfoIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AppButton as Button } from "@/components/ui/app-button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { WorkProps } from "./workTypes";
import { Field } from "./Shared";
export function DecisionButtons({ company: c, execute, busy }: WorkProps) {
  const [decision, setDecision] = useState<"skipForCycle" | "excludeCompany">();
  const [note, setNote] = useState("");
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {c.route !== "신규 컨택" && (
          <Button
            disabled={busy}
            onClick={() => {
              setNote("");
              setDecision("skipForCycle");
            }}
          >
            이번 차수 건너뛰기
          </Button>
        )}
        <Button
          disabled={busy}
          onClick={() => {
            setNote("");
            setDecision("excludeCompany");
          }}
        >
          영구 제외
        </Button>
      </div>
      <Dialog
        open={!!decision}
        onOpenChange={(open) => !open && !busy && setDecision(undefined)}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>
              {decision === "skipForCycle" ? "이번 차수 건너뛰기" : "영구 제외"}
            </DialogTitle>
          </DialogHeader>
          <Alert>
            <AlertTitle className="line-clamp-none">
              {decision === "skipForCycle"
                ? "다음 수주 차수에 다시 검토합니다."
                : "앞으로의 차수에서도 검토 목록에 나타나지 않습니다."}
            </AlertTitle>
          </Alert>
          <div className="ui-block">
            <Field
              label={
                c.route === "재협업"
                  ? "재협업하지 않는 사유 (필수)"
                  : "메모 (선택)"
              }
            >
              <Textarea
                value={note}
                disabled={busy}
                onChange={(e) => setNote(e.target.value)}
                rows={4}
              />
            </Field>
          </div>
          <DialogFooter>
            <Button disabled={busy} onClick={() => setDecision(undefined)}>
              취소
            </Button>
            <Button
              type="primary"
              loading={busy}
              onClick={async () => {
                if (decision && (await execute({ type: decision, note })))
                  setDecision(undefined);
              }}
            >
              저장
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function TemplateNotice({
  company: c,
  templates,
}: Pick<WorkProps, "company" | "templates">) {
  const t = templates[c.route];
  return (
    <Alert variant={t ? "default" : "warning"}>
      {t ? <InfoIcon /> : <TriangleAlertIcon />}
      <AlertTitle className="line-clamp-none">
        {t
          ? `연결 템플릿: ${t.id} · ${t.version}`
          : `${c.route} · 템플릿 연결 필요`}
      </AlertTitle>
      <AlertDescription>
        {c.draft
          ? "기존 초안은 보존됩니다. 수신자를 변경했다면 본문 인사말도 확인해 주세요."
          : "지정된 템플릿을 연결해야 새 초안을 생성할 수 있습니다."}
      </AlertDescription>
    </Alert>
  );
}
