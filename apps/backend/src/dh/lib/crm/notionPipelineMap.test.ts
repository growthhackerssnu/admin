import { describe, expect, it } from "vitest";
import {
  emptyFields,
  isoToNotionDate,
  latestSeason,
  matchCompany,
  matchMember,
  mergeFields,
  nameCandidates,
  notionFields,
  parseRow,
  planMeeting,
  priorityFromLabel,
  shouldCreateNotionRow,
  skipReason,
  stageToStatus,
  statusToStage,
  toNotionProperties,
  type SyncFields,
} from "./notionPipelineMap";

// 스냅샷의 포인트쓰리 행을 줄인 것.
const pointThree = {
  id: "p3",
  created_time: "2026-11-20T00:00:00.000Z",
  last_edited_time: "2026-11-29T03:51:00.000Z",
  properties: {
    Name: { type: "title", title: [{ plain_text: "포인트쓰리" }] },
    기업: { type: "relation", relation: [] },
    "성사 여부": { type: "status", status: { name: "미팅 예정" } },
    우선순위: { type: "select", select: { name: "2 (긍정-보류)" } },
    "수주 시즌": { type: "multi_select", multi_select: [{ name: "26-4Q" }, { name: "27-1Q" }] },
    "미팅 일시": { type: "date", date: { start: "2026-12-02T16:00:00.000+09:00" } },
    "최초 회신 시점": { type: "date", date: { start: "2026-11-04" } },
    참석자: { type: "people", people: [{ id: "u1", name: "김 대협", person: { email: "Lead@GH.kr" } }] },
    "사전조사 담당자": { type: "people", people: [] },
    "프로젝트 종류": { type: "multi_select", multi_select: [{ name: "DA" }] },
    "주제 및 특이사항": { type: "rich_text", rich_text: [{ plain_text: "데이터 수집부터" }] },
    "최근 상태": { type: "rich_text", rich_text: [{ plain_text: "11중순 경에 다시 연락" }] },
    "사측 관계자 전화번호": { type: "phone_number", phone_number: "01089075264" },
    "사측 관계자 링크드인": { type: "url", url: null },
  },
};

const fields = (extra: Partial<SyncFields> = {}): SyncFields => ({ ...emptyFields, ...extra });
const t = (iso: string) => new Date(iso);

describe("노션 → 앱 매핑", () => {
  it("행을 읽어 동기화 필드로 바꾼다", () => {
    const row = parseRow(pointThree);
    expect(row).toMatchObject({
      title: "포인트쓰리",
      priority: "2",
      firstReplyAt: t("2026-11-03T15:00:00.000Z"),
      attendees: [{ id: "u1", name: "김 대협", email: "lead@gh.kr" }],
    });
    expect(notionFields(row)).toEqual({
      stage: "discussing",
      priority: "2",
      quarter: "27-1Q",
      meetingAt: "2026-12-02T07:00:00.000Z",
      projectKinds: ["DA"],
      notes: "데이터 수집부터",
      latestStatus: "11중순 경에 다시 연락",
      phone: "01089075264",
      linkedin: null,
    });
  });

  it("성사 여부 → 단계", () => {
    expect(["연락 필요", "회신 대기", "미팅 예정", "미팅 후 회신 대기", "확정", "무산", "모름"].map(statusToStage)).toEqual([
      "contacted", "contacted", "discussing", "discussing", "won", "closed", null,
    ]);
    expect(priorityFromLabel("- (회신 없음)")).toBe("-");
    expect(priorityFromLabel("새 선택지")).toBeNull();
    expect(latestSeason(["27-1Q", "26-4Q", "이상한 값"])).toBe("27-1Q");
  });
});

