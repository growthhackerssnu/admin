import type { PublicBlock } from "../api";
import { PublicDiagram } from "../../site/PublicDiagram";
import "./NotionBlocks.css";

// 홈페이지 공개 소개 본문(서버에 저장된 복사본) 렌더러. 백서 렌더러와 같은 글꼴·간격
// (.notion-body)을 쓴다. 이어지는 목록 줄은 하나의 <ul>로 묶는다.
export function PublicBlocks({ blocks }: { blocks: PublicBlock[] }) {
  const groups: (PublicBlock | PublicBlock[])[] = [];
  for (const block of blocks) {
    const last = groups[groups.length - 1];
    const isList = block.type === "text" && block.list && !block.quote;
    if (isList && Array.isArray(last)) last.push(block);
    else groups.push(isList ? [block] : block);
  }

  return (
    <>
      {groups.map((group, i) =>
        Array.isArray(group) ? (
          <ul key={i}>
            {group.map((item, j) => (
              <li key={j}>{item.type === "text" ? item.text : null}</li>
            ))}
          </ul>
        ) : (
          <Block key={i} block={group} />
        ),
      )}
    </>
  );
}

// 소개 글의 "주제 1." · "주제 1-1." 줄은 문단으로 저장되지만 사실상 소제목이다. 둘 다 같은 굵은 문단이면
// 단계가 안 보여서 "주제 N."은 한 단계 큰 제목, "주제 N-M."은 굵은 작은 제목으로 그린다.
// 홈페이지(public/site/assets/site.js의 topicLevel)도 같은 규칙이다.
export function topicLevel(text: string): 1 | 2 | null {
  if (/^\s*주제\s*\d+\s*-\s*\d+/.test(text)) return 2;
  if (/^\s*주제\s*\d+\s*[.:)]/.test(text)) return 1;
  return null;
}

function Block({ block }: { block: PublicBlock }) {
  switch (block.type) {
    case "heading":
      return <h2>{block.text}</h2>;
    case "image":
      return (
        <figure className="notion-image">
          <img src={block.url} alt="" loading="lazy" />
        </figure>
      );
    case "mermaid":
      return <PublicDiagram code={block.code} />;
    case "text":
      if (block.quote) return <blockquote>{block.text}</blockquote>;
      if (!block.list) {
        const level = topicLevel(block.text);
        if (level === 1) return <h3>{block.text}</h3>;
        if (level === 2) return <h4>{block.text}</h4>;
      }
      return <p>{block.bold ? <strong>{block.text}</strong> : block.text}</p>;
  }
}
