import { LoadingScreen } from "@/lib/LoadingScreen";
import { PersonName } from "@/components/ui/person-avatar";
import { CompanyName } from "@/components/ui/company-logo";
import { LiveNumber } from "@/components/ui/live-number";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MoreHorizontal, Search, Plus, Pencil } from "lucide-react";
import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { ShellToolbar } from "@/components/ui/app-shell";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAlignedScroll } from "@/design-system/use-aligned-scroll";
import "@/design-system/workspace.css";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ListFilter } from "@/components/ui/list-filter";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { SidebarInset } from "@/components/ui/sidebar";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { Spinner } from "@/components/ui/spinner";
import { WorkspaceIconButton } from "@/components/ui/workspace-icon-button";
import {
  researchLabels, safeUrl, validRecipient,
  type AcquisitionRound, type Actor, type Candidate, type CandidateCommand, type Recipient,
} from "./contracts";
import { candidateStage, stageBadge, stageLabels, type CompanyStage } from "./stage";
import "@/design-system/globals.css";
import "./unified-review.css";
import { MessageComposer } from "./MessageComposer";
import type { HistoryTab } from "./historyNavigation";
import { useConfirmation } from "@/components/ui/confirmation-dialog";

type Change = (candidate: Candidate, command: CandidateCommand) => Promise<boolean>;
type StatusFilter = "all" | CompanyStage;
type OwnerFilter = "mine" | "all";
// 필터는 단계 기준이다. 조사 진행(대기·진행 중·재시도 필요)과 종료 사유는 배지로만 구분한다.
const statusOptions: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "전체 단계" },
  ...(Object.keys(stageLabels) as CompanyStage[]).map((value) => ({ value, label: stageLabels[value] })),
];
const blankContact: Recipient = { name: "", title: "", channel: "linkedin", address: "" };

function StatusBadge({ candidate }: { candidate: Candidate }) {
  const { label, tone } = stageBadge(candidate);
  return <WorkspaceStatus tone={tone}>{label}</WorkspaceStatus>;
}

