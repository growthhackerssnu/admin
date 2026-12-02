import { formatStamp } from "@/lib/date";
import { LiveNumber } from "@/components/ui/live-number";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Clock } from "lucide-react";
import { MessageDraftEditor } from "./MessageDraftEditor";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useConfirmation } from "@/components/ui/confirmation-dialog";
import { useAlignedScroll } from "@/design-system/use-aligned-scroll";
import { projectSchedule } from "../messageTemplate";
import { canCopy, draftCurrent, type Actor, type Candidate, type AcquisitionRound, quarterLabel } from "./contracts";
import { type Change } from "./CandidateReview";
import { TemplateSelect, useTemplateChoice } from "./MessageTemplateChoice";
import { needsManualInput } from "./messageTemplates";
import { ReplyStatusSection } from "./ReplyStatusSection";
import { canCancelSend, candidateReplyStatus } from "./stage";
import "./message-composer.css";

/** Same center-pane layout as the agreed unified workspace: recipient/quarter,
 * direct subject/body editing, and a footer outside the scrolling content. */
export function MessageComposer({
  candidate,
  actor,
  currentRound,
  roundError,
  retryRound,
  canManageOps,
  change,
  pending,
  onDirty,
  recipientControls,
  onReopen,
}: {
  candidate: Candidate;
  actor: Actor;
  currentRound?: AcquisitionRound | null;
  roundError?: string;
  retryRound?: () => void;
  canManageOps?: boolean;
  change: Change;
  pending: boolean;
  onDirty: (dirty: boolean) => void;
  recipientControls?: ReactNode;
  onReopen?: () => void;
}) {
  const scrollRef = useAlignedScroll(".uw-center");
  const [subject, setSubject] = useState(candidate.draft?.subject ?? "");
  const [body, setBody] = useState(candidate.draft?.body ?? "");
  const [notice, setNotice] = useState("");
  const [intent, setIntent] = useState(candidate.contactPurpose ?? "");
  const template = useTemplateChoice(
    candidate.messageTemplate?.kind ?? "new",
    candidate.draft?.messageTemplateId,
    candidate.messageTemplate?.suggestedTemplateId,
  );
  const { confirm, dialog } = useConfirmation();
  const dirty =
    Boolean(candidate.draft) &&
    (subject !== (candidate.draft?.subject ?? "") ||
      body !== (candidate.draft?.body ?? ""));
  const [replyDirty, setReplyDirty] = useState(false);
  const trackReplyDirty = useCallback(
    (value: boolean) => setReplyDirty(value),
    [],
  );
  useEffect(() => {
    onDirty(dirty || replyDirty);
    return () => onDirty(false);
  }, [dirty, replyDirty, onDirty]);
  useEffect(() => {
    setSubject(candidate.draft?.subject ?? "");
    setBody(candidate.draft?.body ?? "");
  }, [candidate.draft]);
  useEffect(() => {
    setIntent(candidate.contactPurpose ?? "");
  }, [candidate.contactPurpose]);
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (dirty || replyDirty) event.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty, replyDirty]);
  const sent = candidate.sent.length > 0;
  const owned = candidate.owner?.id === actor.id;
  const locked =
    pending || !owned || candidate.reviewStatus !== "approved" || sent || candidate.canEditMessage === false;
  const quarter = candidate.quarter ?? (currentRound ? quarterLabel(currentRound.targetQuarter) : null);
  const quarterIssue = candidate.messageBlockReasons?.includes("round_closed")
    ? "종료된 수주 분기 · 읽기 전용"
    : candidate.messageBlockReasons?.includes("not_owner") ? "다른 담당자의 메시지 업무 · 조회 전용"
    : !candidate.outreachId && roundError ? roundError
    : !candidate.outreachId && !currentRound ? "수주 분기 미설정 · 팀장 설정 필요"
    : candidate.canGenerateMessage === false ? "메시지 생성에 필요한 관계자와 조사 자료를 확인해주세요." : "";
  const current = draftCurrent(candidate);
  const copyable = canCopy(candidate) && !dirty;
  const sentRecord = candidate.sent[0];
  // 발송 뒤 상태는 작업 담당자와 팀장·관리자가 기록한다. 서버가 판단해 준 값이 있으면 그 값을 쓴다.
  const canRecordReply =
    candidate.canRecordOutcome ?? (owned || canManageOps === true);
  const needsInput = Boolean(candidate.draft) && needsManualInput(subject, body);
  // 잘못 누른 발송 완료는 회신을 기록하기 전까지 기록할 수 있는 사람이 되돌린다.
  const cancellable = sent && canRecordReply && canCancelSend(candidate);
  const cancelSend = async () => {
    if (
      await confirm(
        `${candidate.name}의 발송 완료 기록을 취소할까요? 발송 전 상태로 돌아가고, 실제로 보냈다면 다시 발송 완료를 기록해야 합니다.`,
        "발송 기록 취소",
        "발송 기록 취소",
      )
    )
      if (await change(candidate, { type: "cancelSend" }))
        setNotice("발송 기록을 취소했습니다. 발송 전 상태로 돌아갔습니다.");
  };
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setNotice("복사했습니다.");
    } catch {
      setNotice("복사하지 못했습니다. 내용을 직접 선택해주세요.");
    }
  };
  const generate = async () => {
    if (
      candidate.draft &&
      !(await confirm(
        "현재 초안을 저장된 조사 자료로 다시 생성할까요?",
        "메시지 다시 생성",
        "다시 생성",
      ))
    )
      return;
    const purpose = intent.trim();
    if (
      await change(candidate, {
        type: "generate",
        ...(template.selectedId ? { templateId: template.selectedId } : {}),
        // 담당자 의도는 바뀐 경우에만 생성 직전에 저장한다.
        ...(purpose !== (candidate.contactPurpose ?? "") ? { purpose } : {}),
      })
    )
      setNotice("");
  };
  return (
    <section className="uw-composer" aria-label="메시지 작성">
      {dialog}
      <div ref={scrollRef} className="uw-focus-scroll uw-message-scroll">
        <div className="uw-message-content">
          {!sent ? (
            <>
              <div className="uw-message-toolbar">
                {recipientControls ?? (
                  <div className="uw-message-recipient">
                    <h2>수신자</h2>
                    <strong>
                      {candidate.recipient?.name ?? "관계자 없음"}
                    </strong>
                    <p>
                      {candidate.recipient?.title} ·{" "}
                      {candidate.recipient?.channel === "linkedin"
                        ? "LinkedIn"
                        : "이메일"}
                    </p>
                  </div>
                )}
                <div className="uw-message-quarter">
                  <p className="uw-message-quarter-label">수주 분기</p>
                  <strong>{quarter ? `${quarter.replace("-Q", "년 ")}분기` : "미설정"}</strong>
                </div>
              </div>
              {quarter && (
                <p className="uw-message-period">제안 기간 · {projectSchedule(quarter).period}</p>
              )}
              {quarterIssue && <div className="uw-message-period" role={roundError ? "alert" : "status"}>
                {quarterIssue}
                {!candidate.outreachId && roundError && retryRound && <Button variant="link" size="sm" disabled={pending} onClick={retryRound}>다시 불러오기</Button>}
                {!candidate.outreachId && !roundError && !currentRound && canManageOps && <a href="/dh/settings?section=quarter">수주 분기 설정</a>}
              </div>}
              {candidate.draft && !current && (
                <p className="uw-message-warning" role="status">
                  분기·수신자 또는 조사 자료가 변경되었습니다. 다시
                  생성해주세요.
                </p>
              )}
              {owned && (
                <div className="uw-message-options">
                  <TemplateSelect
                    id="uw-message-template"
                    options={template.options}
                    value={template.selectedId}
                    onChange={template.select}
                    disabled={locked}
                  />
                  <Field>
                    <FieldLabel htmlFor="uw-message-intent">
                      담당자 의도 (선택)
                    </FieldLabel>
                    <Textarea
                      id="uw-message-intent"
                      rows={2}
                      maxLength={2000}
                      value={intent}
                      readOnly={locked}
                      aria-describedby="uw-message-intent-help"
                      onChange={(event) => setIntent(event.target.value)}
                    />
                    <FieldDescription id="uw-message-intent-help">
                      AI가 쓰는 부분에 반영할 의도가 있으면 적으세요. 메시지를
                      생성할 때 함께 저장됩니다.
                    </FieldDescription>
                  </Field>
                </div>
              )}
              {template.blockedMessage && (
                <p className="uw-message-warning" role="status">
                  {template.blockedMessage}
                  {canManageOps && (
                    <a href="/dh/settings?section=templates">
                      메일 양식 설정
                    </a>
                  )}
                </p>
              )}
              {needsInput && (
                <p className="uw-message-warning" role="status">
                  입력 필요로 표시된 부분을 채운 뒤 기록하세요.
                </p>
              )}
            </>
          ) : (
            <div className="uw-message-sent-row">
              <p className="uw-message-sent-meta">
                {sentRecord.draft.quarter} · {sentRecord.draft.recipient.name} ·{" "}
                {formatStamp(sentRecord.at)} 발송 완료
              </p>
              {cancellable && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={pending || replyDirty}
                  onClick={() => void cancelSend()}
                >
                  발송 기록 취소
                </Button>
              )}
            </div>
          )}
          {sent && (
            <div className="rs-above-message">
              <ReplyStatusSection
                status={candidateReplyStatus(candidate)}
                latest={candidate.latestOutcome}
                subject={candidate.name}
                canRecord={canRecordReply}
                pending={pending}
                onDirty={trackReplyDirty}
                onRecord={(input) =>
                  change(candidate, { type: "outcome", ...input })
                }
              />
            </div>
          )}
          {notice && (
            <p className="uw-message-notice" role="status">
              {notice}
            </p>
          )}
          {candidate.draft || sentRecord ? (
            <MessageDraftEditor subject={sent ? sentRecord.draft.subject : subject} body={sent ? sentRecord.draft.body : body}
              onSubject={setSubject} onBody={setBody} pending={pending} readOnly={locked} sent={sent} />
          ) : (
            <Empty className="uw-message-empty">
              <EmptyHeader>
                <EmptyTitle>메시지 미생성</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
          {sent && (
            <details className="uw-message-history">
              <summary>발송 기록 <LiveNumber value={candidate.sent.length} unit="건" /></summary>
              {candidate.sent.map((item) => (
                <p key={item.id}>
                  {item.draft.quarter} · {item.draft.recipient.name} ·{" "}
                  {formatStamp(item.at)}
                </p>
              ))}
            </details>
          )}
        </div>
      </div>
      {!sent && owned && (
        <footer className="uw-focus-footer uw-message-footer">
          {onReopen && (
            <Button
              variant="ghost"
              size="sm"
              className="uw-message-reopen"
              disabled={pending || dirty || candidate.canEditMessage === false}
              onClick={onReopen}
            >
              판단 변경
            </Button>
          )}
          {dirty ? (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={async () => {
                  if (
                    await confirm(
                      "저장하지 않은 수정을 취소할까요?",
                      "수정 취소",
                      "수정 버리기",
                    )
                  ) {
                    setSubject(candidate.draft?.subject ?? "");
                    setBody(candidate.draft?.body ?? "");
                  }
                }}
              >
                수정 취소
              </Button>
              <Button
                size="sm"
                disabled={locked || !subject.trim() || !body.trim()}
                onClick={async () => {
                  if (
                    await change(candidate, {
                      type: "saveDraft",
                      subject,
                      body,
                    })
                  )
                    setNotice("수정 내용을 저장했습니다.");
                }}
              >
                수정 저장
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                variant={!candidate.draft || !current ? "default" : "outline"}
                disabled={locked || Boolean(quarterIssue) || !quarter || !candidate.recipient || !candidate.research || template.blocked}
                onClick={() => void generate()}
              >
                {pending && <Spinner />}
                {candidate.draft ? "다시 생성" : "메시지 생성"}
              </Button>
              {candidate.draft && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={locked || !copyable}
                    onClick={() => void copy(candidate.draft!.subject)}
                  >
                    제목 복사
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={locked || !copyable}
                    onClick={() => void copy(candidate.draft!.body)}
                  >
                    본문 복사
                  </Button>
                  {candidate.recipient?.channel === "email" && candidate.scheduledSend?.status !== "failed" && candidate.scheduledSend && (
                    <span className="mc-scheduled" role="status">
                      {candidate.scheduledSend.status === "sending" ? "예약 메일 보내는 중…" : `예약됨 · ${scheduleLabel(candidate.scheduledSend.scheduledAt)}`}
                      {candidate.scheduledSend.status === "scheduled" && (
                        <Button size="sm" variant="ghost" disabled={locked} onClick={() => void change(candidate, { type: "cancelSchedule" })}>
                          예약 취소
                        </Button>
                      )}
                    </span>
                  )}
                  {candidate.scheduledSend?.status === "failed" && (
                    <span className="mc-scheduled mc-scheduled--failed" role="alert">
                      예약 메일을 보내지 않았습니다 · {candidate.scheduledSend.error}
                    </span>
                  )}
                  {candidate.recipient?.channel === "email" && (!candidate.scheduledSend || candidate.scheduledSend.status === "failed") && (
                    <SchedulePicker
                      disabled={locked || !copyable || needsInput}
                      onPick={(at) => void change(candidate, { type: "schedule", at })}
                    />
                  )}
                  {candidate.recipient?.channel === "email" && (
                    <Button
                      size="sm"
                      disabled={locked || !copyable || needsInput || candidate.scheduledSend?.status === "sending"}
                      onClick={async () => {
                        if (
                          await confirm(
                            `${candidate.recipient?.name ?? ""} <${candidate.recipient?.address ?? ""}>에게 admin@ghsnu.com으로 보냅니다. 이번 분기 학회소개서가 올라가 있으면 첨부합니다.`,
                            "메일 보내기",
                            "보내기",
                          )
                        )
                          void change(candidate, { type: "send", direct: true });
                      }}
                    >
                      메일 보내기
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={copyable && !needsInput && candidate.recipient?.channel !== "email" ? "default" : "outline"}
                    disabled={locked || !copyable || needsInput}
                    onClick={async () => {
                      if (
                        await confirm(
                          "외부 채널에서 실제 전송을 마쳤나요? 완료를 기록하면 첫 발송 상태로 저장됩니다.",
                          "발송 완료 기록",
                          "완료 기록",
                        )
                      )
                        void change(candidate, { type: "send" });
                    }}
                  >
                    발송 완료 표시
                  </Button>
                </>
              )}
            </>
          )}
        </footer>
      )}
    </section>
  );
}

const scheduleLabel = (iso: string) =>
  new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

/** 가장 가까운 평일 오전 9시(현지 시각) — 오늘 9시 전이고 평일이면 오늘, 아니면 다음 평일. datetime-local 형식. */
export function nextWeekdayNine(now = new Date()) {
  const d = new Date(now);
  d.setHours(9, 0, 0, 0);
  if (d.getTime() <= now.getTime() + 60_000) d.setDate(d.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T09:00`;
}

/** 메일 보내기 예약: 날짜·시각을 고르면 그 시각에 서버가 보낸다. */
function SchedulePicker({ disabled, onPick }: { disabled: boolean; onPick: (iso: string) => void }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(() => nextWeekdayNine());
  const at = new Date(value);
  const valid = !Number.isNaN(at.getTime()) && at.getTime() > Date.now() + 60_000;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" disabled={disabled}>
          <Clock size={14} aria-hidden />
          예약
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="mc-schedule">
        <label>
          보낼 시각
          <Input type="datetime-local" value={value} onChange={(event) => setValue(event.target.value)} />
        </label>
        <Button
          size="sm"
          disabled={!valid}
          onClick={() => {
            onPick(at.toISOString());
            setOpen(false);
          }}
        >
          {valid ? `${scheduleLabel(at.toISOString())}에 보내기` : "지금 이후 시각을 고르세요"}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
