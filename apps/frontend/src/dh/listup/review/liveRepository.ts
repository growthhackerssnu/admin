import { HumanReviewApi, HumanReviewApiError, type ApiEnvelope as Envelope } from "./humanReviewApi";
import { SavedReviewRefreshError, ReviewActionError, quarterLabel } from "./contracts";
import { AcquisitionQuarterApi } from "./acquisitionQuarter";
import { SalesApi } from "../../sales/salesApi";
import { LiveCrmApi } from "./crm";
import type {
  Actor,
  AcquisitionRound,
  Candidate,
  CandidateCommand,
  Draft,
  Recipient,
  ReviewData,
  ReviewRepository,
  Research,
} from "./contracts";
import type { StageInfo } from "./stage";
import { MessageTemplateApi, type MessageTemplateHint } from "./messageTemplates";
import { replyRecordBody, type ReplyRecord, type ReplyStatus } from "./replyStatus";

type QuarterDto = { id: string; year: number; quarter: number };
type RecipientDto = Recipient & { contactId: string; endpointId: string; title: string | null };
type CandidateDto = {
  id: string;
  revision: number;
  company: { name: string; summary: string | null; websiteUrl: string | null };
  discovery: { sourceName: string | null; url: string | null; collectedAt: string };
  researchStatus: Candidate["researchStatus"];
  reviewStatus: Candidate["reviewStatus"];
  // 단계 필드가 없는 이전 서버 응답도 받을 수 있게 선택 항목으로 둔다.
  stage?: StageInfo["stage"];
  closeReason?: StageInfo["closeReason"];
  researchProgress?: StageInfo["researchProgress"];
  owner: Actor | null;
  selectedRecipient: RecipientDto | null;
  // 이 기업에 저장된 관계자. 상세 응답에만 있다.
  contacts?: RecipientDto[];
  outreachId: string | null;
  resend?: { recipientName: string | null; sentAt: string } | null;
  error: { message: string; retryable: boolean } | null;
  research?: {
    id: string;
    createdAt: string;
    claims: { category: string; content: string; evidenceIds: string[] }[];
    evidence: { id: string; title: string; excerpt: string; url: string }[];
    missingInformation: string[];
  } | null;
  latestDecision?: {
    action: "approve" | "reject_fit" | "reject_contact" | "reopen";
    fit: "fit" | "unfit" | null;
    contactResult: "confirmed" | "not_found" | "unchecked";
    researchId: string;
    note: string | null;
    decidedBy: Actor;
    createdAt: string;
  } | null;
};
type OutreachDto = {
  id: string;
  contextFingerprint: string;
  version: number;
  currentTargetQuarter: QuarterDto;
  recipient: RecipientDto | null;
  sendStatus: "before_send" | "sent";
  draft: {
    revision: number;
    topic: string;
    subject: string;
    body: string;
    generationResearchId: string | null;
    contextMatches: boolean;
    messageTemplateId?: string | null;
    messageTemplateVersion?: number | null;
  } | null;
  // 양식 도입 전 서버 응답도 받을 수 있게 선택 항목으로 둔다.
  contactPurpose?: string | null;
  messageTemplate?: MessageTemplateHint;
  acquisitionRound?: AcquisitionRound | null;
  canEdit?: boolean;
  canGenerate?: boolean;
  blockReasons?: string[];
  // 발송 뒤 상태. 이 필드가 없는 이전 서버 응답도 받을 수 있게 선택 항목으로 둔다.
  owner?: Actor;
  outcomeStatus?: ReplyStatus | null;
  latestOutcome?: ReplyRecord | null;
  scheduledSend?: Candidate["scheduledSend"];
  latestSend: {
    id: string;
    sentAt: string;
    draftRevision: number | null;
    subjectSnapshot: string;
    bodySnapshot: string;
    recordedById: string | null;
  } | null;
};
export type OperationsSummary = {
  assignable: number; researching: number; researchError: number;
  /** 지금 수주 분기에 실제로 보낸 첫 메일 수 */
  sentThisRound: number;
  /** 팀원별 배정 현황(맡은 후보의 검토 상태별 수 + 이번 분기 발송) */
  members?: Array<{ memberId: string; name: string; photo?: string | null; cohort?: string | null; assignable?: boolean; unreviewed: number; reviewing: number; approved: number; rejected: number; sentThisRound: number; total: number }>;
  autoExcluded: number;
  intakePaused: boolean; intakeVersion: number; canManage: boolean;
  pipelineEnabled: boolean;
  // 파이프라인 수도꼭지(자동 제외·조사 보류, 조사 하루 한도)와 판단 근거(조사 큐·1건당 비용).
  exclusionPaused?: boolean;
  researchPaused?: boolean;
  researchDailyLimit?: number;
  researchDailyLimitSet?: boolean;
  researchQueued?: number;
  researchUnitCostUsd?: number | null;
  researchUnitBasis?: { finished: number; days: number };
  lastCollectedAt?: string | null;
};
/** 파이프라인 수도꼭지 바꾸기: 바꿀 것만. paused는 수집(새 기업 유입). */
export type PipelinePatch = Partial<{
  paused: boolean;
  exclusionPaused: boolean;
  researchPaused: boolean;
  researchDailyLimit: number | null;
}>;
export type AssignmentMember = Actor;
/** 대협 설정 '현재 검토 큐' 숫자를 누르면 뜨는 목록의 한 줄. sent는 보낸 메일일 때만 있다. */
export type QueueItemKind = "researching" | "assignable" | "sent";
export type QueueItem = {
  candidateId: string | null; name: string; website: string | null; summary: string | null; source: string | null;
  at: string; researchStatus: string | null;
  sent: { by: Actor; channel: "email" | "linkedin"; recipient: string; address: string; subject: string; body: string } | null;
};
export type AutoExcludedCandidate = {
  id: string; name: string; summary: string; source: string;
  category: string; reason: string; excludedAt: string;
  /** 기업 홈페이지(로고용). 없으면 이름 첫 글자. */
  website?: string | null;
};
type AutoExcludedDto = {
  id: string;
  company: { name: string; summary: string | null; websiteUrl?: string | null };
  discovery: { sourceName: string | null };
  autoExclusion: { excludedAt: string; category: string | null; reason: string | null } | null;
};
export type AssignmentInput = {
  workStartsOn: string; workEndsOn: string; memberIds: string[]; perMemberCount: number;
};
export type AssignmentPreview = AssignmentInput & {
  eligibleCount: number; selectedCount: number;
  items: { candidateId: string; companyName: string; companyDomain?: string | null; memberId: string }[];
};

