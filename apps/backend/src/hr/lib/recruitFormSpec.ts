import type { Track } from "./recruit";

// 온라인 지원서의 문항·파일·기간. 기수마다 이 파일만 고친다(화면 APPLY.html은 이 내용을 받아 그린다).

export type FormField = {
  id: string;
  label: string;
  type: "text" | "select" | "date" | "tel" | "number" | "textarea";
  required: boolean;
  options?: string[];
  /** 공백 포함 글자 수. 없으면 분량 제한이 없고 화면에는 글자 수만 보인다 */
  max?: number;
  hint?: string;
};
export type FormSlot = { id: string; label: string; track: Track | null; extensions: string[]; hint?: string };

export const FORM_PERIOD: { cohort: number; opensAt: string | null; closesAt: string | null } = {
  cohort: 21,
  // 첫 화면 "지원 시 유의사항"(APPLY.html)의 마감·기수·이수 학기·Education Session 기간은 글로 적혀 있으니 함께 고친다.
  // 서울 시각 "2027-03-02T00:00:00+09:00" 형식. 둘 다 정하기 전에는 운영에서 열리지 않는다(미리보기·로컬에서만 열린다).
  opensAt: "2027-02-04T00:00:00+09:00",
  closesAt: "2027-03-03T23:59:59+09:00",
};
// 미리보기에서 낸 지원서는 실제 기수와 섞이지 않게 이 기수로 들어간다.
export const TEST_COHORT = 999;

export const TRACK_LABELS: Record<Track, string> = { DA: "Data Analyst", DS: "Data Scientist" };

export const PROFILE_FIELDS: FormField[] = [
  { id: "name", label: "성명", type: "text", required: true, max: 40 },
  { id: "gender", label: "성별", type: "select", options: ["여성", "남성"], required: true, max: 20 },
  { id: "birthdate", label: "생년월일", type: "date", required: true, max: 10 },
  { id: "phone", label: "연락처", type: "tel", required: true, max: 13, hint: "010-1234-5678 형식으로 적어 주세요." },
  { id: "admissionYear", label: "입학연도", type: "number", required: true, max: 4 },
  { id: "completedSemesters", label: "수료 학기 수", type: "number", required: true, max: 2 },
  { id: "remainingSemesters", label: "남은 학기 수", type: "number", required: true, max: 2 },
  { id: "major", label: "주전공", type: "text", required: true, max: 60 },
  { id: "secondMajor", label: "복수·부·연합전공", type: "text", required: false, max: 100 },
];

// 꼭 채울 것은 인적 사항·지원 경로·대면 면접 확인·개인정보 동의·유의 사항 확인뿐이다(화면에 *로 표시). 추가 사항·자기소개서·퀘스트·면접 불가능 시간은 비워도 제출된다.
export const EXTRA_FIELDS: FormField[] = [
  {
    id: "courses",
    label: "학교에서 혹은 개인적으로 수강한 Data Science(통계, 머신러닝, 딥러닝 등) / Business 관련 과목이 있다면 과목명과 수강 일시를 적어주세요.",
    type: "textarea",
    required: false,
  },
  {
    id: "experience",
    label:
      "Growth Hackers의 주요 역량은 데이터를 분석/해석함으로써 비즈니스적인 관점에서 문제를 정의하고 해결하는 것입니다. 학회 활동에 도움이 될 수 있는 비즈니스 데이터 분석과 관련된 경험이 있다면 자유롭게 작성해 주세요. 예를 들어, 컨설팅 RA, 인턴십, 공모전, 비즈니스 문제 해결 경험 등이 포함될 수 있습니다.",
    type: "textarea",
    required: false,
    hint: "작성 예시) 00공모전 – 00 주제에 대한 분석 진행",
  },
  {
    id: "absences",
    label:
      "예정된 학회 기간 중 참여하지 못하는 날이 있다면 사유와 함께 적어주시기 바랍니다. 학회 활동 시간에 중대한 사유가 아닌 불참 및 지각의 경우, 벌금 및 벌점이 부과됩니다.",
    type: "textarea",
    required: false,
  },
];

export const ESSAY_FIELDS: FormField[] = [
  { id: "motivation", label: "Growth Hackers에 지원하게 된 동기 및 목적을 작성해 주세요.", type: "textarea", required: false, max: 200 },
  {
    id: "project",
    label:
      "수업이나 대외활동, 인턴 등을 통해 데이터 분석/비즈니스 관련하여 진행하였던 프로젝트 중 가장 인상 깊었던 경험에 대해서 적어주세요. 자신이 수행했던 역할은 무엇이었는지, 어떤 문제를 마주했고 이를 어떻게 극복하였는지 상세히 적어주세요. 해당 주제 관련 프로젝트 경험이 없다면 다른 주제의 프로젝트나 팀 프로젝트 등에 대해 적으면 됩니다.",
    type: "textarea",
    required: false,
    max: 500,
  },
  {
    id: "passion",
    label:
      "2번 답변을 제외하고, 다양한 분야의 경험 중 본인이 지금까지 가장 열정을 가지고 몰두했던 일을 한 가지만 작성해 주세요. 해당 활동으로 어떤 성장을 이룰 수 있었는지도 작성해 주세요.",
    type: "textarea",
    required: false,
    max: 500,
  },
];

