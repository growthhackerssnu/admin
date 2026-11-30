// staging 브랜치 → main 반영(/pr/staging). 코드 변경은 staging에 먼저 올라가 staging.ghsnu.com(사이트)·
// Cloud Run staging 태그(백엔드)에서 확인한 뒤, 관리자·PR 팀장이 [운영 반영]을 누르면 GitHub에서 main으로 머지된다.
// GITHUB_STAGING_TOKEN(이 저장소 contents 읽기·쓰기만 가진 fine-grained 토큰)이 없으면 목록·버튼이 꺼진다.
import { ApiError } from "@/nut/lib/errors";

const REPO = "growthhackerssnu/admin";
export const COMPARE_URL = `https://github.com/${REPO}/compare/main...staging`;

async function github(path: string, init?: RequestInit) {
  const token = process.env.GITHUB_STAGING_TOKEN;
  if (!token) throw new ApiError("BAD_REQUEST", "GitHub 토큰(GITHUB_STAGING_TOKEN)이 아직 설정되지 않았습니다.");
  const response = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
  });
  if (!response.ok && response.status !== 204) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError("BAD_REQUEST", `GitHub: ${body?.message ?? response.status}`);
  }
  return response.status === 204 ? null : response.json();
}

export type StagingStatus = {
  configured: boolean;
  compareUrl: string;
  // staging에만 있는 커밋(머지 커밋 제외, 오래된 것부터).
  ahead: { sha: string; message: string; author: string | null; date: string | null }[];
};

export async function stagingStatus(): Promise<StagingStatus> {
  if (!process.env.GITHUB_STAGING_TOKEN) return { configured: false, compareUrl: COMPARE_URL, ahead: [] };
  const compare = (await github("/compare/main...staging")) as {
    commits: { sha: string; commit: { message: string; author: { name?: string; date?: string } | null }; parents: unknown[] }[];
  };
  return {
    configured: true,
    compareUrl: COMPARE_URL,
    ahead: compare.commits
      .filter((c) => c.parents.length < 2)
      .map((c) => ({
        sha: c.sha.slice(0, 7),
        message: c.commit.message.split("\n")[0]!,
        author: c.commit.author?.name ?? null,
        date: c.commit.author?.date ?? null,
      })),
  };
}

export async function promoteStaging(by: string) {
  await github("/merges", {
    method: "POST",
    body: JSON.stringify({ base: "main", head: "staging", commit_message: `staging → main 운영 반영 (${by}, /pr/staging)` }),
  });
}
