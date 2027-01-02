import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CircleAlertIcon, MailPlusIcon } from "lucide-react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { AppButton as Button } from "@/components/ui/app-button";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PersonName } from "@/components/ui/person-avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Spinner } from "@/components/ui/spinner";
import { WorkspaceStatus, type WorkspaceTone } from "@/components/ui/workspace-status";
import { reachableApps } from "@dhbot/ui-shell";
import { useAppRole } from "@/components/ui/app-shell";
import { useNavAccess } from "@/components/ui/use-nav-access";
import { useSession } from "../../lib/useSession";
import { getWorkspaceInvite, inviteToWorkspace, type InviteTarget, type WorkspaceInvite, type WorkspaceInviteResult, type WorkspacePerson } from "../lib/api";
import "./workspace-invite.css";

// 새 기수를 Slack이나 구글 드라이브에 초대한다(관리자·HR 팀장). Slack은 OT 때, 드라이브는 루키 발표 뒤라 하나씩 고른다.
// 메일 문구는 HR 설정에서 고친다(recruit/InviteMailEditor.tsx).

const day = (at: Date) => new Date(at.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
const plusDays = (n: number) => day(new Date(Date.now() + n * 24 * 60 * 60 * 1000));
const short = (at: string) => `${Number(at.slice(5, 7))}/${Number(at.slice(8, 10))}`;

type Chip = { label: string; tone: WorkspaceTone };
const UNKNOWN: Chip = { label: "확인 못 함", tone: "neutral" };
const slackChip = (p: WorkspacePerson): Chip =>
  p.slack === null ? UNKNOWN : p.slack ? { label: "들어옴", tone: "success" } : p.slackSentAt ? { label: `메일 보냄 ${short(day(new Date(p.slackSentAt)))}`, tone: "info" } : { label: "없음", tone: "neutral" };
const driveChip = (p: WorkspacePerson): Chip => (p.drive === null ? UNKNOWN : p.drive ? { label: "들어옴", tone: "success" } : { label: "없음", tone: "neutral" });
const resultChip = (to: InviteTarget, result: WorkspaceInviteResult["result"]): Chip =>
  result === "failed" ? { label: "실패", tone: "danger" } : result === "in" || to === "drive" ? { label: "들어옴", tone: "success" } : { label: "메일 보냄", tone: "info" };
// 처음 골라 둘 사람: 아직 안 들어왔고, Slack이면 메일도 안 보낸 사람.
const waiting = (to: InviteTarget, people: WorkspacePerson[]) => new Set(people.filter((p) => p[to] === false && (to === "drive" || !p.slackSentAt)).map((p) => p.id));

export function WorkspaceInviteButton() {
  const token = useSession()?.access_token;
  const role = useAppRole();
  const canEditMail = reachableApps(role, useNavAccess(role)).includes("hrSettings");
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState<InviteTarget>("slack");
  const [data, setData] = useState<WorkspaceInvite>();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [url, setUrl] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [results, setResults] = useState<Map<string, WorkspaceInviteResult>>();
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function load(cohort?: number) {
    setLoading(true);
    setError(undefined);
    setResults(undefined);
    try {
      const next = await getWorkspaceInvite(token!, cohort);
      setData(next);
      setPicked(waiting(to, next.people));
      const alive = next.link && next.link.expiresOn >= plusDays(0);
      setUrl(alive ? next.link!.url : "");
      setExpiresOn(alive ? next.link!.expiresOn : plusDays(30));
    } catch (e) {
      setError(e instanceof Error ? e.message : "명단을 불러오지 못했어요.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (open && token) void load();
  }, [open]);

  const people = data?.people ?? [];
  const chosen = people.filter((p) => picked.has(p.id));
  const ready = chosen.length > 0 && (to === "slack" ? Boolean(url.trim() && expiresOn) : data?.drive?.canShare);

  async function submit() {
    setBusy(true);
    setError(undefined);
    try {
      const sent = await inviteToWorkspace(token!, to, chosen.map((p) => p.id), to === "slack" ? { url: url.trim(), expiresOn } : undefined);
      setResults(new Map(sent.results.map((r) => [r.id, r])));
    } catch (e) {
      setError(e instanceof Error ? e.message : "초대하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <>
      <HeaderIconButton icon={MailPlusIcon} label="Slack·드라이브 초대" onClick={() => setOpen(true)} disabled={!token} />
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Slack·드라이브 초대</DialogTitle>
          </DialogHeader>
          <div className="ws-invite">
            {data && !results && (
              <ToggleGroup
                type="single"
                size="sm"
                aria-label="초대할 곳"
                value={to}
                disabled={busy || loading}
                onValueChange={(value) => {
                  if (!value) return;
                  setTo(value as InviteTarget);
                  setPicked(waiting(value as InviteTarget, people));
                  setError(undefined);
                }}
              >
                <ToggleGroupItem value="slack">Slack</ToggleGroupItem>
                <ToggleGroupItem value="drive">드라이브</ToggleGroupItem>
              </ToggleGroup>
            )}
            {data && !results && (
              <div className="ws-invite__form">
                <Field>
                  <FieldLabel htmlFor="ws-cohort">기수</FieldLabel>
                  <Select value={data.cohort ? String(data.cohort) : undefined} onValueChange={(v) => void load(Number(v))} disabled={busy || loading}>
                    <SelectTrigger id="ws-cohort">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {data.cohorts.map((c) => (
                        <SelectItem key={c} value={String(c)}>
                          {c}기
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                {to === "slack" && (
                  <>
                <Field>
                  <FieldLabel htmlFor="ws-link">Slack 초대 링크</FieldLabel>
                  <Input id="ws-link" type="url" placeholder="https://join.slack.com/t/…" value={url} disabled={busy} onChange={(e) => setUrl(e.target.value)} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ws-expires">만료일</FieldLabel>
                  <Input id="ws-expires" type="date" min={plusDays(0)} max={plusDays(30)} value={expiresOn} disabled={busy} onChange={(e) => setExpiresOn(e.target.value)} />
                </Field>
                  </>
                )}
              </div>
            )}
            {loading ? (
              <Spinner />
            ) : (
              data && (
                <ul className="ws-invite__list" aria-label="초대할 사람">
                  <li className="ws-invite__head" aria-hidden>
                    <span />
                    <span>{data.cohort}기</span>
                    <span>Slack</span>
                    <span>드라이브</span>
                  </li>
                  {people
                    .filter((p) => !results || results.has(p.id))
                    .map((p) => {
                      const r = results?.get(p.id);
                      const chips = { slack: slackChip(p), drive: driveChip(p) };
                      if (r) chips[to] = resultChip(to, r.result);
                      return (
                        <li key={p.id}>
                          {results ? <span /> : <Checkbox aria-label={p.name} checked={picked.has(p.id)} disabled={busy || p[to] === true} onCheckedChange={() => toggle(p.id)} />}
                          <span className="ws-invite__who">
                            <PersonName name={p.name} photo={p.photo} />
                            <span>{p.email}</span>
                          </span>
                          <WorkspaceStatus tone={chips.slack.tone}>{chips.slack.label}</WorkspaceStatus>
                          <WorkspaceStatus tone={chips.drive.tone}>{chips.drive.label}</WorkspaceStatus>
                        </li>
                      );
                    })}
                </ul>
              )
            )}
            {data && !loading && to === "drive" && !data.drive?.canShare && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle className="line-clamp-none">드라이브 폴더에 초대할 권한이 없어요. 폴더 공유 설정을 확인하세요.</AlertTitle>
              </Alert>
            )}
            {error && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle className="line-clamp-none">{error}</AlertTitle>
              </Alert>
            )}
          </div>
          <DialogFooter>
            {results ? (
              <Button type="primary" onClick={() => setOpen(false)}>
                닫기
              </Button>
            ) : (
              <>
                {to === "slack" && canEditMail && <Link className="ws-invite__mail" to="/hr/settings?section=invite">
                  메일 문구 수정
                </Link>}
                <Button onClick={() => setOpen(false)} disabled={busy}>
                  취소
                </Button>
                <Button type="primary" loading={busy} disabled={!ready || loading} onClick={() => void submit()}>
                  {chosen.length ? `${chosen.length}명 초대` : "초대"}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
