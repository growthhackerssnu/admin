import { useState } from "react";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { AppButton as Button } from "./app-button";
import { Checkbox } from "./checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import "./facet-filter.css";

// 필터 버튼 하나: 누르면 체크박스 목록(항목 · 개수)이 뜬다. 그핵드인 디렉토리의 필터 버튼과 같은 모양(프로젝트 목록이 쓴다).
export type FacetOption = { value: string; label: string; count?: number };

export function FacetButton({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: FacetOption[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  if (options.length === 0) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button aria-expanded={open}>
          <strong>
            {label}
            {selected.length > 0 && <span className="ds-count-badge ml-2">{selected.length}</span>}
          </strong>
          {open ? <ChevronUpIcon size="1em" /> : <ChevronDownIcon size="1em" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto">
        <div className="facet-filter__list">
          {options.map((opt) => (
            <label key={opt.value} className="facet-filter__option">
              <Checkbox
                checked={selected.includes(opt.value)}
                onCheckedChange={(checked) =>
                  onChange(checked === true ? [...selected, opt.value] : selected.filter((v) => v !== opt.value))
                }
              />
              <span>
                {opt.label}{opt.count !== undefined && <span className="text-muted-foreground"> ({opt.count})</span>}
              </span>
            </label>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