// 지원 경로(1페이지), 면접(2페이지), 유의 사항(제출을 누르면 나오는 마지막 화면)
export const SOURCE_OTHER = "기타";
export const SOURCE_OTHER_MAX = 100;
// 면접일. 날마다 표가 하나 나오고 hours가 그 표의 줄이다. id는 저장된 답에 쓰이니 지원을 연 뒤에는 바꾸지 않는다.
// 제출하면 면접 자동 배정의 가능 시간으로도 들어간다(recruitForm.ts availabilityOf).
const WEEKEND_HOURS = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];
export const INTERVIEW_DAYS: { id: string; date: string; label: string; hours: number[] }[] = [
  { id: "day1", date: "2027-03-06", label: "3월 6일 토요일", hours: WEEKEND_HOURS },
  { id: "day2", date: "2027-03-07", label: "3월 7일 일요일", hours: WEEKEND_HOURS },
  { id: "day3", date: "2027-03-08", label: "3월 8일 월요일", hours: [18, 19, 20, 21] },
];
export const INTERVIEW_PARTS = [
  { start: "00", end: "20", label: "0분~20분" },
  { start: "20", end: "40", label: "20분~40분" },
  { start: "40", end: "60", label: "40분~" },
];
export const QUESTIONS = {
  source: {
    label: "Growth Hackers를 알게 된 경로",
    options: ["Growth Hackers 공식 홈페이지", "Growth Hackers 인스타그램 계정", "에브리타임 게시글", "카카오톡 단톡방 홍보물", "교내에 부착된 포스터", "지인 소개 및 추천", SOURCE_OTHER],
    other: SOURCE_OTHER,
    otherMax: SOURCE_OTHER_MAX,
    otherHint: "어떤 경로인지 적어 주세요.",
  },
  interviewInPerson: { label: `${FORM_PERIOD.cohort}기 면접의 경우, 대면으로 면접을 진행합니다.`, confirm: "확인했습니다." },
  interviewUnavailable: { label: "면접 '불가능' 시간 모두 체크해주세요", emphasis: "'불가능'", days: INTERVIEW_DAYS, parts: INTERVIEW_PARTS },
  // {due}에는 마감이 정해졌을 때 "(3월 3일 수요일 23:59)"이 들어간다
  noticeConfirmed: {
    paragraphs: [
      { text: "Growth Hackers에 보내주신 지원자님의 큰 관심과 애정에 깊은 감사의 말씀을 드립니다." },
      { text: "※ 마지막으로 유의 사항 전달 드립니다. 가장 중요한 부분이니 꼼꼼히 읽고 확인 부탁드립니다!", bold: true },
      { text: "1. 지원서와 퀘스트 (1페이지)\n2. 면접 시간 (2페이지)" },
      {
        text: "1, 2번 모두 마감 기한{due} 내에 작성하고 '최종 제출'까지 눌러주셔야 지원이 성공적으로 마무리됩니다. 매년 실수로 안타깝게 떨어지는 분들이 계시니 제출 전에 꼭 한 번씩 파일은 제대로 첨부되었는지, 답변은 제대로 작성되었는지 확인해주시기 바랍니다!",
      },
      {
        text: "최종 제출하시면 화면에 접수번호가 나오고, 인증하신 이메일로 <지원 완료> 확인 메일을 보내 드립니다. 혹시 제출 후 확인 메일을 받지 못하셨다면 제출 여부를 재확인해주시고, 문제가 있다면 카카오톡 플러스 친구 Growth Hackers(@ghsnu)를 통하여 문의해주시기 바랍니다.",
      },
    ],
    confirm: "유의사항을 100% 이해하고 확인했습니다.",
  },
};

export const ALL_FIELDS = [...PROFILE_FIELDS, ...EXTRA_FIELDS, ...ESSAY_FIELDS];

// 공통 퀘스트 + 고른 전형의 퀘스트. DA는 Quest 2에 코드와 PDF 답안을 둘 다 낸다(파일 셋), DS는 코드만(파일 둘).
export const FORM_SLOTS: FormSlot[] = [
  { id: "quest1", label: "Quest 1 코드", track: null, extensions: ["ipynb"], hint: "Quest_1.ipynb에 답을 작성해 올려 주세요." },
  { id: "quest2-da", label: "Quest 2 코드", track: "DA", extensions: ["ipynb"], hint: "DA_Quest_2.ipynb에 코드를 작성해 올려 주세요." },
  {
    id: "quest2-da-report",
    label: "Quest 2 답안",
    track: "DA",
    extensions: ["pdf"],
    hint: "PDF로 올려 주세요. 4페이지 이내를 권장하고, 최대 6페이지까지예요. 7페이지부터는 채점에 반영되지 않아요.",
  },
  { id: "quest2-ds", label: "Quest 2 코드", track: "DS", extensions: ["ipynb"], hint: "DS_Quest_2.ipynb에 답을 작성해 올려 주세요." },
];
export const slotsFor = (track: string | null | undefined) => FORM_SLOTS.filter((s) => !s.track || s.track === track);

/** 퀘스트 안내문·데이터·답안 양식을 받는 곳. */
export const QUEST_MATERIALS_URL = "https://drive.google.com/drive/folders/1jIFwE6Xpfp5gNjS5lN7WrdEhsslb3HNq";

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
