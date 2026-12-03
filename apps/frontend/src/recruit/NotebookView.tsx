import { useEffect, useState } from "react";
import DOMPurify from "dompurify";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Spinner } from "@/components/ui/spinner";

// 지원자가 낸 .ipynb를 화면에 그린다: 마크다운 셀, 코드 셀, 실행 결과(글자·표·그림·오류).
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
  if (out.output_type === "stream") return <pre className="nb-out">{join(out.text)}</pre>;
  if (out.output_type === "error")
    return <pre className="nb-out nb-out--error">{stripAnsi((out.traceback ?? [`${out.ename}: ${out.evalue}`]).join("\n"))}</pre>;
  const data = out.data ?? {};
  if (data["image/png"]) return <img className="nb-img" alt="출력 그림" src={`data:image/png;base64,${join(data["image/png"]).trim()}`} />;
  if (data["image/jpeg"]) return <img className="nb-img" alt="출력 그림" src={`data:image/jpeg;base64,${join(data["image/jpeg"]).trim()}`} />;
  if (data["text/html"])
    return <div className="nb-html" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(join(data["text/html"])) }} />;
  if (data["text/markdown"]) return <ReactMarkdown remarkPlugins={[remarkGfm]}>{join(data["text/markdown"])}</ReactMarkdown>;
  if (data["text/plain"]) return <pre className="nb-out">{join(data["text/plain"])}</pre>;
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
    <div className="nb">
      {cells.map((cell, i) =>
        cell.cell_type === "markdown" ? (
          <div key={i} className="nb-md">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{join(cell.source)}</ReactMarkdown>
          </div>
        ) : cell.cell_type === "code" ? (
          <div key={i} className="nb-code">
            <div className="nb-prompt">[{cell.execution_count ?? " "}]</div>
            <div className="nb-body">
              <pre className="nb-src">{join(cell.source)}</pre>
              {cell.outputs?.map((out, j) => <OutputView key={j} out={out} />)}
            </div>
          </div>
        ) : null,
      )}
    </div>
  );
}