const claimLabels: Record<string, string> = {
  product_service: "제품·서비스",
  target_customer: "주요 고객",
  revenue_model: "수익 모델",
  user_journey: "사용자 여정",
  recent_change: "관련 기사",
  public_challenge: "공개된 과제",
};

function normalizeRecipient(value: RecipientDto | null): Recipient | null {
  return value ? {
    name: value.name,
    title: value.title ?? "",
    channel: value.channel,
    address: value.address,
  } : null;
}

// 제품·서비스는 "이름(설명), 이름(설명)" 형식이라 괄호 밖의 ", "에서 나눠 줄 단위 목록으로 만든다.
export function splitProducts(text: string) {
  const items: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    else if (text[i] === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0 && text.startsWith(", ", i)) { items.push(text.slice(start, i)); start = i + 2; }
  }
  return [...items, text.slice(start)].map((item) => item.trim()).filter(Boolean);
}

function normalizeResearch(value: CandidateDto["research"]): Research | null {
  if (!value) return null;
  return {
    id: value.id,
    at: value.createdAt,
    // 7개 항목을 항상 같은 순서로 보여 주고, 근거가 없는 항목은 "공개 정보 없음"으로 표시한다.
    facts: Object.entries(claimLabels).map(([category, title]) => {
      const claim = value.claims.find((item) => item.category === category);
      return {
        title,
        text: claim ? (category === "product_service" ? splitProducts(claim.content).join("\n") : claim.content) : "공개 정보 없음",
        evidenceId: claim?.evidenceIds[0] ?? "",
      };
    }),
    ideas: [],
    evidence: value.evidence.map(({ id, title, excerpt, url }) => ({ id, title, excerpt, url })),
    unknowns: value.missingInformation,
  };
}

