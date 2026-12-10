import { connect } from "node:tls";
// admin@ghsnu.com Gmail: 받은편지함 읽기(수주 메일함)와 대협봇 제안 메일 보내기. Google Workspace 도메인 위임(domain-wide delegation)으로
// Cloud Run 서비스 계정이 그 사람 대신 Gmail을 읽는다 — 키 파일 없이(IAM Credentials signJwt), 승인 만료도 없다.
// 준비(한 번): 서비스 계정에 자기 자신의 '서비스 계정 토큰 생성자' 역할, Workspace 관리 콘솔에서 그 계정의
// 클라이언트 ID에 https://www.googleapis.com/auth/gmail.readonly 위임. 로컬에선 메타데이터 서버가 없어 동작하지 않는다.

const READ = "https://www.googleapis.com/auth/gmail.readonly";
// 보내기(대협봇 제안 메일을 admin@ghsnu.com 이름으로 바로 발송). 관리 콘솔 위임에 이 범위도 있어야 한다.
const SEND = "https://www.googleapis.com/auth/gmail.send";
// 수주 메일 전달(SMTP). 원래 To·Cc를 머리에 그대로 보여 주면서 실제로는 채널 주소에만 보내려면 SMTP(받는 사람을 따로 지정)가 필요하고,
// Gmail SMTP의 XOAUTH2는 이 범위만 받는다. 관리 콘솔 위임에 있어야 한다.
const FULL = "https://mail.google.com/";
const SERVICE_ACCOUNT =
  process.env.MAIL_TRIAGE_SERVICE_ACCOUNT ?? "admin-backend-run@gh-adminpage.iam.gserviceaccount.com";

const cached = new Map<string, { token: string; until: number }>();

async function runtimeToken() {
  const res = await fetch(
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
    { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(5000) },
  );
  if (!res.ok) throw new Error(`메타데이터 서버 토큰을 받지 못했습니다(${res.status}).`);
  return ((await res.json()) as { access_token: string }).access_token;
}

