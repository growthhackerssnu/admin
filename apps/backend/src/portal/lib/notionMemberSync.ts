// 노션 People DB → 어드민 동기화 한 바퀴: 명단(새 사람은 자동 가입) → 운영팀 직책(양방향) → Slack 그룹 → 노션 사람 페이지 아이콘.
// Inngest가 주기적으로 부르고(src/portal/inngest.ts), `npm run members:sync -w apps/backend`로 손으로도 돌린다.
import { syncPeopleDirectory } from "@/portal/lib/peopleDirectorySync";
import { syncOpsRoles } from "@/portal/lib/opsRoleSync";
import { syncPersonIcons } from "@/hr/lib/personIcons";
import { syncSlackGroups } from "@/portal/lib/slackGroups";
import { widenCohortFilters } from "@/portal/lib/cohortSwitch";
import { readDriveFolder } from "@/portal/lib/workspaceInvite";

export async function syncNotionMembers({ dryRun = false } = {}) {
  const { pages, icons, ...directory } = await syncPeopleDirectory({ dryRun });
  const opsRoles = await syncOpsRoles(pages, { dryRun });
  const slack = await syncSlackGroups({ dryRun }).catch((err) => {
    console.error("[slack-groups] 맞추기 실패", err);
    return null;
  });
  const personIcons = dryRun
    ? 0
    : await syncPersonIcons(icons).catch((err) => {
        console.error("[person-icons] 실패", err);
        return 0;
      });
  // 새 기수가 들어왔으면 "20기"로 좁혀 둔 노션 필터를 "20·21기"로 넓힌다.
  const widenedViews = dryRun
    ? 0
    : await widenCohortFilters().catch((err) => {
        console.error("[cohort-switch] 필터 넓히기 실패", err);
        return 0;
      });
  // 구드 초대가 되는 상태인지(폴더 공유가 끊기면 여기 기록으로 안다).
  const driveFolder = await readDriveFolder().then(
    (f) => ({ canShare: f.canShare, people: f.emails.size }),
    (err) => ({ error: err instanceof Error ? err.message : String(err) }),
  );
  return {
    imported: directory.imported,
    updated: directory.updated,
    skipped: directory.skipped,
    created: directory.created.map((m) => `${m.cohort}기 ${m.name} (${m.email}, ${m.role})`),
    linked: directory.linked,
    opsRoles,
    personIcons,
    widenedViews,
    driveFolder,
    slackGroups: slack && {
      changed: slack.changes.map((c) => `@${c.handle}${c.id ? "" : "(새 그룹)"} +${c.added.length} -${c.removed.length}`),
      failed: slack.failed,
      unmatched: slack.unmatched,
    },
  };
}