function normalizeCandidate(row: CandidateDto, outreach?: OutreachDto): Candidate {
  const recipient = normalizeRecipient(row.selectedRecipient);
  const stored = (row.contacts ?? []).map((item) => normalizeRecipient(item)!);
  const contacts = recipient && !stored.some((item) => item.channel === recipient.channel && item.address === recipient.address)
    ? [recipient, ...stored] : stored;
  const research = normalizeResearch(row.research);
  const quarter = outreach ? quarterLabel(outreach.currentTargetQuarter) : null;
  const draft: Draft | null = outreach?.draft && outreach.recipient ? {
    revision: outreach.draft.revision,
    approvedRevision: null,
    topic: outreach.draft.topic,
    contextMatches: outreach.draft.contextMatches,
    contextFingerprint: outreach.contextFingerprint,
    subject: outreach.draft.subject,
    body: outreach.draft.body,
    quarter: quarter!,
    researchId: outreach.draft.generationResearchId ?? "",
    recipient: normalizeRecipient(outreach.recipient)!,
    messageTemplateId: outreach.draft.messageTemplateId ?? null,
    messageTemplateVersion: outreach.draft.messageTemplateVersion ?? null,
  } : null;
  const latestDecision = row.latestDecision;
  const sent = outreach?.latestSend && draft ? [{
    id: outreach.latestSend.id,
    at: outreach.latestSend.sentAt,
    actor: { id: outreach.latestSend.recordedById ?? outreach.id, name: "발송 담당자" },
    draft: { ...draft, revision: outreach.latestSend.draftRevision ?? draft.revision,
      subject: outreach.latestSend.subjectSnapshot, body: outreach.latestSend.bodySnapshot },
  }] : [];
  return {
    id: row.id,
    name: row.company.name,
    summary: row.company.summary ?? "",
    website: row.company.websiteUrl ?? "",
    discoveredAt: row.discovery.collectedAt,
    source: row.discovery.sourceName ?? "StartupRecipe",
    sourceUrl: row.discovery.url ?? "",
    researchStatus: row.researchStatus,
    research,
    error: row.error,
    owner: row.owner,
    reviewStatus: row.reviewStatus,
    stage: row.stage ? {
      stage: row.stage,
      closeReason: row.closeReason ?? null,
      researchProgress: row.researchProgress ?? null,
    } : undefined,
    decisions: latestDecision ? [{
      status: row.reviewStatus,
      fit: latestDecision.fit,
      contact: latestDecision.contactResult,
      actor: latestDecision.decidedBy,
      at: latestDecision.createdAt,
      researchId: latestDecision.researchId,
      note: latestDecision.note ?? "",
    }] : [],
    recipient,
    recipientContactId: row.selectedRecipient?.contactId ?? null,
    contacts,
    quarter,
    draft,
    sent,
    version: row.revision,
    outreachId: outreach?.id ?? row.outreachId,
    resend: row.resend ?? null,
    outreachVersion: outreach?.version ?? null,
    outreachRound: outreach?.acquisitionRound,
    canEditMessage: outreach?.canEdit,
    canGenerateMessage: outreach?.canGenerate,
    messageBlockReasons: outreach?.blockReasons,
    contactPurpose: outreach?.contactPurpose ?? "",
    messageTemplate: outreach?.messageTemplate,
    outcomeStatus: outreach?.outcomeStatus,
    latestOutcome: outreach?.latestOutcome,
    scheduledSend: outreach?.scheduledSend ?? null,
  };
}

export class LiveReviewRepository implements ReviewRepository {
  readonly mode = "live" as const;
  private readonly api = new HumanReviewApi();
  readonly acquisitionQuarters = new AcquisitionQuarterApi(this.api);
  readonly messageTemplates = new MessageTemplateApi(this.api);
  notionPipelineStatus(fresh = false) {
    return new LiveCrmApi(this.api).notionStatus(fresh);
  }
  readonly sales = new SalesApi(this.api);
  private generations = new Map<string, { roundId: string | null; outreachId?: string; version?: number; purposeSaved?: boolean }>();
  private data: ReviewData | null = null;
  private details = new Map<string, Candidate>();

  private async readHeader() {
    const [me, summary, roundState] = await Promise.all([
      this.api.request<{ userId: string; displayName: string }>("/me"),
      this.api.request<OperationsSummary>("/review-queue/summary"),
      this.readRound(),
    ]);
    return { me: me.data, canManage: summary.data.canManage, roundState };
  }