describe("앱 → 노션 매핑", () => {
  it("단계 → 성사 여부. 논의 중은 앞으로의 미팅이 있는지로 가른다", () => {
    expect(stageToStatus("discussing", true)).toBe("미팅 예정");
    expect(stageToStatus("discussing", false)).toBe("미팅 후 회신 대기");
    expect(stageToStatus("contacted", true)).toBe("미팅 예정");
    expect(stageToStatus("contacted", false)).toBe("회신 대기");
    expect(stageToStatus("completed", false)).toBe("확정");
    expect(stageToStatus("closed", true)).toBe("무산");
  });

  it("속성을 만든다. 시즌은 더하고, 한국 0시 미팅은 날짜만 쓴다", () => {
    const props = toNotionProperties(
      { stage: "discussing", priority: "1", quarter: "27-1Q", meetingAt: "2026-12-02T07:00:00.000Z", phone: null },
      { hasFutureMeeting: true, currentSeasons: ["26-4Q"], title: "포인트쓰리", companyPageId: "cp1" },
    );
    expect(props).toEqual({
      Name: { title: [{ type: "text", text: { content: "포인트쓰리" } }] },
      기업: { relation: [{ id: "cp1" }] },
      "성사 여부": { status: { name: "미팅 예정" } },
      우선순위: { select: { name: "1 (이변 없으면 진행)" } },
      "수주 시즌": { multi_select: [{ name: "26-4Q" }, { name: "27-1Q" }] },
      "미팅 일시": { date: { start: "2026-12-02T16:00:00+09:00" } },
      "사측 관계자 전화번호": { phone_number: null },
    });
    expect(isoToNotionDate("2026-11-05T15:00:00.000Z")).toBe("2026-11-06");
  });

  it("앞 시즌으로 옮기면 더 늦은 시즌은 뺀다", () => {
    const props = toNotionProperties({ quarter: "26-4Q" }, { hasFutureMeeting: false, currentSeasons: ["26-3Q", "27-1Q"] });
    expect(props["수주 시즌"]).toEqual({ multi_select: [{ name: "26-3Q" }, { name: "26-4Q" }] });
  });

  it("노션 행을 만들 컨택", () => {
    expect(shouldCreateNotionRow({ stage: "contacted", source: "outbound_bot", hasFutureMeeting: false })).toBe(false);
    expect(shouldCreateNotionRow({ stage: "contacted", source: "outbound_bot", hasFutureMeeting: true })).toBe(true);
    expect(shouldCreateNotionRow({ stage: "discussing", source: "outbound_bot", hasFutureMeeting: false })).toBe(true);
    expect(shouldCreateNotionRow({ stage: "contacted", source: "inbound", hasFutureMeeting: false })).toBe(true);
    expect(shouldCreateNotionRow({ stage: "contacted", source: "repeat", hasFutureMeeting: false })).toBe(false);
  });
});

describe("충돌 규칙(필드별 3-way 병합)", () => {
  const base = fields({ stage: "contacted", latestStatus: "메일 보냄", priority: "3" });
  const older = t("2026-11-01T00:00:00Z");
  const newer = t("2026-11-02T00:00:00Z");

  it("한쪽만 바뀐 필드는 바뀐 쪽으로 맞춘다", () => {
    const r = mergeFields(base, fields({ ...base, priority: "1" }), fields({ ...base, latestStatus: "회신 옴" }), older, newer);
    expect(r.toApp).toEqual({ latestStatus: "회신 옴" });
    expect(r.toNotion).toEqual({ priority: "1" });
    expect(r.synced).toMatchObject({ priority: "1", latestStatus: "회신 옴" });
  });

  it("둘 다 바뀌면 나중에 고친 쪽이 이긴다", () => {
    const app = fields({ ...base, latestStatus: "앱 메모" });
    const notion = fields({ ...base, latestStatus: "노션 메모" });
    expect(mergeFields(base, app, notion, newer, older).toApp).toEqual({ latestStatus: "노션 메모" });
    expect(mergeFields(base, app, notion, older, newer).toNotion).toEqual({ latestStatus: "앱 메모" });
  });

  it("노션 값이 비었다고 앱 값을 지우지 않고, 노션에 되살리지도 않는다", () => {
    const r = mergeFields(base, base, fields({ ...base, latestStatus: null }), newer, older);
    expect(r.toApp).toEqual({});
    expect(r.toNotion).toEqual({});
    expect(r.synced.latestStatus).toBe("메일 보냄");
    // 다음 번에도 조용하다.
    expect(mergeFields(r.synced, base, fields({ ...base, latestStatus: null }), newer, older)).toMatchObject({ toApp: {}, toNotion: {} });
  });

  it("처음 연결이면 노션 값이 있는 필드는 노션, 빈 필드는 앱 값을 노션에 쓴다", () => {
    const r = mergeFields(null, fields({ stage: "contacted", phone: "010-1111-2222" }), fields({ stage: "discussing", linkedin: "https://in/x" }), older, newer);
    expect(r.toApp).toEqual({ stage: "discussing", linkedin: "https://in/x" });
    expect(r.toNotion).toEqual({ phone: "010-1111-2222" });
  });

  it("같은 뜻의 값은 다르게 보지 않는다(수주=완료=확정, 전화번호 형식)", () => {
    const r = mergeFields(null, fields({ stage: "completed", phone: "010-8907-5264" }), fields({ stage: "won", phone: "01089075264" }), newer, older);
    expect(r).toMatchObject({ toApp: {}, toNotion: {} });
  });
});

