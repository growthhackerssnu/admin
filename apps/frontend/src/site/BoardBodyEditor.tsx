import { useMemo } from "react";
import { DOMParser as PMDOMParser, DOMSerializer, type Node } from "prosemirror-model";
import BlockEditor from "../components/editor/BlockEditor";
import { createSchema, type EditorFeatures } from "../components/editor/schema";

// 홈페이지 공지·FAQ 본문 편집기(lazy로 불러온다). 저장 형식은 HTML 그대로다 — 홈페이지(site.js)가 DOMPurify로 걸러 그린다.
// 크리에이터링크에서 옮겨 온 글은 <div>·<span style="font-weight:700"> 위주라, 열 때 굵은 글자는 <strong>으로 바꿔 읽는다.
// 고쳐서 저장하면 문단·제목·목록·인용·그림·굵게/기울임/밑줄/링크만 남는다(글자 크기·색은 빠진다).

const features: EditorFeatures = {
  blocks: ["paragraph", "heading", "bullet", "numbered", "quote", "image", "divider"],
  marks: ["bold", "italic", "underline", "link"],
  nesting: false,
  hardBreak: true,
  imageCaption: false,
};
const schema = createSchema(features);

export function htmlToDoc(html: string): Node {
  // DOMParser 문서는 그림을 불러오거나 스크립트를 돌리지 않는다.
  const body = new window.DOMParser().parseFromString(html, "text/html").body;
  body.querySelectorAll<HTMLElement>("span[style]").forEach((span) => {
    if (!/^(bold|[6-9]00)$/.test(span.style.fontWeight)) return;
    const strong = document.createElement("strong");
    strong.append(...span.childNodes);
    span.replaceWith(strong);
  });
  return PMDOMParser.fromSchema(schema).parse(body);
}

/** 편집기는 목록 줄을 div.ed-bullet로 그리므로, 홈페이지에서 목록으로 보이게 <ul>/<ol>로 묶어서 내보낸다. */
export function docToHtml(doc: Node): string {
  const root = document.createElement("div");
  root.appendChild(DOMSerializer.fromSchema(schema).serializeFragment(doc.content));
  let list: HTMLElement | null = null;
  for (const el of [...root.children]) {
    const kind = el.classList.contains("ed-bullet") ? "ul" : el.classList.contains("ed-numbered") ? "ol" : null;
    if (!kind) {
      list = null;
      continue;
    }
    if (!list || list.tagName.toLowerCase() !== kind) {
      list = document.createElement(kind);
      el.before(list);
    }
    const li = document.createElement("li");
    li.append(...el.childNodes);
    list.appendChild(li);
    el.remove();
  }
  return root.innerHTML;
}

export default function BoardBodyEditor({
  html,
  version,
  onChange,
  uploadImage,
  ariaLabel,
}: {
  html: string;
  /** 다른 글을 열 때 올린다 — 쓰는 중엔 html이 바뀌어도 편집기를 다시 만들지 않는다. */
  version: string;
  onChange: (html: string) => void;
  uploadImage?: (file: File) => Promise<string | null>;
  ariaLabel?: string;
}) {
  const initialDoc = useMemo(() => htmlToDoc(html), [version]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <BlockEditor
      key={version}
      schema={schema}
      features={features}
      initialDoc={initialDoc}
      uploadImage={uploadImage}
      className="notion-body pi-editor-surface"
      ariaLabel={ariaLabel}
      onChange={(doc) => onChange(docToHtml(doc))}
    />
  );
}
