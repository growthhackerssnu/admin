import { useState } from "react";
import { Input } from "@/components/ui/input";
import { WorkspaceCombobox } from "@/components/ui/workspace-combobox";
import { BANK_LIST, hyphenate, joinBank, splitBank } from "./bank";

const OPTIONS = BANK_LIST.map(({ name, logo }) => ({
  value: name,
  label: name,
  icon: <img className="nut-bank" src={logo} alt="" width={20} height={20} />,
}));

/** 은행 고르기 + 계좌번호. 둘을 합친 글자를 넘긴다(덜 적었으면 빈 값). 은행까지 붙여 넣으면 알아서 나눈다. */
export function BankAccountInput({ initial, label, onChange, onEnter }: { initial: string; label: string; onChange: (account: string) => void; onEnter?: () => void }) {
  const [value, setValue] = useState(() => {
    const { bank, rest } = splitBank(initial);
    return { bank: bank?.name ?? "", number: rest };
  });
  const update = (next: typeof value) => {
    setValue(next);
    onChange(joinBank(next.bank, next.number));
  };
  return (
    <span className="nut-bank-input">
      <span className="nut-bank-input__bank">
        <WorkspaceCombobox value={value.bank} options={OPTIONS} placeholder="은행" searchLabel="은행 검색" onChange={(bank) => update({ bank, number: hyphenate(bank, value.number) })} />
      </span>
      <Input
        aria-label={`${label} 계좌번호`}
        placeholder="계좌번호"
        maxLength={80}
        value={value.number}
        onChange={(event) => {
          const { bank, rest } = splitBank(event.target.value);
          update(bank ? { bank: bank.name, number: rest } : { ...value, number: event.target.value });
        }}
        onBlur={() => setValue({ ...value, number: hyphenate(value.bank, value.number) })}
        onKeyDown={(event) => event.key === "Enter" && onEnter?.()}
      />
    </span>
  );
}