function ContactWork({ candidate, actor, pending, change, onDirty, currentRound, roundError, retryRound, canManageOps }: { candidate: Candidate; actor: Actor; pending: boolean; change: Change; onDirty: (dirty: boolean) => void; currentRound?: AcquisitionRound | null; roundError?: string; retryRound?: () => void; canManageOps?: boolean }) {
  const scrollRef = useAlignedScroll(".uw-center");
  const owned = candidate.owner?.id === actor.id;
  const [mode, setMode] = useState<"add" | "edit" | null>(null);
  const [contact, setContact] = useState<Recipient>(candidate.recipient ?? blankContact);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [messageDirty, setMessageDirty] = useState(false);
  const trackMessageDirty = useCallback((value: boolean) => setMessageDirty(value), []);
  const saved = candidate.contacts ?? (candidate.recipient ? [candidate.recipient] : []);
  const dirty = (Boolean(mode) && JSON.stringify(contact) !== JSON.stringify(candidate.recipient ?? blankContact)) || Boolean(note.trim()) || messageDirty;
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  useEffect(() => {
    setContact(candidate.recipient ?? blankContact);
    setMode(null);
    setError("");
  }, [candidate.id]);
  useEffect(() => { if (mode) document.getElementById("uw-contact-name")?.focus(); }, [mode]);
  const editing = Boolean(mode) && owned && candidate.researchStatus === "ready";
  const save = async () => {
    if (!validRecipient(contact)) {
      setError(contact.channel === "linkedin" ? "이름과 LinkedIn 개인 프로필 주소를 확인해주세요." : "이름과 이메일 주소를 확인해주세요.");
      return;
    }
    if (await change(candidate, { type: "contact", recipient: contact, mode: mode ?? "edit" })) {
      setMode(null);
      setError("");
    }
  };
  const [noteError, setNoteError] = useState("");
  const { confirm: askUnassign, dialog: unassignDialog } = useConfirmation();
  const decide = async (status: "approved" | "rejected_fit" | "rejected_contact") => {
    // 부적합은 사유 메모가 있어야 저장된다(서버도 같은 검사를 한다).
    if (status === "rejected_fit" && !note.trim()) {
      setNoteError("부적합으로 판단한 이유를 메모에 적어주세요.");
      document.getElementById("uw-decision-note")?.focus();
      return;
    }
    setNoteError("");
    if (await change(candidate, { type: "decide", status, note })) setNote("");
  };
  const decided = ["approved", "rejected_fit", "rejected_contact"].includes(candidate.reviewStatus);
  const canAct = owned && candidate.researchStatus === "ready" && !pending && !messageDirty && candidate.canEditMessage !== false;
  const messageMode = candidate.reviewStatus === "approved" || candidate.sent.length > 0;
  const contactControls = <div className={messageMode ? "uw-message-recipient" : undefined}>
            {(!decided || candidate.recipient) && <div className="uw-section-heading"><h2>{messageMode ? "수신자" : "연락할 관계자"}</h2>
              {!decided && owned && <div className="uw-head-tools">
                <HeaderIconButton icon={Search} label="LinkedIn에서 찾기" onClick={() => window.open(`https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(candidate.name)}`, "_blank", "noopener,noreferrer")} />
                {!editing && !candidate.sent.length && <HeaderIconButton icon={Plus} label="관계자 추가" disabled={!canAct} onClick={() => { setContact(blankContact); setMode("add"); }} />}
              </div>}
            </div>}
            {candidate.resend && !decided && <p className="uw-resend-note" role="note">
              재전송 · 지난번 {candidate.resend.recipientName ? `${candidate.resend.recipientName}님께 ` : ""}{new Date(candidate.resend.sentAt).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })}에 보냈고 답이 없었어요. 다른 담당자를 골라 주세요.
            </p>}
            {saved.length > 1 && owned && !candidate.sent.length && !candidate.reviewStatus.startsWith("rejected") && <div className="uw-contact-options" aria-label="저장된 관계자">
              {saved.map((item, index) => <Button variant="outline" size="xs" key={`${item.address}-${index}`} type="button" aria-pressed={candidate.recipient?.address === item.address}
                disabled={!canAct || Boolean(mode)} onClick={() => { if (candidate.recipient?.address !== item.address) void change(candidate, { type: "selectContact", index }); }}>{item.name}{saved.some((other, at) => at !== index && other.name === item.name) && ` · ${item.channel === "linkedin" ? "LinkedIn" : "이메일"}`}</Button>)}
            </div>}
            {candidate.recipient && !editing && <div className="uw-contact-summary">
              <div><strong>{candidate.recipient.name}</strong><span>{candidate.recipient.title || "직함 미입력"} · {candidate.recipient.channel === "linkedin" ? "LinkedIn" : "이메일"}</span>
                {candidate.recipient.channel === "linkedin" && safeUrl(candidate.recipient.address) ? <a href={safeUrl(candidate.recipient.address)} target="_blank" rel="noopener noreferrer">프로필 열기</a> : <span>{candidate.recipient.address}</span>}</div>
              {owned && !candidate.sent.length && !candidate.reviewStatus.startsWith("rejected") && <div className="uw-contact-actions"><Button disabled={!canAct} variant="ghost" size="sm" onClick={() => { setContact(candidate.recipient!); setMode("edit"); }} aria-label="관계자 수정" title="수정"><Pencil size={14} aria-hidden /></Button>
                {decided && <Button disabled={!canAct} variant="ghost" size="sm" aria-label="관계자 추가" title="추가" onClick={() => { setContact(blankContact); setMode("add"); }}><Plus size={14} aria-hidden /></Button>}</div>}
            </div>}
            {!candidate.recipient && !editing && !decided && <p className="uw-contact-empty">아직 없어요</p>}
            {editing && <FieldGroup className="uw-field-group">
              <div className="uw-field-row"><Field><FieldLabel htmlFor="uw-contact-name" required>이름</FieldLabel><Input id="uw-contact-name" aria-invalid={Boolean(error) && !contact.name.trim()} aria-describedby={error ? "uw-contact-error" : undefined} aria-required="true" value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} /></Field>
                <Field><FieldLabel htmlFor="uw-contact-title">직함</FieldLabel><Input id="uw-contact-title" value={contact.title} onChange={(e) => setContact({ ...contact, title: e.target.value })} /></Field></div>
              <div className="uw-field-row"><Field><FieldLabel htmlFor="uw-contact-channel">채널</FieldLabel><Select value={contact.channel} onValueChange={value => setContact({ ...contact, channel: value as Recipient["channel"], address: "" })}><SelectTrigger id="uw-contact-channel"><SelectValue /></SelectTrigger><SelectContent position="popper" className="dw-select-content"><SelectItem value="linkedin">LinkedIn</SelectItem><SelectItem value="email">이메일</SelectItem></SelectContent></Select></Field>
                <Field><FieldLabel htmlFor="uw-contact-address" required>{contact.channel === "linkedin" ? "프로필 링크" : "이메일 주소"}</FieldLabel><Input id="uw-contact-address" aria-invalid={Boolean(error) && !validRecipient({ ...contact, name: "check" })} aria-describedby={error ? "uw-contact-error" : undefined} aria-required="true" type={contact.channel === "email" ? "email" : "url"} value={contact.address} onChange={(e) => setContact({ ...contact, address: e.target.value })} /></Field></div>
              {error && <FieldError id="uw-contact-error">{error}</FieldError>}
              <div className="uw-form-actions"><Button variant="ghost" onClick={() => setMode(null)}>취소</Button>
                <Button onClick={() => void save()} disabled={pending}>{pending && <Spinner />}관계자 저장</Button></div>
            </FieldGroup>}
  </div>;
  return (
    <section className="uw-focus" aria-label={`${candidate.name} 검토`}>
      <header className="uw-pane-head">
        <div className="uw-head-copy"><h1><CompanyName className="company-name--title" name={candidate.name} domain={candidate.website} size={28} /></h1><p>{candidate.summary}</p></div>
        {candidate.owner && !owned && <span className="uw-readonly"><PersonName name={candidate.owner.name} photo={candidate.owner.photo} /> · 조회 전용</span>}
        {unassignDialog}
        {/* 보내기 전이면 미배정 큐로 돌려놓을 수 있다(제외로 끝낸 기업 빼고). 준비한 메시지는 그대로 다음 담당자에게 가고, 다음 배정 때 가장 먼저 나간다. */}
        {owned && !candidate.sent.length && (!decided || candidate.reviewStatus === "approved") && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="기업 메뉴" disabled={pending}><MoreHorizontal aria-hidden /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end"><DropdownMenuItem
            onSelect={async () => {
              const prepared = decided || Boolean(candidate.outreachId);
              const text = prepared
                ? "이 기업을 미배정으로 돌려놓을까요? 준비한 수신자·메시지는 그대로 남고, 다음 배정 때 가장 먼저 다른 팀원에게 넘어가요. 예약 발송이 있으면 취소돼요."
                : "이 기업을 미배정 큐로 돌려놓을까요? 다른 팀원에게 다시 배정될 수 있어요.";
              if (await askUnassign(text, "미배정으로 돌리기", "돌려놓기")) void change(candidate, { type: "unassign" });
            }}>
            미배정으로 돌리기
          </DropdownMenuItem></DropdownMenuContent></DropdownMenu>
        )}
      </header>
      {messageMode ? <MessageComposer candidate={candidate} actor={actor} currentRound={currentRound} roundError={roundError} retryRound={retryRound} canManageOps={canManageOps} change={change} pending={pending || Boolean(mode)}
        onDirty={trackMessageDirty} recipientControls={contactControls}
        onReopen={owned && !candidate.sent.length ? () => void change(candidate, { type: "reopen" }) : undefined} /> : <>
      <div ref={scrollRef} className="uw-focus-scroll">
        {candidate.researchStatus === "error" ? (
          <div className="uw-state-message" role="alert"><h2>조사 오류</h2><p>{candidate.error?.message}</p>
            {candidate.error?.retryable && owned && <Button variant="outline" disabled={pending} onClick={() => void change(candidate, { type: "retry" })}>다시 조사</Button>}</div>
        ) : candidate.researchStatus !== "ready" ? (
          <div className="uw-state-message" role="status"><Spinner /><p>{researchLabels[candidate.researchStatus]}</p></div>
        ) : (
          <div className="uw-contact-area">
            {contactControls}
            {decided && <div className="uw-decision"><div className="uw-decision-row"><StatusBadge candidate={candidate} />
              {canAct && <Button variant="ghost" size="sm" onClick={() => void change(candidate, { type: "reopen" })}>판단 변경</Button>}</div>
              {candidate.decisions.at(-1)?.note && <p>{candidate.decisions.at(-1)?.note}</p>}</div>}
            {!decided && owned && <Field className="uw-note"><FieldLabel htmlFor="uw-decision-note">판단 메모</FieldLabel><Textarea id="uw-decision-note" aria-invalid={Boolean(noteError)} aria-describedby={noteError ? "uw-decision-note-error" : undefined} value={note} onChange={(e) => { setNote(e.target.value); if (noteError) setNoteError(""); }} rows={2} />
              {noteError && <FieldError id="uw-decision-note-error">{noteError}</FieldError>}</Field>}
          </div>
        )}
      </div>
      {owned && candidate.researchStatus === "ready" && !decided && <footer className="uw-focus-footer">
        <Button variant="outline" className="uw-reject" disabled={pending} onClick={() => void decide("rejected_fit")}>부적합</Button>
        <Button variant="outline" disabled={pending} onClick={() => void decide("rejected_contact")}>연락처 없음</Button>
        <Button className="uw-approve" disabled={pending || Boolean(mode) || !candidate.recipient} onClick={() => void decide("approved")}>{pending && <Spinner />}승인</Button>
      </footer>}
      </>}
    </section>
  );
}

