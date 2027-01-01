// #출석체크의 출석체크. 그핵드인 봇의 메시지 버튼으로 연다(Workflow Builder '출석핑'을 대신한다).
// 워크플로 양식은 그룹 선택지를 분기마다 사람이 고쳐야 했다. 여기는 열 때마다 @gh와 이번 쿼터 프로젝트 그룹을 읽는다.
//   '출석체크 올리기' 버튼이나 메시지 입력창의 바로가기 '출석체크' → 양식 → 출석 기록을 만들고 채널에 그룹을 불러 올린다. 올린 메시지에도 두 버튼이 있어 늘 맨 아래에서 누를 수 있다.
//   '지각했어용' → 몇 분 늦었는지 → 그 출석체크 날짜의 본인 기록에 채운다.
import { memberOfSlackUser, slackApi } from "@/hr/lib/slack";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/hr/lib/errors";
import { ALL_GROUP, findProjectGroup } from "@/portal/lib/slackGroups";
import { getQuarterEnds, quarterOfDate, recordArrival, recordRollCall, todayKst, type AttendanceType, type Excuse } from "./attendance";
import { attendeeOfSlack, type SlackProfile } from "./slackPerson";

export const ROLL_CALL_ACTION = "roll_call_open";
export const LATE_ACTION = "roll_call_late";
// Slack 앱 설정의 바로가기 callback_id와 같다(slack-app-ghedin/manifest.json).
export const ROLL_CALL_SHORTCUT = "roll_call";
export const ROLL_CALL_VIEW = "roll_call";
export const LATE_VIEW = "roll_call_late";

export type FormValues = Record<string, Record<string, { value?: string | null; selected_option?: { value: string } | null; selected_users?: string[]; selected_conversation?: string | null; files?: { id: string }[] }>>;
type View = { id: string; private_metadata: string; state: { values: FormValues } };
type Group = { id: string; handle: string; name: string };

const LISTS: { id: string; label: string; type: AttendanceType; excuse: Excuse }[] = [
  { id: "excused_absent", label: "사유결석인원", type: "absent", excuse: "excused" },
  { id: "excused_late", label: "사유지각인원", type: "late", excuse: "excused" },
  { id: "unexcused_absent", label: "무단결석인원", type: "absent", excuse: "unexcused" },
  { id: "unexcused_late", label: "무단지각인원", type: "late", excuse: "unexcused" },
];

const plain = (text: string) => ({ type: "plain_text", text });
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const openButton = (primary: boolean) => ({ type: "button", action_id: ROLL_CALL_ACTION, text: plain("출석체크 올리기"), ...(primary ? { style: "primary" } : {}) });

/** 채널에 한 번 올려 두는 첫 메시지 */
export const starterMessage = { text: "출석체크 올리기", blocks: [{ type: "actions", elements: [openButton(true)] }] };

/** @gh와 이번 쿼터 프로젝트의 그룹 */
export function rollCallGroups(groups: Group[], companies: { name: string; nameEn: string | null }[]): Group[] {
  const found = [groups.find((g) => g.handle === ALL_GROUP), ...companies.map((c) => findProjectGroup(groups, c.name, c.nameEn))];
  return [...new Set(found.filter((g) => g !== undefined))];
}

export function rollCallMessage(input: { group: string; comment: string; by: string; date: string; lists: Record<string, string[]>; photo?: string }) {
  const absent = LISTS.flatMap(({ id, label }) => (input.lists[id]?.length ? [`*${label}*  ${input.lists[id]!.map((u) => `<@${u}>`).join(" ")}`] : []));
  const text = [`<!subteam^${input.group}> ${escape(input.comment)}`, ...(absent.length ? ["", ...absent] : [])].join("\n");
  return {
    text,
    blocks: [
      { type: "section", text: { type: "mrkdwn", text } },
      ...(input.photo ? [{ type: "image", slack_file: { id: input.photo }, alt_text: "출석 사진" }] : []),
      { type: "context", elements: [{ type: "mrkdwn", text: `<@${input.by}>` }] },
      { type: "actions", elements: [{ type: "button", action_id: LATE_ACTION, value: input.date, text: plain("지각했어용") }, openButton(false)] },
    ],
  };
}

async function openView(triggerId: string, view: unknown) {
  const res = await slackApi("views.open", { trigger_id: triggerId, view });
  if (!res.ok) throw new Error(`views.open: ${res.error}`);
}