  private async readRows(filter = ""): Promise<CandidateDto[]> {
    const rows: CandidateDto[] = [];
    const seen = new Set<string>();
    let cursor: string | null = null;
    do {
      const suffix: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
      const page: Envelope<CandidateDto[]> = await this.api.request<CandidateDto[]>(`/review-candidates?limit=100${filter}${suffix}`);
      rows.push(...page.data);
      const next = page.page?.nextCursor ?? null;
      if (next && seen.has(next)) throw new Error("기업 목록의 페이지를 계속 불러올 수 없어요.");
      if (next) seen.add(next);
      cursor = page.page?.hasMore ? next : null;
    } while (cursor);
    return rows;
  }

  private remember(header: Awaited<ReturnType<LiveReviewRepository["readHeader"]>>, rows: CandidateDto[], partial: boolean) {
    const { me, canManage, roundState } = header;
    if (this.data?.currentRound?.id !== roundState.currentRound?.id || roundState.roundError) this.details.clear();
    this.data = {
      ...roundState,
      schema: 1,
      actor: { id: me.userId, name: me.displayName },
      canManageOps: canManage,
      partial,
      candidates: rows.map((row) => {
        // 목록을 받는 동안 저장으로 상세가 더 새로워졌을 수 있으니, 같거나 더 새로운 상세를 쓴다.
        const detailed = this.details.get(row.id);
        return detailed && detailed.version >= row.revision ? detailed : normalizeCandidate(row);
      }),
      quarters: roundState.currentRound ? [quarterLabel(roundState.currentRound.targetQuarter)] : [],
      runs: [],
    };
    // 목록을 보여준 다음, 아직 상세(연구 내용 등)를 안 받아본 후보들을 백그라운드로
    // 미리 받아둔다 — 클릭했을 때 다시 기다리지 않도록 하는 캐시 예열이다.
    // ponytail: 앞쪽 20개만 예열. 후보가 수천 개라 전부 동시에 요청하면 Cloud Run이 넘쳐
    // 요청이 무더기로 끊긴다. 나머지는 클릭할 때 받는다.
    void Promise.allSettled(
      this.data.candidates
        .filter((c) => this.details.get(c.id)?.version !== c.version)
        .slice(0, 20)
        .map((c) => this.loadCandidate(c.id)),
    );
    return this.data;
  }

  // 첫 화면용. 전체 목록은 수천 건이라 100건씩 차례로 받으면 수십 번을 기다려야 한다.
  // 기본 화면은 내 담당 기업만 보여 주므로 그것만 먼저 받고, 나머지는 load()가 이어서 채운다.
  async loadFirst(): Promise<ReviewData> {
    const [header, rows] = await Promise.all([this.readHeader(), this.readRows("&ownerId=me")]);
    return this.remember(header, rows, true);
  }

  async load(): Promise<ReviewData> {
    const [header, rows] = await Promise.all([this.readHeader(), this.readRows()]);
    return this.remember(header, rows, false);
  }

  private async readRound() {
    try { return { currentRound: await this.acquisitionQuarters.current(), roundError: undefined }; }
    catch { return { currentRound: null, roundError: "수주 분기를 불러오지 못했어요." }; }
  }

  async refreshRound(): Promise<ReviewData> {
    if (!this.data) return this.load();
    this.data = { ...this.data, ...await this.readRound() };
    this.details.clear();
    return this.data;
  }

  private rememberOutreach(id: string, outreach: OutreachDto) {
    const previous = this.data!.candidates.find((item) => item.id === id)!;
    const recipient = normalizeRecipient(outreach.recipient);
    const quarter = quarterLabel(outreach.currentTargetQuarter);
    const draft: Draft | null = outreach.draft && recipient ? {
      ...outreach.draft, contextFingerprint: outreach.contextFingerprint,
      approvedRevision: null, quarter, recipient,
      researchId: outreach.draft.generationResearchId ?? "",
    } : null;
    const updated: Candidate = { ...previous, quarter, draft, outreachId: outreach.id,
      outreachVersion: outreach.version, outreachRound: outreach.acquisitionRound,
      canEditMessage: outreach.canEdit, canGenerateMessage: outreach.canGenerate,
      messageBlockReasons: outreach.blockReasons,
      contactPurpose: outreach.contactPurpose ?? "", messageTemplate: outreach.messageTemplate };
    this.details.set(id, updated);
    this.data = { ...this.data!, candidates: this.data!.candidates.map((item) => item.id === id ? updated : item) };
    return updated;
  }

