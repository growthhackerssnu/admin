import { useState } from "react";
import { Check, ChevronsUpDown, XIcon } from "lucide-react";
import { matchesQuery } from "@/projects/lib/projectForm";
import { Button } from "./button";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./command";
import { Spinner } from "./spinner";
import { RoundAvatar } from "./person-avatar";
import "./workspace-data.css";
import "./person-select.css";

// 한 사람 고르기(담당자·사전조사 담당자·출석 이름·청구인 등). 한 칸에 한 명만 들어가는 드롭다운이라
// 여러 명을 담는 칩 입력(PeoplePicker)과 모양을 다르게 한다. 고른 사람과 목록 모두 동그란 프로필 사진
// (없으면 이름 첫 글자)과 함께 보인다. 검색은 이름·초성·hint(기수 등)로 한다. 지우면 null을 넘긴다.
export interface PersonOption {
  id: string;
  name: string;
  /** 그핵드인 프로필 사진. 없으면 이름 첫 글자. */
  photo?: string | null;
  /** 이름 옆 작은 글씨(기수 등). 검색에도 쓴다. */
  hint?: string;
}

function PersonLabel({ person }: { person: PersonOption }) {
  return (
    <span className="person-select__option">
      <RoundAvatar src={person.photo} name={person.name} size={20} />
      <span>{person.name}</span>
      {person.hint && <small className="person-select__hint">{person.hint}</small>}
    </span>
  );
}

export function PersonSelect({
  id,
  people,
  value,
  onChange,
  disabled,
  loading,
  placeholder = "이름으로 검색",
  emptyText = "고를 수 있는 사람이 없어요",
}: {
  id?: string;
  people: PersonOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
  loading?: boolean;
  placeholder?: string;
  emptyText?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = people.find((p) => p.id === value);
  const shown = query
    ? people.filter((p) => [p.name, p.hint ?? ""].some((text) => matchesQuery(text, query)))
    : people;
  return (
    <div className="relative w-full" style={{ minWidth: 160 }}>
      {/* modal: 대화창(출석 기록 추가 등) 안에서 열면 대화창의 스크롤 잠금이 목록 휠 스크롤까지 막는다 — 팝오버가 스스로 잠금을 가지면 목록은 스크롤된다. */}
      <Popover
        modal
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
      >
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className="ds-combobox-trigger"
          >
            {selected ? <PersonLabel person={selected} /> : <span className="text-muted-foreground">{placeholder}</span>}
            {loading ? <Spinner /> : <ChevronsUpDown />}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="ds-workspace ds-combobox-content min-w-60">
          <Command shouldFilter={false}>
            <CommandInput aria-label={placeholder} placeholder={placeholder} value={query} onValueChange={setQuery} />
            <CommandList>
              <CommandEmpty>{emptyText}</CommandEmpty>
              <CommandGroup>
                {shown.map((p) => (
                  <CommandItem
                    key={p.id}
                    value={p.id}
                    onSelect={() => {
                      onChange(p.id);
                      setOpen(false);
                      setQuery("");
                    }}
                  >
                    <PersonLabel person={p} />
                    {value === p.id && <Check aria-label="선택됨" className="ml-auto" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selected && !disabled && (
        <button
          type="button"
          aria-label="선택 지우기"
          className="absolute top-1/2 right-8 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
          onClick={() => onChange(null)}
        >
          <XIcon className="size-3.5" />
        </button>
      )}
    </div>
  );
}
