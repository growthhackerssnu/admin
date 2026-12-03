import { useEffect, useRef, useState } from "react";
import { PlayIcon } from "lucide-react";
import { AppButton as Button } from "@/components/ui/app-button";
import { PyRunner, type RunResult } from "./pyRunner";
import DOMPurify from "dompurify";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Spinner } from "@/components/ui/spinner";
import "../quest/quest.css";

// 지원자가 낸 .ipynb를 화면에 그린다: 마크다운 셀, 코드 셀, 실행 결과(글자·표·그림·오류).
// 리크루팅 퀘스트 읽기 창과 같은 서식(quest-markdown·quest-cell)을 쓴다.
// 표(DataFrame)는 HTML이라 DOMPurify로 거른 뒤 넣는다. 마크다운의 raw HTML은 그리지 않는다(react-markdown 기본).

type Output = {
  output_type: string;
  text?: string | string[];
  data?: Record<string, string | string[]>;
  ename?: string;
  evalue?: string;
  traceback?: string[];
};
type Cell = { cell_type: string; source: string | string[]; outputs?: Output[]; execution_count?: number | null };

const join = (v: string | string[] | undefined) => (Array.isArray(v) ? v.join("") : (v ?? ""));
const stripAnsi = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, "");

function OutputView({ out }: { out: Output }) {
  if (out.output_type === "stream") return <pre className="quest-cell-output">{join(out.text)}</pre>;
  if (out.output_type === "error")
    return <pre className="quest-cell-output nb-out--error">{stripAnsi((out.traceback ?? [`${out.ename}: ${out.evalue}`]).join("\n"))}</pre>;
  const data = out.data ?? {};
  if (data["image/png"]) return <img className="nb-img" alt="출력 그림" src={`data:image/png;base64,${join(data["image/png"]).trim()}`} />;
  if (data["image/jpeg"]) return <img className="nb-img" alt="출력 그림" src={`data:image/jpeg;base64,${join(data["image/jpeg"]).trim()}`} />;
  if (data["text/html"])
    return <div className="nb-html quest-markdown" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(join(data["text/html"])) }} />;
  if (data["text/markdown"]) return <ReactMarkdown remarkPlugins={[remarkGfm]}>{join(data["text/markdown"])}</ReactMarkdown>;
  if (data["text/plain"]) return <pre className="quest-cell-output">{join(data["text/plain"])}</pre>;
  return null;
}

/** 실행 결과(브라우저에서 돌린 것) */
function LiveOutput({ r }: { r: RunResult }) {
  return (
    <div className="nb-live">
      {r.stdout && <pre className="quest-cell-output">{r.stdout}</pre>}
      {r.stderr && <pre className="quest-cell-output nb-out--warn">{r.stderr}</pre>}
      {r.outputs.map((o, i) =>
        "html" in o ? (
          <div key={i} className="nb-html quest-markdown" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(o.html) }} />
        ) : (
          <pre key={i} className="quest-cell-output">{o.text}</pre>
        ),
      )}
      {r.images.map((b, i) => (
        <img key={`img${i}`} className="nb-img" alt="실행 결과 그림" src={`data:image/png;base64,${b}`} />
      ))}
      {r.error && <pre className="quest-cell-output nb-out--error">{r.error}</pre>}
    </div>
  );
}

export function NotebookView({ url, runFiles }: { url: string; /** 주면 "실행해 보기" — 퀘스트 데이터 파일들 */ runFiles?: { name: string; url: string }[] }) {
  const [cells, setCells] = useState<Cell[]>();
  const [error, setError] = useState<string>();
  const runner = useRef<PyRunner>();
  const [status, setStatus] = useState<string>();
  const [codes, setCodes] = useState<Record<number, string>>({});
  const [results, setResults] = useState<Record<number, RunResult>>({});
  const [running, setRunning] = useState<number>();
  useEffect(() => () => runner.current?.dispose(), []);
  useEffect(() => {
    let alive = true;
    fetch(url)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((nb: { cells?: Cell[] }) => alive && setCells(nb.cells ?? []))
      .catch(() => alive && setError("노트북을 읽지 못했습니다. 내려받아 열어 보세요."));
    return () => {
      alive = false;
    };
  }, [url]);

  const ready = status === "ready";
  const start = () => {
    if (runner.current || !runFiles) return;
    runner.current = new PyRunner(runFiles, setStatus);
  };
  const codeOf = (i: number, c: Cell) => codes[i] ?? join(c.source);
  async function run(i: number, c: Cell) {
    if (!runner.current || !ready) return;
    setRunning(i);
    const r = await runner.current.run(codeOf(i, c).replace(/^\s*[!%].*$/gm, "")); // !pip·%matplotlib 같은 셸·매직 줄은 뺀다
    setResults((prev) => ({ ...prev, [i]: r }));
    setRunning(undefined);
  }
  async function runAll() {
    if (!cells) return;
    for (const [i, c] of cells.entries()) if (c.cell_type === "code") await run(i, c);
  }

  if (error) return <p className="recruit-error">{error}</p>;
  if (!cells) return <Spinner />;
  return (
    <div className="quest-markdown quest-notebook">
      {runFiles && (
        <div className="nb-runbar">
          {!runner.current ? (
            <Button onClick={start}>
              <PlayIcon className="size-4" aria-hidden /> 이 노트북 실행해 보기
            </Button>
          ) : ready ? (
            <>
              <Button type="primary" onClick={() => void runAll()} disabled={running !== undefined}>
                <PlayIcon className="size-4" aria-hidden /> 모두 실행
              </Button>
              <span className="recruit-sub">
                브라우저 안 격리된 파이썬에서 돕니다(퀘스트 데이터 {runFiles.length}개). 코드를 고쳐 다시 돌려 볼 수 있고, 원본 파일은 바뀌지 않습니다.
              </span>
            </>
          ) : status?.startsWith("error:") ? (
            <span className="recruit-error">실행 환경을 띄우지 못했습니다: {status.slice(6)}</span>
          ) : (
            <span className="recruit-sub">
              <Spinner className="size-4" /> {status ?? "준비 중"}… (처음엔 30초쯤 걸립니다)
            </span>
          )}
        </div>
      )}
      {cells.map((cell, i) =>
        cell.cell_type === "markdown" ? (
          <ReactMarkdown key={i} remarkPlugins={[remarkGfm]}>
            {join(cell.source)}
          </ReactMarkdown>
        ) : cell.cell_type === "code" ? (
          <div key={i} className="quest-cell">
            {ready ? (
              <div className="nb-edit">
                <textarea
                  className="quest-cell-code nb-edit__code"
                  value={codeOf(i, cell)}
                  spellCheck={false}
                  rows={Math.min(30, codeOf(i, cell).split("\n").length + 1)}
                  onChange={(e) => setCodes({ ...codes, [i]: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && e.shiftKey) {
                      e.preventDefault();
                      void run(i, cell);
                    }
                  }}
                />
                <Button type="text" aria-label="이 칸 실행 (Shift+Enter)" onClick={() => void run(i, cell)} disabled={running !== undefined}>
                  {running === i ? <Spinner className="size-4" /> : <PlayIcon className="size-4" aria-hidden />}
                </Button>
              </div>
            ) : (
              <pre className="quest-cell-code">{join(cell.source)}</pre>
            )}
            {results[i] ? <LiveOutput r={results[i]!} /> : cell.outputs?.map((out, j) => <OutputView key={j} out={out} />)}
          </div>
        ) : null,
      )}
    </div>
  );
}