describe("기업 맞추기", () => {
  const companies = [
    { id: "c1", name: "랜식", aliases: [] },
    { id: "c2", name: "어글리어스", aliases: ["캐비지"] },
    { id: "c3", name: "(주)타임퍼센트", aliases: [] },
  ];
  it("이름·괄호 속 이름·별칭·법인 표기를 무시하고 맞춘다", () => {
    expect(nameCandidates("랜식(글루코핏)")).toEqual(["랜식(글루코핏)", "랜식", "글루코핏"]);
    expect(matchCompany(nameCandidates("랜식(글루코핏)"), companies)?.id).toBe("c1");
    expect(matchCompany(nameCandidates("캐비지(어글리어스 마켓)"), companies)?.id).toBe("c2");
    expect(matchCompany(nameCandidates("타임 퍼센트"), companies)?.id).toBe("c3");
    expect(matchCompany(nameCandidates("포인트쓰리"), companies)).toBeNull();
    expect(nameCandidates("블리츠다이나믹스..?")).toEqual(["블리츠다이나믹스"]);
  });
  it("템플릿 행과 여러 기업을 적은 행은 건너뛴다", () => {
    expect(skipReason({ title: "사전조사 템플릿", archived: false })).toBe("템플릿 행");
    expect(skipReason({ title: "더스윙, 리필드", archived: false })).toBe("한 행에 여러 기업");
    expect(skipReason({ title: "포인트쓰리", archived: false })).toBeNull();
  });
  it("노션 사람 → 회원: 이메일, 아니면 겹치지 않는 이름", () => {
    const members = [
      { id: "m1", email: "lead@gh.kr", displayName: "김대협" },
      { id: "m2", email: "a@gh.kr", displayName: "이 동명" },
      { id: "m3", email: "b@gh.kr", displayName: "이동명" },
    ];
    expect(matchMember({ id: "u", name: null, email: "lead@gh.kr" }, members)).toBe("m1");
    expect(matchMember({ id: "u", name: "김 대협", email: null }, members)).toBe("m1");
    expect(matchMember({ id: "u", name: "이동명", email: null }, members)).toBeNull();
  });
});

describe("미팅 반영", () => {
  const now = t("2026-11-30T00:00:00Z");
  const past = { id: "a1", occurredAt: t("2026-11-10T02:00:00Z") };
  const future = { id: "a2", occurredAt: t("2026-12-01T07:00:00Z") };
  it("같은 시각이면 그대로", () => {
    expect(planMeeting([past, future], "2026-12-01T07:00:00.000Z", now)).toEqual({ kind: "none" });
  });
  it("일정이 바뀌면 앞으로의 미팅을 옮기고 지난 미팅은 둔다", () => {
    expect(planMeeting([past, future], "2026-12-02T07:00:00.000Z", now)).toEqual({ kind: "update", id: "a2", at: t("2026-12-02T07:00:00.000Z") });
  });
  it("앞으로의 미팅이 없으면 새로 만든다", () => {
    expect(planMeeting([past], "2026-12-02T07:00:00.000Z", now)).toEqual({ kind: "create", at: t("2026-12-02T07:00:00.000Z") });
  });
});