/** 기업 조사·출처·관계자·수집 정보. 검토 화면 오른쪽 칸과 대협 설정의 검토 큐 목록 모달이 같이 쓴다. .uw-details 안에 둔다. */
export function CandidateFacts({ candidate }: { candidate: Candidate }) {
  return <>
      {candidate.research && <><section><h3>기업 조사</h3>{candidate.research.facts.map((fact) => <div className="uw-fact" key={fact.title}><small>{fact.title}</small>{fact.text.includes("\n")
        ? <ul>{fact.text.split("\n").map((item) => <li key={item}>{item}</li>)}</ul> : <p>{fact.text}</p>}</div>)}
        {candidate.research.ideas.length > 0 && <div className="uw-fact"><small>협업 아이디어</small>{candidate.research.ideas.map((idea) => <p key={idea.title}>{idea.title}</p>)}</div>}</section>
        <section><h3>출처</h3>{candidate.research.evidence.map((source) => <a key={source.id} href={safeUrl(source.url)} target="_blank" rel="noopener noreferrer">{source.title}</a>)}</section></>}
      {candidate.recipient && <section><h3>관계자</h3><strong>{candidate.recipient.name}</strong><p>{candidate.recipient.title || "직함 미입력"}</p><small>{candidate.recipient.channel === "linkedin" ? "LinkedIn" : "이메일"}</small>
        {candidate.recipient.channel === "linkedin" ? <a href={safeUrl(candidate.recipient.address)} target="_blank" rel="noopener noreferrer">프로필 열기</a> : <p>{candidate.recipient.address}</p>}</section>}
      <section><h3>수집·조사 정보</h3><p>{candidate.source} · {new Date(candidate.discoveredAt).toLocaleDateString("ko-KR")}</p>
        {safeUrl(candidate.sourceUrl) && <a href={safeUrl(candidate.sourceUrl)} target="_blank" rel="noopener noreferrer">발견 원문</a>}</section>
  </>;
}

