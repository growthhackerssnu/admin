import { forwardRef, useMemo } from "react";
import BlockEditor, { type BlockEditorHandle } from "../components/editor/BlockEditor";
import { features, fromDoc, schema, toDoc } from "./introDoc";
import { bodyToText, textToBody } from "./publicIntro";

// 공개 소개 구역 하나의 본문 편집기(lazy로 불러온다). 구역 본문 글(section.body, publicIntro.ts 형식)과 오간다.
// 저장 형식은 그대로라 홈페이지(site.js)와 PR 승인 흐름은 바뀌지 않는다.
const IntroBodyEditor = forwardRef<
  BlockEditorHandle,
  {
    body: string;
    /** 밖에서 본문을 통째로 바꿀 때(예시로 시작하기) 올린다 — 쓰는 중엔 body가 바뀌어도 편집기를 다시 만들지 않는다. */
    version: number;
    onChange: (body: string) => void;
    uploadImage?: (file: File) => Promise<string | null>;
    ariaLabel?: string;
  }
>(function IntroBodyEditor({ body, version, onChange, uploadImage, ariaLabel }, ref) {
  const initialDoc = useMemo(() => toDoc(textToBody(body)), [version]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <BlockEditor
      ref={ref}
      schema={schema}
      features={features}
      initialDoc={initialDoc}
      wholeBlockBold
      uploadImage={uploadImage}
      className="notion-body pi-editor-surface"
      ariaLabel={ariaLabel}
      onChange={(doc) => onChange(bodyToText(fromDoc(doc)))}
    />
  );
});

export default IntroBodyEditor;
