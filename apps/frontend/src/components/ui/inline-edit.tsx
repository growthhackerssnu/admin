import { Check } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import type { ReactNode } from "react";
import "./inline-edit.css";

// 표 칸에서 바로 고치기(회원 관리의 권한·상태, NUT 프로젝트의 입금 상태): 칸을 누르면 아래에 선택 메뉴가 뜬다.
export function InlineCell({
  open,
  onOpenChange,
  editable,
  content,
  label,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editable: boolean;
  content: ReactNode;
  // 화면 낭독기용 이름(예: "PWC 입금 상태 바꾸기").
  label?: string;
  children: ReactNode;
}) {
  if (!editable) return <>{children}</>;
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
      <div
        role="button"
        tabIndex={0}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        className={open ? "inline-edit-cell inline-edit-cell-open" : "inline-edit-cell"}
        // 칸을 눌러도 행 선택(행 열기)이 바뀌지 않게 한다.
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            onOpenChange(true);
          }
        }}
      >
        {children}
      </div>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-3" onClick={(event) => event.stopPropagation()}>
        {content}
      </PopoverContent>
    </Popover>
  );
}

export function InlineMenu<T extends string | boolean>({
  current,
  items,
  onPick,
  disabled = false,
}: {
  current: T | undefined;
  items: { value: T; label: ReactNode; disabled?: boolean }[];
  onPick: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="inline-edit-menu" role="menu">
      {items.map((item) => (
        <button
          key={String(item.value)}
          type="button"
          role="menuitem"
          className="inline-edit-menu-item"
          disabled={disabled || item.disabled}
          onClick={(event) => {
            event.stopPropagation();
            onPick(item.value);
          }}
        >
          {item.label}
          {item.value === current && <Check size={14} aria-label="현재 값" />}
        </button>
      ))}
    </div>
  );
}
