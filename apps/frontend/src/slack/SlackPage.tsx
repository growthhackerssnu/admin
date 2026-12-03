import { useEffect, useRef, useState } from "react";
import { CircleAlertIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AppButton as Button } from "@/components/ui/app-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress as ProgressBar } from "@/components/ui/progress";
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
        onProgress: setProgress,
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
      setWaiting(0);
      await reload();
    }
  }

  const toggle = (key: FileKind | "compressPhotos", value: boolean) =>
    setFileOptions((current) => ({ ...current, [key]: value }));

  const percent = progress?.total
    ? Math.round((progress.index / progress.total) * 100)
    : 0;
  const manifest = data?.manifest;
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
  const exportButtons = !manifest ? (
    <Button
      type="primary"
      disabled={!session || running}
      onClick={() => start(false)}
    >
      백업 시작
    </Button>
  ) : manifest.finishedAt === null ? (
    <Button
      type="primary"
      disabled={!session || running}
      onClick={() => start(false)}
    >
      이어서 백업
    </Button>
  ) : (
    <>
      <Button
        type="primary"
        disabled={!session || running}
        onClick={() => start(false)}
      >
        새 메시지 받기
      </Button>
      <Button
        disabled={!session || running}
        onClick={() => start(true)}
        title="30일 넘은 스레드의 새 답글까지 받으려면 전체를 다시 받습니다."
      >
        전체 다시 받기
      </Button>
    </>
  );

  return (
    <div className="slk-page">
      <div className="slk-toolbar">
        <div className="slk-step">
          <span className="slk-muted">슬랙</span>
          {session ? (
            <b>{session.teamName} 로그인됨</b>
          ) : (
            <Button loading={signingIn} onClick={signIn}>
              슬랙으로 로그인
            </Button>
          )}
        </div>
        <div className="slk-step">
          <span className="slk-muted">폴더</span>
          {handle && <b>{handle.name}</b>}
          {!handle && remembered && (
            <Button type="primary" onClick={reopen}>
              {remembered.name} 다시 열기
            </Button>
          )}
          <Button disabled={running} onClick={openFolder}>
            {handle || remembered ? "다른 폴더" : "폴더 열기"}
          </Button>
        </div>
        {folder && <div className="slk-step">{exportButtons}</div>}
        {manifest && (
          <span className="slk-muted">
            {manifest.finishedAt
              ? `마지막 백업 ${new Date(manifest.finishedAt).toLocaleString("ko-KR")}`
              : "백업이 끝나지 않았습니다"}
          </span>
        )}
      </div>

      {folder && (
        <div className="slk-toolbar slk-options">
          <span className="slk-muted">받을 파일</span>
          {(
            [
              ["photos", "사진"],
              ["videos", "동영상"],
              ["files", "파일"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2">
              <Checkbox
                checked={fileOptions[key]}
                disabled={running}
                onCheckedChange={(checked) => toggle(key, checked === true)}
              />
              {label}
            </label>
          ))}
          <label className="flex items-center gap-2">
            <Checkbox
              checked={fileOptions.photos && fileOptions.compressPhotos}
              disabled={running || !fileOptions.photos}
              onCheckedChange={(checked) =>
                toggle("compressPhotos", checked === true)
              }
            />
            <span>
              사진 압축 <span className="slk-muted">(WebP, 최대 2048px)</span>
            </span>
          </label>
          <span className="slk-muted">
            빼거나 다시 넣은 파일 종류는 이후에 받는 메시지부터 적용됩니다.
          </span>
        </div>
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

      {running && progress && (
        <div className="slk-progress">
          <span className="slk-progress-bar">
            <ProgressBar value={percent} aria-label="백업 진행률" />
            <span>{percent}%</span>
          </span>
          <span>
            {progress.phase === "meta"
              ? progress.name
              : `${progress.index}/${progress.total} ${progress.name}`}{" "}
            · 메시지 {progress.messages.toLocaleString()}개
            {waiting > 0 && ` · 슬랙 요청 한도로 ${waiting}초 기다리는 중`}
          </span>
          <Button onClick={() => abort.current?.abort()}>멈추기</Button>
        </div>
      )}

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

      {!folder ? (
        <div className="slk-empty">
          <h2>시작하기</h2>
          <ol>
            <li>
              예전 백업을 보기만 하려면 그 폴더를 엽니다 — 슬랙 로그인은 필요 없고,
              다음부터는 이 브라우저가 폴더를 기억합니다
            </li>
            <li>새로 받거나 새 메시지를 받으려면 슬랙으로 로그인</li>
            <li>
              백업 시작 — 다시 열면 끊긴 곳부터 이어서 하거나 새 메시지만
              받습니다
            </li>
          </ol>
        </div>
      ) : data ? (
        <Viewer data={data} />
      ) : (
        <div className="slk-empty">
          <p>
            이 폴더에는 백업이 없습니다. 슬랙으로 로그인한 뒤 백업 시작을
            누르세요.
          </p>
        </div>
      )}
    </div>
  );
}
