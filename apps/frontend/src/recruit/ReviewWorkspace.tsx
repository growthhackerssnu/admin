import { useEffect, useState, type ReactNode } from "react";
import { DownloadIcon } from "lucide-react";
import { LoadingScreen } from "../lib/LoadingScreen";
import type { RecruitApplicantDetail } from "../hr/lib/api";
import { NotebookView } from "./NotebookView";

// 채점 작업 화면: 왼쪽은 지원자 파일(PDF·노트북·글자 파일)을 탭으로 바로 보고, 오른쪽은 채점표.
// 퀘스트 보관함의 읽기 창처럼 앱 안에서 연다. zip 자체는 목록에서 빼고(이미 풀려 있다) 받기 링크만 둔다.

export type RecruitFile = RecruitApplicantDetail["mails"][number]["attachments"][number];

const ext = (name: string) => (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] ?? "").toLowerCase();
const TEXT = new Set(["csv", "txt", "py", "md", "json", "sql"]);
const IMAGE = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
const ORDER: Record<string, number> = { pdf: 0, ipynb: 1 };
const MAX_TEXT_LINES = 300;
/** 파일 구분: 같은 이름이 다른 zip·메일에 있을 수 있어 zip 이름과 서명 URL까지 묶는다. */
const keyOf = (f: RecruitFile) => `${f.from ?? ""}/${f.name}/${f.url ?? ""}`;

/** 화면에서 볼 파일 순서: PDF(지원서·답안) → 노트북 → 나머지. 풀린 zip은 빼고, 못 푼 zip은 남긴다. */
export function reviewFiles(files: RecruitFile[]) {
  const unpacked = new Set(files.map((f) => f.from).filter(Boolean));
  return files
    .filter((f) => !(ext(f.name) === "zip" && unpacked.has(f.name)))
    .sort((a, b) => (ORDER[ext(a.name)] ?? 9) - (ORDER[ext(b.name)] ?? 9) || a.name.localeCompare(b.name, "ko"));
}

function TextView({ url, name }: { url: string; name: string }) {
  const [text, setText] = useState<string>();
  useEffect(() => {
    let alive = true;
    fetch(url)
      .then((r) => r.text())
      .then((t) => alive && setText(t))
      .catch(() => alive && setText("파일을 읽지 못했습니다."));
    return () => {
      alive = false;
    };
  }, [url]);
  if (text === undefined) return <LoadingScreen inline />;
  const lines = text.split("\n");
  return (
    <>
      {lines.length > MAX_TEXT_LINES && (
        <p className="recruit-sub">
          {name} — 앞 {MAX_TEXT_LINES}줄만 보여 줍니다(전체 {lines.length.toLocaleString()}줄).
        </p>
      )}
      <pre className="quest-cell-code recruit-review__text">{lines.slice(0, MAX_TEXT_LINES).join("\n")}</pre>
    </>
  );
}

type RunFiles = { name: string; url: string }[];

function FileView({ file, runFiles }: { file: RecruitFile; runFiles?: RunFiles }) {
  if (!file.url) return <p className="recruit-sub">파일 주소를 만들지 못했습니다. 새로고침해 보세요.</p>;
  const e = ext(file.name);
  if (e === "pdf") return <iframe key={file.url} src={file.url} title={file.name} className="recruit-review__pdf" />;
  if (e === "ipynb") return <NotebookView url={file.url} runFiles={runFiles} />;
  if (IMAGE.has(e)) return <img src={file.url} alt={file.name} className="nb-img" />;
  if (TEXT.has(e)) return <TextView url={file.url} name={file.name} />;
  return (
    <p className="recruit-sub">
      앱에서 미리 볼 수 없는 형식입니다.{" "}
      <a href={file.url} download={file.name}>
        내려받기
      </a>
    </p>
  );
}

export type ExtraTab = { key: string; label: string; node: ReactNode };

export function ReviewWorkspace({
  files,
  initial,
  side,
  extra = [],
  initialExtra,
  runFiles,
}: {
  files: RecruitFile[];
  initial?: RecruitFile;
  /** 오른쪽 채점 패널(없으면 파일만) */
  side?: ReactNode;
  /** 파일 앞에 붙는 탭(면접 대본 등) */
  extra?: ExtraTab[];
  /** 처음 열 탭(extra의 key) */
  initialExtra?: string;
  /** 노트북 실행용 퀘스트 데이터(서명 URL) */
  runFiles?: RunFiles;
}) {
  const list = reviewFiles(files);
  const [current, setCurrent] = useState<RecruitFile | undefined>(() => list.find((f) => initial && keyOf(f) === keyOf(initial)) ?? list[0]);
  const [tab, setTab] = useState<string | undefined>(() => (!initial && initialExtra && extra.some((e) => e.key === initialExtra) ? initialExtra : undefined));
  const shownExtra = extra.find((e) => e.key === tab);
  return (
    <div className={side ? "recruit-review" : "recruit-review is-solo"}>
      <section className="recruit-review__viewer">
        <div className="recruit-review__tabs" role="tablist">
          {extra.map((e) => (
            <button key={e.key} type="button" role="tab" aria-selected={tab === e.key} className="recruit-review__tab is-extra" onClick={() => setTab(e.key)}>
              {e.label}
            </button>
          ))}
          {extra.length > 0 && list.length > 0 && <span className="recruit-review__sep" aria-hidden />}
          {list.map((f) => (
            <button
              key={keyOf(f)}
              type="button"
              role="tab"
              aria-selected={!tab && !!current && keyOf(f) === keyOf(current)}
              className="recruit-review__tab"
              onClick={() => (setTab(undefined), setCurrent(f))}
            >
              {f.name}
            </button>
          ))}
          {!tab && current?.url && (
            <a className="recruit-review__download" href={current.url} download={current.name} aria-label="이 파일 받기">
              <DownloadIcon className="size-4" aria-hidden />
            </a>
          )}
        </div>
        <div className="recruit-review__file">
          {shownExtra ? shownExtra.node : current ? <FileView key={keyOf(current)} file={current} runFiles={runFiles} /> : <p className="recruit-sub">첨부 파일 없음</p>}
        </div>
      </section>
      {side && <aside className="recruit-review__side">{side}</aside>}
    </div>
  );
}

/** 이 지원자 전형에 맞는 퀘스트 데이터(공통 + 그 전형) */
export const runFilesFor = (data: { name: string; url: string | null; track: string | null }[], track: string | null) =>
  data.filter((d) => d.url && (!d.track || d.track === track)).map((d) => ({ name: d.name, url: d.url! }));
