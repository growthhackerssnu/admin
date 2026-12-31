import type { Node } from "prosemirror-model";
import { createSchema, type EditorFeatures } from "../components/editor/schema";
import type { SiteProjectBlock } from "./content";

// 공개 소개 구역 본문(SiteProjectBlock[]) ↔ 블록 편집기 문서 어댑터.
// 저장 형식은 그대로다: 문단·목록·인용 한 줄(text, list, quote)과 "줄 전체 굵게"(bold), 이미지 주소(image), 다이어그램 코드(mermaid).
// 홈페이지(public/site/assets/site.js)는 이 블록을 글자 그대로(escape) 그리므로 편집기도 글자 서식은 줄 전체 굵게만 쓴다.
// 구역 제목(heading)은 편집기 밖 카드 머리에서 고친다(publicIntro.ts의 toSections/fromSections).

export const features: EditorFeatures = {
  blocks: ["paragraph", "bullet", "quote", "image", "code_block"],
  diagram: true,
  marks: ["bold"],
  nesting: false,
  hardBreak: false,
  imageCaption: false,
  imageSizes: true,
};
export const schema = createSchema(features);
const N = schema.nodes;

export function toDoc(blocks: SiteProjectBlock[]): Node {
  const nodes = blocks.flatMap((b) => {
    if (b.type === "image") return [N.image!.create({ url: b.url })];
    if (b.type === "mermaid") return [N.code_block!.create({ language: "mermaid" }, b.code ? schema.text(b.code) : null)];
    const text = b.text ? [schema.text(b.text, b.type === "text" && b.bold ? [schema.marks.bold!.create()] : [])] : [];
    if (b.type === "heading") return [N.paragraph!.create(null, text)];
    return [(b.quote ? N.quote : b.list ? N.bullet : N.paragraph)!.create(null, text)];
  });
  return N.doc!.create(null, nodes.length ? nodes : [N.paragraph!.create()]);
}

/** 빈 줄은 빼고(홈페이지에서도 안 보인다), 글자가 모두 굵으면 bold. */
export function fromDoc(doc: Node): SiteProjectBlock[] {
  const out: SiteProjectBlock[] = [];
  doc.forEach((n) => {
    if (n.type === N.image) return void out.push({ type: "image", url: n.attrs.url as string });
    const text = n.textContent;
    if (n.type === N.code_block) {
      // 코드 울타리(```)는 본문 글 형식이 다이어그램 끝으로 읽으므로 뺀다. ChatGPT 답을 통째로 붙여도 된다.
      const code = text.split("\n").filter((line) => !/^\s*```/.test(line)).join("\n").trimEnd();
      if (code.trim()) out.push({ type: "mermaid", code });
      return;
    }
    if (!text.trim()) return;
    const block: Extract<SiteProjectBlock, { type: "text" }> = { type: "text", text };
    let allBold = true;
    n.forEach((c) => (allBold &&= !!schema.marks.bold!.isInSet(c.marks)));
    if (allBold) block.bold = true;
    if (n.type === N.bullet) block.list = true;
    if (n.type === N.quote) block.quote = true;
    out.push(block);
  });
  return out;
}
