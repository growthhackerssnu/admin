import { LoadingScreen } from "@/lib/LoadingScreen";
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
import { claimApi } from "../api";
import {
  budgetPeriodOptions,
  claimBudgetPeriod,
  claimCategory,
  NutContext,
  today,
  usePeriodOverview,
  defaultTeamId,
  BucketName,
  categoryOptions,
  contractOptions,
  contractsFor,
  isPayroll,
  pickCategory,
  money,
  payMethodChipClass,
  payMethodLabel,
  payMethodOptions,
  shortDate,
  teamsFor,
  useNut, LabelSelect, PlainSelect, SuggestedCategories, CopyAccount } from "../shared";
import type { Claim, FinanceOverview, PayMethod } from "../types";
import { statusLabel, statusTone } from "./OverviewView";

// 청구서: Slack 청구서 워크플로로 들어온 청구를 총무가 승인·지급한다. 반려하면 지운다.
// 지급하면 거래 내역에 자동으로 기록되고 여기서 빠진다. 처리 안 한 것(검토 중·승인)만 보인다.
// 법인카드·법인계좌이체는 돌려줄 돈 없이 기록만 하고, 개인카드 결제는 영수증이 있는 Slack 스레드를 잇는다.
export default function ClaimsView() {
  const { data } = useNut();
  const pending = data.claims.filter(
    (claim) => claim.status === "review" || claim.status === "approved",
  );
  return (
    <div className="nut-claims">
      {pending.length === 0 ? (
        <p className="nut-empty">처리할 청구서가 없어요.</p>
      ) : (
        <ul className="nut-list nut-claim-list">
          {pending.map((claim) => (
            <ClaimRow key={claim.id} claim={claim} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ClaimRow({ claim }: { claim: Claim }) {
  const { data, run, isPastPeriod } = useNut();
  const manage = data.viewer.canEdit;
  const uncategorized = claim.bucket === "미분류";
  // 지급 양식은 팝오버 대신 행 아래에 펼친다. 휴대폰에서 키보드·드롭다운이 떠도 양식이 화면 밖으로 밀리지 않는다.
  const [form, setForm] = useState<"pay" | null>(null);
  const toggle = (next: "pay") =>
    setForm((current) => (current === next ? null : next));
  // 지난 임기를 보고 있으면 지급 양식도 그 임기 예산으로 연다. 양식이 열린 동안 칩도 같은 예산을 보여 준다.
  const [picked, setPicked] = useState<{ view: string; periodId: string } | null>(null);
  // 그 반기 예산은 줄이 보일 때 미리 읽어 둔다. 지급을 누른 뒤에 읽으면 양식이 늦게 떠 깜빡인다.
  const payPeriodId = claimBudgetPeriod({ id: data.period.id, isPast: isPastPeriod }, claim.periodId, picked);
  const payData = usePeriodOverview(payPeriodId);
  return (
    <li className="nut-claim">
      <div className="nut-claim__main">
        <div className="nut-claim__title">
          <strong>{claim.detail}</strong>
          <WorkspaceStatus tone={statusTone[claim.status]}>
            {statusLabel[claim.status]}
          </WorkspaceStatus>
          <CardChip claim={claim} />
          <PeriodChip
            claim={claim}
            value={form === "pay" ? payPeriodId : claim.periodId}
            onPick={(periodId) => setPicked({ view: data.period.id, periodId })}
          />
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
          <span className="nut-claim__meta">입금 계좌 <CopyAccount account={claim.bankAccount} /></span>
        )}
        {claim.payMethod === "biz_transfer" && (
          <TaxInvoiceCheck claim={claim} />
        )}
        {(uncategorized || SERVICE_BUCKET.test(claim.bucket)) && <OverseasCheck claim={claim} />}
        {claim.note && (
          <span className="nut-claim__meta">메모: {claim.note}</span>
        )}
      </div>
      <div className="nut-claim__side">
        <span className="nut-amount">{money(claim.amount)}</span>
        <div className="nut-claim__actions">
          {manage && (
              <>
                <Button
                  type="text"
                  danger
                  onClick={() => void run(() => claimApi.reject(data.period.id, claim.id), "반려해서 지웠어요.")}
                >
                  반려
                </Button>
                {claim.status === "review" && !uncategorized && (
                  <Button
                    onClick={() =>
                      void run(
                        () => claimApi.approve(data.period.id, claim.id),
                        "승인했어요.",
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
        </div>
      </div>
      {form === "pay" && <PayFormFor key={payPeriodId} data={payData} claim={claim} periodId={payPeriodId} onDone={() => setForm(null)} />}
    </li>
  );
}

// 법인계좌이체는 학회 사업자번호로 세금계산서·지출증빙을 받아야 부가세 매입세액으로 공제된다.
// 개인카드는 공제에 넣지 않으므로 이 칸을 보이지 않는다.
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
            () => claimApi.setTaxInvoice(data.period.id, claim.id, checked),
            checked
              ? "세금계산서·지출증빙을 받은 것으로 표시했어요."
              : "세금계산서·지출증빙 표시를 해제했어요.",
          );
        }}
      />
      세금계산서·지출증빙 받음 (부가세 매입세액 공제)
    </label>
  );
}

// 기술지원비·구독료처럼 서비스를 사는 지출은 국내·해외를 나눈다. 해외 서비스는 세금계산서가 없어
// 부가세 매입세액 공제가 안 되고, 법인세 신고에서 해외지급수수료로 적는다. 항목을 정하기 전(미분류)에도 고를 수 있다.
const SERVICE_BUCKET = /기술 지원비|G-SUITE|Slack|구독/i;
function OverseasCheck({ claim }: { claim: Claim }) {
  const { data, run } = useNut();
  if (!data.viewer.canEdit)
    return claim.overseas === undefined ? null : (
      <span className="nut-claim__meta">{claim.overseas ? "해외 서비스" : "국내 서비스"}</span>
    );
  return (
    <label className="nut-check">
      <Checkbox
        checked={claim.overseas === true}
        onCheckedChange={(value) => {
          const checked = value === true;
          void run(
            () => claimApi.setOverseas(data.period.id, claim.id, checked),
            checked ? "해외 서비스로 표시했어요." : "국내 서비스로 표시했어요.",
          );
        }}
      />
      해외 서비스 (Slack, OpenAI 등 — 부가세 공제 안 됨)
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
                () => claimApi.setCard(data.period.id, claim.id, next),
                `${payMethodLabel[next]}로 바꿨어요.`,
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

// 어느 반기 예산에서 나갈 돈인지. 처음엔 사용일의 반기이고, 지난 기수 예산으로 쓴 돈이면 총무가 바꾼다.
function PeriodChip({ claim, value, onPick }: { claim: Claim; value: string; onPick: (periodId: string) => void }) {
  const { data, run } = useNut();
  const options = budgetPeriodOptions(data, value);
  const label = options.find((option) => option.value === value)?.label;
  if (options.length < 2) return null;
  if (!data.viewer.canEdit) return <span className="nut-card-chip">{label}</span>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="nut-card-chip nut-card-chip--button" title="예산 바꾸기">
          {label}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => {
            onPick(next);
            if (next !== claim.periodId)
              void run(
                () => claimApi.setPeriod(data.period.id, claim.id, next),
                `${options.find((option) => option.value === next)!.label}으로 바꿨어요.`,
              );
          }}
        >
          {options.map(({ value, label }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type FormProps = { claim: Claim; periodId: string; onDone: () => void };

// 지급 양식은 지급할 반기(periodId)의 항목·팀·프로젝트에서 고르고, 저장하면 보던 반기 화면으로 돌아온다.
function PayFormFor({ data, ...props }: FormProps & { data: FinanceOverview | null }) {
  const context = useNut();
  // 아직 못 읽었으면 양식과 같은 자리·크기로 기다려 옆 글자가 밀리지 않는다.
  if (!data)
    return (
      <div className="nut-inline-form nut-claim__form nut-claim__form--loading">
        <LoadingScreen inline />
      </div>
    );
  return (
    <NutContext.Provider value={{ ...context, data }}>
      <PayForm {...props} view={context.data.period.id} />
    </NutContext.Provider>
  );
}

function PayForm({ claim, periodId, onDone, view }: FormProps & { view: string }) {
  const { data, run } = useNut();
  const [date, setDate] = useState(today());
  // 예산 항목은 id로 고른다. 아직 못 이은 청구서(이름만 있음)는 그 이름을 보여주고, 안 바꾸면 그 이름으로 지급한다.
  const initial = claimCategory(data, claim);
  const [bucket, setBucket] = useState(initial.bucket);
  const [budgetNodeId, setBudgetNodeId] = useState(initial.budgetNodeId);
  // 인건비(원천징수세·부가세 포함) 항목이면 어느 프로젝트 돈인지 고른다 — 거래 내역 입력과 같다.
  const [contractId, setContractId] = useState<string | null>(null);
  // 팀은 항목 이름으로 정해지면 그 팀, 아니면 추천 1순위를 미리 골라 둔다.
  const guessTeam = (bucket: string) =>
    defaultTeamId(data, bucket) ??
    suggestTeams(data, bucket, claim.detail, { personId: claim.claimantPersonId, name: claim.claimant })[0]?.value;
  const [teamId, setTeamId] = useState<string | undefined>(
    guessTeam(initial.bucket),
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
    setContractId(null);
  };
  const contracts = contractsFor(data, "expense", bucket, budgetNodeId);
  // 인건비면 팀 지원비처럼 프로젝트를 꼭 고른다.
  const needsContract = contracts.length > 0 && isPayroll(data, bucket, budgetNodeId);
  const teams = teamsFor(data, bucket);
  // 프로젝트·운영팀 지원비면 팀도 추천한다(내용의 팀 이름, 비슷한 거래, 청구자가 쓴 팀). 추천을 목록 맨 위에.
  const suggestedTeams = useMemo(
    () => suggestTeams(data, bucket, claim.detail, { personId: claim.claimantPersonId, name: claim.claimant }),
    [data, bucket, claim.detail, claim.claimant, claim.claimantPersonId],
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
      {contracts.length > 0 && (
        <label>
          어느 프로젝트 돈인가요?
          <PlainSelect
            placeholder="프로젝트 고르기"
            value={contractId ?? undefined}
            options={contractOptions(contracts, "expense")}
            onChange={setContractId}
            onClear={needsContract ? undefined : () => setContractId(null)}
          />
        </label>
      )}
      <div className="nut-form-actions">
        <Button type="text" onClick={onDone}>
          취소
        </Button>
        <Button
          type="primary"
          disabled={!bucket || !date || (teams.length > 0 && !teamId) || (needsContract && !contractId)}
          onClick={async () => {
            if (
              await run(
                () => claimApi.pay(view, claim.id, date, periodId, budgetNodeId, teamId, contracts.length ? contractId : null),
                claim.prepaid
                  ? `${claim.claimant}님에게 ${money(claim.amount)} 지급을 기록했어요.`
                  : `${payMethodLabel[claim.payMethod]} ${money(claim.amount)} 결제를 기록했어요.`,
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
