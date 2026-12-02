import { htmlToText } from "@/dh/lib/mailTriage/parse";

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * admin@ghsnu.com Gmail 서명(대외협력팀장 이름·연락처·링크)을 붙인다. 서명에 지금 팀장 이름이 있을 때만 —
 * 팀장이 바뀌었는데 Gmail 서명을 아직 안 바꿨으면 다른 사람 서명이 나가지 않게 글자 서명만 둔다.
 * 서명을 붙이면 본문 끝의 '메일: … / 전화: …' 줄은 서명과 겹치므로 뺀다.
 */
export function withSignature(body: string, signature: string | null, leadName: string | null) {
  if (!signature || !leadName || !signature.includes(leadName)) return { text: body };
  const lines = body.replace(/\s+$/, "").split("\n");
  while (lines.length && /^\s*(메일|전화|이메일|연락처|E\.|M\.)\s*[:.]/.test(lines.at(-1)!)) lines.pop();
  const text = lines.join("\n").replace(/\s+$/, "");
  return {
    text: `${text}\n\n${htmlToText(signature)}`,
    html: `<div style="white-space:pre-wrap">${escapeHtml(text)}</div><br>${signature}`,
  };
}

