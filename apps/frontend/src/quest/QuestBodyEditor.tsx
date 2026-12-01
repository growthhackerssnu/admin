import { useMemo } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import BlockEditor from "../components/editor/BlockEditor";
import { features, fromDoc, schema, toDoc } from "./markdownDoc";

// 퀘스트 본문 화면 편집기(lazy로 불러온다). 저장 형식은 그대로 마크다운(markdownDoc.ts가 오간다).
// 그림·파일은 붙여넣기·끌어 놓기·"/이미지"로 첨부에 올리고 본문에는 att:<id>를 넣는다(미리 보기와 같은 방식).
export default function QuestBodyEditor({
  body,
  version,
  onChange,
  resolveUrl,
  uploadImage,
  uploadFile,
}: {
  body: string;
  /** 밖에서 본문을 바꿨을 때(마크다운 탭에서 고친 뒤 돌아올 때) 올린다 */
  version: number;
  onChange: (markdown: string) => void;
  resolveUrl: (url: string) => string;
  uploadImage?: (file: File) => Promise<string | null>;
  uploadFile?: (file: File) => Promise<{ url: string; name: string } | null>;
}) {
  const initialDoc = useMemo(() => toDoc(body), [version]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <BlockEditor
      schema={schema}
      features={features}
      initialDoc={initialDoc}
      className="quest-markdown quest-editor-surface"
      ariaLabel="퀘스트 본문"
      resolveUrl={resolveUrl}
      uploadImage={uploadImage}
      uploadFile={uploadFile}
      renderKept={(node) => (
        <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={(u) => (u.startsWith("att:") ? resolveUrl(u) : defaultUrlTransform(u))}>
          {node.attrs.data as string}
        </ReactMarkdown>
      )}
      onChange={(doc) => onChange(fromDoc(doc))}
    />
  );
}
