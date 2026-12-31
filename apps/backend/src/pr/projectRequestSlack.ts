// 프로젝트 공개 소개 요청을 그핵드인 Slack 앱으로 PR 팀(@prm 그룹)에 알리고, 알림의 승인·반려 버튼을 처리한다.
// 그핵드인 프로필 수정 요청(hr/lib/slack.ts)과 같은 채널·같은 모양이다. 버튼은 /pr/publish의
// "프로젝트 변경" 탭과 같은 reviewProjectRequest를 부른다 — 어디서 처리하든 결과가 같다.
import { dmByEmail, EDIT_REQUEST_CHANNEL_ID, PR_TEAM_MENTION, slackApi } from "@/hr/lib/slack";
import { prisma } from "@/lib/prisma";
import { loadProjectRequests, type ProjectRequest } from "./projectRequests";

export const PROJECT_APPROVE_ACTION = "project_request_approve";
export const PROJECT_REJECT_ACTION = "project_request_reject";
export const PROJECT_REJECT_VIEW = "project_request_reject";
const QUEUE_URL = "https://admin.ghsnu.com/pr/publish?tab=projects";

function summaryBlocks(request: ProjectRequest, mention: string) {
  return [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `${mention ? `${mention} ` : ""}:memo: *${request.requestedBy}*님이 *${request.record.label}* 프로젝트 공개 소개를 올렸습니다.\n<${QUEUE_URL}|미리보기·공개 > 프로젝트 변경에서 내용 보기>`,
      },
    },
  ];
}

export function projectPendingMessage(request: ProjectRequest, mention = "") {
  return {
    text: `${request.requestedBy}님이 ${request.record.label} 공개 소개 승인을 요청했습니다.`,
    blocks: [
      ...summaryBlocks(request, mention),
      {
        type: "actions",
        block_id: "review",
        elements: [
          {
            type: "button",
            action_id: PROJECT_APPROVE_ACTION,
            value: request.id,
            style: "primary",
            text: { type: "plain_text", text: "승인" },
            confirm: {
              title: { type: "plain_text", text: "공개 소개 승인" },
              text: { type: "mrkdwn", text: "승인하면 바로 홈페이지에 공개됩니다." },
              confirm: { type: "plain_text", text: "승인" },
              deny: { type: "plain_text", text: "취소" },
            },
          },
          {
            type: "button",
            action_id: PROJECT_REJECT_ACTION,
            value: request.id,
            style: "danger",
            text: { type: "plain_text", text: "반려" },
          },
        ],
      },
    ],
  };
}

/** 처리된 요청: 버튼을 지우고 결과를 남긴다. */
export function projectResolvedMessage(request: ProjectRequest, reviewer?: string) {
  const label = request.status === "approved" ? ":white_check_mark: 승인됨" : ":leftwards_arrow_with_hook: 반려됨";
  const by = reviewer ?? request.reviewedBy;
  return {
    text: `${request.record.label} 공개 소개 요청: ${label}`,
    blocks: [
      ...summaryBlocks(request, ""),
      {
        type: "context",
        elements: [{ type: "mrkdwn", text: `${label}${by ? ` · ${by}` : ""}${request.note ? ` — ${request.note}` : ""}` }],
      },
    ],
  };
}

/** 같은 프로젝트에 새 요청이 올라와 사라진 요청. */
export const projectReplacedMessage = {
  text: "새 요청으로 바뀐 공개 소개 요청입니다.",
  blocks: [{ type: "context", elements: [{ type: "mrkdwn", text: ":arrows_counterclockwise: 같은 프로젝트에 새 요청이 올라와 이 요청은 없어졌습니다." }] }],
};

export function projectRejectModal(privateMetadata: string, label: string) {
  return {
    type: "modal",
    callback_id: PROJECT_REJECT_VIEW,
    private_metadata: privateMetadata,
    title: { type: "plain_text", text: "공개 소개 반려" },
    submit: { type: "plain_text", text: "반려" },
    close: { type: "plain_text", text: "취소" },
    blocks: [
      {
        type: "input",
        block_id: "reason",
        optional: true,
        label: { type: "plain_text", text: `${label} — 요청자에게 보일 반려 사유` },
        element: { type: "plain_text_input", action_id: "value", multiline: true },
      },
    ],
  };
}

export async function findProjectRequest(id: string): Promise<ProjectRequest | null> {
  return (await loadProjectRequests()).find((r) => r.id === id) ?? null;
}

// 새 요청 알림. Slack이 실패해도 요청 자체는 성공으로 둔다.
export async function notifyProjectRequest(request: ProjectRequest) {
  if (!process.env.SLACK_GHEDIN_BOT_TOKEN) return;
  try {
    await slackApi("chat.postMessage", {
      channel: EDIT_REQUEST_CHANNEL_ID,
      ...projectPendingMessage(request, PR_TEAM_MENTION),
    });
  } catch (error) {
    console.error("[slack:ghedin] project request notify failed", error);
  }
}

export type PmContact = { knownEmail: string; claimedBy: { id: string; email: string; active: boolean } | null };

/** DM을 받을 PM마다 찾아볼 이메일(가입 이메일 → 명단 이메일). 요청을 올린 본인과 비활성 회원은 뺀다. */
export function pmEmails(pms: PmContact[], requestedById: string): string[][] {
  return pms
    .filter((pm) => !pm.claimedBy || (pm.claimedBy.active && pm.claimedBy.id !== requestedById))
    .map((pm) => [...new Set([pm.claimedBy?.email, pm.knownEmail].filter((email): email is string => !!email?.trim()))])
    .filter((emails) => emails.length > 0);
}

export const pmRequestText = (request: ProjectRequest) =>
  `:memo: *${request.requestedBy}*님이 *${request.record.label}* 프로젝트 공개 소개의 승인을 요청했습니다.\n<https://admin.ghsnu.com/dh/projects/${request.notionPageId}?tab=intro|내용 보고 고치기>`;

/** 새 요청을 그 프로젝트의 PM들에게 DM으로 알린다. Slack 계정을 못 찾는 PM은 건너뛰고, 실패해도 요청은 성공으로 둔다. */
export async function notifyProjectPms(request: ProjectRequest, members: { notionPageId: string; isPm: boolean }[]) {
  if (!process.env.SLACK_GHEDIN_BOT_TOKEN) return;
  try {
    const ids = members.filter((m) => m.isPm).map((m) => m.notionPageId);
    if (!ids.length) return;
    const pms = await prisma.peopleDirectory.findMany({
      where: { notionPageId: { in: ids } },
      select: { knownEmail: true, claimedBy: { select: { id: true, email: true, active: true } } },
    });
    const text = pmRequestText(request);
    await Promise.all(
      pmEmails(pms, request.requestedById).map(async (emails) => {
        for (const email of emails) if (await dmByEmail(email, text)) return;
      }),
    );
  } catch (error) {
    console.error("[slack:ghedin] project pm notify failed", error);
  }
}
