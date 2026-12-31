import { useEffect, useId, useState, type CSSProperties } from "react";
import mermaid from "mermaid";
import { useTheme } from "../../lib/theme";

// 그리는 동안 임시 요소와 설정을 같이 쓰므로 한 번에 하나씩 그린다.
let queue: Promise<unknown> = Promise.resolve();

function draw(id: string, code: string, dark: boolean) {
  const next = queue.then(async () => {
    // strict: 글의 HTML을 거르고 클릭 동작을 막는다. 색은 백서가 %%{init}%%·classDef로 정한 것이 이긴다.
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      theme: dark ? "dark" : "neutral",
      fontFamily: getComputedStyle(document.body).fontFamily,
    });
    await document.fonts?.ready; // 글자 폭을 재서 상자를 그린다.
    return (await mermaid.render(id, code)).svg;
  });
  queue = next.catch(() => undefined);
  return next;
}

// 백서의 머메이드 코드 블록을 그림으로. 다 그리기 전과 문법이 틀렸을 때는 코드를 그대로 보여 준다.
export default function MermaidDiagram({ code }: { code: string }) {
  const id = `mermaid-${useId().replace(/\W/g, "")}`;
  const { resolved } = useTheme();
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    draw(id, code, resolved === "dark").then(
      (result) => {
        if (!live) return;
        setSvg(result);
        setFailed(false);
      },
      (error) => {
        console.error("[projects] 다이어그램을 그리지 못했습니다", error);
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [id, code, resolved]);

  if (failed || !svg)
    return (
      <pre className="notion-code">
        <code>{code}</code>
      </pre>
    );
  // 원래 폭(머메이드가 max-width로 적는다). 좁은 화면에서 글자가 읽히는 크기까지만 줄인다(NotionBlocks.css).
  const width = /max-width:\s*([\d.]+px)/.exec(svg)?.[1] ?? "0px";
  return <div className="notion-mermaid" style={{ "--mermaid-width": width } as CSSProperties} dangerouslySetInnerHTML={{ __html: svg }} />;
}