  async loadCandidate(id: string, force = false): Promise<Candidate> {
    const known = this.data?.candidates.find((item) => item.id === id);
    const cached = this.details.get(id);
    if (!force && cached && known && cached.version === known.version) return cached;
    // outreachId는 보통 이미 로드된 목록에 있으므로, 알고 있다면 후보 상세를 기다리지 않고
    // outreach 상세도 바로 병렬로 요청한다 (모를 때만 후보 상세 응답을 기다려 순차 조회).
    const [row, knownOutreach] = await Promise.all([
      this.api.request<CandidateDto>(`/review-candidates/${encodeURIComponent(id)}`).then((e) => e.data),
      known?.outreachId
        ? this.api.request<OutreachDto>(`/review-outreaches/${encodeURIComponent(known.outreachId)}`).then((e) => e.data)
        : Promise.resolve(undefined),
    ]);
    const outreach = knownOutreach ?? (row.outreachId
      ? (await this.api.request<OutreachDto>(`/review-outreaches/${encodeURIComponent(row.outreachId)}`)).data
      : undefined);
    const candidate = normalizeCandidate(row, outreach);
    // 발송 뒤 상태는 작업 담당자와 팀장·관리자만 기록한다(서버의 권한 검사와 같은 기준).
    if (outreach?.owner && this.data?.actor)
      candidate.canRecordOutcome =
        outreach.owner.id === this.data.actor.id || this.data.canManageOps === true;
    this.details.set(id, candidate);
    if (this.data) this.data = {
      ...this.data,
      candidates: this.data.candidates.some((item) => item.id === id)
        ? this.data.candidates.map((item) => item.id === id ? candidate : item)
        : [...this.data.candidates, candidate],
    };
    return candidate;
  }

