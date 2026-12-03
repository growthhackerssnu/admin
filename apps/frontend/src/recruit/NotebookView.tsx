import { useEffect, useState } from "react";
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

export function NotebookView({ url }: { url: string }) {
  const [cells, setCells] = useState<Cell[]>();
  const [error, setError] = useState<string>();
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

  if (error) return <p className="recruit-error">{error}</p>;
  if (!cells) return <Spinner />;
  return (
    <div className="quest-markdown quest-notebook">
      {cells.map((cell, i) =>
        cell.cell_type === "markdown" ? (
          <ReactMarkdown key={i} remarkPlugins={[remarkGfm]}>
            {join(cell.source)}
          </ReactMarkdown>
        ) : cell.cell_type === "code" ? (
          <div key={i} className="quest-cell">
            <pre className="quest-cell-code">{join(cell.source)}</pre>
            {cell.outputs?.map((out, j) => <OutputView key={j} out={out} />)}
          </div>
        ) : null,
      )}
    </div>
  );
}
