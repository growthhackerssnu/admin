import { useEffect, useState } from "react";
import { CalendarSyncIcon, CircleAlertIcon, CircleCheckIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AppButton as Button } from "@/components/ui/app-button";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { ApiClientError, getOperatingCohort, setOperatingCohort, type OperatingCohort } from "../lib/api";

// 운영 기수 변경. 회원의 권한·직책은 그대로 두고(그건 '기수 졸업') 안에서 쓰는 기준 기수(Notion·재무·모집·대협 발신자)만 바꾼다.
// Notion은 서버가 뒤에서 1분쯤 바꾼다 — 창을 닫아도 계속되고, 열어 두면 결과가 보인다.
export function OperatingCohortButton({ token, cohorts }: { token: string; cohorts: number[] }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<OperatingCohort>();
  const [picked, setPicked] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const running = data?.notion?.state === "running";
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const load = () =>
      getOperatingCohort(token).then(
        (next) => {
          if (!alive) return;
          setData(next);
          setError(undefined);
          setPicked((prev) => prev ?? cohorts.find((c) => c > next.cohort) ?? next.cohort);
        },
        (e) => alive && setError(e instanceof ApiClientError ? e.message : "운영 기수를 불러오지 못했어요."),
      );
    void load();
    const timer = running ? setInterval(load, 4000) : undefined;
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [open, running, token]);

  const close = () => {
    setOpen(false);
    setPicked(undefined);
    setError(undefined);
  };
  async function submit(cohort: number) {
    setBusy(true);
    setError(undefined);
    try {
      setData(await setOperatingCohort(token, cohort));
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "운영 기수를 바꾸지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  const notion = data?.notion?.to === data?.cohort ? data?.notion : null;
  const retry = notion && !running && (notion.state === "failed" || notion.failed.length > 0);
  const same = picked === data?.cohort;

  return (
    <>
      <HeaderIconButton icon={CalendarSyncIcon} label="운영 기수 변경" disabled={cohorts.length === 0} onClick={() => setOpen(true)} />
      <Dialog open={open} onOpenChange={(next) => !next && !busy && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>운영 기수 변경</DialogTitle>
          </DialogHeader>
          <div className="flex w-full flex-col gap-3">
            {data ? (
              <Select value={picked === undefined ? undefined : String(picked)} onValueChange={(v) => setPicked(Number(v))}>
                <SelectTrigger className="w-40" aria-label="운영 기수">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...new Set([data.cohort, ...cohorts])]
                    .sort((a, b) => a - b)
                    .map((c) => (
                      <SelectItem key={c} value={String(c)}>
                        {c === data.cohort ? `${c}기 (지금)` : `${c}기`}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            ) : (
              !error && <Spinner />
            )}
            {data && !same && (
              <span>노션 기수 필터, 회의록 템플릿, 재무 반기, 모집 기수, 대협 메일 발신자가 {picked}기 기준으로 바뀌어요. 홈페이지는 기수 졸업 때 바뀌어요.</span>
            )}
            {same && running && (
              <span className="flex items-center gap-2 text-muted-foreground">
                <Spinner /> 노션을 {notion?.to}기로 바꾸는 중이에요. 1분쯤 걸려요.
              </span>
            )}
            {same && notion && !running && (
              <Alert variant={retry ? "destructive" : "default"}>
                {retry ? <CircleAlertIcon /> : <CircleCheckIcon />}
                <AlertTitle className="line-clamp-none">
                  {notion.state === "failed" ? "노션을 다 바꾸지 못했어요." : `노션 필터 ${notion.views}개, 템플릿 ${notion.templates}개를 바꿨어요.`}
                </AlertTitle>
                {(notion.failed.length > 0 || notion.missing.length > 0) && (
                  <AlertDescription>
                    {notion.failed.length > 0 && <span>실패: {notion.failed.join(", ")}</span>}
                    {notion.missing.length > 0 && <span>노션 계정이 없어 템플릿에서 빠진 사람: {notion.missing.join(", ")}</span>}
                  </AlertDescription>
                )}
              </Alert>
            )}
            {error && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>{error}</AlertTitle>
              </Alert>
            )}
          </div>
          <DialogFooter>
            <Button onClick={close} disabled={busy}>
              닫기
            </Button>
            {same && retry ? (
              <Button type="primary" loading={busy} onClick={() => void submit(data!.cohort)}>
                노션 다시 바꾸기
              </Button>
            ) : (
              <Button type="primary" loading={busy} disabled={!data || same || running} onClick={() => void submit(picked!)}>
                {picked && !same ? `${picked}기로 변경` : "변경"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