  async execute(id: string, expectedVersion: number, command: CandidateCommand, key: string): Promise<ReviewData> {
    const candidate = this.data?.candidates.find((item) => item.id === id);
    if (!candidate) throw new Error("기업을 다시 불러와주세요.");
    if (candidate.version !== expectedVersion) throw new Error("기업 정보가 변경됐어요. 새로고침해주세요.");
    if (command.type === "selectContact") {
      // 저장된 관계자를 고르면 같은 주소의 기존 관계자를 수신자로 다시 저장한다(서버가 새로 만들지 않는다).
      const picked = candidate.contacts?.[command.index];
      if (!picked) throw new Error("관계자 정보를 다시 불러온 뒤 골라주세요.");
      return this.execute(id, expectedVersion, { type: "contact", recipient: picked, mode: "add" }, key);
    }
    const route = `/review-candidates/${encodeURIComponent(id)}`;
    const outreachId = candidate.outreachId;
    const outreachVersion = candidate.outreachVersion;
    switch (command.type) {
      case "contact": {
        // 승인한 기업은 발송 전까지 관계자를 바로 고칠 수 있다(서버가 승인 기록과 메시지 작업을 함께 맞춘다).
        if (["rejected_fit", "rejected_contact"].includes(candidate.reviewStatus))
          throw new Error("판단 변경으로 검토를 다시 연 뒤 관계자를 수정해주세요.");
        if (candidate.sent.length) throw new Error("발송한 뒤에는 수신자를 바꿀 수 없어요.");
        const editing = command.mode !== "add" && Boolean(candidate.recipient);
        if (editing && !candidate.recipientContactId)
          throw new Error("관계자 정보를 다시 불러온 뒤 수정해주세요.");
        const saved = (await this.api.request<CandidateDto>(`${route}/recipient`, "PUT", {
          expectedRevision: expectedVersion,
          ...command.recipient,
          ...(editing ? { contactId: candidate.recipientContactId } : {}),
        }, key)).data;
        const updated = {
          ...normalizeCandidate(saved),
          quarter: candidate.quarter,
          draft: candidate.draft ? { ...candidate.draft, contextMatches: false } : null,
          sent: candidate.sent,
          outreachVersion: candidate.outreachVersion,
          outreachRound: candidate.outreachRound,
          canEditMessage: candidate.canEditMessage,
          canGenerateMessage: candidate.canGenerateMessage,
          messageBlockReasons: candidate.messageBlockReasons,
          contactPurpose: candidate.contactPurpose,
          messageTemplate: candidate.messageTemplate,
        };
        this.details.set(id, updated);
        this.data = { ...this.data!, candidates: this.data!.candidates.map((item) => item.id === id ? updated : item) };
        break;
      }
      case "decide":
      case "reopen":
        await this.api.request(`${route}/decisions`, "POST", {
          expectedRevision: expectedVersion,
          action: command.type === "reopen" ? "reopen" : command.status === "approved" ? "approve" : command.status === "rejected_fit" ? "reject_fit" : "reject_contact",
          ...(command.type === "decide" ? { note: command.note } : {}),
        }, key);
        if (command.type === "decide" && command.status === "approved" && outreachId) {
          const updatedCandidate = (await this.api.request<CandidateDto>(route)).data;
          const outreach = (await this.api.request<OutreachDto>(`/review-outreaches/${encodeURIComponent(outreachId)}`)).data;
          if (updatedCandidate.selectedRecipient && (
            updatedCandidate.selectedRecipient.contactId !== outreach.recipient?.contactId ||
            updatedCandidate.selectedRecipient.endpointId !== outreach.recipient?.endpointId
          )) {
            await this.api.request(`/review-outreaches/${encodeURIComponent(outreachId)}/recipient`, "PATCH", {
              expectedVersion: outreach.version,
              expectedCandidateRevision: updatedCandidate.revision,
            }, `${key}-recipient`);
          }
        }
        break;
      case "quarter":
        throw new Error("수주 분기는 팀장 설정에서만 변경할 수 있어요.");
      case "generate": {
        if (candidate.owner?.id !== this.data?.actor?.id || candidate.reviewStatus !== "approved")
          throw new Error("담당 기업을 승인한 뒤 메시지를 생성해주세요.");
        if (candidate.canEditMessage === false || candidate.canGenerateMessage === false)
          throw new Error("현재 메시지 업무는 생성할 수 없어요. 수주 분기와 관계자를 확인해주세요.");
        let attempt = this.generations.get(key);
        if (!attempt) {
          if (!outreachId && (this.data?.roundError || !this.data?.currentRound))
            throw new Error(this.data?.roundError ?? "수주 분기 미설정 · 팀장 설정 필요");
          attempt = { roundId: this.data?.currentRound?.id ?? null, outreachId: outreachId ?? undefined, version: outreachVersion ?? undefined };
          this.generations.set(key, attempt);
        }
        try {
          if (!attempt.outreachId) {
            try {
              const prepared = (await this.api.request<OutreachDto>(`${route}/outreaches`, "POST", {
                expectedRevision: expectedVersion, expectedRoundId: attempt.roundId,
              }, `${key}-prepare-${attempt.roundId}`)).data;
              this.rememberOutreach(id, prepared);
              attempt.outreachId = prepared.id;
              attempt.version = prepared.version;
            } catch (error) {
              if (!(error instanceof HumanReviewApiError) || error.code !== "OUTREACH_EXISTS") throw error;
              const existing = await this.loadCandidate(id, true);
              if (!existing.outreachId || existing.outreachRound?.id !== attempt.roundId || existing.canEditMessage !== true)
                throw new Error("이미 존재하는 메시지 업무를 확인해주세요. 다른 업무로 자동 전환하지 않아요.");
              attempt.outreachId = existing.outreachId;
              attempt.version = existing.outreachVersion ?? undefined;
            }
          }
          if (attempt.version === undefined) throw new Error("메시지 업무를 다시 불러와주세요.");
          // 담당자 의도는 메시지 업무가 생긴 뒤에만 저장할 수 있어 생성 직전에 함께 저장한다.
          if (command.purpose !== undefined && !attempt.purposeSaved) {
            const saved = (await this.api.request<OutreachDto>(`/review-outreaches/${encodeURIComponent(attempt.outreachId!)}`, "PATCH",
              { expectedVersion: attempt.version, contactPurpose: command.purpose }, `${key}-purpose-${attempt.outreachId}-${attempt.version}`)).data;
            this.rememberOutreach(id, saved);
            attempt.version = saved.version;
            attempt.purposeSaved = true;
          }
          const generated = (await this.api.request<OutreachDto>(`/review-outreaches/${encodeURIComponent(attempt.outreachId!)}/draft-generation`, "POST",
            { expectedVersion: attempt.version, ...(command.templateId ? { templateId: command.templateId } : {}) },
            `${key}-generate-${attempt.outreachId}-${attempt.version}`)).data;
          this.rememberOutreach(id, generated);
          this.generations.delete(key);
        } catch (error) {
          if (error instanceof HumanReviewApiError && ["ROUND_CHANGED", "NO_ACTIVE_ROUND", "ROUND_CLOSED"].includes(error.code ?? "")) {
            this.generations.delete(key);
            await this.refreshRound();
            // Existing work keeps its own quarter. Refresh its server permission flags, never move it.
            await this.loadCandidate(id, true).catch(() => {
              if (this.data?.candidates.find((item) => item.id === id)?.outreachId) {
                this.data = { ...this.data!, candidates: this.data!.candidates.map((item) => item.id === id
                  ? { ...item, canEditMessage: false, canGenerateMessage: false, messageBlockReasons: ["round_closed"] } : item) };
              }
            });
            throw new ReviewActionError("수주 분기가 변경되었거나 종료됐어요. 현재 설정과 업무를 확인한 뒤 다시 시도해주세요.", this.data!);
          }
          throw new ReviewActionError(error instanceof Error ? error.message : "메시지를 생성하지 못했어요.", this.data!);
        }
        break;
      }
      case "saveDraft":
        if (!outreachId || !outreachVersion || !candidate.draft) throw new Error("현재 초안을 다시 불러와주세요.");
        if (!candidate.draft.contextFingerprint) throw new Error("메시지 근거를 다시 불러온 뒤 저장해주세요.");
        await this.api.request(`/review-outreaches/${encodeURIComponent(outreachId)}/draft`, "PATCH", {
          expectedVersion: outreachVersion,
          expectedRevision: candidate.draft.revision,
          topic: candidate.draft.topic ?? candidate.draft.subject,
          subject: command.subject,
          body: command.body,
          contextFingerprint: candidate.draft.contextFingerprint,
        }, key);
        break;
      case "send":
        if (!outreachId || !outreachVersion || !candidate.draft) throw new Error("현재 메시지를 다시 불러와주세요.");
        await this.api.request(`/review-outreaches/${encodeURIComponent(outreachId)}/${command.direct ? "email-sends" : "send-records"}`, "POST", {
          expectedVersion: outreachVersion,
          draftRevision: candidate.draft.revision,
        }, key);
        break;
      case "schedule":
        if (!outreachId || !outreachVersion || !candidate.draft) throw new Error("현재 메시지를 다시 불러와주세요.");
        await this.api.request(`/review-outreaches/${encodeURIComponent(outreachId)}/scheduled-send`, "PUT", {
          expectedVersion: outreachVersion,
          draftRevision: candidate.draft.revision,
          scheduledAt: command.at,
        }, key);
        break;
      case "cancelSchedule":
        if (!outreachId) throw new Error("현재 메시지를 다시 불러와주세요.");
        await this.api.request(`/review-outreaches/${encodeURIComponent(outreachId)}/scheduled-send`, "DELETE", undefined, key);
        break;
      case "unassign":
        await this.api.request(`${route}/unassign`, "POST", { expectedRevision: expectedVersion }, key);
        break;
      case "cancelSend":
        if (!outreachId || !outreachVersion) throw new Error("발송 기록을 다시 불러온 뒤 취소해주세요.");
        await this.api.request(`/review-outreaches/${encodeURIComponent(outreachId)}/send-cancellation`, "POST", {
          expectedVersion: outreachVersion,
        }, key);
        break;
      case "outcome":
        if (!outreachId || !outreachVersion) throw new Error("발송 기록을 다시 불러온 뒤 상태를 기록해주세요.");
        await this.api.request(`/review-outreaches/${encodeURIComponent(outreachId)}/outcomes`, "POST", {
          expectedVersion: outreachVersion,
          ...replyRecordBody(command),
        }, key);
        break;
      case "retry":
        await this.api.request(`${route}/research-retries`, "POST", { expectedRevision: expectedVersion }, key);
        break;
      case "claim":
      case "approveDraft":
        throw new Error("현재 업무 흐름에서 지원하지 않는 행동이에요.");
    }
    try {
      // Candidate revision may stay unchanged when only the outreach or draft changes.
      // A completed write must refresh its detail instead of returning the prefetch cache.
      await this.loadCandidate(id, true);
      return this.data!;
    } catch {
      throw new SavedReviewRefreshError(this.data!);
    }
  }

