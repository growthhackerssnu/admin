import type { ComponentProps } from "react";
import type { LucideIcon } from "lucide-react";
import { Button } from "./button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import { cn } from "cn";

/**
 * 화면 제목 줄의 아이콘 버튼. 이름은 마우스를 올리거나 키보드로 옮겨 가면 뜬다.
 * 꺼진 버튼은 마우스를 받지 않으므로 감싼 span이 대신 받는다. AppShell 안에서만 쓴다(TooltipProvider).
 */
export function HeaderIconButton({
  icon: Icon,
  label,
  primary,
  danger,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "children" | "size" | "variant"> & {
  icon: LucideIcon;
  label: string;
  primary?: boolean;
  danger?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* 창을 닫고 버튼으로 초점이 돌아올 때는 이름을 띄우지 않는다. */}
        <span className="inline-flex" onFocus={(e) => !e.target.matches(":focus-visible") && e.preventDefault()}>
          <Button
            type="button"
            variant={primary ? "default" : "ghost"}
            size="icon"
            aria-label={label}
            className={cn("max-md:size-11", danger && "text-(--ds-danger-foreground) hover:text-(--ds-danger-foreground)", className)}
            {...props}
          >
            <Icon aria-hidden />
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>{label}</TooltipContent>
    </Tooltip>
  );
}