async function gmailToken(user: string, scope = READ) {
  const key = `${user} ${scope}`;
  const hit = cached.get(key);
  if (hit && hit.until > Date.now()) return hit.token;
  const now = Math.floor(Date.now() / 1000);
  const signed = await fetch(
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${SERVICE_ACCOUNT}:signJwt`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${await runtimeToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        payload: JSON.stringify({ iss: SERVICE_ACCOUNT, sub: user, scope, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }),
      }),
    },
  );
  if (!signed.ok) throw new Error(`signJwt 실패(${signed.status}): ${(await signed.text()).slice(0, 300)}`);
  const { signedJwt } = (await signed.json()) as { signedJwt: string };
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signedJwt }),
  });
  // unauthorized_client면 관리 콘솔 도메인 위임이 아직 없거나 범위가 다르다.
  if (!res.ok) throw new Error(`Gmail 토큰을 받지 못했습니다(${res.status}): ${(await res.text()).slice(0, 300)}`);
  const { access_token, expires_in } = (await res.json()) as { access_token: string; expires_in: number };
  cached.set(key, { token: access_token, until: Date.now() + (expires_in - 300) * 1000 });
  return access_token;
}

async function gmail<T>(user: string, path: string): Promise<T> {
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(user)}/${path}`, {
    headers: { Authorization: `Bearer ${await gmailToken(user)}` },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Gmail ${path.split("?")[0]} 실패(${res.status}): ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

export type GmailPart = {
  mimeType?: string;
  filename?: string;
  headers?: Array<{ name: string; value: string }>;
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: GmailPart[];
};
export type GmailMessage = { id: string; threadId: string; internalDate: string; labelIds?: string[]; payload: GmailPart };

/** 받은편지함에서 이 시각(초) 이후 받은 메일 id. 오래된 것부터 limit개. */
export async function listInboxSince(user: string, afterSeconds: number, limit = 30, box: "inbox" | "sent" | "anywhere" = "inbox", extra = "") {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const q = encodeURIComponent(`in:${box} after:${afterSeconds} ${extra}`.trim());
    const page = await gmail<{ messages?: Array<{ id: string }>; nextPageToken?: string }>(
      user,
      `messages?q=${q}&maxResults=100${pageToken ? `&pageToken=${pageToken}` : ""}`,
    );
    ids.push(...(page.messages ?? []).map((m) => m.id));
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < 500);
  // Gmail은 최신순으로 준다 — 오래된 것부터 처리해야 채널 순서가 받은 순서와 같다.
  return ids.reverse().slice(0, limit);
}

/** 한 대화(스레드)의 메일들 — 보낸 사람·받는 사람 머리만. */
export async function getThreadHeaders(user: string, threadId: string) {
  const t = await gmail<{ messages?: Array<{ id: string; labelIds?: string[]; payload: GmailPart }> }>(
    user,
    `threads/${threadId}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc`,
  );
  return (t.messages ?? []).map((m) => {
    const h = (name: string) => m.payload.headers?.find((x) => x.name.toLowerCase() === name.toLowerCase())?.value ?? "";
    return { id: m.id, sent: (m.labelIds ?? []).includes("SENT"), from: h("From"), to: [h("To"), h("Cc")].filter(Boolean).join(", ") };
  });
}

export function getMessage(user: string, id: string) {
  return gmail<GmailMessage>(user, `messages/${id}?format=full`);
}

/** 첨부 내용(바이트). attachmentId는 같은 메시지를 다시 받으면 바뀔 수 있어 받은 직후에 쓴다. */
export async function getAttachment(user: string, messageId: string, attachmentId: string) {
  const { data } = await gmail<{ data: string }>(user, `messages/${messageId}/attachments/${attachmentId}`);
  return Buffer.from(data, "base64url");
}

// ---------- 보내기 ----------

export type OutgoingMail = {
  from: { name: string; address: string };
  to: { name?: string | null; address: string };
  subject: string;
  text: string;
  /** 있으면 text/html 대안도 넣는다(multipart/alternative). Gmail 서명을 붙일 때 쓴다. */
  html?: string;
  attachments?: Array<{ filename: string; mimeType: string; content: Buffer }>;
};

// 머리글의 한글은 RFC 2047(=?UTF-8?B?…?=)로 감싼다.
const encodeHeader = (value: string) => (/^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`);
const address = (who: { name?: string | null; address: string }) =>
  who.name ? `${encodeHeader(who.name.replace(/["\r\n]/g, ""))} <${who.address}>` : who.address;
const wrap76 = (b64: string) => b64.replace(/.{76}/g, "$&\r\n");

/** RFC 5322 메시지(본문은 UTF-8 글자, 첨부는 base64). 테스트에서도 쓴다. */
export function buildMime(mail: OutgoingMail, boundary = `gh-${Math.random().toString(36).slice(2)}`) {
  const head = [
    `From: ${address(mail.from)}`,
    `To: ${address(mail.to)}`,
    `Subject: ${encodeHeader(mail.subject.replace(/[\r\n]+/g, " "))}`,
    "MIME-Version: 1.0",
  ];
  const part = (type: string, body: string) => [
    `Content-Type: ${type}; charset=UTF-8`,
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(Buffer.from(body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64")),
  ];
  const alt = `${boundary}-alt`;
  const textPart = mail.html
    ? [
        `Content-Type: multipart/alternative; boundary="${alt}"`,
        "",
        [`--${alt}`, ...part("text/plain", mail.text)].join("\r\n"),
        [`--${alt}`, ...part("text/html", mail.html)].join("\r\n"),
        `--${alt}--`,
      ]
    : part("text/plain", mail.text);
  if (!mail.attachments?.length) return [...head, ...textPart].join("\r\n");
  const parts = [
    [`--${boundary}`, ...textPart].join("\r\n"),
    ...mail.attachments.map((file) =>
      [
        `--${boundary}`,
        `Content-Type: ${file.mimeType}; name="${encodeHeader(file.filename)}"`,
        `Content-Disposition: attachment; filename="${encodeHeader(file.filename)}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
        "Content-Transfer-Encoding: base64",
        "",
        wrap76(file.content.toString("base64")),
      ].join("\r\n"),
    ),
    `--${boundary}--`,
  ];
  return [...head, `Content-Type: multipart/mixed; boundary="${boundary}"`, "", ...parts].join("\r\n");
}

/** 기본 보내는 주소의 Gmail 서명(HTML). 없으면 null. */
export async function defaultSignature(user: string) {
  const res = await gmail<{ sendAs?: Array<{ isDefault?: boolean; signature?: string }> }>(user, "settings/sendAs");
  return res.sendAs?.find((s) => s.isDefault)?.signature?.trim() || null;
}

/** user(admin@ghsnu.com) 이름으로 보낸다. 보낸편지함에 남고, 상대 회신은 받은편지함으로 와서 수주 메일함 분류에 잡힌다. */
export async function sendMail(user: string, mail: OutgoingMail) {
  // 업로드 주소(uploadType=media)로 원문을 그대로 보낸다 — 일반 주소(JSON raw)는 첨부가 몇 MB만 돼도 크기 제한에 걸린다(업로드는 35MB).
  const res = await fetch(`https://gmail.googleapis.com/upload/gmail/v1/users/${encodeURIComponent(user)}/messages/send?uploadType=media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await gmailToken(user, SEND)}`, "Content-Type": "message/rfc822" },
    body: buildMime(mail),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`Gmail 발송 실패(${res.status}): ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as { id: string; threadId: string };
}

// ---------- 전달(슬랙 채널 이메일 주소로) ----------

/** 원문(RFC 822) 그대로. */
export async function getRaw(user: string, id: string) {
  const res = await gmail<{ raw: string }>(user, `messages/${id}?format=raw`);
  return Buffer.from(res.raw, "base64url");
}

/** RFC 2047 머리 글자(=?UTF-8?B?…?=, =?…?Q?…?=)를 풀어 쓴다. */
export function decodeWords(value: string) {
  return value.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=(\s+(?==\?))?/g, (_, charset: string, kind: string, data: string) => {
    const bytes =
      kind.toUpperCase() === "B"
        ? Buffer.from(data, "base64")
        : Buffer.from(data.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16))), "latin1");
    try {
      return new TextDecoder(charset).decode(bytes);
    } catch {
      return bytes.toString("utf8");
    }
  });
}

const unfold = (head: string) => head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/);

/**
 * 원문을 슬랙 채널 이메일 주소로 전달할 메시지로 바꾼다. 본문(이전 대화 이력·첨부 포함)은 그대로 두고 머리만 다시 쓴다:
 * 보낸 사람 표시는 원래 보낸 사람(주소는 Gmail 규칙상 user), 회신은 원래 보낸 사람에게, 받는 사람은 채널 주소만
 * (원래 To·Cc에 있던 사람에게 다시 가지 않게). 슬랙이 예전 Gmail 필터 전달과 같은 이메일 카드로 보여 준다.
 */
export function asForward(raw: Buffer, opts: { user: string; to: string; toName?: string; keepRecipients?: boolean; messageId?: string }) {
  const text = raw.toString("latin1"); // 바이트 그대로 다루려고(본문은 건드리지 않는다)
  const split = text.search(/\r?\n\r?\n/);
  const head = split === -1 ? text : text.slice(0, split);
  const body = split === -1 ? "" : text.slice(split);
  const headers = unfold(head);
  const get = (name: string) => headers.find((line) => line.toLowerCase().startsWith(`${name.toLowerCase()}:`))?.slice(name.length + 1).trim();
  // keepRecipients: 원래 To·Cc를 그대로 보여 준다(SMTP로 채널 주소에만 보낼 때 — 머리의 주소로는 보내지 않는다).
  const keep = ["subject", "date", "mime-version", "content-type", "content-transfer-encoding", "content-language", ...(opts.keepRecipients ? ["to", "cc"] : [])];
  const kept = headers.filter((line) => keep.includes(line.split(":")[0]!.trim().toLowerCase()));
  const from = get("From") ?? "";
  const fromAddress = /<([^>]+)>/.exec(from)?.[1] ?? from;
  // 원래 이름(인코딩돼 있으면 풀어서) + 주소를 표시 이름으로, 다시 인코딩한다(따옴표 안 인코딩은 풀리지 않는다).
  const fromName = decodeWords((/^(.*?)\s*<[^>]+>/.exec(from)?.[1] ?? "").replace(/^"|"$/g, "").trim());
  const display = (fromName ? `${fromName} (${fromAddress})` : fromAddress).replace(/["\r\n]/g, "");
  const newHead = [
    `From: ${/^[\x20-\x7e]*$/.test(display) ? `"${display}"` : encodeHeader(display)} <${opts.user}>`,
    `Reply-To: ${from}`,
    ...(opts.keepRecipients ? [] : [`To: ${opts.toName ? `"${opts.toName}" ` : ""}<${opts.to}>`]),
    // 우리가 정한 Message-ID — 보낸편지함에 남은 사본을 이걸로 찾아 지운다(trashSentCopy).
    ...(opts.messageId ? [`Message-ID: <${opts.messageId}>`] : []),
    ...kept,
  ].join("\r\n");
  return Buffer.from(newHead + body, "latin1");
}

/**
 * SMTP로 보낸 전달본은 Gmail이 user 보낸편지함에도 사본을 남긴다(머리에 없는 채널 주소가 'bcc: x-…'로 보인다).
 * 그 사본을 휴지통으로 옮긴다(30일 뒤 Gmail이 비운다). 사본이 늦게 잡힐 수 있어 몇 번 다시 찾는다. 옮긴 수를 돌려준다.
 */
export async function trashSentCopy(user: string, messageId: string, tries = 5, waitMs = 2000) {
  const base = `https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(user)}/messages`;
  const headers = { Authorization: `Bearer ${await gmailToken(user, FULL)}` };
  for (let attempt = 0; attempt < tries; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, waitMs));
    const res = await fetch(`${base}?q=${encodeURIComponent(`in:sent rfc822msgid:${messageId}`)}`, { headers, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`Gmail 보낸 사본 찾기 실패(${res.status}): ${(await res.text()).slice(0, 300)}`);
    const ids = ((await res.json()) as { messages?: Array<{ id: string }> }).messages?.map((m) => m.id) ?? [];
    if (!ids.length) continue;
    for (const id of ids) {
      const trashed = await fetch(`${base}/${id}/trash`, { method: "POST", headers, signal: AbortSignal.timeout(15000) });
      if (!trashed.ok) throw new Error(`Gmail 보낸 사본 지우기 실패(${trashed.status}): ${(await trashed.text()).slice(0, 300)}`);
    }
    return ids.length;
  }
  return 0;
}

// ---------- SMTP(받는 사람을 머리와 따로 지정) ----------

/** 원문을 rcpt에게만 보낸다(Gmail SMTP, XOAUTH2). 머리의 To·Cc 주소로는 가지 않는다. */
export async function smtpSend(user: string, rcpt: string, raw: Buffer) {
  const token = await gmailToken(user, FULL);
  const socket = connect({ host: "smtp.gmail.com", port: 465, servername: "smtp.gmail.com" });
  socket.setTimeout(60000);
  let buffer = "";
  const waiters: Array<(line: string) => void> = [];
  socket.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("latin1");
    let index;
    while ((index = buffer.indexOf("\r\n")) !== -1) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      // 여러 줄 응답("250-…")은 마지막 줄("250 …")까지 건너뛴다.
      if (/^\d{3} /.test(line)) waiters.shift()?.(line);
    }
  });
  const failed = new Promise<never>((_, reject) => {
    socket.on("error", reject);
    socket.on("timeout", () => reject(new Error("SMTP 시간 초과")));
  });
  const reply = () => Promise.race([new Promise<string>((resolve) => waiters.push(resolve)), failed]);
  const expect = async (code: string, sent?: string) => {
    const line = await reply();
    if (!line.startsWith(code)) throw new Error(`SMTP ${sent ?? "연결"} 실패: ${line.slice(0, 200)}`);
  };
  const command = async (text: string, code: string, label = text.split(" ")[0]) => {
    socket.write(`${text}\r\n`);
    await expect(code, label);
  };
  try {
    await expect("220");
    await command("EHLO ghsnu.com", "250");
    const auth = Buffer.from(`user=${user}\x01auth=Bearer ${token}\x01\x01`).toString("base64");
    await command(`AUTH XOAUTH2 ${auth}`, "235", "AUTH");
    await command(`MAIL FROM:<${user}>`, "250");
    await command(`RCPT TO:<${rcpt}>`, "250");
    await command("DATA", "354");
    // 줄 끝을 CRLF로 맞추고, 점으로 시작하는 줄은 점을 하나 더(dot-stuffing).
    const data = raw.toString("latin1").replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
    socket.write(Buffer.from(`${data}${data.endsWith("\r\n") ? "" : "\r\n"}.\r\n`, "latin1"));
    await expect("250", "DATA 끝");
    socket.write("QUIT\r\n");
  } finally {
    socket.end();
  }
}
