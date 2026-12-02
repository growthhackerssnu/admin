// admin@ghsnu.com 받은편지함 읽기(읽기 전용). Google Workspace 도메인 위임(domain-wide delegation)으로
// Cloud Run 서비스 계정이 그 사람 대신 Gmail을 읽는다 — 키 파일 없이(IAM Credentials signJwt), 승인 만료도 없다.
// 준비(한 번): 서비스 계정에 자기 자신의 '서비스 계정 토큰 생성자' 역할, Workspace 관리 콘솔에서 그 계정의
// 클라이언트 ID에 https://www.googleapis.com/auth/gmail.readonly 위임. 로컬에선 메타데이터 서버가 없어 동작하지 않는다.

const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const SERVICE_ACCOUNT =
  process.env.MAIL_TRIAGE_SERVICE_ACCOUNT ?? "admin-backend-run@gh-adminpage.iam.gserviceaccount.com";

let cached: { user: string; token: string; until: number } | undefined;

async function runtimeToken() {
  const res = await fetch(
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
    { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(5000) },
  );
  if (!res.ok) throw new Error(`메타데이터 서버 토큰을 받지 못했습니다(${res.status}).`);
  return ((await res.json()) as { access_token: string }).access_token;
}

async function gmailToken(user: string) {
  if (cached && cached.user === user && cached.until > Date.now()) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const signed = await fetch(
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${SERVICE_ACCOUNT}:signJwt`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${await runtimeToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        payload: JSON.stringify({ iss: SERVICE_ACCOUNT, sub: user, scope: SCOPE, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }),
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
  cached = { user, token: access_token, until: Date.now() + (expires_in - 300) * 1000 };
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
