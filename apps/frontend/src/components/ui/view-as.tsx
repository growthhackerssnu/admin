import { useEffect, useState } from "react";
import { Eye, UserSearch } from "lucide-react";
import { getViewAs, setViewAs, VIEW_AS_OPTIONS, viewAsLabel, viewAsPhoto } from "@/lib/viewAs";
import { useSession } from "@/lib/useSession";
import { listViewAsMembers, OPS_ROLE_LABEL, type AdminMember } from "@/portal/lib/api";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./command";
import { RoundAvatar } from "./person-avatar";
import { Spinner } from "./spinner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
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
export function MemberPicker({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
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
    <CommandDialog open={open} onOpenChange={onOpenChange} title="특정 회원으로 보기" description="그 회원의 이름·직책·참여 프로젝트 그대로 봐요">
      <CommandInput placeholder="이름, 기수, 직책으로 찾기" />
      <CommandList className="max-h-[60vh]">
        <CommandEmpty>{error ?? (members ? "맞는 회원이 없어요." : <Spinner aria-label="불러오는 중" className="mx-auto" />)}</CommandEmpty>
        {groups.map(
          (group) =>
            group.items.length > 0 && (
              <CommandGroup key={group.role} heading={ROLE_NAME[group.role]}>
                {group.items.map((m) => {
                  // 팀장이면 같은 팀 팀원은 빼고 보여준다.
                  const led = m.opsRoles.filter((r) => r.opsRole.endsWith("_lead")).map((r) => r.opsRole.replace("_lead", ""));
                  const roles = m.opsRoles
                    .filter((r) => !(r.opsRole.endsWith("_member") && led.includes(r.opsRole.replace("_member", ""))))
                    .map((r) => OPS_ROLE_LABEL[r.opsRole])
                    .join(" · ");
                  return (
                    <CommandItem
                      key={m.id}
                      value={`${m.displayName} ${m.cohort ?? ""}기 ${roles} ${m.email}`}
                      onSelect={() => setViewAs(`member:${m.id}`, memberLabel(m), m.photo)}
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

/** 계정 메뉴(사이드바 아래 GH) 안의 "다른 권한으로 보기" 하위 메뉴 — 진짜 admin만.
 * 예전엔 계정 줄 위에 떠 있는 버튼이라 마우스를 올리면 사이드바 메뉴(슬랙 백업 등)를 가렸다. 회원 고르기 창은 onPickMember로 연다. */
export function ViewAsSubMenu({ onPickMember }: { onPickMember?: () => void }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Eye aria-hidden />
        다른 권한으로 보기
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        {VIEW_AS_OPTIONS.map((option) => (
          <DropdownMenuItem key={option.value} onSelect={() => setViewAs(option.value)}>
            {optionLabel(option)}
          </DropdownMenuItem>
        ))}
        {onPickMember && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onPickMember}>
              <UserSearch aria-hidden />
              <span className="view-as-option">
                <strong>특정 회원으로 보기…</strong>
                <small>액팅·알럼나이 중 한 명을 골라 그 사람으로 봐요</small>
              </span>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/** 다른 권한으로 보는 중이면 화면 아래에 늘 떠서, 바꾸거나 끝낼 수 있게 한다. */
export function ViewAsBar() {
  const current = getViewAs();
  // 진짜 계정이 마스터면 'master로 돌아가기'.
  const session = useSession();
  const back = session?.user.email?.startsWith("master@") ? "master" : "admin";
  const [picking, setPicking] = useState(false);
  if (!current) return null;
  const member = current.startsWith("member:");
  const photo = member ? viewAsPhoto() : null;
  // 한 줄 알약: [사진] 이름(으)로 보는 중 · 저장하면 실제 데이터가 바뀌어요 | 바꾸기 | master로 돌아가기
  return (
    <div className="view-as-bar" role="status">
      {member ? (
        <RoundAvatar src={photo} name={viewAsLabel(current)} size={28} />
      ) : (
        <span className="view-as-bar__eye">
          <Eye size={15} aria-hidden />
        </span>
      )}
      <span className="view-as-bar__text">
        <strong>{viewAsLabel(current)}</strong>
        {member ? "(으)로 보는 중" : " 권한으로 보는 중"}
        <small>저장하면 실제 데이터가 바뀌어요</small>
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="view-as-bar__ghost">바꾸기</button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" className="z-[1101]">
          <DropdownMenuRadioGroup value={current} onValueChange={(value) => setViewAs(value)}>
            {VIEW_AS_OPTIONS.map((option) => (
              <DropdownMenuRadioItem key={option.value} value={option.value}>
                {optionLabel(option)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {back === "master" && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setPicking(true)}>
                <UserSearch aria-hidden />
                특정 회원으로 보기…
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {back === "master" && <MemberPicker open={picking} onOpenChange={setPicking} />}
      <button type="button" className="view-as-bar__back" onClick={() => setViewAs(null)}>
        {back}로 돌아가기
      </button>
    </div>
  );
}
