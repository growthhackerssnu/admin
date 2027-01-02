import { LoadingScreen } from "@/lib/LoadingScreen";
import { TabBar, TabBarItem } from "@/components/ui/tab-bar";
import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { ConfirmDialog } from "@/components/ui/confirmation-dialog";
import { toast } from "sonner";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, Plus, Settings, Trash2, X } from "lucide-react";
import { AppButton as Button } from "@/components/ui/app-button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PersonLink } from "../lib/PersonLink";
import { RoundAvatar } from "@/components/ui/person-avatar";
import { PersonSelect } from "@/components/ui/person-select";
import { attendanceApi, type AttendanceInput } from "../nut/api";
import { Choice, Notice, NumberInput, PlainSelect, dateLabel, defaultDate, money, today } from "../nut/shared";
import type {
  AttendanceData,
  AttendanceRecord,
  AttendanceType,
  Excuse,
} from "../nut/types";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import { PageHeader } from "@/components/ui/page-header";
import { LiveNumber } from "@/components/ui/live-number";
import { useSearchParams } from "react-router-dom";

const TABS = [
  { id: "summary", label: "벌점·벌금" },
  { id: "calendar", label: "캘린더" },
  { id: "list", label: "목록" },
] as const;
type AttendanceTab = (typeof TABS)[number]["id"];

// /attendance — Slack '출석핑' 워크플로가 쌓은 기록과 사람별 벌점·벌금(예전 시트의 출석체크·벌점벌금 탭).
// 벌점·벌금이 쿼터마다 새로 시작해서 쿼터(그핵 분기, "26-4Q")별로 본다. 지난 쿼터는 그때 활동하던 기수가 명단이다.
// 보기는 전원, 고치기는 회장단·총무·관리자만(서버가 canEdit으로 알려준다).
// 쿼터("" = 기본)별 마지막 출석 데이터.
const attendanceCache = new Map<string, AttendanceData>();

