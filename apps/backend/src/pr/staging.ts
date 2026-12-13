// staging 브랜치 → main 반영(/pr/publish [공개]). 코드 변경은 staging에 먼저 올라가 staging.ghsnu.com(사이트)·
// Cloud Run staging 태그(백엔드)에서 확인한 뒤, 관리자·PR 팀장이 [운영 반영]을 누르면 main이 staging으로 앞당겨진다(promoteStaging).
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

// main은 규칙상 'site-via-staging' 검사를 통과한 커밋만 받는다. 그래서 머지 커밋을 새로 만들지 않고
// main을 staging 커밋으로 앞당긴다(fast-forward) — 그 커밋은 staging 푸시 때 검사를 이미 통과했다.
// staging이 main보다 뒤처졌으면 먼저 main을 staging에 합치고(검사·staging 배포가 다시 돈다) 잠시 뒤 다시 누르게 한다.
export async function promoteStaging(by: string | null): Promise<string> {
  const compare = (await github("/compare/main...staging")) as { behind_by: number; ahead_by: number; merge_base_commit: { sha: string } };
  if (!compare.ahead_by) return "반영할 변경이 없습니다.";
  if (compare.behind_by) {
    await github("/merges", {
      method: "POST",
      body: JSON.stringify({ base: "staging", head: "main", commit_message: `main → staging 맞추기 (${by ? `${by}, ` : ""}/pr/publish)` }),
    });
    return "staging에 최신 main을 합쳤습니다. 1분쯤 뒤 검사가 끝나면 한 번 더 눌러 주세요.";
  }
  const staging = (await github("/git/ref/heads/staging")) as { object: { sha: string } };
  try {
    await github("/git/refs/heads/main", { method: "PATCH", body: JSON.stringify({ sha: staging.object.sha, force: false }) });
  } catch (err) {
    // 검사가 아직 돌고 있으면 GitHub가 거절한다.
    if (err instanceof ApiError && /status check|rule/i.test(err.message))
      return "staging 검사가 아직 끝나지 않았습니다. 1분쯤 뒤 다시 눌러 주세요.";
    throw err;
  }
  return "운영에 반영했습니다. 몇 분 뒤 ghsnu.com에 보입니다.";
}
