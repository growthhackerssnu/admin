import type { GmailMessage, GmailPart } from "./gmail";

// Gmail 메시지(format=full) → 보낸 사람·제목·본문 글자·첨부 이름. 본문은 text/plain을 먼저, 없으면 HTML을 글자로 바꾼다.

export type ParsedMail = {
  id: string;
  threadId: string;
  receivedAt: Date;
  from: string;
  to: string;
  /** 참조(Cc). 없으면 빈 글자. */
  cc: string;
  subject: string;
  text: string;
  attachments: string[];
  /** Gmail 라벨(CATEGORY_PROMOTIONS 등) */
  labels: string[];
  /** 대량·자동 발송 표시(List-Unsubscribe, Precedence: bulk, Auto-Submitted 등) */
  bulk: boolean;
};

const header = (part: GmailPart, name: string) =>
  part.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

function decode(part: GmailPart) {
  const data = part.body?.data;
  if (!data) return "";
  const bytes = Buffer.from(data, "base64url");
  // 한국 메일은 EUC-KR도 아직 온다. 모르는 charset이면 UTF-8로 읽는다.
  const charset = /charset="?([\w-]+)/i.exec(header(part, "Content-Type"))?.[1]?.toLowerCase() ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

export function htmlToText(html: string) {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function walk(part: GmailPart, out: { plain: string[]; html: string[]; files: string[] }) {
  if (part.filename) out.files.push(part.filename);
  else if (part.mimeType === "text/plain") out.plain.push(decode(part));
  else if (part.mimeType === "text/html") out.html.push(decode(part));
  part.parts?.forEach((child) => walk(child, out));
}

export function parseMessage(message: GmailMessage): ParsedMail {
  const out = { plain: [] as string[], html: [] as string[], files: [] as string[] };
  walk(message.payload, out);
  const plain = out.plain.join("\n").trim();
  return {
    id: message.id,
    threadId: message.threadId,
    receivedAt: new Date(Number(message.internalDate)),
    from: header(message.payload, "From"),
    to: header(message.payload, "To"),
    cc: header(message.payload, "Cc"),
    subject: header(message.payload, "Subject") || "(제목 없음)",
    text: (plain || htmlToText(out.html.join("\n"))).replace(/\r\n/g, "\n"),
    attachments: out.files,
    labels: message.labelIds ?? [],
    bulk:
      !!header(message.payload, "List-Unsubscribe") ||
      /bulk|list|junk/i.test(header(message.payload, "Precedence")) ||
      /auto-(generated|replied)/i.test(header(message.payload, "Auto-Submitted")),
  };
}

/** "이름 <a@b.com>" → "a@b.com" */
export const emailOf = (from: string) => (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase();

/** 회신 메일에서 이전 대화 인용("…님이 작성:", "On … wrote:", "> " 줄, 원본 메일 머리) 앞까지만. 채널에 최신 답장만 올린다. */
export function latestReply(text: string) {
  const lines = text.split("\n");
  const cut = lines.findIndex(
    (line, i) =>
      /^\s*>/.test(line) ||
      /^\s*(-{2,}\s*)?(Original Message|원본 메시지|전달된 메시지|Forwarded message)/i.test(line) ||
      /(님이|님께서)\s*작성:?\s*$/.test(line) ||
      /^\s*On .+wrote:\s*$/i.test(line) ||
      // 줄바꿈된 "2026년 3월 19일 (목) 오후 12:09, 누구 <a@b>님이\n작성:" 같은 머리
      (/^\s*\d{4}년 \d{1,2}월 \d{1,2}일/.test(line) && /작성:?\s*$/.test(`${line} ${lines[i + 1] ?? ""}`)) ||
      /^\s*(From|보낸 사람)\s*:/.test(line),
  );
  return (cut === -1 ? text : lines.slice(0, cut).join("\n")).trim();
}