// Slack의 trigger_id는 3초만 산다. 그래서 읽을 것을 한꺼번에 읽는다.
// channel: 버튼이 있던 채널. 바로가기로 열면 모르므로 양식에서 고른다(지금 보고 있는 채널이 골라져 있다).
export async function openRollCall(triggerId: string, userId: string, channel: string | null) {
  const [member, listed, companies] = await Promise.all([memberOfSlackUser(userId), slackApi("usergroups.list", {}), currentCompanies()]);
  if (!member || member.role === "alumni") throw new ApiError("FORBIDDEN", "활동 중인 회원만 출석체크를 올릴 수 있습니다.");
  if (!listed.ok) throw new Error(`usergroups.list: ${listed.error}`);
  const groups = rollCallGroups(listed.usergroups as Group[], companies);
  const view = (photo: boolean) => ({
    type: "modal",
    callback_id: ROLL_CALL_VIEW,
    private_metadata: channel ?? "",
    title: plain("출석체크"),
    submit: plain("올리기"),
    close: plain("취소"),
    blocks: [
      {
        type: "input",
        block_id: "group",
        label: plain("프로젝트명"),
        element: { type: "static_select", action_id: "value", options: groups.map((g) => ({ text: plain(`@${g.handle} ${g.name}`.slice(0, 75)), value: `${g.id} ${g.handle}` })) },
      },
      ...(channel
        ? []
        : [
            {
              type: "input",
              block_id: "channel",
              label: plain("올릴 채널"),
              element: { type: "conversations_select", action_id: "value", default_to_current_conversation: true, filter: { include: ["public"], exclude_bot_users: true } },
            },
          ]),
      { type: "input", block_id: "comment", label: plain("출석멘트"), element: { type: "plain_text_input", action_id: "value", multiline: true, max_length: 2000 } },
      // Slack 이미지 블록이 받는 형식만(HEIC는 안 된다).
      ...(photo ? [{ type: "input", block_id: "photo", optional: true, label: plain("사진"), element: { type: "file_input", action_id: "value", filetypes: ["png", "jpg", "jpeg", "gif"], max_files: 1 } }] : []),
      ...LISTS.map(({ id, label }) => ({ type: "input", block_id: id, optional: true, label: plain(label), element: { type: "multi_users_select", action_id: "value" } })),
    ],
  });
  // 앱에 files:read 권한이 없으면 사진 칸이 있는 양식은 열리지 않는다.
  await openView(triggerId, view(true)).catch(() => openView(triggerId, view(false)));
}

async function currentCompanies() {
  const { year, quarter } = quarterOfDate(todayKst(), await getQuarterEnds());
  const rows = await prisma.pastProject.findMany({
    where: { year, quarter, OR: [{ status: null }, { status: { not: "cancelled" } }] },
    select: { company: { select: { name: true, nameEn: true } } },
  });
  return rows.map((r) => r.company);
}

const attendee = async (userId: string, date: string) =>
  attendeeOfSlack(userId, (await slackApi("users.info", { user: userId })).user as SlackProfile | undefined, date);

// 기록 id에 양식 id를 넣어, 다시 보내도 기록은 한 번만 생긴다.
export async function submitRollCall(view: View, by: string) {
  const values = view.state.values;
  const [group, handle] = (values.group?.value?.selected_option?.value ?? "").split(" ");
  const comment = values.comment?.value?.value?.trim();
  if (!group || !comment) return { response_action: "errors", errors: { comment: "출석멘트를 입력하세요." } };
  const date = todayKst();
  const lists = Object.fromEntries(LISTS.map(({ id }) => [id, values[id]?.value?.selected_users ?? []]));
  try {
    const rows = await Promise.all(LISTS.map(async ({ id, type, excuse }) => ({ type, excuse, people: await Promise.all(lists[id]!.map((u) => attendee(u, date))) })));
    await recordRollCall(view.id, date, `@${handle}`, rows);
    const channel = view.private_metadata || values.channel?.value?.selected_conversation;
    const photo = values.photo?.value?.files?.[0]?.id;
    const post = (withPhoto?: string) => slackApi("chat.postMessage", { channel, ...rollCallMessage({ group, comment, by, date, lists, photo: withPhoto }) });
    let res = await post(photo);
    // 사진을 못 붙이면 사진 없이라도 올린다: 출석체크가 먼저다.
    if (!res.ok && photo) res = await post();
    if (!res.ok) throw new Error(`chat.postMessage: ${res.error}`);
    return { response_action: "clear" };
  } catch (error) {
    console.error("[slack:ghedin] roll call submit failed", error);
    return { response_action: "errors", errors: { comment: "올리지 못했습니다. 다시 눌러 주세요." } };
  }
}

export const openLate = (triggerId: string, date: string) =>
  openView(triggerId, {
    type: "modal",
    callback_id: LATE_VIEW,
    private_metadata: date,
    title: plain("지각했어용"),
    submit: plain("보내기"),
    close: plain("취소"),
    blocks: [{ type: "input", block_id: "minutes", label: plain("몇 분 늦으셨나요?"), element: { type: "number_input", action_id: "value", is_decimal_allowed: false, min_value: "1", max_value: "600" } }],
  });

export async function submitLate(view: View, userId: string) {
  const minutes = Number(view.state.values.minutes?.value?.value);
  if (!Number.isInteger(minutes) || minutes < 1) return { response_action: "errors", errors: { minutes: "분을 숫자로 입력하세요." } };
  const date = /^\d{4}-\d{2}-\d{2}$/.test(view.private_metadata) ? view.private_metadata : todayKst();
  try {
    await recordArrival(view.id, date, await attendee(userId, date), minutes);
    return { response_action: "update", view: { type: "modal", title: plain("지각했어용"), close: plain("닫기"), blocks: [{ type: "section", text: plain(`${minutes}분 지각으로 기록했어요.`) }] } };
  } catch (error) {
    console.error("[slack:ghedin] late submit failed", error);
    return { response_action: "errors", errors: { minutes: "기록하지 못했습니다. 다시 눌러 주세요." } };
  }
}
