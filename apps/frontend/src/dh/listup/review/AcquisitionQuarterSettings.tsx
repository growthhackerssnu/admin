import { HeaderIconButton } from "@/components/ui/header-icon-button";
import { Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { LoadingScreen } from "@/lib/LoadingScreen";
import { useConfirmation } from "@/components/ui/confirmation-dialog";
import {
  quarterLabel,
  type AcquisitionRound,
  type TargetQuarter,
} from "./contracts";
import type { AcquisitionQuarterApi } from "./acquisitionQuarter";
import { HumanReviewApiError } from "./humanReviewApi";

/** Rendered only after the operations API confirms team-lead/admin access. */
export function AcquisitionQuarterSettings({
  api,
}: {
  api: AcquisitionQuarterApi;
}) {
  const [round, setRound] = useState<AcquisitionRound | null>(null);
  const [quarters, setQuarters] = useState<TargetQuarter[]>([]);
  const [selected, setSelected] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [year, setYear] = useState(new Date().getFullYear());
  const [part, setPart] = useState("1");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // Keep the exact body and key when a response is lost; retries must not start a second round.
  const attempts = useRef(new Map<string, string>());
  const lock = useRef(false);
  const { confirm, dialog } = useConfirmation();
  const reload = useCallback(async () => {
    setReady(false);
    const [current, choices] = await Promise.all([
      api.current(),
      api.quarters(),
    ]);
    setRound(current);
    setQuarters(choices);
    setSelected(current?.targetQuarter.id ?? "");
    setReady(true);
  }, [api]);
  const act = async (action: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      if (
        failure instanceof HumanReviewApiError &&
        failure.code === "ROUND_CHANGED"
      ) {
        await reload().catch(() => setReady(false));
        setError(
          "다른 관리자가 수주 분기를 변경했어요. 현재 설정을 확인한 뒤 다시 적용해주세요.",
        );
      } else
        setError(
          failure instanceof Error
            ? failure.message
            : "수주 분기를 저장하지 못했어요.",
        );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  useEffect(() => {
    void reload().catch(() =>
      setError("수주 분기 설정을 불러오지 못했어요."),
    );
  }, [reload]);
  const keyFor = (signature: string) => {
    if (!attempts.current.has(signature))
      attempts.current.set(signature, crypto.randomUUID());
    return attempts.current.get(signature)!;
  };
  /** 고른 분기를 바로 확인 창으로 묻고 적용한다. 그만두면 지금 분기로 돌아간다. */
  const apply = async (id: string) => {
    setSelected(id);
    setNotice("");
    const description = round
      ? "현재 수주 분기가 종료돼요. 기존 메시지 업무는 읽기 전용으로 전환되고, 발송 후 수주 결과가 미정인 기업은 미확인으로 기록돼요. 새 수주 분기를 적용할까요?"
      : "선택한 분기를 팀의 수주 분기로 적용할까요?";
    if (!(await confirm(description, "수주 분기 적용", "적용"))) {
      setSelected(round?.targetQuarter.id ?? "");
      return;
    }
    const expected = round?.id ?? null;
    const signature = JSON.stringify({ selected: id, expected });
    try {
      const result = await api.set(id, expected, keyFor(signature));
      setRound(result.currentRound);
      setSelected(result.currentRound.targetQuarter.id);
      setNotice(
        result.closedRoundId
          ? `수주 분기를 변경했어요. 미확인 전환 ${result.unresolvedCount}건.`
          : "수주 분기를 설정했어요.",
      );
    } catch (failure) {
      setSelected(round?.targetQuarter.id ?? "");
      throw failure;
    }
  };
  return (
    <section className="uw-ops-section" aria-labelledby="ops-quarter-title">
      {dialog}
      <div className="uw-ops-section-head">
        <div>
          <h2 id="ops-quarter-title">수주 분기</h2>
        </div>
      </div>
      {!ready && !error && (
        <LoadingScreen inline />
      )}
      {ready && (
        <>
          <div className="uw-ops-quarter-controls">
            <Select
              value={selected}
              disabled={busy}
              onValueChange={(id) => {
                if (id && id !== round?.targetQuarter.id) void act(() => apply(id));
              }}
            >
              <SelectTrigger className="uw-ops-quarter-select" aria-labelledby="ops-quarter-title">
                <SelectValue placeholder="분기 선택" />
              </SelectTrigger>
              <SelectContent position="popper" className="dw-select-content">
                {quarters.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {quarterLabel(item).replace("-Q", "년 ")}분기
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <HeaderIconButton icon={adding ? X : Plus} label={adding ? "닫기" : "분기 추가"} disabled={busy} aria-expanded={adding} onClick={() => setAdding(!adding)} />
            {busy && <Spinner aria-label="저장 중" />}
          </div>
          {adding && (
            <div className="uw-ops-quarter-controls">
              <Field>
                <FieldLabel htmlFor="ops-quarter-year" required>
                  연도
                </FieldLabel>
                <Input
                  id="ops-quarter-year"
                  type="number"
                  min={2000}
                  max={2100}
                  aria-required="true"
                  value={Number.isFinite(year) ? year : ""}
                  disabled={busy}
                  onChange={(event) => setYear(event.target.valueAsNumber)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="ops-quarter-part" required>
                  분기
                </FieldLabel>
                <Select value={part} disabled={busy} onValueChange={setPart}>
                  <SelectTrigger id="ops-quarter-part" aria-required="true">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="dw-select-content">
                    {[1, 2, 3, 4].map((item) => (
                      <SelectItem key={item} value={String(item)}>
                        {item}분기
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Button
                variant="outline"
                disabled={
                  busy || !Number.isInteger(year) || year < 2000 || year > 2100
                }
                onClick={() =>
                  void act(async () => {
                    const signature = JSON.stringify({ year, part });
                    const registered = await api.register(
                      year,
                      Number(part),
                      keyFor(signature),
                    );
                    setQuarters((previous) =>
                      [
                        ...previous.filter((item) => item.id !== registered.id),
                        registered,
                      ].sort(
                        (a, b) => a.year - b.year || a.quarter - b.quarter,
                      ),
                    );
                    setAdding(false);
                    await apply(registered.id);
                  })
                }
              >
                추가
              </Button>
            </div>
          )}
        </>
      )}
      {error && (
        <p className="uw-ops-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="uw-ops-notice" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}
