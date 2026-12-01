import JSZip from "jszip";
import mammoth from "mammoth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QuestContent } from "./questContent";

const content = vi.fn<(id: string) => Promise<QuestContent>>();
const fetchFile = vi.fn<(id: string) => Promise<Response>>();
vi.mock("./questContent", () => ({ getQuestContent: (id: string) => content(id), codeMarkdown: (t: string) => `\`\`\`python\n${t}\n\`\`\`` }));
vi.mock("./quests", () => ({
  findQuestFile: async (id: string) => ({ id, modifiedTime: "2026-01-01T00:00:00Z" }),
  fetchQuestFile: (id: string) => fetchFile(id),
}));
vi.mock("./dbCache", () => ({ readThrough: async (_k: string, build: () => Promise<unknown>) => build() }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const { CONVERT_FAILED, getQuestMarkdown, pdfLinesToMarkdown, pdfToMarkdown, stripImages } = await import("./questMarkdown");

// 글자만 있는 아주 작은 PDF를 만든다(줄마다 [글자 크기, y, 글]). xref 위치를 맞춰 넣는다.
function tinyPdf(lines: [number, number, string][]): Uint8Array {
  const stream = lines.map(([size, y, text]) => `BT /F1 ${size} Tf 72 ${y} Td (${text}) Tj ET`).join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

// 문단 둘과 그림 하나짜리 docx.
async function tinyDocx(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  zip.file(
    "word/document.xml",
    '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>DA 퀘스트</w:t></w:r></w:p>' +
      "<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>데이터</w:t></w:r><w:r><w:t xml:space=\"preserve\">를 분석하세요.</w:t></w:r></w:p>" +
      "</w:body></w:document>",
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

beforeEach(() => {
  content.mockReset();
  fetchFile.mockReset();
});

describe("stripImages", () => {
  it("인라인·참조형 그림은 [이미지]로, data URI 참조 정의는 지운다", () => {
    const md = "앞 ![](data:image/png;base64,AAAA) 뒤\n\n![][image1]\n\n[image1]: <data:image/png;base64,BBBB>\n";
    expect(stripImages(md)).toBe("앞 [이미지] 뒤\n\n[이미지]");
  });
});

describe("pdfLinesToMarkdown", () => {
  const line = (text: string, size = 11, gap = 14) => ({ text, size, gap });
  it("큰 글자는 제목, 글머리·번호는 목록, 이어지는 줄은 한 문단으로, 쪽 번호는 뺀다", () => {
    const md = pdfLinesToMarkdown([
      line("데이터 분석 퀘스트", 20, Number.POSITIVE_INFINITY),
      line("아래 데이터를 읽고", 11, 30),
      line("질문에 답하세요."),
      line("• 첫째 항목", 11, 30),
      line("• 둘째 항목"),
      line("1. 하나"),
      line("2) 둘"),
      line("Q1. 매출이 줄어든 이유는?", 11, 30),
      line("SUBMISSION GUIDE", 11, 30),
      line("파일명은 a_b*c로", 11, 30),
      line("3", 9, 300),
    ]);
    expect(md).toBe(
      "## 데이터 분석 퀘스트\n\n아래 데이터를 읽고 질문에 답하세요.\n\n- 첫째 항목\n- 둘째 항목\n1. 하나\n2. 둘\n\n### Q1. 매출이 줄어든 이유는?\n\n### SUBMISSION GUIDE\n\n파일명은 a\\_b\\*c로",
    );
  });
  it("글자가 없으면 빈 문자열", () => {
    expect(pdfLinesToMarkdown([line(" "), line("12")])).toBe("");
  });
});

describe("pdfToMarkdown", () => {
  it("실제 PDF에서 글자 크기·줄 간격으로 제목·목록·문단을 되살린다", async () => {
    const pdf = tinyPdf([
      [22, 720, "Quest Guide"],
      [11, 680, "Read the data and"],
      [11, 666, "answer the questions."],
      [11, 630, "1. First question"],
      [11, 616, "2. Second question"],
    ]);
    expect(await pdfToMarkdown(pdf)).toBe("## Quest Guide\n\nRead the data and answer the questions.\n\n1. First question\n2. Second question");
  });
});

describe("getQuestMarkdown", () => {
  it("구글 문서 마크다운은 그림만 바꾼다", async () => {
    content.mockResolvedValue({ format: "markdown", markdown: "# 제목\n\n![][image1]\n\n[image1]: <data:image/png;base64,AA>" });
    expect(await getQuestMarkdown("doc")).toEqual({ markdown: "# 제목\n\n[이미지]" });
  });

  it("docx(mammoth HTML)는 마크다운으로", async () => {
    const { value } = await mammoth.convertToHtml({ buffer: await tinyDocx() });
    content.mockResolvedValue({ format: "html", html: `${value}<p><img src="data:image/png;base64,AA" /></p>` });
    expect(await getQuestMarkdown("docx")).toEqual({ markdown: "# DA 퀘스트\n\n**데이터**를 분석하세요.\n\n[이미지]" });
  });

  it("ipynb는 마크다운 셀 그대로, 코드는 python 블록, 출력은 뺀다", async () => {
    content.mockResolvedValue({
      format: "notebook",
      cells: [
        { kind: "markdown", source: "## Quest 1" },
        { kind: "code", source: "df.shape", output: "(10, 3)" },
      ],
    });
    expect(await getQuestMarkdown("nb")).toEqual({ markdown: "## Quest 1\n\n```python\ndf.shape\n```" });
  });

  it("PDF는 받아서 바꾸고, 크기 초과·실패면 원본을 보라고 한다", async () => {
    content.mockResolvedValue({ format: "pdf", url: null, filename: "a.pdf" });
    fetchFile.mockResolvedValue(new Response(Buffer.from(tinyPdf([[11, 700, "Hello"]]))));
    expect(await getQuestMarkdown("pdf")).toEqual({ markdown: "Hello" });

    fetchFile.mockResolvedValue(new Response("x", { headers: { "content-length": String(21 * 1024 * 1024) } }));
    expect(await getQuestMarkdown("big")).toEqual({ markdown: null, message: CONVERT_FAILED });

    fetchFile.mockResolvedValue(new Response("not a pdf"));
    expect(await getQuestMarkdown("broken")).toEqual({ markdown: null, message: CONVERT_FAILED });
  });

  it("그림·hwp는 바꾸지 않는다", async () => {
    content.mockResolvedValue({ format: "download", url: null, filename: "a.hwp" });
    expect(await getQuestMarkdown("hwp")).toEqual({ markdown: null, message: CONVERT_FAILED });
  });
});
