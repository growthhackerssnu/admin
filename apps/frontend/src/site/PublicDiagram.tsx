import { useEffect, useState } from "react";

// 공개 소개의 머메이드 다이어그램. 홈페이지와 같은 파일(public/site/assets/diagram.js)로 그려 색과 모양이 같다.
// 다 그리기 전과 문법이 틀렸을 때는 코드를 보여 준다.
// 전체 주소로 부른다: 개발 서버(Vite)는 public 폴더 파일을 상대 주소로 import하면 막는다.
const moduleUrl = () => new URL("/site/assets/diagram.js", window.location.origin).href;

export function PublicDiagram({ code }: { code: string }) {
  const [drawn, setDrawn] = useState<{ code: string; svg: string } | null>(null);
  useEffect(() => {
    let live = true;
    (import(/* @vite-ignore */ moduleUrl()) as Promise<{ drawDiagram: (code: string) => Promise<string> }>)
      .then((module) => module.drawDiagram(code))
      .then(
        (svg) => live && setDrawn({ code, svg }),
        (error) => console.error("[site] 다이어그램을 그리지 못했습니다", error),
      );
    return () => {
      live = false;
    };
  }, [code]);
  if (drawn?.code !== code)
    return (
      <pre className="notion-code">
        <code>{code}</code>
      </pre>
    );
  return <div className="notion-mermaid notion-mermaid--site" dangerouslySetInnerHTML={{ __html: drawn.svg }} />;
}