  async addQuarter(value: string, key: string): Promise<ReviewData> {
    const match = /^(\d{4})-Q([1-4])$/.exec(value);
    if (!match) throw new Error("분기는 YYYY-Q1 형식으로 입력해주세요.");
    await this.api.request("/target-quarters", "POST", { year: Number(match[1]), quarter: Number(match[2]) }, key);
    try {
      return await this.load();
    } catch {
      if (!this.data) throw new Error("분기는 저장됐어요. 화면을 다시 불러와주세요.");
      throw new SavedReviewRefreshError(this.data);
    }
  }

  /** 조사 오류(자동 제외 안 된 것)를 모두 조사 대기로 돌린다. */
  async retryResearchErrors() {
    return (await this.api.request<{ requeued: number; skipped: number }>("/review-queue/research-retries", "POST", {})).data;
  }

  async loadOperations() {
    const summary = (await this.api.request<OperationsSummary>("/review-queue/summary")).data;
    const members = summary.canManage
      ? (await this.api.request<AssignmentMember[]>("/review-assignment-members")).data
      : [];
    return { summary, members };
  }

  async loadQueueItems(kind: QueueItemKind): Promise<QueueItem[]> {
    return (await this.api.request<QueueItem[]>(`/review-queue/items?kind=${kind}`)).data;
  }

