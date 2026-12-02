// admin@ghsnu.com Gmail: 받은편지함 읽기(수주 메일함)와 대협봇 제안 메일 보내기. Google Workspace 도메인 위임(domain-wide delegation)으로
// Cloud Run 서비스 계정이 그 사람 대신 Gmail을 읽는다 — 키 파일 없이(IAM Credentials signJwt), 승인 만료도 없다.
// 준비(한 번): 서비스 계정에 자기 자신의 '서비스 계정 토큰 생성자' 역할, Workspace 관리 콘솔에서 그 계정의
// 클라이언트 ID에 https://www.googleapis.com/auth/gmail.readonly 위임. 로컬에선 메타데이터 서버가 없어 동작하지 않는다.

const READ = "https://www.googleapis.com/auth/gmail.readonly";
// 보내기(대협봇 제안 메일을 admin@ghsnu.com 이름으로 바로 발송). 관리 콘솔 위임에 이 범위도 있어야 한다.
const SEND = "https://www.googleapis.com/auth/gmail.send";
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
export async function listInboxSince(user: string, afterSeconds: number, limit = 30) {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const q = encodeURIComponent(`in:inbox after:${afterSeconds}`);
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

export function getMessage(user: string, id: string) {
  return gmail<GmailMessage>(user, `messages/${id}?format=full`);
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
