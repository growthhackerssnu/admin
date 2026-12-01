import { Eye } from "lucide-react";
import { getViewAs, setViewAs, VIEW_AS_OPTIONS, viewAsLabel } from "@/lib/viewAs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import "./view-as.css";

function optionLabel(option: (typeof VIEW_AS_OPTIONS)[number]) {
  return (
    <span className="view-as-option">
      <strong>{option.label}</strong>
      <small>{option.hint}</small>
    </span>
  );
}

/** admin 사이드바 맨 아래 계정 줄에 마우스를 올리면(또는 키보드로 들어가면) 그 위에 뜨는 "다른 권한으로 보기".
 * 사이드바 탭과 헷갈리지 않게 탭이 아닌 작은 떠 있는 버튼 모양이다(view-as.css .view-as-hover). */
export function ViewAsHover() {
  return (
    <div className="view-as-hover">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button">
            <Eye size={14} aria-hidden />
            <span>다른 권한으로 보기</span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start">
          {VIEW_AS_OPTIONS.map((option) => (
            <DropdownMenuItem key={option.value} onSelect={() => setViewAs(option.value)}>
              {optionLabel(option)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** 다른 권한으로 보는 중이면 화면 아래에 늘 떠서, 바꾸거나 끝낼 수 있게 한다. */
export function ViewAsBar() {
  const current = getViewAs();
  if (!current) return null;
  return (
    <div className="view-as-bar" role="status">
      <Eye size={16} aria-hidden />
      <span>
        <strong>{viewAsLabel(current)}</strong> 권한으로 보는 중 — 저장하면 실제 데이터가 바뀝니다
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button">바꾸기</button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" className="z-[1101]">
          <DropdownMenuRadioGroup value={current} onValueChange={setViewAs}>
            {VIEW_AS_OPTIONS.map((option) => (
              <DropdownMenuRadioItem key={option.value} value={option.value}>
                {optionLabel(option)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <button type="button" onClick={() => setViewAs(null)}>
        admin으로 돌아가기
      </button>
    </div>
  );
}