export default function AttendancePage() {
  // 탭: 벌점·벌금 · 캘린더 · 목록(주소 ?tab=에 남겨 새로 고쳐도 그대로).
  const [params, setParams] = useSearchParams();
  const tab: AttendanceTab = TABS.some((t) => t.id === params.get("tab")) ? (params.get("tab") as AttendanceTab) : "summary";
  const recordView = tab === "list" ? "list" : "calendar";
  const pickTab = (next: AttendanceTab) =>
    setParams((p) => {
      const q = new URLSearchParams(p);
      if (next === "summary") q.delete("tab");
      else q.set("tab", next);
      return q;
    }, { replace: true });
  // 달력에서 날짜를 우클릭(또는 두 번 클릭)해 연 기록 추가 창의 날짜.
  const [addingOn, setAddingOn] = useState<string | null>(null);
  const [openRecord, setOpenRecord] = useState<AttendanceRecord | null>(null);
  // 쿼터를 주소에 남겨서 새로고침·링크 공유에도 같은 쿼터가 열리게 한다. 없으면 서버가 지금 쿼터를 고른다.
  const [quarter, setQuarter] = useState(
    () => new URLSearchParams(window.location.search).get("quarter") ?? "",
  );
  const [data, setData] = useState<AttendanceData | null>(() => attendanceCache.get(quarter) ?? null);
  const [error, setError] = useState<string | null>(null);
  // 목록에서 새 줄을 끼워 넣는 자리: "top"(맨 위), 기록 id(그 줄 아래), "end"(맨 아래).
  const [insertAt, setInsertAt] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [newQuarterOpen, setNewQuarterOpen] = useState(false);

  useEffect(() => {
    if (data) attendanceCache.set(quarter, data);
  }, [data, quarter]);

  useEffect(() => {
    // 전에 본 쿼터면 그 데이터를 먼저 보여주고 뒤에서 새로 받는다(다른 앱에 갔다 와도 뼈대가 번쩍이지 않게).
    setData(attendanceCache.get(quarter) ?? null);
    setError(null);
    attendanceApi
      .fetch(quarter)
      .then((next) => {
        setData(next);
        const params = new URLSearchParams(window.location.search);
        params.delete("period");
        params.set("quarter", next.quarter.key);
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}?${params}`,
        );
      })
      .catch((err) =>
        setError(
          err instanceof Error
            ? err.message
            : "출석 기록을 불러오지 못했어요.",
        ),
      );
  }, [quarter]);

  const save = useCallback(
    async (action: () => Promise<AttendanceData>, success: string) => {
      try {
        setData(await action());
        toast.success(success);
        return true;
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : "저장하지 못했어요. 다시 시도하세요.",
        );
        return false;
      }
    },
    [],
  );

  if (error)
    return (
      <Notice
        tone="error"
        title="출석 기록을 불러오지 못했어요"
        description={error}
      />
    );
  if (!data) return <LoadingScreen inline />;
  const canEdit = data.canEdit;
  const personOf = new Map(data.roster.map((person) => [person.email, person]));

  const missing = data.records.filter(
    (record) => record.penalty.needsMinutes,
  ).length;
  const draftRow = (date: string) => (
    <DraftRow
      key={`draft-${insertAt}`}
      date={date}
      roster={data.roster}
      onSave={(input) =>
        save(() => attendanceApi.save(data.quarter.key, input), `${input.name} 기록을 저장했어요.`)
      }
      onDone={() => setInsertAt(null)}
    />
  );
  return (
    <div className="nut nut-attendance">
      <PageHeader
        eyebrow="NUT"
        title="출석체크"
        actions={
          <>
            <PlainSelect
              className="nut-period-select"
              value={data.quarter.key}
              aria-label="쿼터 선택"
              options={[
                ...(data.canStartQuarter ? [{ value: NEW_QUARTER, label: "+ 새 쿼터" }] : []),
                ...data.quarters.map((key) => ({ value: key, label: key })),
              ]}
              onChange={(key) => (key === NEW_QUARTER ? setNewQuarterOpen(true) : setQuarter(key))}
            />
            {data.canStartQuarter && (
              <NewQuarter
                open={newQuarterOpen}
                onOpenChange={setNewQuarterOpen}
                onStart={async (start) => {
                  let opened = "";
                  const ok = await save(async () => {
                    const next = await attendanceApi.startQuarter(start);
                    opened = next.quarter.key;
                    return next;
                  }, "새 쿼터를 시작했어요.");
                  if (ok) setQuarter(opened);
                  return ok;
                }}
              />
            )}
            <HeaderIconButton icon={Settings} label="기간·벌점 기준" onClick={() => setRulesOpen(true)} />
          </>
        }
      />
      {data.quarter.start > today() && (
        <Notice
          className="nut-past-banner"
          tone="info"
          title={`${data.quarter.key}는 ${data.quarter.start.replaceAll("-", ".")}에 시작해요. 그 전까지 기록은 지금 쿼터에 쌓여요.`}
        />
      )}
      {!data.quarter.current && data.quarter.start <= today() && (
        <Notice
          className="nut-past-banner"
          tone="info"
          title={`지난 쿼터(${data.quarter.key})를 보고 있어요. 명단은 그때 활동하던 ${data.cohorts.join("·")}와 이 쿼터에 기록이 있는 사람이에요.${
            canEdit ? " 여기서 고치면 이 쿼터의 기록과 합계가 바뀌어요." : ""
          }`}
        />
      )}
      <Dialog open={rulesOpen} onOpenChange={setRulesOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>쿼터 기간·벌점·벌금 기준</DialogTitle>
        </DialogHeader>
        <QuarterDates
          quarter={data.quarter}
          canEdit={canEdit}
          onSave={(change, label) =>
            save(
              () => attendanceApi.saveQuarter(data.quarter.key, change),
              `${data.quarter.key} ${label}을 바꿨어요. 기록이 쿼터에 다시 묶였어요.`,
            )
          }
        />
        <Rules
          data={data}
          canEdit={canEdit && data.period !== null}
          onSave={(key, value, label) =>
            save(
              () => attendanceApi.saveRule(data.quarter.key, key, value),
              `${label} 기준을 바꿨어요. 벌점이 다시 계산됐어요.`,
            )
          }
        />
        </DialogContent>
      </Dialog>
      {missing > 0 && (
        <Notice
          className="nut-past-banner"
          tone="warning"
          title={`지각 시간이 없는 기록이 ${missing}건 있어요. 시간을 넣기 전까지 벌점이 매겨지지 않아요.`}
        />
      )}
      <TabBar indicator="attendance" label="출석체크 화면">
        {TABS.map((t) => (
          <TabBarItem key={t.id} active={tab === t.id} onClick={() => pickTab(t.id)}>
            {t.label}
          </TabBarItem>
        ))}
      </TabBar>
      {tab === "summary" && <Summary data={data} />}
      {tab !== "summary" && (
      // 탭 이름(캘린더·목록)이 곧 제목이라 구역 제목을 다시 쓰지 않는다.
      <section className="nut-panel" aria-label={recordView === "calendar" ? "캘린더" : "출석 목록"}>
        {/* 캘린더·목록에서 기록을 누르면 그 기록을 모달로 연다. 편집 권한이 있으면 바로 고치거나 지운다. */}
        <Dialog open={openRecord !== null} onOpenChange={(open) => open || setOpenRecord(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {openRecord ? `${openRecord.name} · ${dateLabel(openRecord.date)}` : "출석 기록"}
              </DialogTitle>
            </DialogHeader>
            {openRecord &&
              (canEdit ? (
                <RecordForm
                  record={openRecord}
                  period={data.quarter}
                  roster={data.roster}
                  rules={data.rules}
                  onSave={(input) =>
                    save(
                      () => attendanceApi.save(data.quarter.key, input),
                      `${input.name} 기록을 고쳤어요.`,
                    )
                  }
                  onRemove={() =>
                    save(
                      () => attendanceApi.remove(data.quarter.key, openRecord.id),
                      "기록을 삭제했어요.",
                    )
                  }
                  onDone={() => setOpenRecord(null)}
                />
              ) : (
                <RecordDetail record={openRecord} />
              ))}
          </DialogContent>
        </Dialog>
        <Dialog open={addingOn !== null} onOpenChange={(open) => open || setAddingOn(null)}>
          <DialogContent>
          <DialogHeader>
            <DialogTitle>출석 기록 추가</DialogTitle>
          </DialogHeader>
          {addingOn && (
            <RecordForm
              period={data.quarter}
              roster={data.roster}
              rules={data.rules}
              initialDate={addingOn}
              onSave={(input) =>
                save(
                  () => attendanceApi.save(data.quarter.key, input),
                  `${input.name} 기록을 저장했어요.`,
                )
              }
              onDone={() => setAddingOn(null)}
            />
          )}
          </DialogContent>
        </Dialog>
        {recordView === "calendar" ? (
          <RecordCalendar
            records={data.records}
            quarter={data.quarter}
            personOf={personOf}
            onAdd={canEdit ? setAddingOn : undefined}
            onOpen={setOpenRecord}
          />
        ) : data.records.length === 0 && !canEdit ? (
          <p className="nut-empty">이 쿼터의 출석 기록이 없어요.</p>
        ) : (
          // 줄마다 열 너비가 같도록 표로 그린다. 좁은 화면에서는 표만 옆으로 넘긴다.
          <div className="nut-attendance__records-wrap">
            <table className="nut-attendance__records">
              <colgroup>
                <col className="nut-attendance__col-date" />
                <col className="nut-attendance__col-name" />
                <col className="nut-attendance__col-type" />
                <col className="nut-attendance__col-excuse" />
                <col className="nut-attendance__col-num" />
                <col className="nut-attendance__col-fine" />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">날짜</th>
                  <th scope="col">이름</th>
                  <th scope="col">유형</th>
                  <th scope="col">사유·인정</th>
                  <th scope="col" className="nut-attendance__num">
                    벌점
                  </th>
                  <th scope="col" className="nut-attendance__num">
                    벌금
                  </th>
                  <th scope="col">메모</th>
                </tr>
              </thead>
              <tbody>
                {insertAt === "top" && draftRow(defaultDate(data.quarter))}
                {data.records.map((record, index) => (
                  <Fragment key={record.id}>
                    <RecordRow
                      record={record}
                      person={record.email ? personOf.get(record.email) : undefined}
                      onOpen={() => setOpenRecord(record)}
                      onInsertAbove={canEdit && index === 0 ? () => setInsertAt("top") : undefined}
                      onInsertBelow={canEdit ? () => setInsertAt(record.id) : undefined}
                    />
                    {insertAt === record.id && draftRow(record.date)}
                  </Fragment>
                ))}
                {insertAt === "end" && draftRow(data.records.at(-1)?.date ?? defaultDate(data.quarter))}
                {canEdit && insertAt !== "end" && (
                  <tr className="nut-attendance__blank">
                    <td colSpan={7}>
                      <button type="button" aria-label="새 기록" onClick={() => setInsertAt("end")}>
                        <Plus size={14} aria-hidden />
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}
    </div>
  );
}

// 쿼터 기간(벌금 기간). 방학 쿼터는 학기 초 에듀세션까지 이어져서 달력과 다르다(26-3Q는 10월 3일까지).
// 쿼터 사이에 빈틈이 없도록 시작을 바꾸면 앞 쿼터 끝이, 끝을 바꾸면 다음 쿼터 시작이 서버에서 같이 바뀐다.
// 새 쿼터 시작(총무·부회장): 고른 날부터 다음 쿼터가 시작하고 지금 쿼터는 그 전날 끝난다. 그날부터 벌점·벌금이 새로 쌓인다.
const NEW_QUARTER = "__new";
function NewQuarter({
  open,
  onOpenChange,
  onStart,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStart: (start: string) => Promise<boolean>;
}) {
  const [start, setStart] = useState(today);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[380px]">
        <DialogHeader>
          <DialogTitle>새 쿼터 시작</DialogTitle>
        </DialogHeader>
        <Input type="date" aria-label="새 쿼터 시작일" value={start} onChange={(event) => setStart(event.target.value)} />
        <Button
          type="primary"
          disabled={!start || busy}
          onClick={async () => {
            setBusy(true);
            if (await onStart(start)) onOpenChange(false);
            setBusy(false);
          }}
        >
          시작
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function QuarterDates({
  quarter,
  canEdit,
  onSave,
}: {
  quarter: AttendanceData["quarter"];
  canEdit: boolean;
  onSave: (
    change: { start: string } | { end: string },
    label: string,
  ) => Promise<boolean>;
}) {
  const field = (side: "start" | "end", label: string) =>
    canEdit ? (
      <Input
        key={`${quarter.key}-${side}-${quarter[side]}`}
        type="date"
        aria-label={`${quarter.key} ${label}`}
        defaultValue={quarter[side]}
        style={{ width: 160 }}
        onBlur={(event) => {
          const value = event.target.value;
          if (value && value !== quarter[side])
            void onSave(
              side === "start" ? { start: value } : { end: value },
              label,
            ).then((ok) => ok || (event.target.value = quarter[side]));
        }}
      />
    ) : (
      <span>{quarter[side].replaceAll("-", ".")}</span>
    );
  return (
    <section aria-label="쿼터 기간" style={{ marginBottom: 24 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {field("start", "시작일")}
        <span aria-hidden>–</span>
        {field("end", "종료일")}
      </div>
    </section>
  );
}

// 벌점·벌금 기준(NUT 반기별). 쿼터가 속한 반기의 기준을 쓰고, 바꾸면 그 반기의 모든 기록이 다시 계산된다.
function Rules({
  data,
  canEdit,
  onSave,
}: {
  data: AttendanceData;
  canEdit: boolean;
  onSave: (key: string, value: number, label: string) => Promise<boolean>;
}) {
  return (
    <section aria-label="벌점·벌금 기준">
      <table className="nut-headcount nut-attendance__table">
        <thead>
          <tr>
            <th scope="col">종류</th>
            <th scope="col">벌점</th>
            <th scope="col">벌금</th>
          </tr>
        </thead>
        {/* 지각·결석·퀘스트 묶음 사이를 띄운다. */}
        {["late", "absent", "quest"].map((kind) => (
        <tbody key={kind} className="nut-attendance__rules">
          {data.rules.filter((rule) => rule.id.startsWith(`${kind}-`)).map((rule) => (
            <tr key={rule.id}>
              <th scope="row">{rule.label}</th>
              <td>
                <RuleInput
                  label={`${rule.label} 벌점`}
                  value={rule.points}
                  unit="점"
                  canEdit={canEdit}
                  onSave={(value) =>
                    onSave(`${rule.id}.points`, value, `${rule.label} 벌점`)
                  }
                />
              </td>
              <td>
                <RuleInput
                  label={`${rule.label} 벌금`}
                  value={rule.fine}
                  unit="원"
                  canEdit={canEdit}
                  onSave={(value) =>
                    onSave(`${rule.id}.fine`, value, `${rule.label} 벌금`)
                  }
                />
              </td>
            </tr>
          ))}
        </tbody>
        ))}
        <tfoot>
          <tr>
            <th scope="row">세션 길이</th>
            <td colSpan={2}>
              <RuleInput
                label="세션 길이"
                value={data.sessionMinutes}
                unit="분"
                canEdit={canEdit}
                onSave={(value) =>
                  onSave("session-minutes", value, "세션 길이")
                }
              />
            </td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}

// 입력을 마치면(포커스를 옮기거나 Enter) 저장한다. 설정 탭의 단가 입력과 같은 방식.
function RuleInput({
  label,
  value,
  unit,
  canEdit,
  onSave,
}: {
  label: string;
  value: number;
  unit: string;
  canEdit: boolean;
  onSave: (value: number) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<number | null>(value);
  useEffect(() => setDraft(value), [value]);
  if (!canEdit)
    return (
      <span className="nut-setting__readonly">
        {value.toLocaleString("ko-KR")}
        {unit}
      </span>
    );
  const commit = () => {
    if (draft === null || draft === value) return;
    void onSave(draft).then((ok) => ok || setDraft(value));
  };
  return (
    <NumberInput
      integer
      min={0}
      className="nut-setting__input nut-setting__input--compact"
      aria-label={label}
      step={unit === "원" ? 1000 : 1}
      value={draft}
      suffix={unit}
      onChange={setDraft}
      onBlur={commit}
      onKeyDown={(event) => event.key === "Enter" && commit()}
    />
  );
}

type PersonRow = {
  email: string | null;
  name: string;
  cohort: string | null;
  personId: string | null;
  photo: string | null;
  points: number;
  fine: number;
  records: AttendanceRecord[];
};

// 사람별 합계를 기수별로 접고 편다. 기록이 없는 학회원(환급 계좌 명단)도 0점으로 보인다.
function Summary({
  data,
  actions,
}: {
  data: AttendanceData;
  actions?: ReactNode;
}) {
  // 벌점 열 머리를 누르면 많은 순 ↔ 적은 순으로 바뀐다.
  const [order, setOrder] = useState<"desc" | "asc">("desc");
  const groups = useMemo(() => {
    // 사람은 이메일로 묶는다(동명이인). 회원을 못 찾은 기록만 이름으로 묶는다.
    const byKey = new Map<string, PersonRow>(
      data.roster.map((person) => [
        person.email,
        { ...person, points: 0, fine: 0, records: [] },
      ]),
    );
    data.records.forEach((record) => {
      // 초기화 전 기록과 acting이 아니게 된 회원의 기록은 합계에 넣지 않는다.
      if (record.cleared || record.former) return;
      // 회원이 아닌 사람(가입 안 한 지난 기수·명단에 없는 사람)은 그핵드인 페이지, 그다음 이름으로 묶는다.
      const key = record.email ?? record.personId ?? record.name;
      const row = byKey.get(key) ?? {
        email: record.email,
        name: record.name,
        cohort: null,
        personId: record.personId,
        photo: null,
        points: 0,
        fine: 0,
        records: [],
      };
      row.points += record.penalty.points;
      row.fine += record.penalty.fine;
      row.records.push(record);
      byKey.set(key, row);
    });
    const byCohort = new Map<string, PersonRow[]>();
    byKey.forEach((row) => {
      const cohort = row.cohort ?? "기수 미상";
      byCohort.set(cohort, [...(byCohort.get(cohort) ?? []), row]);
    });
    return [...byCohort.entries()]
      .sort(([a], [b]) => (parseInt(a, 10) || 999) - (parseInt(b, 10) || 999))
      .map(([cohort, rows]) => ({
        cohort,
        rows: rows.sort(
          (a, b) =>
            (order === "desc" ? 1 : -1) *
              (b.points - a.points || b.fine - a.fine) ||
            a.name.localeCompare(b.name, "ko"),
        ),
      }));
  }, [data, order]);
  const totalFine = data.records.reduce(
    (sum, record) =>
      sum + (record.cleared || record.former ? 0 : record.penalty.fine),
    0,
  );
  return (
    <section className="nut-panel" aria-label="벌점·벌금">
      <header className="nut-panel__head">
        <div>
          <p className="nut-panel__sub">
            {data.quarter.key} 합계 · 벌금 총액 <LiveNumber>{money(totalFine)}</LiveNumber>
          </p>

        </div>
        {actions}
      </header>
      {groups.map((group) => (
        <details key={group.cohort} className="nut-attendance__cohort" open>
          <summary>
            <strong>{group.cohort}</strong>
            <span>
              <LiveNumber value={group.rows.length} unit="명" /> · 벌점{" "}
              <LiveNumber value={group.rows.reduce((sum, row) => sum + row.points, 0)} unit="점" /> · 벌금{" "}
              <LiveNumber>{money(group.rows.reduce((sum, row) => sum + row.fine, 0))}</LiveNumber>
            </span>
          </summary>
          <table className="nut-headcount nut-attendance__table">
            <thead>
              <tr>
                <th scope="col">이름</th>
                <th scope="col">기록</th>
                <th
                  scope="col"
                  aria-sort={order === "desc" ? "descending" : "ascending"}
                >
                  <button
                    type="button"
                    className="nut-attendance__sort"
                    onClick={() => setOrder(order === "desc" ? "asc" : "desc")}
                  >
                    벌점
                    {order === "desc" ? <ArrowDown size={12} aria-hidden /> : <ArrowUp size={12} aria-hidden />}
                  </button>
                </th>
                <th scope="col">벌금</th>
              </tr>
            </thead>
            <tbody>
              {group.rows.map((row) => (
                <tr key={row.email ?? row.name}>
                  <th scope="row">
                    <Person
                      name={row.name}
                      cohort={row.cohort}
                      personId={row.personId}
                      photo={row.photo}
                    />
                  </th>
                  <td>
                    <Breakdown records={row.records} />
                  </td>
                  <td><LiveNumber value={row.points} unit="점" /></td>
                  <td><LiveNumber>{money(row.fine)}</LiveNumber></td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}
    </section>
  );
}

// 기록 달력: 쿼터의 달마다 7칸 달력에 그날 기록(이름·종류)을 놓는다.
const SHORT_TYPE: Record<AttendanceType, string> = { late: "지각", absent: "결석", quest: "퀘스트" };
// 달력 칸 이름: '사유지각', '무단결석', '부분사유결석'. 퀘스트는 무단이면 그냥 '퀘스트 미제출'.
const EXCUSE_PREFIX: Record<Excuse, string> = { excused: "사유", partial: "부분사유", unexcused: "무단" };
export function calendarLabel(record: Pick<AttendanceRecord, "type" | "excuse">) {
  if (record.type === "quest") return record.excuse === "unexcused" ? "퀘스트 미제출" : `${EXCUSE_PREFIX[record.excuse]} 퀘스트 미제출`;
  return `${EXCUSE_PREFIX[record.excuse]}${SHORT_TYPE[record.type]}`;
}

function RecordCalendar({
  records,
  quarter,
  personOf,
  onAdd,
  onOpen,
}: {
  personOf: Map<string, AttendanceData["roster"][number]>;
  records: AttendanceRecord[];
  quarter: AttendanceData["quarter"];
  // 날짜를 우클릭·두 번 클릭하면 그날 기록 추가(편집 권한자만).
  onAdd?: (date: string) => void;
  // 기록을 누르면 그 기록을 연다.
  onOpen: (record: AttendanceRecord) => void;
}) {
  const byDate = new Map<string, AttendanceRecord[]>();
  records.forEach((record) => byDate.set(record.date, [...(byDate.get(record.date) ?? []), record]));
  // 쿼터에 걸친 달(YYYY-MM).
  const months: string[] = [];
  for (let m = quarter.start.slice(0, 7); m <= quarter.end.slice(0, 7); ) {
    months.push(m);
    const [y, mo] = m.split("-").map(Number) as [number, number];
    m = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7);
  }
  const [monthPick, setMonthPick] = useState<string | null>(null);
  const now = today().slice(0, 7);
  const shown = monthPick && months.includes(monthPick) ? monthPick : months.includes(now) ? now : months.at(-1)!;
  const at = months.indexOf(shown);
  return (
    <div className="att-calendar">
      {/* 한 번에 한 달만. 처음에는 오늘이 든 달(지난 쿼터면 마지막 달). */}
      {[shown].map((month) => {
        const [y, mo] = month.split("-").map(Number) as [number, number];
        const first = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay();
        const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
        const cells = [
          ...Array.from({ length: first }, () => null),
          ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
        ];
        return (
          <section key={month} className="att-calendar__month" aria-label={`${y}년 ${mo}월`}>
            <div className="att-calendar__head">
              <h3>
                {y}년 {mo}월
              </h3>
              <HeaderIconButton icon={ChevronLeft} label="이전 달" disabled={at <= 0} onClick={() => setMonthPick(months[at - 1]!)} />
              <HeaderIconButton icon={ChevronRight} label="다음 달" disabled={at >= months.length - 1} onClick={() => setMonthPick(months[at + 1]!)} />
            </div>
            <div className="att-calendar__grid">
              {["일", "월", "화", "수", "목", "금", "토"].map((day) => (
                <span key={day} className="att-calendar__dow">
                  {day}
                </span>
              ))}
              {cells.map((date, index) => {
                const list = date ? (byDate.get(date) ?? []) : [];
                const outside = date !== null && (date < quarter.start || date > quarter.end);
                const add = onAdd && date && !outside ? () => onAdd(date) : undefined;
                return (
                  <div
                    key={date ?? `blank-${index}`}
                    onContextMenu={
                      add
                        ? (event) => {
                            event.preventDefault();
                            add();
                          }
                        : undefined
                    }
                    onDoubleClick={add}
                    className={[
                      "att-calendar__day",
                      !date && "att-calendar__day--blank",
                      outside && "att-calendar__day--outside",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    {date && <span className="att-calendar__num">{Number(date.slice(8))}</span>}
                    {list.map((record) => (
                      <button
                        type="button"
                        key={record.id}
                        className={`att-calendar__chip att-calendar__chip--${record.type}`}
                        title={`${record.name} · ${calendarLabel(record)}${record.penalty.points ? ` · 벌점 ${record.penalty.points}점` : ""}`}
                        onClick={() => onOpen(record)}
                        onDoubleClick={(event) => event.stopPropagation()}
                      >
                        <RoundAvatar src={record.email ? personOf.get(record.email)?.photo : undefined} size={16} name={record.name} />
                        <span>{record.name} {calendarLabel(record)}</span>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

// 노션 people 칩처럼 동그란 프로필 사진(그핵드인) + 이름(그핵드인 프로필 링크).
function Person({
  name,
  cohort,
  personId,
  photo,
}: {
  name: string;
  cohort?: string | null;
  personId?: string | null;
  photo?: string | null;
}) {
  return (
    <span className="nut-attendance__person">
      <RoundAvatar src={photo} />
      <PersonLink name={name} cohort={cohort} personId={personId} photo={photo} />
    </span>
  );
}

// 기록 수를 누르면 종류(벌점벌금 탭의 열)별 건수와 벌점·벌금이 펼쳐진다.
function Breakdown({ records }: { records: AttendanceRecord[] }) {
  if (records.length === 0) return <span className="nut-hint">0건</span>;
  const byLabel = new Map<
    string,
    { count: number; points: number; fine: number }
  >();
  records.forEach(({ penalty }) => {
    const label = penalty.needsMinutes
      ? `${penalty.label}(시간 미입력)`
      : penalty.label;
    const item = byLabel.get(label) ?? { count: 0, points: 0, fine: 0 };
    byLabel.set(label, {
      count: item.count + 1,
      points: item.points + penalty.points,
      fine: item.fine + penalty.fine,
    });
  });
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="nut-attendance__count">
          <LiveNumber value={records.length} unit="건" />
          <ChevronDown size={14} aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto">
        <table className="nut-headcount nut-attendance__breakdown">
          <tbody>
            {[...byLabel.entries()].map(([label, item]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td><LiveNumber value={item.count} unit="건" /></td>
                <td><LiveNumber value={item.points} unit="점" /></td>
                <td><LiveNumber>{money(item.fine)}</LiveNumber></td>
              </tr>
            ))}
          </tbody>
        </table>
      </PopoverContent>
    </Popover>
  );
}

// 줄 사이를 누르면 그 자리에 생기는 새 줄. 칸에서 바로 적고 Enter로 저장, Esc로 그만둔다.
// 날짜는 바로 위 줄과 같게 시작한다. 지각 구간처럼 드문 값은 저장한 뒤 줄을 눌러 고친다.
function DraftRow({
  date,
  roster,
  onSave,
  onDone,
}: {
  date: string;
  roster: AttendanceData["roster"];
  onSave: (input: AttendanceInput) => Promise<boolean>;
  onDone: () => void;
}) {
  const [value, setValue] = useState<AttendanceInput>({
    date, name: "", email: null, project: "", type: "late", excuse: "unexcused", minutesLate: null, tier: null, note: "",
  });
  const [busy, setBusy] = useState(false);
  const ready = Boolean(value.name && value.date) && !busy;
  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    if (await onSave(value)) onDone();
    else setBusy(false);
  };
  return (
    <tr
      className="nut-attendance__draft"
      onKeyDown={(event) => {
        // 한글 조합 중 Enter는 글자를 정하는 것이고, 고르기 칸의 Enter·Esc는 그 칸의 것이다.
        if (event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement) || !event.currentTarget.contains(event.target)) return;
        if (event.key === "Enter") {
          event.preventDefault();
          void submit();
        } else if (event.key === "Escape") onDone();
      }}
    >
      <td>
        <Input type="date" aria-label="날짜" value={value.date} onChange={(event) => setValue({ ...value, date: event.target.value })} />
      </td>
      <td>
        <PersonSelect
          placeholder="이름"
          value={value.email ?? null}
          people={roster.map((person) => ({ id: person.email, name: person.name, photo: person.photo, hint: person.cohort ?? undefined }))}
          onChange={(key) => {
            const person = roster.find((other) => other.email === key);
            setValue({ ...value, name: person?.name ?? "", email: person?.email ?? null });
          }}
        />
      </td>
      <td>
        <PlainSelect<AttendanceType>
          aria-label="유형"
          value={value.type}
          options={(Object.keys(TYPE_LABEL) as AttendanceType[]).map((type) => ({ value: type, label: TYPE_LABEL[type] }))}
          onChange={(type) => setValue({ ...value, type, minutesLate: type === "late" ? value.minutesLate : null })}
        />
      </td>
      <td>
        <PlainSelect<Excuse>
          aria-label="사유·인정"
          value={value.excuse}
          options={(Object.keys(EXCUSE_LABEL) as Excuse[]).map((excuse) => ({ value: excuse, label: EXCUSE_LABEL[excuse] }))}
          onChange={(excuse) => setValue({ ...value, excuse })}
        />
      </td>
      <td colSpan={2}>
        {value.type === "late" && (
          <NumberInput
            integer
            min={0}
            aria-label="지각 시간"
            placeholder="지각 시간"
            suffix="분"
            value={value.minutesLate ?? null}
            onChange={(minutesLate) => setValue({ ...value, minutesLate })}
          />
        )}
      </td>
      <td>
        <span className="nut-attendance__draft-end">
          <Input aria-label="메모" placeholder="메모" value={value.note ?? ""} onChange={(event) => setValue({ ...value, note: event.target.value })} />
          <Button type="text" size="small" disabled={!ready} aria-label="저장" title="저장" icon={<Check size={14} aria-hidden />} onClick={() => void submit()} />
          <Button type="text" size="small" aria-label="취소" title="취소" icon={<X size={14} aria-hidden />} onClick={onDone} />
        </span>
      </td>
    </tr>
  );
}

function RecordRow({
  record,
  person,
  onOpen,
  onInsertAbove,
  onInsertBelow,
}: {
  record: AttendanceRecord;
  person?: AttendanceData["roster"][number];
  onOpen: () => void;
  onInsertAbove?: () => void;
  onInsertBelow?: () => void;
}) {
  const { penalty } = record;
  const memo = [
    record.cleared ? "초기화됨" : null,
    record.project,
    record.note,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <tr
      className={`nut-attendance__row${record.cleared ? " nut-attendance__cleared" : ""}`}
      tabIndex={0}
      aria-label={`${record.name} ${dateLabel(record.date)} 기록 열기`}
      // 이름은 그핵드인 링크라 그대로 두고, 나머지 자리를 누르면 기록을 연다.
      onClick={(event) => !(event.target as HTMLElement).closest("a, button") && onOpen()}
      onKeyDown={(event) => event.key === "Enter" && event.target === event.currentTarget && onOpen()}
    >
      <td className="nut-attendance__date">
        {dateLabel(record.date)}
        {/* 줄 경계: 올리면 선이 뜨고, 누르면 그 자리에 새 줄. 키보드로는 맨 아래 빈 줄을 쓴다. */}
        {onInsertAbove && <InsertLine edge="top" onClick={onInsertAbove} />}
        {onInsertBelow && <InsertLine edge="bottom" onClick={onInsertBelow} />}
      </td>
      <td>
        <Person
          name={record.name}
          cohort={person?.cohort}
          personId={person?.personId ?? record.personId}
          photo={person?.photo}
        />
      </td>
      <td title={penalty.label}>
        <WorkspaceStatus tone={TYPE_TONE[record.type]}>{TYPE_LABEL[record.type]}</WorkspaceStatus>
        {record.minutesLate != null && (
          <span className="nut-attendance__minutes">
            {record.minutesLate}분
          </span>
        )}
      </td>
      <td title={penalty.label}>
        <WorkspaceStatus tone={EXCUSE_TONE[record.excuse]}>{EXCUSE_LABEL[record.excuse]}</WorkspaceStatus>
        {penalty.manual ? <span className="nut-attendance__minutes">구간 지정</span> : null}
      </td>
      {penalty.needsMinutes ? (
        <td colSpan={2} className="nut-attendance__num">
          <WorkspaceStatus tone="warning">지각 시간 필요</WorkspaceStatus>
        </td>
      ) : (
        <>
          <td className="nut-attendance__num"><LiveNumber value={penalty.points} unit="점" /></td>
          <td className="nut-attendance__num"><LiveNumber>{money(penalty.fine)}</LiveNumber></td>
        </>
      )}
      <td className="nut-attendance__memo" title={memo || undefined}>
        {memo}
      </td>
    </tr>
  );
}

function InsertLine({ edge, onClick }: { edge: "top" | "bottom"; onClick: () => void }) {
  return (
    <button type="button" tabIndex={-1} aria-label="여기에 새 기록" className={`nut-attendance__insert nut-attendance__insert--${edge}`} onClick={onClick}>
      <Plus size={12} aria-hidden />
    </button>
  );
}

// 편집 권한이 없을 때 연 기록.
function RecordDetail({ record }: { record: AttendanceRecord }) {
  const { penalty } = record;
  return (
    <dl className="nut-tax__lines">
      <div>
        <dt>유형</dt>
        <dd>
          {TYPE_LABEL[record.type]}
          {record.minutesLate != null && ` · ${record.minutesLate}분`}
        </dd>
      </div>
      <div>
        <dt>사유·인정</dt>
        <dd>{EXCUSE_LABEL[record.excuse]}</dd>
      </div>
      <div>
        <dt>벌점</dt>
        <dd>{penalty.needsMinutes ? "지각 시간 필요" : <LiveNumber value={penalty.points} unit="점" />}</dd>
      </div>
      <div>
        <dt>벌금</dt>
        <dd>{penalty.needsMinutes ? "—" : <LiveNumber>{money(penalty.fine)}</LiveNumber>}</dd>
      </div>
      {(record.project || record.note || record.cleared) && (
        <div>
          <dt>메모</dt>
          <dd>{[record.cleared ? "초기화됨" : null, record.project, record.note].filter(Boolean).join(" · ")}</dd>
        </div>
      )}
    </dl>
  );
}

const TYPE_LABEL: Record<AttendanceType, string> = {
  late: "지각",
  absent: "결석",
  quest: "퀘스트 미제출",
};
// 상태 칩 색: 색은 적게. 결석만 파랑, 무단만 주황(벌점 대상), 나머지는 회색.
const TYPE_TONE = { late: "neutral", absent: "info", quest: "neutral" } as const satisfies Record<AttendanceType, string>;
const EXCUSE_TONE = { unexcused: "warning", partial: "neutral", excused: "neutral" } as const satisfies Record<Excuse, string>;
const EXCUSE_LABEL: Record<Excuse, string> = {
  unexcused: "무단",
  partial: "부분 사유",
  excused: "사유",
};

function RecordForm({
  record,
  initialDate,
  period,
  roster,
  rules,
  onSave,
  onRemove,
  onDone,
}: {
  record?: AttendanceRecord;
  // 달력에서 고른 날짜.
  initialDate?: string;
  period: AttendanceData["quarter"];
  roster: AttendanceData["roster"];
  rules: AttendanceData["rules"];
  onSave: (input: AttendanceInput) => Promise<boolean>;
  onRemove?: () => Promise<boolean>;
  onDone: () => void;
}) {
  const [value, setValue] = useState<AttendanceInput>({
    id: record?.id,
    date: record?.date ?? initialDate ?? defaultDate(period),
    name: record?.name ?? "",
    email: record?.email ?? null,
    project: record?.project ?? "",
    type: record?.type ?? "late",
    excuse: record?.excuse ?? "unexcused",
    minutesLate: record?.minutesLate ?? null,
    tier: record?.tier ?? null,
    note: record?.note ?? "",
  });
  const ready = value.name.trim() && value.date;
  return (
    <form
      className="nut-inline-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (ready && (await onSave(value))) onDone();
      }}
    >
      <label>
        날짜
        <Input
          type="date"
          value={value.date}
          onChange={(event) => setValue({ ...value, date: event.target.value })}
        />
      </label>
      <label>
        이름
        <PersonSelect
          placeholder="학회원"
          value={value.email ?? (value.name || null)}
          people={[
            // 동명이인은 기수(hint)로 구분한다.
            ...roster.map((person) => ({
              id: person.email,
              name: person.name,
              photo: person.photo,
              hint: person.cohort ?? undefined,
            })),
            // 명단에 없는 사람의 기록을 고칠 때도 이름이 보이게 한다.
            ...(record &&
            !roster.some((person) => person.email === record.email)
              ? [{ id: record.email ?? record.name, name: record.name }]
              : []),
          ]}
          onChange={(key) => {
            const person = roster.find((other) => other.email === key);
            // 칩을 빼면(null) 비워서 다른 사람을 고를 수 있게 한다.
            if (!key) setValue({ ...value, name: "", email: null });
            else if (person)
              setValue({ ...value, name: person.name, email: person.email });
          }}
        />
      </label>
      <label>
        종류
        <Choice<AttendanceType>
          value={value.type}
          options={[
            { value: "late", label: "지각" },
            { value: "absent", label: "결석" },
            { value: "quest", label: "퀘스트 미제출" },
          ]}
          onChange={(type) => setValue({ ...value, type })}
        />
      </label>
      <label>
        사유
        <Choice<Excuse>
          value={value.excuse}
          options={[
            { value: "unexcused", label: "무단" },
            { value: "partial", label: "부분 사유" },
            { value: "excused", label: "사유" },
          ]}
          onChange={(excuse) => setValue({ ...value, excuse })}
        />
      </label>
      {value.type === "late" && (
        <label>
          지각 시간(분)
          <Input
            type="number"
            min={0}
            value={value.minutesLate ?? ""}
            onChange={(event) =>
              setValue({
                ...value,
                minutesLate: event.target.value === "" ? null : Number(event.target.value),
              })
            }
          />
        </label>
      )}
      {value.type === "late" && value.excuse !== "excused" && (
        <label>
          구간
          <PlainSelect
            value={
              value.tier?.startsWith(`late-${value.excuse}-`)
                ? value.tier
                : "auto"
            }
            options={[
              // 세션 길이가 그날만 달랐으면 구간을 직접 고른다.
              { value: "auto", label: "자동 (지각 분 ÷ 세션 길이)" },
              ...rules
                .filter((rule) => rule.id.startsWith(`late-${value.excuse}-`))
                .map((rule) => ({ value: rule.id, label: rule.label })),
            ]}
            onChange={(tier) =>
              setValue({ ...value, tier: tier === "auto" ? null : tier })
            }
          />
        </label>
      )}
      <label className="nut-inline-form__wide">
        메모
        <Input
          value={value.note ?? ""}
          onChange={(event) => setValue({ ...value, note: event.target.value })}
        />
      </label>
      <div className="nut-form-actions">
        {record && onRemove && (
          <ConfirmDialog danger okText="삭제" cancelText="그대로 두기"
            title={`${record.name}의 이 기록을 삭제할까요?`}
            onConfirm={async () => {
              if (await onRemove()) onDone();
            }}
          >
            <Button type="text" danger icon={<Trash2 size={14} aria-hidden />} aria-label="삭제" title="삭제" />
          </ConfirmDialog>
        )}
        <span className="nut-spacer" />
        <Button onClick={onDone}>취소</Button>
        <Button type="primary" htmlType="submit" disabled={!ready}>
          저장
        </Button>
      </div>
    </form>
  );
}
