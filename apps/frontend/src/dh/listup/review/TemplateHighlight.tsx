import { useRef, type ReactNode } from "react";
import { templateTokens } from "./messageTemplates";
import "./TemplateHighlight.css";

// 메일 양식 칸에서 {{이름}}·{{AI:이름}}·{{입력:이름}} 자리를 파란색으로 보여 준다(모르는 자동 입력은 빨간색).
// 입력 칸 자체는 그대로 두고(커서·선택·붙여넣기·remember 그대로), 같은 글자를 칸 뒤에 겹쳐 그려 색만 입힌다.
// 칸의 글자는 투명하게 하고 커서만 보인다(TemplateHighlight.css).
export function TemplateHighlight({
  value,
  known,
  multiline,
  children,
}: {
  value: string;
  /** 서버가 채울 수 있는 자동 입력 이름. 여기 없는 {{이름}}은 빨간색. */
  known: ReadonlySet<string>;
  multiline?: boolean;
  /** Input 또는 Textarea 하나 */
  children: ReactNode;
}) {
  const backdrop = useRef<HTMLDivElement>(null);
  const parts: ReactNode[] = [];
  let at = 0;
  for (const token of templateTokens(value)) {
    if (token.index > at) parts.push(value.slice(at, token.index));
    const bad = token.kind === "auto" && !known.has(token.name);
    parts.push(
      <mark key={token.index} className={bad ? "tpl-hl__token tpl-hl__token--bad" : "tpl-hl__token"}>
        {token.raw}
      </mark>,
    );
    at = token.index + token.raw.length;
  }
  parts.push(value.slice(at));
  return (
    <div
      className={`tpl-hl${multiline ? " tpl-hl--multi" : ""}`}
      // 칸이 스크롤되면 겹친 글자도 같이 움직인다(scroll은 거품이 안 올라와 capture로 받는다).
      onScrollCapture={(event) => {
        const el = event.target as HTMLElement;
        if (backdrop.current) {
          backdrop.current.scrollTop = el.scrollTop;
          backdrop.current.scrollLeft = el.scrollLeft;
        }
      }}
    >
      <div ref={backdrop} className="tpl-hl__backdrop" aria-hidden>
        {parts}
        {/* 끝 줄바꿈도 같은 높이가 되게 */}
        {multiline && "​"}
      </div>
      {children}
    </div>
  );
}