function Details({ candidate, onClose }: { candidate: Candidate; onClose: () => void }) {
  const scrollRef = useAlignedScroll();
  return <aside className="uw-details" aria-label="기업 정보">
    <header className="uw-pane-head"><h2>기업 정보</h2><WorkspaceIconButton icon="close" label="기업 정보 닫기" onClick={onClose} /></header>
    <div ref={scrollRef} className="uw-details-scroll">
      <CandidateFacts candidate={candidate} />
    </div>
  </aside>;
}

export function UnifiedReviewPanel({ candidates, loadingRest = false, actor, canManageOps, owner, onOwnerChange, selectedId, pending, error, reload, reloading, change, onDirty, onSelect, currentRound, roundError, retryRound, onTabChange }: {
  candidates: Candidate[];
  /** 내 담당 기업만 먼저 받은 상태. 다른 담당자의 기업은 아직 오는 중이다. */
  loadingRest?: boolean;
  actor: Actor;
  canManageOps: boolean;
  owner: OwnerFilter;
  onOwnerChange: (value: OwnerFilter) => void;
  selectedId: string | null;
  pending: boolean;
  error: string;
  reload?: () => void;
  reloading?: boolean;
  change: Change;
  onDirty: (dirty: boolean) => void;
  onSelect: (id: string) => void;
  currentRound?: AcquisitionRound | null;
  roundError?: string;
  retryRound?: () => void;
  onTabChange: (tab: HistoryTab) => void | boolean | Promise<void | boolean>;
}) {
  const queueScrollRef = useAlignedScroll();
  // 기본은 아직 판단하지 않은 '검토 중' 기업만. 이미 판단한 기업(부적합·승인 등)은 상태 필터로 본다.
  const [status, setStatus] = useState<StatusFilter>("in_review");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [compact, setCompact] = useState(() => matchMedia("(max-width: 900px)").matches);
  const [queueOpen, setQueueOpen] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(() => !matchMedia("(max-width: 900px)").matches);
  const [dirty, setDirty] = useState(false);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const { confirm, dialog } = useConfirmation();
  useEffect(() => { if (compact && detailsOpen) document.querySelector<HTMLButtonElement>(".uw-mobile-details button")?.focus(); }, [compact, detailsOpen]);
  const reportDirty = useCallback((value: boolean) => { setDirty(value); onDirty(value); }, [onDirty]);
  useEffect(() => {
    const media = matchMedia("(max-width: 900px)");
    const update = (event: MediaQueryListEvent) => { setCompact(event.matches); setQueueOpen(!event.matches); setDetailsOpen(!event.matches); };
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  // 방금 판단했거나 링크로 연 기업은 상태가 바뀌어도 목록에서 사라지지 않게 잡아 둔다 — 단, 필터·검색을 바꾸면 놓는다
  // (전엔 필터를 바꿔도 고른 기업이 계속 끌려다녔다).
  const [stickyId, setStickyId] = useState<string | null>(selectedId);
  useEffect(() => setStickyId(selectedId), [selectedId]);
  const visible = useMemo(() => candidates.filter((candidate) =>
    (owner === "all" || candidate.owner?.id === actor.id) &&
    (status === "all" || candidateStage(candidate).stage === status || candidate.id === stickyId) &&
    `${candidate.name} ${candidate.summary}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())
  ), [candidates, actor.id, owner, status, query, stickyId]);
  // 필터·검색을 바꿔 고른 기업이 목록에서 빠지면 목록의 첫 기업을 연다.
  useEffect(() => {
    if (selectedId && !visible.some((candidate) => candidate.id === selectedId) && !dirty && visible[0]) onSelect(visible[0].id);
  }, [visible, selectedId, dirty, onSelect]);
  useEffect(() => { if (!selectedId && visible[0]) onSelect(visible[0].id); }, [selectedId, visible, onSelect]);
  const selectedCandidate = candidates.find((candidate) => candidate.id === selectedId);
  const focused = visible.find((candidate) => candidate.id === selectedId) ?? (dirty ? selectedCandidate : undefined) ?? visible[0];
  const changeStatus = async (value: string) => {
    if (dirty && !await confirm("저장하지 않은 입력을 버리고 필터를 바꿀까요?", "저장하지 않은 입력", "버리고 변경")) return;
    if (dirty) setEditorEpoch(value => value + 1);
    reportDirty(false);
    setStickyId(null);
    setStatus(value as StatusFilter);
  };
  const queueContent = (
          <aside className="uw-queue" aria-label="기업 목록">
            <div className="uw-queue-tools"><div className="uw-filter-row"><div className="uw-filter-leading"><WorkspaceIconButton className="uw-search-toggle" icon={searchOpen ? "close" : "search"} label={searchOpen ? "검색 닫기" : "검색 열기"} onClick={() => { setSearchOpen(!searchOpen); if (searchOpen) setQuery(""); }} /><span><LiveNumber value={visible.length} unit="건" /></span></div><div className="uw-filter-actions">
              <ListFilter label="담당 필터" value={owner} options={[{ value: "mine", label: "내 담당" }, { value: "all", label: "전체 담당" }]} onChange={(value) => onOwnerChange(value as OwnerFilter)} />
              <ListFilter label="상태 필터" value={status} options={statusOptions} onChange={changeStatus} />
              {compact && <WorkspaceIconButton icon="close" label="목록 닫기" onClick={() => setQueueOpen(false)} />}
            </div></div>
              {searchOpen && <InputGroup className="uw-search"><InputGroupAddon><Search size={15} /></InputGroupAddon><InputGroupInput autoFocus aria-label="기업명 또는 설명 검색" placeholder="검색" value={query} onChange={(e) => { setStickyId(null); setQuery(e.target.value); }} /></InputGroup>}</div>
            <div ref={queueScrollRef} className="uw-items">{visible.map((candidate) => <button className="uw-item" data-nav-row type="button" key={candidate.id} aria-current={focused?.id === candidate.id} onClick={() => { onSelect(candidate.id); if (compact) setQueueOpen(false); }}>
              <span className="uw-item-head"><strong><CompanyName name={candidate.name} domain={candidate.website} /></strong>{candidate.resend && <WorkspaceStatus>재전송</WorkspaceStatus>}<StatusBadge candidate={candidate} /></span>
              <span className="uw-item-meta"><span className="uw-item-summary" title={candidate.summary}>{candidate.summary}</span>
                {owner === "all" && <small className="uw-item-owner">{candidate.owner ? <PersonName name={candidate.owner.name} photo={candidate.owner.photo} size={16} /> : "미배정"}</small>}</span></button>)}
              {loadingRest && owner === "all" && <LoadingScreen inline />}
              {!visible.length && !(loadingRest && owner === "all") && <p className="uw-empty">{candidates.length === 0 && !loadingRest
                ? "아직 수집된 기업이 없어요."
                : owner === "mine" && !candidates.some((candidate) => candidate.owner?.id === actor.id)
                  ? "내게 배정된 기업이 없어요."
                  : status === "in_review"
                    ? "검토 중인 기업이 없어요."
                    : "조건에 맞는 기업이 없어요."}</p>}</div>
          </aside>
  );
  const role = useAppRole();
  // 사이드바는 앱 공용 틀(ShellHost)이 그린다 — 여기서 따로 SidebarProvider·사이드바를 그리면 두 겹이 되어
  // 왼쪽에 유령 사이드바가 비치고 본문이 그 폭만큼 오른쪽으로 밀렸다. AppShell은 틀 안에서 현재 메뉴만 알린다.
  return <AppShell role={role} current="dh"><div data-queue-open={queueOpen} className="ds-workspace uw-shell dw-section-workspace">
    {dialog}
    <SidebarInset className="uw-inset">
      <ShellToolbar><div className="ds-section-heading"><span className="ds-section-eyebrow">DH</span><h1 className="ds-section-page-title">신규 기업 발굴</h1></div></ShellToolbar>
      {error && <div className={`uw-error${reload ? " uw-refresh-notice" : ""}`} role={reload ? "status" : "alert"}><span>{error}</span>{reload && <Button variant="outline" size="sm" disabled={reloading} onClick={reload}>다시 불러오기</Button>}</div>}
      <div className="uw-workspace-body">
        {queueOpen && !compact && <div className="uw-fixed-queue">{queueContent}</div>}
      <ResizablePanelGroup orientation="horizontal" className="uw-panels">
        {<ResizablePanel defaultSize={compact || !detailsOpen ? "100%" : "54%"} minSize={compact ? "100%" : "40%"}>
          <div aria-hidden={compact && (queueOpen || detailsOpen) ? true : undefined} {...(compact && (queueOpen || detailsOpen) ? { inert: "" } : {})} className="uw-center">{focused ? <ContactWork key={`${focused.id}-${editorEpoch}`} candidate={focused} actor={actor} pending={pending} change={change} onDirty={reportDirty} currentRound={currentRound} roundError={roundError} retryRound={retryRound} canManageOps={canManageOps} /> : <div className="uw-empty-main">기업을 선택하세요.</div>}
            <div className="uw-pane-controls"><WorkspaceIconButton icon={queueOpen ? "leftClose" : "leftOpen"} label={queueOpen ? "목록 닫기" : "목록 열기"} onClick={() => { setQueueOpen(!queueOpen); if (compact) setDetailsOpen(false); }} />
              {!detailsOpen && <WorkspaceIconButton icon="rightOpen" label="기업 정보 열기" onClick={() => setDetailsOpen(true)} />}
              </div>
          </div>
        </ResizablePanel>}
        {detailsOpen && !compact && <><ResizableHandle withHandle className="uw-handle" /><ResizablePanel defaultSize="46%" minSize="30%" maxSize="60%">{focused ? <Details candidate={focused} onClose={() => setDetailsOpen(false)} /> : <aside className="uw-details" />}</ResizablePanel></>}
      </ResizablePanelGroup>
      {compact && queueOpen && <div className="uw-mobile-queue">{queueContent}</div>}
      {compact && detailsOpen && !queueOpen && focused && <div className="uw-mobile-details"><Details candidate={focused} onClose={() => setDetailsOpen(false)} /></div>}
      </div>
    </SidebarInset>
  </div></AppShell>;
}

// 불러오는 동안에도 진짜 화면과 같은 틀(앱 사이드바·위 줄·세 칸)을 그린다. 예전엔 사이드바 대신 가짜 아이콘 줄을 그려서
// 불러온 뒤 사이드바가 새로 나타나며 화면이 덜컹거렸다.
export function UnifiedReviewLoading() {
  const role = useAppRole();
  return <AppShell role={role} current="dh"><div className="ds-workspace uw-shell dw-section-workspace">
    <SidebarInset className="uw-inset">
      <ShellToolbar><div className="ds-section-heading"><span className="ds-section-eyebrow">DH</span><h1 className="ds-section-page-title">신규 기업 발굴</h1></div></ShellToolbar>
      <LoadingScreen inline />
    </SidebarInset>
  </div></AppShell>;
}
