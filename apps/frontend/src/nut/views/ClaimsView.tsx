import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { PersonLink } from "../../lib/PersonLink";
import { useMemo, useState } from "react";
import { suggestCategories, suggestTeams, withSuggested } from "../suggest";
import { AppButton as Button } from "@/components/ui/app-button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { claimApi } from "../api";
import {
  defaultDate,
  defaultTeamId,
  BucketName,
  categoryOptions,
  pickCategory,
  money,
  payMethodChipClass,
  payMethodLabel,
  payMethodOptions,
  shortDate,
  teamsFor,
  useNut, Choice, LabelSelect, PlainSelect, SuggestedCategories } from "../shared";
import type { Claim, ClaimStatus, PayMethod } from "../types";
import { statusLabel, statusTone } from "./OverviewView";

type Filter = "todo" | "mine" | ClaimStatus | "all";

// 청구서: Slack 청구서 워크플로로 들어온 청구를 총무가 승인·반려·지급한다.
// 지급하면 거래 내역에 자동으로 기록된다. 다른 회원은 진행 상황만 본다.
// 법인카드·법인계좌이체는 돌려줄 돈 없이 기록만 하고, 개인카드 결제는 영수증이 있는 Slack 스레드를 잇는다.
export default function ClaimsView() {
  const { data } = useNut();
  const manage = data.viewer.canEdit;
  const [filter, setFilter] = useState<Filter>(manage ? "todo" : "mine");

  const matches = (claim: Claim, value: Filter) =>
    value === "all" ||
    (value === "todo" &&
      (claim.status === "review" || claim.status === "approved")) ||
    (value === "mine" && claim.mine) ||
    claim.status === value;
  const count = (value: Filter) =>
    data.claims.filter((claim) => matches(claim, value)).length;
  const filters: Filter[] = manage
    ? ["todo", "paid", "rejected", "all"]
    : ["mine", "all"];
  const filterLabel: Record<Filter, string> = {
    todo: "처리할 것",
    mine: "내 청구서",
    review: "검토 중",
    approved: "승인",
    paid: "지급 완료",
    rejected: "반려",
    all: "전체",
  };
  const shown = data.claims.filter((claim) => matches(claim, filter));

  return (
    <div className="nut-claims">
      <p className="nut-claims__intro">
        청구는 Slack의 청구서 워크플로로 올립니다. 올라온 청구서는 여기서{" "}
        {manage ? "확인하고 승인·지급합니다." : "진행 상황을 볼 수 있습니다."}
      </p>

      <div className="nut-toolbar">
        <Choice
          value={filter}
          options={filters.map((value) => ({
            value,
            label: `${filterLabel[value]} ${count(value)}`,
          }))}
          onChange={setFilter}
        />
      </div>

      {shown.length === 0 ? (
        <p className="nut-empty">
          {filter === "todo"
            ? "처리할 청구서가 없습니다."
            : filter === "mine"
              ? "아직 올린 청구서가 없습니다. Slack 워크플로로 올린 청구서가 여기 보입니다."
              : "해당하는 청구서가 없습니다."}
        </p>
      ) : (
        <ul className="nut-list nut-claim-list">
          {shown.map((claim) => (
            <ClaimRow key={claim.id} claim={claim} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ClaimRow({ claim }: { claim: Claim }) {
  const { data, run } = useNut();
  const manage = data.viewer.canEdit;
  const uncategorized = claim.bucket === "미분류";
  // 지급·반려 양식은 팝오버 대신 행 아래에 펼친다. 휴대폰에서 키보드·드롭다운이 떠도 양식이 화면 밖으로 밀리지 않는다.
  const [form, setForm] = useState<"pay" | "reject" | null>(null);
  const toggle = (next: "pay" | "reject") =>
    setForm((current) => (current === next ? null : next));
  // 지급일은 총무가 고른 '보낸 날짜' = 거래 내역의 날짜.
  const paidOn = data.ledger.find(
    (entry) => entry.id === claim.ledgerEntryId,
  )?.date;

  return (
    <li className="nut-claim">
      <div className="nut-claim__main">
        <div className="nut-claim__title">
          <strong>{claim.detail}</strong>
          <WorkspaceStatus tone={statusTone[claim.status]}>
            {statusLabel[claim.status]}
          </WorkspaceStatus>
          <CardChip claim={claim} />
        </div>
        <span className="nut-claim__meta">
          <PersonLink
            avatar
            name={claim.claimant}
            personId={claim.claimantPersonId}
            photo={claim.claimantPhoto}
          /> · {shortDate(claim.date)} 사용 ·{" "}
          <span className={uncategorized ? "nut-negative" : undefined}>
            {uncategorized ? "예산 항목 미정" : <BucketName row={claim} />}
          </span>
          {claim.source === "Slack" ? " · Slack으로 접수" : ""}
        </span>
        <span className="nut-claim__meta">
          {claim.slackLink ? (
            <>
              <a href={claim.slackLink} target="_blank" rel="noreferrer">
                Slack 스레드
              </a>
            </>
          ) : (
            claim.prepaid && (
              <span className="nut-negative">영수증 스레드 없음</span>
            )
          )}
        </span>
        {claim.prepaid && claim.bankAccount && (
          <span className="nut-claim__meta">입금 계좌 {claim.bankAccount}</span>
        )}
        {claim.payMethod !== "biz_card" && (
          <TaxInvoiceCheck claim={claim} />
        )}
        {claim.note && (
          <span className="nut-claim__meta">메모: {claim.note}</span>
        )}
        {claim.status === "rejected" && claim.rejectReason && (
          <span className="nut-claim__reason">
            반려 사유: {claim.rejectReason}
          </span>
        )}
        {claim.status === "paid" && paidOn && (
          <span className="nut-claim__meta">
            {shortDate(paidOn)} {claim.prepaid ? "지급" : "결제"} · 거래 내역에
            기록됨
          </span>
        )}
      </div>
      <div className="nut-claim__side">
        <span className="nut-amount">{money(claim.amount)}</span>
        <div className="nut-claim__actions">
          {manage &&
            (claim.status === "review" || claim.status === "approved") && (
              <>
                <Button type="text" danger onClick={() => toggle("reject")}>
                  반려
                </Button>
                {claim.status === "review" && !uncategorized && (
                  <Button
                    onClick={() =>
                      void run(
                        () => claimApi.approve(claim.id),
                        "승인했습니다.",
                      )
                    }
                  >
                    승인
                  </Button>
                )}
                <Button type="primary" onClick={() => toggle("pay")}>
                  {claim.prepaid ? "지급" : "기록"}
                </Button>
              </>
            )}
          {manage && claim.status === "rejected" && (
            <Button
              type="text"
              onClick={() =>
                void run(
                  () => claimApi.reopen(claim.id),
                  "다시 검토 중으로 돌렸습니다.",
                )
              }
            >
              다시 열기
            </Button>
          )}
        </div>
      </div>
      {form === "reject" && (
        <RejectForm claim={claim} onDone={() => setForm(null)} />
      )}
      {form === "pay" && <PayForm claim={claim} onDone={() => setForm(null)} />}
    </li>
  );
}

// 개인카드·법인계좌이체는 학회 사업자번호로 세금계산서·지출증빙을 받아야 부가세 매입세액으로 공제된다.
function TaxInvoiceCheck({ claim }: { claim: Claim }) {
  const { data, run } = useNut();
  if (!data.viewer.canEdit)
    return (
      <span className="nut-claim__meta">
        {claim.taxInvoice ? "세금계산서·지출증빙 받음" : "세금계산서·지출증빙 없음"}
      </span>
    );
  return (
    <label className="nut-check">
      <Checkbox
        checked={claim.taxInvoice}
        onCheckedChange={(value) => {
          const checked = value === true;
          void run(
            () => claimApi.setTaxInvoice(claim.id, checked),
            checked
              ? "세금계산서·지출증빙을 받은 것으로 표시했습니다."
              : "세금계산서·지출증빙 표시를 해제했습니다.",
          );
        }}
      />
      세금계산서·지출증빙 받음 (부가세 매입세액 공제)
    </label>
  );
}

// 결제 수단 칩(법인카드 / 개인카드 / 법인계좌이체). 총무는 눌러서 바꾼다(Slack 양식에서 잘못 골랐을 때).
function CardChip({ claim }: { claim: Claim }) {
  const { data, run } = useNut();
  const label = payMethodLabel[claim.payMethod];
  const className = payMethodChipClass(claim.payMethod);
  if (!data.viewer.canEdit) return <span className={className}>{label}</span>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={className + " nut-card-chip--button"}
          title="결제 수단 바꾸기"
        >
          {label}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={claim.payMethod}
          onValueChange={(key) => {
            const next = key as PayMethod;
            if (next !== claim.payMethod)
              void run(
                () => claimApi.setCard(claim.id, next),
                `${payMethodLabel[next]}로 바꿨습니다.`,
              );
          }}
        >
          {payMethodOptions.map(({ value, label }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type FormProps = { claim: Claim; onDone: () => void };

function RejectForm({ claim, onDone }: FormProps) {
  const { run } = useNut();
  const [reason, setReason] = useState("");
  return (
    <div className="nut-inline-form nut-claim__form">
      <label className="nut-inline-form__wide">
        반려 사유
        <Textarea
          autoFocus
          rows={2}
          placeholder="청구인에게 보이는 사유 (예: 영수증이 없습니다)"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <div className="nut-form-actions">
        <Button type="text" onClick={onDone}>
          취소
        </Button>
        <Button
          type="primary"
          danger
          disabled={!reason.trim()}
          onClick={async () => {
            if (
              await run(
                () => claimApi.reject(claim.id, reason),
                "반려했습니다.",
              )
            )
              onDone();
          }}
        >
          반려하기
        </Button>
      </div>
    </div>
  );
}

function PayForm({ claim, onDone }: FormProps) {
  const { data, run } = useNut();
  const [date, setDate] = useState(defaultDate(data.period));
  // 예산 항목은 id로 고른다. 아직 못 이은 청구서(이름만 있음)는 그 이름을 보여주고, 안 바꾸면 그 이름으로 지급한다.
  const [bucket, setBucket] = useState(
    claim.bucket === "미분류" ? "" : claim.bucket,
  );
  const [budgetNodeId, setBudgetNodeId] = useState(claim.budgetNodeId);
  // 팀은 항목 이름으로 정해지면 그 팀, 아니면 추천 1순위를 미리 골라 둔다.
  const guessTeam = (bucket: string) =>
    defaultTeamId(data, bucket) ??
    suggestTeams(data, bucket, claim.detail, claim.claimant)[0]?.value;
  const [teamId, setTeamId] = useState<string | undefined>(
    guessTeam(claim.bucket),
  );
  // 청구서 내용으로 고른 추천 항목(suggest.ts) — 거래 내역 빠른 입력과 같다.
  const suggested = useMemo(
    () => suggestCategories(data, "expense", claim.detail),
    [data, claim.detail],
  );
  const pick = (value: string) => {
    const picked = pickCategory(data, value);
    setBucket(picked.bucket);
    setBudgetNodeId(picked.budgetNodeId ?? undefined);
    setTeamId(guessTeam(picked.bucket));
  };
  const teams = teamsFor(data, bucket);
  // 프로젝트·운영팀 지원비면 팀도 추천한다(내용의 팀 이름, 비슷한 거래, 청구자가 쓴 팀). 추천을 목록 맨 위에.
  const suggestedTeams = useMemo(
    () => suggestTeams(data, bucket, claim.detail, claim.claimant),
    [data, bucket, claim.detail, claim.claimant],
  );
  const picked = new Set(suggestedTeams.map((team) => team.value));
  const teamOptions = [
    ...suggestedTeams,
    ...teams
      .filter((team) => !picked.has(team.id))
      .map((team) => ({ value: team.id, label: team.name })),
  ];
  return (
    <div className="nut-inline-form nut-claim__form">
      <label>
        {claim.prepaid ? "보낸 날짜" : "결제한 날짜"}
        <Input
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </label>
      <label>
        예산 항목
        <LabelSelect
          placeholder="어느 예산에서?"
          value={budgetNodeId ?? (bucket || undefined)}
          options={withSuggested(categoryOptions(data, "expense"), suggested)}
          onChange={pick}
        />
        <SuggestedCategories
          options={suggested}
          current={budgetNodeId ?? bucket}
          onPick={pick}
        />
      </label>
      {teams.length > 0 && (
        <label>
          어느 팀 돈인가요?
          <PlainSelect
            placeholder="팀 고르기"
            value={teamId}
            options={teamOptions}
            onChange={setTeamId}
          />
          <SuggestedCategories
            options={suggestedTeams}
            current={teamId}
            onPick={setTeamId}
            label="추천 팀"
          />
        </label>
      )}
      <p className="nut-hint nut-inline-form__wide">
        {claim.prepaid
          ? `${money(claim.amount)}을 지급 완료로 바꾸고 거래 내역에 지출로 기록합니다.`
          : `${payMethodLabel[claim.payMethod]}로 냈으니 돌려줄 돈은 없습니다. ${money(claim.amount)}을 거래 내역에 지출로 기록합니다.`}
      </p>
      <div className="nut-form-actions">
        <Button type="text" onClick={onDone}>
          취소
        </Button>
        <Button
          type="primary"
          disabled={!bucket || !date || (teams.length > 0 && !teamId)}
          onClick={async () => {
            if (
              await run(
                () => claimApi.pay(claim.id, date, budgetNodeId, teamId),
                claim.prepaid
                  ? `${claim.claimant}님에게 ${money(claim.amount)} 지급을 기록했습니다.`
                  : `${payMethodLabel[claim.payMethod]} ${money(claim.amount)} 결제를 기록했습니다.`,
              )
            )
              onDone();
          }}
        >
          {claim.prepaid ? "지급 완료" : "기록"}
        </Button>
      </div>
    </div>
  );
}