  // 도메인 자동 제외된 후보만 따로 모아 본다(기본 검토 목록에는 나오지 않는다).
  async loadAutoExcluded(): Promise<AutoExcludedCandidate[]> {
    const rows: AutoExcludedDto[] = [];
    let cursor: string | null = null;
    do {
      const suffix: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
      const page: Envelope<AutoExcludedDto[]> = await this.api.request<AutoExcludedDto[]>(`/review-candidates?autoExcluded=only&limit=100${suffix}`);
      rows.push(...page.data);
      cursor = page.page?.hasMore ? page.page.nextCursor ?? null : null;
    } while (cursor);
    return rows.map((row) => ({
      id: row.id,
      name: row.company.name,
      summary: row.company.summary ?? "",
      website: row.company.websiteUrl ?? null,
      source: row.discovery.sourceName ?? "",
      category: row.autoExclusion?.category ?? "기타",
      reason: row.autoExclusion?.reason ?? "",
      excludedAt: row.autoExclusion?.excludedAt ?? "",
    }));
  }

  async restoreAutoExcluded(id: string) {
    await this.api.request(`/review-candidates/${encodeURIComponent(id)}/auto-exclusion-restores`, "POST", {}, crypto.randomUUID());
  }

  async previewAssignment(input: AssignmentInput): Promise<AssignmentPreview> {
    const response = await this.api.request<Omit<AssignmentPreview, "memberIds">>(
      "/review-assignment-batches/preview", "POST", input, crypto.randomUUID(),
    );
    return { ...response.data, memberIds: input.memberIds };
  }

  async confirmAssignment(preview: AssignmentPreview, memberIds: string[], key: string) {
    return (await this.api.request<unknown>(
      "/review-assignment-batches", "POST", {
        workStartsOn: preview.workStartsOn,
        workEndsOn: preview.workEndsOn,
        memberIds,
        perMemberCount: preview.perMemberCount,
        items: preview.items.map(({ candidateId, memberId }) => ({ candidateId, memberId })),
      }, key,
    )).data;
  }

  async setPipeline(patch: PipelinePatch, expectedVersion: number, key: string) {
    return (await this.api.request<{ paused: boolean; version: number }>(
      "/collection-intake", "PATCH", { ...patch, expectedVersion }, key,
    )).data;
  }
}
