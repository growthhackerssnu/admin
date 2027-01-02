import { MoreHorizontal } from "lucide-react";
import { useState } from "react";
import { AppButton as Button } from "@/components/ui/app-button";
import { Checkbox } from "@/components/ui/checkbox";
import { useConfirmation } from "@/components/ui/confirmation-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ledgerApi } from "../api";
import {
  budgetPeriodOptions,
  Choice,
  contractOptions,
  contractsFor,
  defaultTeamId,
  LabelSelect,
  NumberInput,
  payMethodOptions,
  pickCategory,
  PlainSelect,
  taxClassLabel,
  teamsFor,
  useNut,
  usePeriodOverview,
} from "../shared";
import { rankedCategories, suggestCategories, withSuggested } from "../suggest";
import type { LedgerEntry, PayMethod, TaxClass } from "../types";
import { ClaimantSelect } from "./LedgerView";

// 거래 한 건을 고치는 창. 위는 거래 내용, 선 아래는 세금.
// 자주 안 쓰는 것(다른 기수 예산으로 옮기기, 삭제)은 ⋯ 메뉴에 둔다.
export function LedgerEditDialog({ entry, onDone }: { entry: LedgerEntry; onDone: () => void }) {
  const { data: viewing, run } = useNut();
  const { confirm, dialog: confirmation } = useConfirmation();
  const expense = entry.type === "expense";
  // 어느 반기 예산에서 나간 돈인지. 바꾸면 항목·팀·프로젝트를 그 반기 것에서 고른다.
  const [periodId, setPeriodId] = useState(viewing.period.id);
  const moved = periodId !== viewing.period.id;
  const target = usePeriodOverview(periodId);
  const data = target ?? viewing;
  const periodOptions = budgetPeriodOptions(viewing, viewing.period.id);
  const [value, setValue] = useState({
    date: entry.date,
    bucket: entry.bucket,
    budgetNodeId: entry.budgetNodeId ?? null,
    detail: entry.detail,
    amount: entry.amount,
    claimant: entry.claimant ?? "",
    claimantPersonId: entry.claimantPersonId ?? null,
    note: entry.note ?? "",
    teamId: entry.teamId ?? null,
    contractId: entry.contractId ?? null,
    taxClass: entry.taxClass,
  });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const change = (next: Partial<typeof value>) => {
    setDirty(true);
    setValue((current) => ({ ...current, ...next }));
  };

  // 결제 수단·해외·세금계산서는 청구서에서 온 거래면 청구서에, 아니면 거래에 저장된다(서버가 나눈다).
  const claim = viewing.claims.find((item) => item.id === entry.claimId);
  const [payMethod, setPayMethod] = useState(entry.payMethod);
  const [overseas, setOverseas] = useState(entry.overseas ?? false);
  const [taxInvoice, setTaxInvoice] = useState(claim?.taxInvoice ?? false);
  // 법인카드는 카드 전표가 증빙이라 늘 받은 것으로 보인다. 직접 적은 거래는 세금계산서 여부를 적을 곳이 없다.
  const byCard = payMethod === "biz_card";
  const showInvoice = byCard || Boolean(claim);
  // 개인카드로 바꾸면 서버가 체크를 푼다. 저장된 값과 다를 때만 보낸다.
  const savedInvoice = payMethod === "personal_card" && payMethod !== entry.payMethod ? false : claim?.taxInvoice;

  const teams = teamsFor(data, value.bucket);
  const linked = contractsFor(data, entry.type, value.bucket, value.budgetNodeId);
  const contracts = linked.length
    ? linked
    : [...data.contracts, ...(data.incomingContracts ?? [])].filter((contract) => contract.id === value.contractId);

  const moveTo = (next: string) => {
    setPeriodId(next);
    change(
      next === viewing.period.id
        ? { bucket: entry.bucket, budgetNodeId: entry.budgetNodeId ?? null, teamId: entry.teamId ?? null, contractId: entry.contractId ?? null }
        : { bucket: "", budgetNodeId: null, teamId: null, contractId: null },
    );
  };
  const canSave =
    Boolean(target && value.date && value.detail.trim() && value.bucket) && !(moved && teams.length > 0 && !value.teamId);

  async function save() {
    if (!canSave || saving) return;
    setSaving(true);
    const ok = await run(
      () =>
        ledgerApi.update(entry.id, {
          ...value,
          ...(moved && { periodId }),
          ...(payMethod && payMethod !== entry.payMethod && { payMethod }),
          ...(overseas !== (entry.overseas ?? false) && { overseas }),
          ...(claim && !byCard && taxInvoice !== savedInvoice && { taxInvoice }),
        }),
      moved ? `${data.period.operatingCohort}기 예산으로 옮겼어요.` : "거래를 고쳤어요.",
    );
    setSaving(false);
    if (ok) onDone();
  }

  async function remove() {
    const yes = await confirm({
      danger: true,
      title: "이 거래를 삭제할까요?",
      description: entry.claimId
        ? "청구서로 지급한 거래예요. 지우면 청구서는 '승인'으로 돌아가요."
        : "지운 거래는 되돌릴 수 없어요.",
      okText: "삭제",
      cancelText: "그대로 두기",
    });
    if (yes && (await run(() => ledgerApi.remove(entry.id), "거래를 삭제했어요."))) onDone();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent
        className="nut-dialog sm:max-w-[600px]"
        aria-describedby={undefined}
        // 첫 칸의 글자가 통째로 선택된 채 열리면 실수로 덮어쓰기 쉬워, 칸 대신 창에 초점을 둔다.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        // 고치던 내용이 있으면 바깥을 잘못 눌러도 닫히지 않는다.
        onInteractOutside={(event) => dirty && event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{expense ? "지출 수정" : "수입 수정"}</DialogTitle>
        </DialogHeader>
        <form
          className="nut-dialog__form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="nut-dialog__fields">
            <label className="nut-dialog__wide">
              내용
              <Input value={value.detail} onChange={(event) => change({ detail: event.target.value })} />
            </label>
            <label>
              금액
              <NumberInput integer min={0} value={value.amount} suffix="원" onChange={(amount) => change({ amount: amount ?? 0 })} />
            </label>
            <label>
              날짜
              <Input type="date" value={value.date} onChange={(event) => change({ date: event.target.value })} />
            </label>
            <label
              className={teams.length || contracts.length ? undefined : "nut-dialog__wide"}
              title={entry.bucketRecorded && `기록 당시 이름: ${entry.bucketRecorded}`}
            >
              {moved ? `${data.period.operatingCohort}기 예산 항목` : "항목"}
              <LabelSelect
                placeholder={expense ? "어느 예산에서?" : "어떤 수입?"}
                disabled={!target}
                value={value.budgetNodeId ?? (value.bucket || undefined)}
                options={withSuggested(rankedCategories(data, entry.type), suggestCategories(data, entry.type, value.detail))}
                onChange={(picked) => {
                  const next = pickCategory(data, picked);
                  change({ ...next, teamId: defaultTeamId(data, next.bucket) ?? null, contractId: null });
                }}
              />
            </label>
            {teams.length > 0 && (
              <label>
                팀
                <PlainSelect
                  placeholder="어느 팀?"
                  value={value.teamId ?? undefined}
                  options={teams.map((team) => ({ value: team.id, label: team.name }))}
                  onChange={(teamId) => change({ teamId })}
                />
              </label>
            )}
            {contracts.length > 0 && (
              <label>
                {expense ? "프로젝트 용역비" : "프로젝트 수입"}
                <PlainSelect
                  placeholder="어느 프로젝트?"
                  value={value.contractId ?? undefined}
                  options={contractOptions(contracts, entry.type)}
                  onChange={(contractId) => change({ contractId })}
                  onClear={() => change({ contractId: null })}
                />
              </label>
            )}
            <label className={expense ? undefined : "nut-dialog__wide"}>
              청구인
              <ClaimantSelect value={{ personId: value.claimantPersonId, name: value.claimant }} onChange={change} />
            </label>
            {expense && (
              <div className="nut-dialog__field">
                <span>결제 수단</span>
                <Choice<PayMethod>
                  block
                  aria-label="결제 수단"
                  value={payMethod}
                  options={payMethodOptions}
                  onChange={(next) => {
                    setDirty(true);
                    setPayMethod(next);
                    if (next === "personal_card") setTaxInvoice(false);
                  }}
                />
              </div>
            )}
            <label className="nut-dialog__wide">
              메모
              <Input value={value.note} onChange={(event) => change({ note: event.target.value })} />
            </label>
          </div>

          <div className="nut-dialog__fields nut-dialog__tax">
            <label>
              세금 분류
              <PlainSelect<TaxClass>
                value={value.taxClass}
                options={(expense
                  ? (["tax_deductible_expense", "non_tax_deductible_expense", "tax"] as const)
                  : (["taxable_gain", "non_taxable_gain"] as const)
                ).map((taxClass) => ({ value: taxClass, label: taxClassLabel[taxClass] }))}
                onChange={(taxClass) => change({ taxClass })}
              />
            </label>
            {expense && (
              <div className="nut-dialog__checks">
                <label className="nut-check" title="해외 서비스는 부가세 매입세액 공제가 안 돼요">
                  <Checkbox
                    checked={overseas}
                    onCheckedChange={(next) => {
                      setDirty(true);
                      setOverseas(next === true);
                    }}
                  />
                  해외 서비스
                </label>
                {showInvoice && (
                  <label className="nut-check" title={byCard ? "법인카드는 카드 전표가 증빙이에요" : "체크하면 부가세 매입세액 공제에 들어가요"}>
                    <Checkbox
                      checked={byCard || taxInvoice}
                      disabled={byCard}
                      onCheckedChange={(next) => {
                        setDirty(true);
                        setTaxInvoice(next === true);
                      }}
                    />
                    세금계산서·지출증빙 받음
                  </label>
                )}
              </div>
            )}
          </div>

          <div className="nut-dialog__actions">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="text" icon={<MoreHorizontal size={16} aria-hidden />} aria-label="더 보기" title="더 보기" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {periodOptions
                  .filter((option) => option.value !== periodId)
                  .map((option) => (
                    <DropdownMenuItem key={option.value} onSelect={() => moveTo(option.value)}>
                      {option.label}으로 옮기기
                    </DropdownMenuItem>
                  ))}
                {periodOptions.length > 1 && <DropdownMenuSeparator />}
                <DropdownMenuItem variant="destructive" onSelect={() => void remove()}>
                  삭제
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <span className="nut-spacer" />
            <Button onClick={onDone}>취소</Button>
            <Button type="primary" htmlType="submit" disabled={!canSave || saving}>
              저장
            </Button>
          </div>
        </form>
        {confirmation}
      </DialogContent>
    </Dialog>
  );
}
