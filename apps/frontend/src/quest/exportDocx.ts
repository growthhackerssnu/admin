import type { FileChild, ParagraphChild } from "docx";

// 편집 화면의 미리 보기(react-markdown이 그린 HTML)를 그대로 .docx로 옮긴다. 마크다운을 다시
// 파싱하지 않고 화면에 보이는 DOM을 걷는다 — 첨부 그림도 이미 서명 URL로 풀려 있다.
// docx 라이브러리는 무거워서 내려받기를 누를 때만 불러온다.

type Docx = typeof import("docx");
type Style = { bold?: boolean; italics?: boolean; strike?: boolean; code?: boolean };

const MAX_IMAGE_WIDTH = 600;
const CODE_FONT = "Consolas";

async function imageRun(d: Docx, img: HTMLImageElement): Promise<ParagraphChild> {
  try {
    const res = await fetch(img.src);
    const mime = res.headers.get("content-type") ?? "";
    const type = mime.includes("png") ? "png" : mime.includes("jpeg") || mime.includes("jpg") ? "jpg" : mime.includes("gif") ? "gif" : mime.includes("bmp") ? "bmp" : null;
    if (!res.ok || !type) throw new Error(mime);
    const w = img.naturalWidth || MAX_IMAGE_WIDTH;
    const h = img.naturalHeight || Math.round(w * 0.6);
    const scale = Math.min(1, MAX_IMAGE_WIDTH / w);
    return new d.ImageRun({ type, data: await res.arrayBuffer(), transformation: { width: Math.round(w * scale), height: Math.round(h * scale) } });
  } catch {
    // svg·webp처럼 docx가 못 담는 그림이나 받기 실패는 대체 글자로.
    return new d.TextRun({ text: `[그림: ${img.alt || "첨부"}]`, italics: true });
  }
}

async function runs(d: Docx, node: Node, style: Style): Promise<ParagraphChild[]> {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? "";
    return text ? [new d.TextRun({ text, bold: style.bold, italics: style.italics, strike: style.strike, font: style.code ? CODE_FONT : undefined })] : [];
  }
  if (!(node instanceof HTMLElement)) return [];
  const tag = node.tagName.toLowerCase();
  if (tag === "br") return [new d.TextRun({ text: "", break: 1 })];
  if (tag === "img") return [await imageRun(d, node as HTMLImageElement)];
  if (tag === "ul" || tag === "ol") return []; // 목록 안 목록은 blocks가 따로 그린다
  const next: Style =
    tag === "strong" || tag === "b"
      ? { ...style, bold: true }
      : tag === "em" || tag === "i"
        ? { ...style, italics: true }
        : tag === "del" || tag === "s"
          ? { ...style, strike: true }
          : tag === "code"
            ? { ...style, code: true }
            : style;
  const children = (await Promise.all([...node.childNodes].map((c) => runs(d, c, next)))).flat();
  const href = tag === "a" ? (node as HTMLAnchorElement).href : "";
  if (href.startsWith("http")) {
    return [new d.ExternalHyperlink({ link: href, children: children.length ? children : [new d.TextRun({ text: href, style: "Hyperlink" })] })];
  }
  return children;
}

async function blocks(d: Docx, el: Element, ctx: { listLevel: number; instance: { n: number } }): Promise<FileChild[]> {
  const out: FileChild[] = [];
  for (const child of [...el.children]) {
    const tag = child.tagName.toLowerCase();
    const heading = /^h([1-6])$/.exec(tag);
    if (heading) {
      const level = [d.HeadingLevel.HEADING_1, d.HeadingLevel.HEADING_2, d.HeadingLevel.HEADING_3, d.HeadingLevel.HEADING_4, d.HeadingLevel.HEADING_5, d.HeadingLevel.HEADING_6][Number(heading[1]) - 1];
      out.push(new d.Paragraph({ heading: level, children: await runs(d, child, {}) }));
    } else if (tag === "p") {
      out.push(new d.Paragraph({ children: await runs(d, child, {}), spacing: { after: 120 } }));
    } else if (tag === "ul" || tag === "ol") {
      const instance = ++ctx.instance.n; // 목록마다 번호를 1부터
      for (const li of [...child.children]) {
        const inline = (await Promise.all([...li.childNodes].filter((n) => !(n instanceof HTMLElement && /^(ul|ol)$/i.test(n.tagName))).map((n) => runs(d, n, {})))).flat();
        out.push(
          new d.Paragraph({
            children: inline,
            ...(tag === "ol" ? { numbering: { reference: "quest-ol", level: ctx.listLevel, instance } } : { bullet: { level: ctx.listLevel } }),
          }),
        );
        for (const nested of [...li.children].filter((n) => /^(ul|ol)$/i.test(n.tagName))) {
          const wrapper = document.createElement("div");
          wrapper.appendChild(nested.cloneNode(true));
          out.push(...(await blocks(d, wrapper, { ...ctx, listLevel: ctx.listLevel + 1 })));
        }
      }
    } else if (tag === "pre") {
      for (const line of (child.textContent ?? "").replace(/\n$/, "").split("\n")) {
        out.push(
          new d.Paragraph({
            children: [new d.TextRun({ text: line || " ", font: CODE_FONT, size: 18 })],
            shading: { type: d.ShadingType.CLEAR, fill: "F3F4F6", color: "auto" },
            spacing: { after: 0 },
          }),
        );
      }
      out.push(new d.Paragraph({ children: [] }));
    } else if (tag === "table") {
      const rows = [...child.querySelectorAll("tr")];
      out.push(
        new d.Table({
          width: { size: 100, type: d.WidthType.PERCENTAGE },
          rows: await Promise.all(
            rows.map(
              async (tr) =>
                new d.TableRow({
                  tableHeader: tr.parentElement?.tagName.toLowerCase() === "thead",
                  children: await Promise.all(
                    [...tr.children].map(
                      async (cell) =>
                        new d.TableCell({
                          children: [new d.Paragraph({ children: await runs(d, cell, cell.tagName.toLowerCase() === "th" ? { bold: true } : {}) })],
                        }),
                    ),
                  ),
                }),
            ),
          ),
        }),
      );
      out.push(new d.Paragraph({ children: [] }));
    } else if (tag === "hr") {
      out.push(new d.Paragraph({ thematicBreak: true, children: [] }));
    } else {
      out.push(...(await blocks(d, child, ctx))); // blockquote·div 등은 안쪽만
    }
  }
  return out;
}

export async function previewToDocx(title: string, root: HTMLElement): Promise<Blob> {
  const d = await import("docx");
  const body = await blocks(d, root, { listLevel: 0, instance: { n: 0 } });
  const doc = new d.Document({
    styles: { default: { document: { run: { font: "Malgun Gothic", size: 21 } } } },
    numbering: {
      config: [
        {
          reference: "quest-ol",
          levels: [0, 1, 2, 3].map((level) => ({
            level,
            format: d.LevelFormat.DECIMAL,
            text: `%${level + 1}.`,
            alignment: d.AlignmentType.START,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    sections: [{ children: [new d.Paragraph({ heading: d.HeadingLevel.TITLE, children: [new d.TextRun(title)] }), ...body] }],
  });
  return d.Packer.toBlob(doc);
}
