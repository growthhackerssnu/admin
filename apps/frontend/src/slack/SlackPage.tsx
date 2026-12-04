import { useEffect, useRef, useState } from "react";
import { CheckIcon, CircleAlertIcon, FolderOpenIcon, PauseIcon, SettingsIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AppButton as Button } from "@/components/ui/app-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress as ProgressBar } from "@/components/ui/progress";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  canUseFolders,
  canReadNow,
  ensurePermission,
  fsFolder,
  pickFolder,
  recallFolder,
  rememberFolder,
  type Folder,
} from "./folder";
import { runExport, type Progress } from "./exporter";
import { DEFAULT_FILE_OPTIONS, type FileKind, type FileOptions } from "./files";
import { AUTH_ERRORS, createSlackClient, SlackError } from "./slackClient";
import { downloadSlackFile, type SlackSession } from "./api";
import { signInWithSlack } from "./oauth";
import { conversationLabel, loadExport, type ExportData } from "./viewer/data";
import { Viewer } from "./viewer/Viewer";
import "./slack.css";

// /slack — 내 슬랙 메시지를 내 컴퓨터 폴더에 백업하고 읽기 전용으로 본다.
// 슬랙 토큰은 이 화면 메모리에만 있다(새로고침하면 다시 로그인).
export default function SlackPage() {
  const [session, setSession] = useState<SlackSession>();
  const [handle, setHandle] = useState<FileSystemDirectoryHandle>();
  const [folder, setFolder] = useState<Folder>();
  const [data, setData] = useState<ExportData | null>();
  const [progress, setProgress] = useState<Progress>();
  const [waiting, setWaiting] = useState(0);
  const [error, setError] = useState<string>();
  const [signingIn, setSigningIn] = useState(false);
  const [running, setRunning] = useState(false);
  const [fileOptions, setFileOptions] =
    useState<FileOptions>(DEFAULT_FILE_OPTIONS);
  // 백업 시작 시각·그때 이미 끝나 있던 대화 수 — 경과·남은 시간 추정용.
  const [startedAt, setStartedAt] = useState<number>();
  const doneAtStart = useRef<number>();
  const abort = useRef<AbortController>();

  const reload = async (target = folder) =>
    target && setData(await loadExport(target));
  useEffect(() => () => abort.current?.abort(), []);

  // 지난번 폴더를 기억해 두었으면 바로 연다(권한이 살아 있으면 클릭 없이, 아니면 "다시 열기" 버튼 한 번).
  const [remembered, setRemembered] = useState<FileSystemDirectoryHandle>();
  useEffect(() => {
    if (!canUseFolders()) return;
    void recallFolder().then(async (saved) => {
      if (!saved) return;
      if (await canReadNow(saved)) await openHandle(saved);
      else setRemembered(saved);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!canUseFolders())
    return (
      <div className="slk-page">
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle className="line-clamp-none">
            이 브라우저는 폴더 저장을 지원하지 않습니다.
          </AlertTitle>
          <AlertDescription>
            크롬·엣지·웨일·아크 같은 크롬 계열 브라우저의 데스크톱 버전에서 열어
            주세요.
          </AlertDescription>
        </Alert>
      </div>
    );

  async function signIn() {
    setSigningIn(true);
    setError(undefined);
    try {
      setSession(await signInWithSlack());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSigningIn(false);
    }
  }

  async function openHandle(next: FileSystemDirectoryHandle) {
    const nextFolder = fsFolder(next);
    setHandle(next);
    setFolder(nextFolder);
    setRemembered(undefined);
    setError(undefined);
    const loaded = await loadExport(nextFolder);
    setData(loaded);
    setFileOptions(loaded?.manifest.fileOptions ?? DEFAULT_FILE_OPTIONS);
    void rememberFolder(next);
  }

  async function reopen() {
    if (!remembered) return;
    if (await ensurePermission(remembered)) await openHandle(remembered).catch(() => setError("폴더를 열지 못했습니다."));
    else setError("폴더 권한이 없습니다. 폴더를 다시 골라 주세요.");
  }

  async function openFolder() {
    try {
      const next = await pickFolder();
      void rememberFolder(next);
      const nextFolder = fsFolder(next);
      setHandle(next);
      setFolder(nextFolder);
      setError(undefined);
      const loaded = await loadExport(nextFolder);
      setData(loaded);
      // 이 폴더에서 쓰던 설정을 그대로 보여준다.
      setFileOptions(loaded?.manifest.fileOptions ?? DEFAULT_FILE_OPTIONS);
    } catch (e) {
      if ((e as DOMException).name !== "AbortError")
        setError("폴더를 열지 못했습니다.");
    }
  }

  async function start(full: boolean) {
    if (!session || !folder || !handle) return;
    if (!(await ensurePermission(handle)))
      return setError("폴더에 쓸 권한이 없습니다. 폴더를 다시 열어 주세요.");
    const controller = new AbortController();
    abort.current = controller;
    setRunning(true);
    setStartedAt(Date.now());
    doneAtStart.current = undefined;
    setError(undefined);
    try {
      await runExport({
        client: createSlackClient(session.token, { onWait: setWaiting }),
        folder,
        download: (url) => downloadSlackFile(url, session.token),
        full,
        fileOptions,
        signal: controller.signal,
        // 백업 중에는 폴더를 열 때 읽은 내용을 그대로 보여주고, 끝나면 다시 읽는다.
        onProgress: (p) => {
          if (doneAtStart.current === undefined && p.done !== undefined) doneAtStart.current = p.done;
          setProgress(p);
        },
      });
      toast.success("백업을 마쳤습니다.");
    } catch (e) {
      if (e instanceof SlackError && AUTH_ERRORS.has(e.code)) {
        setSession(undefined);
        setError(
          "슬랙 로그인이 만료되었습니다. 다시 로그인한 뒤 이어서 백업하세요. 받은 데이터는 저장되어 있습니다.",
        );
      } else if ((e as DOMException).name === "AbortError") {
        toast.info("백업을 멈췄습니다. 다음에 이어서 할 수 있습니다.");
      } else if ((e as DOMException).name === "NotAllowedError") {
        setError("폴더 권한이 풀렸습니다. 폴더를 다시 열어 주세요.");
      } else {
        setError(
          `백업 중 오류: ${e instanceof Error ? e.message : String(e)}. 다시 누르면 이어서 합니다.`,
        );
      }
    } finally {
      abort.current = undefined;
      setRunning(false);
      setProgress(undefined);
      setStartedAt(undefined);
      setWaiting(0);
      await reload();
    }
  }

  const toggle = (key: FileKind | "compressPhotos", value: boolean) =>
    setFileOptions((current) => ({ ...current, [key]: value }));

  const manifest = data?.manifest;
  const convIds = manifest ? Object.keys(manifest.conversations) : [];
  const convDone = manifest ? convIds.filter((id) => manifest.conversations[id].done).length : 0;
  // 탈퇴한 계정·지운 앱과의 DM은 슬랙이 channel_not_found로 막는다. 받을 방법도 없고
  // 중요한 대화도 아니라 알리지 않는다. 그 밖의 실패만 이름으로 보여준다.
  const failed = manifest
    ? data!.conversations.filter((c) => {
        const error = manifest.conversations[c.id]?.error;
        return (
          error && !(error === "channel_not_found" && (c.is_im || c.is_mpim))
        );
      })
    : [];

  // 백업 상태 한 줄: 처음 / 중간에 멈춤(몇 개까지) / 마지막 백업 시각.
  const status = !folder
    ? null
    : !manifest
      ? { tone: "muted", text: "이 폴더에는 아직 백업이 없어요." }
      : manifest.finishedAt === null
        ? {
            tone: "warning",
            text: `지난 백업이 대화 ${convDone.toLocaleString()}/${convIds.length.toLocaleString()}개까지 받고 멈췄어요. ${session ? "이어서 받을 수 있어요." : "슬랙으로 로그인하면 이어서 받아요."}`,
          }
        : { tone: "ok", text: `마지막 백업 ${new Date(manifest.finishedAt).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })}` };

  const primary = !manifest
    ? { label: "백업 시작", full: false }
    : manifest.finishedAt === null
      ? { label: "이어서 백업", full: false }
      : { label: "새 메시지 받기", full: false };

  return (
    <div className="slk-page">
      {!folder ? (
        <section className="slk-card slk-setup" aria-label="시작하기">
          <p className="slk-setup-lead">슬랙 대화를 내 컴퓨터 폴더에 받아 두고, 여기서 언제든 다시 볼 수 있어요.</p>
          <ol className="slk-steps">
            <li>
              <span className="slk-step-num">1</span>
              <div>
                <b>백업 폴더</b>
                <p>내 컴퓨터에 백업을 저장할 폴더예요. 예전 백업을 보기만 할 때는 이것만 있으면 돼요.</p>
              </div>
              {remembered ? (
                <div className="slk-step-actions">
                  <Button type="primary" onClick={reopen}>
                    {remembered.name} 다시 열기
                  </Button>
                  <Button onClick={openFolder}>다른 폴더</Button>
                </div>
              ) : (
                <Button type="primary" icon={<FolderOpenIcon size={16} />} onClick={openFolder}>
                  폴더 열기
                </Button>
              )}
            </li>
            <li>
              <span className="slk-step-num">2</span>
              <div>
                <b>슬랙 로그인</b>
                <p>새로 받거나 새 메시지를 받을 때만 필요해요. 토큰은 이 화면에만 있고 저장하지 않아요.</p>
              </div>
              {session ? (
                <span className="slk-done"><CheckIcon size={16} /> {session.teamName}</span>
              ) : (
                <Button loading={signingIn} onClick={signIn}>슬랙으로 로그인</Button>
              )}
            </li>
          </ol>
        </section>
      ) : (
        <section className="slk-card slk-bar" aria-label="백업 상태">
          <div className="slk-bar-info">
            <span className="slk-folder"><FolderOpenIcon size={16} /> {handle?.name}</span>
            {manifest && <span className="slk-team-name">{manifest.team.name}</span>}
            {status && <span className={`slk-status slk-status--${status.tone}`}>{status.text}</span>}
          </div>
          <div className="slk-bar-actions">
            {!session ? (
              <Button type={manifest?.finishedAt === null || !manifest ? "primary" : "default"} loading={signingIn} onClick={signIn}>
                슬랙으로 로그인
              </Button>
            ) : (
              <>
                <Button type="primary" disabled={running} onClick={() => start(primary.full)}>
                  {primary.label}
                </Button>
                {manifest?.finishedAt && (
                  <Button disabled={running} onClick={() => start(true)} title="30일 넘은 스레드의 새 답글까지 받으려면 전체를 다시 받아요.">
                    전체 다시 받기
                  </Button>
                )}
              </>
            )}
            <Popover>
              <PopoverTrigger asChild>
                <Button icon={<SettingsIcon size={16} />} aria-label="받을 파일 설정">받을 파일</Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="slk-file-options">
                <b>받을 파일</b>
                {(
                  [
                    ["photos", "사진"],
                    ["videos", "동영상"],
                    ["files", "그 밖의 파일"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key}>
                    <Checkbox checked={fileOptions[key]} disabled={running} onCheckedChange={(checked) => toggle(key, checked === true)} />
                    {label}
                  </label>
                ))}
                <label>
                  <Checkbox
                    checked={fileOptions.photos && fileOptions.compressPhotos}
                    disabled={running || !fileOptions.photos}
                    onCheckedChange={(checked) => toggle("compressPhotos", checked === true)}
                  />
                  사진 압축 <small>(WebP, 최대 2048px)</small>
                </label>
                <small>바꾼 설정은 이후에 받는 메시지부터 적용돼요.</small>
              </PopoverContent>
            </Popover>
            <Button disabled={running} onClick={openFolder}>다른 폴더</Button>
          </div>
        </section>
      )}

      {error && (
        <Alert variant="destructive" className="pr-10">
          <CircleAlertIcon />
          <AlertTitle className="line-clamp-none">{error}</AlertTitle>
          <button
            type="button"
            className="absolute top-3 right-3 text-muted-foreground hover:text-foreground"
            aria-label="닫기"
            onClick={() => setError(undefined)}
          >
            <XIcon className="size-4" />
          </button>
        </Alert>
      )}

      {running && <BackupProgress progress={progress} waiting={waiting} startedAt={startedAt} doneAtStart={doneAtStart.current} onStop={() => abort.current?.abort()} />}

      {!!failed.length && !running && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>{`받지 못한 대화 ${failed.length}개`}</AlertTitle>
          <AlertDescription>
            {failed
              .map(
                (c) =>
                  `${conversationLabel(data!, c)} (${manifest!.conversations[c.id].error})`,
              )
              .join(", ")}
          </AlertDescription>
        </Alert>
      )}

      {folder && (data ? <Viewer data={data} /> : !running && (
        <div className="slk-card slk-empty">
          <p>이 폴더에는 백업이 없어요. 슬랙으로 로그인한 뒤 백업 시작을 누르세요.</p>
        </div>
      ))}
    </div>
  );
}

const minutes = (ms: number) => {
  const m = Math.round(ms / 60000);
  return m < 1 ? "1분 안" : m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간 ${m % 60}분`;
};

// 백업 진행: 전체 %(끝난 대화 ÷ 전체), 지금 받는 대화와 하는 일, 받은 메시지·파일 수, 경과·남은 시간.
// 남은 시간은 이번에 끝낸 대화 속도로 어림한다(대화마다 크기가 달라 대략이다).
export function BackupProgress({ progress, waiting, startedAt, doneAtStart, onStop }: { progress?: Progress; waiting: number; startedAt?: number; doneAtStart?: number; onStop: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const total = progress?.total ?? 0;
  const done = progress?.done ?? 0;
  const percent = progress?.phase === "done" ? 100 : total ? Math.min(99, Math.floor((done / total) * 100)) : 0;
  const elapsed = startedAt ? now - startedAt : 0;
  const finishedNow = done - (doneAtStart ?? done);
  const remaining = finishedNow >= 3 && elapsed > 20_000 ? ((total - done) * elapsed) / finishedNow : undefined;
  const what =
    !progress || progress.phase === "meta"
      ? progress?.name ? `${progress.name} 정리하는 중` : "준비하는 중"
      : progress.phase === "done"
        ? "마무리하는 중"
        : `${progress.name} — ${progress.step ?? "메시지"} 받는 중`;
  return (
    <section className="slk-card slk-progress" aria-label="백업 진행" aria-live="polite">
      <div className="slk-progress-head">
        <b>백업하는 중</b>
        <span className="slk-progress-percent">{percent}%</span>
        <Button icon={<PauseIcon size={16} />} onClick={onStop}>멈추기</Button>
      </div>
      <ProgressBar value={percent} aria-label="백업 진행률" />
      <p className="slk-progress-what">{what}</p>
      <dl className="slk-progress-stats">
        <div><dt>대화</dt><dd>{total ? `${done.toLocaleString()} / ${total.toLocaleString()}` : "—"}</dd></div>
        <div><dt>메시지</dt><dd>{(progress?.messages ?? 0).toLocaleString()}</dd></div>
        <div><dt>파일</dt><dd>{(progress?.files ?? 0).toLocaleString()}</dd></div>
        <div><dt>경과</dt><dd>{minutes(elapsed)}</dd></div>
        <div><dt>남은 시간</dt><dd>{remaining ? `약 ${minutes(remaining)}` : "계산 중"}</dd></div>
      </dl>
      {waiting > 0 && <p className="slk-progress-wait">슬랙 요청 한도로 {waiting}초 기다리는 중이에요. 멈춘 게 아니에요.</p>}
      <p className="slk-progress-note">창을 닫거나 멈춰도 받은 데까지는 저장돼요. 다음에 이어서 받을 수 있어요.</p>
    </section>
  );
}
