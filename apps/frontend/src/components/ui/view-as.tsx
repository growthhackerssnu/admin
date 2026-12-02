import { useEffect, useState } from "react";
import { Eye, UserSearch } from "lucide-react";
import { getViewAs, setViewAs, VIEW_AS_OPTIONS, viewAsLabel } from "@/lib/viewAs";
import { useSession } from "@/lib/useSession";
import { listViewAsMembers, OPS_ROLE_LABEL, type AdminMember } from "@/portal/lib/api";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./command";
import { RoundAvatar } from "./person-avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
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

const ROLE_NAME = { acting: "액팅", alumni: "알럼나이", admin: "관리자" } as const;
const memberLabel = (m: AdminMember) => `${m.displayName}${m.cohort ? ` (${m.cohort}기)` : ""}`;

/** 특정 회원으로 보기: 활성 액팅·알럼나이 회원을 이름·기수·직책으로 찾아 고른다(admin 계정은 뺀다). */
function MemberPicker({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const session = useSession();
  const [members, setMembers] = useState<AdminMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open || members || !session) return;
    listViewAsMembers(session.access_token).then(
      ({ items }) => setMembers(items.filter((m) => m.active && m.role !== "admin")),
      (err: Error) => setError(err.message),
    );
  }, [open, members, session]);
  const groups = (["acting", "alumni"] as const).map((role) => ({
    role,
    // 최근 기수부터
    items: (members ?? [])
      .filter((m) => m.role === role)
      .sort((a, b) => Number(b.cohort ?? 0) - Number(a.cohort ?? 0) || a.displayName.localeCompare(b.displayName, "ko")),
  }));
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="특정 회원으로 보기" description="그 회원의 이름·직책·참여 프로젝트 그대로 봅니다">
      <CommandInput placeholder="이름, 기수, 직책으로 찾기" />
      <CommandList className="max-h-[60vh]">
        <CommandEmpty>{error ?? (members ? "맞는 회원이 없습니다." : "불러오는 중…")}</CommandEmpty>
        {groups.map(
          (group) =>
            group.items.length > 0 && (
              <CommandGroup key={group.role} heading={ROLE_NAME[group.role]}>
                {group.items.map((m) => {
                  const roles = m.opsRoles.map((r) => OPS_ROLE_LABEL[r.opsRole]).join(" · ");
                  return (
                    <CommandItem
                      key={m.id}
                      value={`${m.displayName} ${m.cohort ?? ""}기 ${roles} ${m.email}`}
                      onSelect={() => setViewAs(`member:${m.id}`, memberLabel(m))}
                    >
                      <RoundAvatar src={m.photo} size={24} name={m.displayName} />
                      <span className="view-as-member">
                        <strong>{memberLabel(m)}</strong>
                        {roles && <small>{roles}</small>}
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ),
        )}
      </CommandList>
    </CommandDialog>
  );
}

/** admin 사이드바 맨 아래 계정 줄에 마우스를 올리면(또는 키보드로 들어가면) 그 위에 뜨는 "다른 권한으로 보기".
 * 사이드바 탭과 헷갈리지 않게 탭이 아닌 작은 떠 있는 버튼 모양이다(view-as.css .view-as-hover). */
export function ViewAsHover() {
  const [picking, setPicking] = useState(false);
  return (
    <div className="view-as-hover">
      <MemberPicker open={picking} onOpenChange={setPicking} />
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
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setPicking(true)}>
            <UserSearch aria-hidden />
            <span className="view-as-option">
              <strong>특정 회원으로 보기…</strong>
              <small>액팅·알럼나이 중 한 명을 골라 그 사람으로 봅니다</small>
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** 다른 권한으로 보는 중이면 화면 아래에 늘 떠서, 바꾸거나 끝낼 수 있게 한다. */
export function ViewAsBar() {
  const current = getViewAs();
  const [picking, setPicking] = useState(false);
  if (!current) return null;
  return (
    <div className="view-as-bar" role="status">
      <Eye size={16} aria-hidden />
      <span>
        <strong>{viewAsLabel(current)}</strong>
        {current.startsWith("member:") ? "(으)로 보는 중 — 저장하면 그 사람 이름으로 실제 데이터가 바뀝니다" : " 권한으로 보는 중 — 저장하면 실제 데이터가 바뀝니다"}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button">바꾸기</button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" className="z-[1101]">
          <DropdownMenuRadioGroup value={current} onValueChange={(value) => setViewAs(value)}>
            {VIEW_AS_OPTIONS.map((option) => (
              <DropdownMenuRadioItem key={option.value} value={option.value}>
                {optionLabel(option)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setPicking(true)}>
            <UserSearch aria-hidden />
            특정 회원으로 보기…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <MemberPicker open={picking} onOpenChange={setPicking} />
      <button type="button" onClick={() => setViewAs(null)}>
        admin으로 돌아가기
      </button>
    </div>
  );
}
