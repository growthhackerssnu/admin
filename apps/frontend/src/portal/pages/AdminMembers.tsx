import { formatStamp } from "@/lib/date";
import { NoAccess } from "@/components/ui/no-access";
import { ArrowDownIcon, ArrowUpIcon, Check, ChevronsUpDown, CircleAlertIcon, GraduationCapIcon, History, Trash2, TriangleAlertIcon, XIcon } from "lucide-react";
import { PersonLink } from "../../lib/PersonLink";
import { PersonName } from "@/components/ui/person-avatar";
import appIcon from "@/design-system/assets/brand/GH_APP_ICON.png";
import { AppButton as Button } from "@/components/ui/app-button";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button as PlainButton } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Command, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableCell, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { WorkspaceTable } from "@/components/ui/workspace-table";
import "@/components/ui/workspace-data.css";
import { useConfirmation } from "@/components/ui/confirmation-dialog";
import { AppShell } from "@/components/ui/app-shell";
import { AdminNav } from "../components/AdminNav";
import { OperatingCohortButton } from "../components/OperatingCohort";
import { InviteMembersButton } from "../components/InviteMembers";
import { WorkspaceInviteButton } from "../components/WorkspaceInvite";
import { MemberActivityDialog } from "../components/MemberActivityDialog";
import {
  ApiClientError,
  changeMemberRole,
  cohortToAlumni,
  deactivateMembers,
  listAdminMembers,
  promoteToAdmin,
  type AdminMember,
  type OpsRole,
  type OpsRoleAssignment,
  OPS_ROLE_LABEL,
} from "../lib/api";
import { useIsAdmin } from "../lib/useIsAdmin";
import { compareByOpsRank, compareMembersDefault, opsRolesFromDraft, shownRoles, unregisteredRow } from "../lib/opsRoles";
import { useSession } from "../../lib/useSession";
import { LoadingScreen } from "../../lib/LoadingScreen";
import "./AdminMembers.css";
import { InlineCell, InlineMenu } from "@/components/ui/inline-edit";
import { PageHeader } from "@/components/ui/page-header";
import { LiveNumber } from "@/components/ui/live-number";

const ROLE_LABEL: Record<AdminMember["role"], string> = {
  admin: "admin",
  acting: "acting",
  alumni: "alumni",
};
const ROLE_COLOR: Record<AdminMember["role"], string> = {
  admin: "gold",
  acting: "blue",
  alumni: "default",
};

// 운영팀 직책의 한국어 이름과 그룹. 백엔드 src/portal/lib/opsRoles.ts와 같은 목록이며,
// 프론트는 백엔드 코드를 import하지 않으므로 여기 한 벌 더 둔다(ROLE_LABEL도 같다).
// 값을 추가할 때는 양쪽을 같이 고친다.

// 직책(임원·팀장): 한 사람이 하나만, 같은 직책은 기수마다 한 명(인수인계 기간엔 두 기수가
// 함께 있을 수 있다). 팀원: 여러 팀을 동시에 할 수 있다. 서버도 같은 규칙으로 거절한다.
const OFFICE_GROUPS: { label: string; roles: OpsRole[] }[] = [
  { label: "임원", roles: ["president", "vice_president", "treasurer"] },
  { label: "팀장", roles: ["external_lead", "hr_lead", "pr_lead", "edu_lead"] },
];
const OFFICE_ROLES = new Set<OpsRole>(OFFICE_GROUPS.flatMap((g) => g.roles));
const TEAM_ROLES: OpsRole[] = [
  "external_member",
  "hr_member",
  "pr_member",
  "edu_member",
];

function opsRoleTitle(role: OpsRoleAssignment) {
  return role.cohort
    ? `${role.cohort}기 ${OPS_ROLE_LABEL[role.opsRole]}`
    : OPS_ROLE_LABEL[role.opsRole];
}

// 직책의 기수는 고르지 않는다 — 19기는 19기 회장만 될 수 있어서 서버가 그 사람의 기수로 채운다.
// initialTeams는 대화상자를 열 때 체크돼 있던 팀이다. 여럿을 골랐을 때는 여기서 바뀐 팀만
// 보낸다(넣은 팀·뺀 팀) — 통째로 보내면 한 사람에게만 있던 팀이 지워진다.
type OpsRoleDraft = {
  office: OpsRole | undefined;
  teams: OpsRole[];
  initialTeams: OpsRole[];
};

// 운영팀 필터의 "미지정"(acting인데 직책·팀이 없는 사람).
const UNASSIGNED = "unassigned";

// 직책 목록 맨 위의 "직책 없음" — 고르면 지금 직책을 뺀다.
const NO_OFFICE = "none";

// 직책 선택 + 팀원 체크. 대화상자(일괄)와 표 칸 편집기(한 명)가 같이 쓴다.
// showOffice가 false면 팀원만(여럿을 골랐을 때 — 직책은 한 명씩 지정한다).
function OpsRoleFields({
  draft,
  onChange,
  showOffice,
}: {
  draft: OpsRoleDraft;
  onChange: (next: OpsRoleDraft) => void;
  showOffice: boolean;
}) {
  return (
    <>
      {showOffice && (
        <div>
          <div className="meta" style={{ marginBottom: 4 }}>
            직책
          </div>
          <Select
            value={draft.office ?? NO_OFFICE}
            onValueChange={(office) =>
              onChange({
                ...draft,
                office: office === NO_OFFICE ? undefined : (office as OpsRole),
              })
            }
          >
            <SelectTrigger className="w-full" aria-label="직책">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_OFFICE}>직책 없음</SelectItem>
              {OFFICE_GROUPS.map((group) => (
                <SelectGroup key={group.label}>
                  <SelectLabel>{group.label}</SelectLabel>
                  {group.roles.map((role) => (
                    <SelectItem key={role} value={role}>
                      {OPS_ROLE_LABEL[role]}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div>
        <div className="meta" style={{ marginBottom: 4 }}>
          팀원
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {TEAM_ROLES.map((role) => (
            <label key={role} className="inline-flex items-center gap-2">
              <Checkbox
                checked={draft.teams.includes(role)}
                onCheckedChange={(checked) =>
                  onChange({
                    ...draft,
                    // 체크 순서와 상관없이 목록 순서로 둔다.
                    teams: TEAM_ROLES.filter((t) =>
                      t === role ? checked === true : draft.teams.includes(t),
                    ),
                  })
                }
              />
              {OPS_ROLE_LABEL[role]}
            </label>
          ))}
        </div>
      </div>
    </>
  );
}

// 한 사람의 지금 직책·팀에서 시작하는 편집 초안.
function draftFor(m: AdminMember): OpsRoleDraft {
  const office = m.opsRoles.find((r) => OFFICE_ROLES.has(r.opsRole));
  const teams = m.opsRoles
    .filter((r) => !OFFICE_ROLES.has(r.opsRole))
    .map((r) => r.opsRole);
  return { office: office?.opsRole, teams, initialTeams: teams };
}

// 노션처럼 칸을 눌러 그 자리에서 고치는 칸. 누르면 content가 팝오버로 열린다.
// editable이 false(관리자 계정 등)면 그냥 보여주기만 한다.
function formatDate(value: string | null) {
  return value ? formatStamp(value) : "—";
}

// 날짜 칸 정렬. 값이 없으면(접속한 적 없음) 가장 오래된 것으로 친다.
function byDate(a: string | null, b: string | null) {
  return (a ? Date.parse(a) : 0) - (b ? Date.parse(b) : 0);
}

const withShownRoles = (m: AdminMember) => ({ ...m, opsRoles: shownRoles(m) });

type SortKey = "cohort" | "member" | "ops" | "createdAt" | "lastLoginAt";
type SortState = { key?: SortKey; order?: "ascend" | "descend" };
const SORTERS: Record<SortKey, (a: AdminMember, b: AdminMember) => number> = {
  cohort: (a, b) => (Number(a.cohort) || 0) - (Number(b.cohort) || 0),
  member: (a, b) => a.displayName.localeCompare(b.displayName, "ko"),
  // 회장 → 부회장 → … → 팀원 → 미지정. 칸에서 고치면 바로 다시 정렬된다.
  ops: (a, b) => compareByOpsRank(withShownRoles(a), withShownRoles(b)),
  createdAt: (a, b) => byDate(a.createdAt, b.createdAt),
  // 한 번도 접속하지 않은 회원은 가장 오래된 것으로 친다(최근순이면 맨 뒤).
  lastLoginAt: (a, b) => byDate(a.lastLoginAt, b.lastLoginAt),
};

type FilterOption = { value: string; label: string };
type FilterGroup = { label?: string; options: FilterOption[] };

// 여럿 고르는 필터(기수·운영팀). 비어 있으면 placeholder(전체)를 보여준다.
function MultiFilter({
  placeholder,
  groups,
  value,
  onChange,
  className,
}: {
  placeholder: string;
  groups: FilterGroup[];
  value: string[];
  onChange: (next: string[]) => void;
  className?: string;
}) {
  const labels = new Map(groups.flatMap((g) => g.options.map((o) => [o.value, o.label] as const)));
  return (
    <div className={`relative ${className ?? ""}`}>
      <Popover>
        <PopoverTrigger asChild>
          <PlainButton type="button" variant="outline" role="combobox" className="ds-combobox-trigger">
            <span className={value.length ? undefined : "text-muted-foreground"}>
              {value.length ? value.map((v) => labels.get(v) ?? v).join(", ") : placeholder}
            </span>
            <ChevronsUpDown />
          </PlainButton>
        </PopoverTrigger>
        <PopoverContent align="start" className="ds-workspace ds-combobox-content min-w-60">
          <Command>
            <CommandList>
              {groups.map((group, index) => (
                <CommandGroup key={group.label ?? index} heading={group.label}>
                  {group.options.map((option) => (
                    <CommandItem
                      key={option.value}
                      value={`option:${option.value}`}
                      onSelect={() =>
                        onChange(
                          value.includes(option.value)
                            ? value.filter((v) => v !== option.value)
                            : [...value, option.value],
                        )
                      }
                    >
                      <span>{option.label}</span>
                      {value.includes(option.value) && <Check aria-label="선택됨" className="ml-auto" />}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {value.length > 0 && (
        <button
          type="button"
          aria-label={`${placeholder}로 지우기`}
          className="absolute top-1/2 right-8 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
          onClick={() => onChange([])}
        >
          <XIcon className="size-3.5" />
        </button>
      )}
    </div>
  );
}

let membersCache: AdminMember[] | undefined;
let unregisteredCache: AdminMember[] = [];

export function AdminMembers() {
  const session = useSession();
  const { confirm, dialog } = useConfirmation();

  const [loading, setLoading] = useState(!membersCache);
  const [members, setMembersState] = useState<AdminMember[] | undefined>(membersCache);
  // 탭을 오갈 때 지난 명단을 먼저 보여준다(깜빡임 방지). 바꾼 값도 같이 기억한다.
  const setMembers: typeof setMembersState = (next) =>
    setMembersState((prev) => (membersCache = typeof next === "function" ? next(prev) : next));
  // 노션에 직책 이력이 있지만 가입하지 않은 사람. 전체 보기에서 직책으로 거를 때만 보인다.
  const [unregistered, setUnregistered] = useState(unregisteredCache);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // 활성/비활성은 화면에서 다루지 않는다(삭제 = 비활성화, 삭제한 회원은 목록에 없다). 권한으로 나눠 본다.
  const [view, setView] = useState<"all" | "acting" | "alumni">("all");
  // 기수 필터(여럿 고르면 그중 하나). 비어 있으면 전체.
  const [cohortFilter, setCohortFilter] = useState<string[]>([]);
  // 운영팀 필터(여럿 고르면 그중 하나라도 가진 사람). 지난 기수는 노션 직책 이력으로 거른다. UNASSIGNED는 직책·팀이 없는 acting.
  const [opsFilter, setOpsFilter] = useState<string[]>([]);
  // 표 정렬은 여기서 들고 있는다 — 저장 후 명단을 다시 불러와도 정렬이 풀리지 않게.
  const [sort, setSort] = useState<SortState>({});
  const [opsRoleModalOpen, setOpsRoleModalOpen] = useState(false);
  const [opsRoleDraft, setOpsRoleDraft] = useState<OpsRoleDraft>({
    office: undefined,
    teams: [],
    initialTeams: [],
  });
  // 표에서 지금 열려 있는 칸 편집기(한 번에 하나). 운영팀 칸은 초안을 따로 들고 있는다.
  const [editing, setEditing] = useState<{
    id: string;
    field: "role" | "ops" | "active";
  } | null>(null);
  const [inlineDraft, setInlineDraft] = useState<OpsRoleDraft>({
    office: undefined,
    teams: [],
    initialTeams: [],
  });
  // 기수 졸업(기수 단위 alumni 전환) 창: 고른 기수(undefined면 닫힘).
  const [alumniCohort, setAlumniCohort] = useState<number>();
  // 운영팀 칸은 고르는 즉시 저장한다. 연달아 고르면 요청이 뒤섞이지 않게 차례로 보낸다.
  const opsSaveQueue = useRef<Promise<void>>(Promise.resolve());

  const token = session?.access_token;
  const checked = useIsAdmin(token);
  const isAdmin = checked === true;
  const checking = checked === undefined;

  // 마스터 계정이면 권한 메뉴에 "admin"(관리자로 올리기)이 생긴다.
  const [canPromote, setCanPromote] = useState(false);
  // 마스터 계정이면 최근 접속일 옆에 활동 기록 버튼이 생긴다.
  const [canViewActivity, setCanViewActivity] = useState(false);
  const [activityOf, setActivityOf] = useState<AdminMember | null>(null);
  const load = useCallback(async () => {
    if (!token) return;
    if (!membersCache) setLoading(true);
    setError(undefined);
    try {
      const result = await listAdminMembers(token);
      setMembers(result.items);
      setUnregistered((unregisteredCache = (result.unregistered ?? []).map(unregisteredRow)));
      setCanPromote(result.canPromote === true);
      setCanViewActivity(result.canViewActivity === true);
      return result.items;
    } catch (e) {
      setError(
        e instanceof ApiClientError ? e.message : "명단을 불러오지 못했어요.",
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (session === undefined || checking) {
    return <LoadingScreen />;
  }
  if (session === null) return <Navigate to="/login" replace />;
  if (!isAdmin) {
    return (
      <NoAccess what="회원 관리" audience="관리자" />
    );
  }

  // keepSelection: 표 칸에서 한 사람만 고칠 땐 골라둔 행을 그대로 둔다.
  async function withBusyReload(
    action: () => Promise<unknown>,
    successText: string,
    { keepSelection = false }: { keepSelection?: boolean } = {},
  ) {
    setBusy(true);
    try {
      await action();
      toast.success(successText);
      if (!keepSelection) setSelectedIds([]);
      await load();
    } catch (e) {
      toast.error(
        e instanceof ApiClientError ? e.message : "요청이 실패했어요.",
      );
    } finally {
      setBusy(false);
    }
  }

  function confirmDeactivate() {
    confirm({
      title: `${selectedIds.length}명을 정말 삭제(비활성화)할까요?`,
      description:
        "회원 목록에서 빠지고, 로그인해도 모든 기능 접근이 막혀요.",
      okText: "삭제",
      danger: true,
      onConfirm: () =>
        withBusyReload(
          () => deactivateMembers(token!, selectedIds),
          "선택한 회원을 비활성화했어요.",
        ),
    });
  }

  const selectedMembers =
    members?.filter((m) => selectedIds.includes(m.id)) ?? [];
  const hasAdminSelected = selectedMembers.some((m) => m.locked);

  const listed = (members ?? []).filter((m) => m.active);
  const viewCounts = {
    all: listed.length,
    acting: listed.filter((m) => m.role === "acting").length,
    alumni: listed.filter((m) => m.role === "alumni").length,
  };
  // 0기(운영용 계정)는 고르는 목록에 두지 않는다.
  const cohortOptions = [...new Set((members ?? []).map((m) => m.cohort ?? ""))]
    .filter((cohort) => cohort !== "0")
    .sort((a, b) => (Number(b) || -1) - (Number(a) || -1))
    .map((cohort) => ({
      value: cohort,
      label: cohort ? `${cohort}기` : "기수 없음",
    }));
  // 기수 단위 alumni 전환: acting이 남아 있는 기수들(오래된 순).
  const actingOf = (cohort: number) =>
    (members ?? []).filter((m) => m.role === "acting" && Number(m.cohort) === cohort);
  const actingCohorts = [
    ...new Set(
      (members ?? [])
        .filter((m) => m.role === "acting" && Number(m.cohort) > 0)
        .map((m) => Number(m.cohort)),
    ),
  ].sort((a, b) => a - b);
  // 표 기본 정렬과 같은 순서(임원 → 팀원 → 이름순).
  const alumniTargets = alumniCohort ? actingOf(alumniCohort).sort(compareMembersDefault) : [];
  // 백엔드(cohortAlumniTargets)와 같은 기준: 다른 기수에 활성 acting이 없으면 거부된다.
  const onlyActingCohort = !(members ?? []).some(
    (m) =>
      m.role === "acting" &&
      m.active &&
      Number(m.cohort) > 0 &&
      Number(m.cohort) !== alumniCohort,
  );

  const opsFilterOptions: FilterGroup[] = [
    ...OFFICE_GROUPS.map((group) => ({
      label: group.label,
      options: group.roles.map((role) => ({
        value: role,
        label: OPS_ROLE_LABEL[role],
      })),
    })),
    {
      label: "팀원",
      options: TEAM_ROLES.map((role) => ({
        value: role,
        label: OPS_ROLE_LABEL[role],
      })),
    },
    { options: [{ value: UNASSIGNED, label: "미지정" }] },
  ];
  // 기본 순서는 기수 내림차순 → 홈페이지 임원 순 → 이름. 칸 정렬을 고르면 표가 그 위에 다시 정렬한다.
  const rows = view === "all" && opsFilter.length > 0 ? [...(members ?? []), ...unregistered] : [...(members ?? [])];
  const visibleMembers = rows.sort((a, b) => compareMembersDefault(withShownRoles(a), withShownRoles(b))).filter((m) => {
    if (cohortFilter.length > 0 && !cohortFilter.includes(m.cohort ?? ""))
      return false;
    if (
      opsFilter.length > 0 &&
      !shownRoles(m).some((r) => opsFilter.includes(r.opsRole)) &&
      !(
        opsFilter.includes(UNASSIGNED) &&
        m.role === "acting" &&
        m.opsRoles.length === 0
      )
    )
      return false;
    if (!m.active) return false;
    if (view === "acting") return m.role === "acting";
    if (view === "alumni") return m.role === "alumni";
    return true;
  });
  // 칸 머리를 누를 때마다 오름차순 → 내림차순 → 정렬 없음(기본 순서).
  if (sort.key && sort.order) {
    const compare = SORTERS[sort.key];
    const sign = sort.order === "ascend" ? 1 : -1;
    visibleMembers.sort((a, b) => sign * compare(a, b));
  }
  // 날짜 칸(가입일·최근 접속일)은 최신순부터, 나머지는 오름차순부터. 세 번째 누르면 정렬을 푼다.
  const toggleSort = (key: SortKey) =>
    setSort((current) => {
      const first = key === "createdAt" || key === "lastLoginAt" ? "descend" : "ascend";
      if (current.key !== key || !current.order) return { key, order: first };
      if (current.order === first) return { key, order: first === "ascend" ? "descend" : "ascend" };
      return {};
    });
  const sortHeader = (key: SortKey, label: string) => {
    const order = sort.key === key ? sort.order : undefined;
    return (
      <button
        type="button"
        className="inline-flex items-center gap-1 font-[inherit]"
        aria-sort={order === "ascend" ? "ascending" : order === "descend" ? "descending" : undefined}
        onClick={() => toggleSort(key)}
      >
        {label}
        {order === "ascend" && <ArrowUpIcon className="size-3.5" aria-hidden />}
        {order === "descend" && <ArrowDownIcon className="size-3.5" aria-hidden />}
      </button>
    );
  };

  // 선택한 사람이 전부 이미 acting이면 이 버튼은 "직책만 바꾸는" 동작이 된다.
  const allSelectedActing =
    selectedMembers.length > 0 &&
    selectedMembers.every((m) => m.role === "acting");

  // 직책은 한 명씩만 지정한다 — 여럿을 고르면 지금 직책은 그대로 두고 팀원만 바꾼다.
  const singleSelected =
    selectedMembers.length === 1 ? selectedMembers[0] : undefined;

  function openOpsRoleModal() {
    // 한 명만 골랐으면 그 사람의 지금 직책·팀에서 시작한다. 여럿이면 모두가 함께 속한 팀에서.
    if (singleSelected) {
      setOpsRoleDraft(draftFor(singleSelected));
    } else {
      const teams = TEAM_ROLES.filter((team) =>
        selectedMembers.every((m) =>
          m.opsRoles.some((r) => r.opsRole === team),
        ),
      );
      setOpsRoleDraft({ office: undefined, teams, initialTeams: teams });
    }
    setOpsRoleModalOpen(true);
  }

  // 여럿을 골랐을 때 넣을 팀과 뺄 팀. 체크 상태를 바꾸지 않은 팀은 각자 그대로다.
  const addTeams = opsRoleDraft.teams.filter(
    (t) => !opsRoleDraft.initialTeams.includes(t),
  );
  const removeTeams = opsRoleDraft.initialTeams.filter(
    (t) => !opsRoleDraft.teams.includes(t),
  );

  // 저장 후 직책이나 팀이 하나도 없는 사람이 생기면 안 된다(acting은 하나 이상).
  const draftLeavesSomeoneEmpty = singleSelected
    ? opsRoleDraft.teams.length === 0 && !opsRoleDraft.office
    : selectedMembers.some(
        (m) =>
          addTeams.length === 0 &&
          !m.opsRoles.some(
            (r) =>
              OFFICE_ROLES.has(r.opsRole) || !removeTeams.includes(r.opsRole),
          ),
      );
  const draftInvalid = draftLeavesSomeoneEmpty;

  function submitOpsRole() {
    if (draftInvalid) return;
    const { office, teams } = opsRoleDraft;
    setOpsRoleModalOpen(false);
    void withBusyReload(
      () =>
        changeMemberRole(
          token!,
          selectedIds,
          singleSelected
            ? { role: "acting", teams, office: office ?? null }
            : // 여럿이면 바뀐 팀만 보내고 office는 보내지 않는다 = 각자 지금 직책·다른 팀은 그대로.
              { role: "acting", addTeams, removeTeams },
        ),
      allSelectedActing
        ? "운영팀 직책을 변경했어요."
        : "acting으로 변경했어요.",
    );
  }

  function confirmToAlumni() {
    confirm({
      title: `${selectedIds.length}명을 alumni로 변경할까요?`,
      description:
        "alumni에게는 운영팀 직책이 없어요 — 지금 지정된 직책과 NUT 환급 계좌는 지워져요. 다시 acting으로 올릴 때 새로 지정하면 돼요.",
      okText: "alumni로 변경",
      onConfirm: () =>
        withBusyReload(
          () => changeMemberRole(token!, selectedIds, { role: "alumni" }),
          "alumni로 변경했어요.",
        ),
    });
  }

  // ---- 표 칸 편집(한 사람) ----
  const isEditing = (id: string, field: "role" | "ops" | "active") =>
    editing?.id === id && editing.field === field;

  function setCellOpen(
    m: AdminMember,
    field: "role" | "ops" | "active",
    open: boolean,
  ) {
    if (!open) {
      if (isEditing(m.id, field)) setEditing(null);
      return;
    }
    if (field === "ops") setInlineDraft(draftFor(m));
    setEditing({ id: m.id, field });
  }

  function changeRoleInline(m: AdminMember, role: AdminMember["role"]) {
    setEditing(null);
    if (role === m.role) return;
    if (role === "admin") {
      confirm({
        title: `${m.displayName} 님을 admin으로 올릴까요?`,
        description: "admin은 모든 화면을 고칠 수 있어요. 지금 지정된 운영팀 직책과 팀은 지워져요.",
        okText: "admin으로 변경",
        onConfirm: () =>
          withBusyReload(() => promoteToAdmin(token!, [m.id]), `${m.displayName} 님을 admin으로 올렸어요.`, {
            keepSelection: true,
          }),
      });
      return;
    }
    if (role === "acting") {
      // acting에게는 직책이나 팀이 하나 이상 있어야 한다 — 바로 운영팀 편집기를 연다.
      setCellOpen(m, "ops", true);
      return;
    }
    confirm({
      title: `${m.displayName} 님을 alumni로 변경할까요?`,
      description:
        "alumni에게는 운영팀 직책이 없어요 — 지금 지정된 직책과 팀은 지워져요.",
      okText: "alumni로 변경",
      onConfirm: () =>
        withBusyReload(
          () => changeMemberRole(token!, [m.id], { role: "alumni" }),
          `${m.displayName} 님을 alumni로 변경했어요.`,
          { keepSelection: true },
        ),
    });
  }

  // 운영팀 칸 편집기에서 직책·팀을 고르면 바로 저장한다. 예전엔 "저장"을 눌러야 했는데, 고른 값이
  // 편집기에 그대로 보여서 저장된 줄 알고 닫으면 말없이 버려졌다(표·정렬·노션은 옛 값 그대로).
  // 표는 먼저 바꿔 보여주고(정렬도 바로 따라간다), 서버가 거절하면(같은 기수 회장이 이미 있음 등)
  // 알려주고 명단을 다시 불러와 실제 값으로 되돌린다. 노션 쓰기는 서버가 저장할 때마다 한다.
  function changeOpsInline(m: AdminMember, next: OpsRoleDraft) {
    setInlineDraft(next);
    // acting에겐 직책이나 팀이 하나 이상 있어야 한다 — 다 빼면 경고만 보이고 저장하지 않는다.
    if (!next.office && next.teams.length === 0) return;
    const { office, teams } = next;
    setMembers((list) =>
      list?.map((x) =>
        x.id === m.id
          ? { ...x, role: "acting", opsRoles: opsRolesFromDraft(next, x.cohort) }
          : x,
      ),
    );
    opsSaveQueue.current = opsSaveQueue.current.then(async () => {
      try {
        await changeMemberRole(token!, [m.id], {
          role: "acting",
          teams,
          office: office ?? null,
        });
        toast.success(
          m.role === "acting"
            ? `${m.displayName} 님의 운영팀 직책을 저장했어요.`
            : `${m.displayName} 님을 acting으로 변경했어요.`,
          { id: `ops-${m.id}` },
        );
      } catch (e) {
        toast.error(
          e instanceof ApiClientError ? e.message : "저장하지 못했어요.",
        );
        // 편집기를 닫아야 다시 열 때 실제 값에서 시작한다.
        setEditing(null);
        await load();
      }
    });
  }


  // 권한·상태 칸의 선택 메뉴. 지금 값에는 ✓를 붙인다.
  function menu<T extends string | boolean>(
    current: T,
    items: { value: T; label: React.ReactNode }[],
    onPick: (value: T) => void,
  ) {
    return <InlineMenu current={current} items={items} onPick={onPick} disabled={busy} />;
  }

  const selectable = visibleMembers.filter((m) => !m.locked && !m.self);
  const allChecked = selectable.length > 0 && selectable.every((m) => selectedIds.includes(m.id));
  const someChecked = selectable.some((m) => selectedIds.includes(m.id));
  const columns = [
    {
      key: "select",
      label: (
        <Checkbox
          aria-label="모두 선택"
          checked={allChecked ? true : someChecked ? "indeterminate" : false}
          disabled={selectable.length === 0}
          onCheckedChange={() =>
            setSelectedIds(allChecked ? [] : selectable.map((m) => m.id))
          }
        />
      ),
    },
    { key: "cohort", label: sortHeader("cohort", "기수") },
    { key: "member", label: sortHeader("member", "회원") },
    { key: "role", label: "권한" },
    { key: "ops", label: sortHeader("ops", "운영팀") },
    { key: "createdAt", label: sortHeader("createdAt", "가입일") },
    { key: "lastLoginAt", label: sortHeader("lastLoginAt", "최근 접속일") },
  ];

  function memberRow(m: AdminMember) {
    const { role } = m;
    return (
      <TableRow key={m.id} data-state={selectedIds.includes(m.id) ? "selected" : undefined}>
        <TableCell className="w-10">
          <Checkbox
            aria-label={`${m.displayName} 선택`}
            checked={selectedIds.includes(m.id)}
            disabled={m.locked || m.self}
            onCheckedChange={(checked) =>
              setSelectedIds((ids) =>
                checked === true ? [...ids, m.id] : ids.filter((id) => id !== m.id),
              )
            }
          />
        </TableCell>
        <TableCell className="w-[90px]">{m.cohort ?? "—"}</TableCell>
        <TableCell>
          <div>
            <div>
              {/* 관리자·공용 계정(admin@ghsnu.com, alumni로 내려도)은 사이드바 계정 줄처럼 GH 앱 아이콘 */}
              {m.role === "admin" || m.email === "admin@ghsnu.com" ? (
                <PersonName name={m.displayName} photo={appIcon} size={24} />
              ) : (
                <PersonLink
                  avatar
                  name={m.displayName}
                  cohort={m.cohort}
                  personId={m.personId}
                  photo={m.photo}
                />
              )}
            </div>
            <div className="meta">{m.unregistered ? "미가입" : m.email}</div>
          </div>
        </TableCell>
        <TableCell className="w-[110px]">
          {/* 관리자 계정의 role은 마스터만 바꾼다(서버도 같은 규칙, locked). */}
          <InlineCell
            editable={!m.locked}
            open={isEditing(m.id, "role")}
            onOpenChange={(open) => setCellOpen(m, "role", open)}
            content={menu(
              role,
              ([...(canPromote ? ["admin"] : []), "acting", "alumni"] as AdminMember["role"][]).map((value) => ({
                value,
                label: <Tag color={ROLE_COLOR[value]}>{ROLE_LABEL[value]}</Tag>,
              })),
              (value) => changeRoleInline(m, value),
            )}
          >
            {m.unregistered ? "—" : <Tag color={ROLE_COLOR[role]}>{ROLE_LABEL[role]}</Tag>}
          </InlineCell>
        </TableCell>
        <TableCell className="w-[220px]">
          <InlineCell
            editable={!m.locked}
            open={isEditing(m.id, "ops")}
            onOpenChange={(open) => setCellOpen(m, "ops", open)}
            content={
              <div className="inline-ops-editor">
                {m.role !== "acting" && (
                  <span className="text-muted-foreground">
                    고르는 즉시 {m.displayName} 님이 acting으로 바뀌어요.
                  </span>
                )}
                <OpsRoleFields
                  draft={inlineDraft}
                  onChange={(next) => changeOpsInline(m, next)}
                  showOffice
                />
                {!inlineDraft.office && inlineDraft.teams.length === 0 && (
                  <span className="text-[var(--ds-warning-foreground)]">
                    acting 회원에게는 직책이나 팀이 하나 이상 있어야 해요.
                    운영팀에서 빠지는 거라면 권한을 alumni로 바꾸세요.
                  </span>
                )}
              </div>
            }
          >
            {opsRolesView(shownRoles(m), m)}
          </InlineCell>
        </TableCell>
        <TableCell className="w-[150px] whitespace-nowrap tabular-nums">{formatDate(m.createdAt)}</TableCell>
        <TableCell className="w-[190px] whitespace-nowrap tabular-nums">
          {canViewActivity && !m.unregistered ? (
            <span className="inline-flex items-center gap-1">
              {formatDate(m.lastLoginAt)}
              <PlainButton
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`${m.displayName} 활동 기록`}
                title="활동 기록"
                onClick={() => setActivityOf(m)}
              >
                <History aria-hidden />
              </PlainButton>
            </span>
          ) : (
            formatDate(m.lastLoginAt)
          )}
        </TableCell>
      </TableRow>
    );
  }

  // 운영팀 칸에 보이는 태그들. acting의 직책(회장·부회장·총무·팀장)은 옅은 주 색, 팀원과 지난 기수의 노션 이력은 회색.
  // 같은 팀 팀장이면 팀원 칩은 숨긴다(팀장 권한이 팀원 권한을 포함한다 — 다음 기수 팀장이 지금은 팀원으로도 잡혀 있는 경우).
  function opsRolesView(opsRoles: AdminMember["opsRoles"], m: AdminMember) {
    // acting인데 직책이 비어 있으면 아직 직책을 지정하지 않은 회원이다.
    if (opsRoles.length === 0)
      return m.role === "acting" ? <Tag color="orange">미지정</Tag> : "—";
    const leadTeams = new Set(opsRoles.filter((r) => r.opsRole.endsWith("_lead")).map((r) => r.opsRole.replace("_lead", "")));
    const shown = opsRoles.filter((r) => !(r.opsRole.endsWith("_member") && leadTeams.has(r.opsRole.replace("_member", ""))));
    const color = (role: OpsRole) => (m.role === "acting" && OFFICE_ROLES.has(role) ? "blue" : "default");
    return (
      <div className="flex flex-wrap gap-1.5">
        {shown.map((r) =>
          // 직책의 기수는 그 사람의 기수다. 그핵드인 명단에 기수가 없는 사람이면 모른다.
          OFFICE_ROLES.has(r.opsRole) && !r.cohort ? (
            <Tag key={r.opsRole} color="orange">
              {OPS_ROLE_LABEL[r.opsRole]} · 기수 미지정
            </Tag>
          ) : (
            <Tag key={r.opsRole} color={color(r.opsRole)}>
              {opsRoleTitle(r)}
            </Tag>
          ),
        )}
      </div>
    );
  }

  // 이 화면에 도달했다는 건 위에서 isAdmin이 true로 확인됐다는 뜻이라
  // role="admin"으로 고정해도 된다 — dh·hr로 오가는 side pane(§3.1).
  return (
    <AppShell role="admin" current="admin">
      <main>
        <PageHeader
          eyebrow="관리자"
          title="회원 관리"
          actions={
            <div className="flex flex-wrap gap-2">
              <InviteMembersButton onDone={() => void load()} />
              <WorkspaceInviteButton />
              {token && <OperatingCohortButton token={token} cohorts={actingCohorts} />}
              <HeaderIconButton danger icon={GraduationCapIcon} label="기수 졸업" disabled={busy || actingCohorts.length === 0} onClick={() => setAlumniCohort(actingCohorts[0])} />
            </div>
          }
        />

        <AdminNav />

        {error && (
          <Alert variant="destructive" className="feedback flex items-center gap-3">
            <CircleAlertIcon />
            <AlertTitle className="flex-1">{error}</AlertTitle>
            <Button onClick={() => void load()}>다시 불러오기</Button>
          </Alert>
        )}

        <div>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <ToggleGroup
              type="single"
              variant="outline"
              value={view}
              onValueChange={(v) => {
                if (!v) return;
                setView(v as typeof view);
                setSelectedIds([]);
              }}
            >
              <ToggleGroupItem value="all">전체 <LiveNumber value={viewCounts.all} /></ToggleGroupItem>
              <ToggleGroupItem value="acting">액팅 <LiveNumber value={viewCounts.acting} /></ToggleGroupItem>
              <ToggleGroupItem value="alumni">알럼나이 <LiveNumber value={viewCounts.alumni} /></ToggleGroupItem>
            </ToggleGroup>
            {/* 기수·운영팀은 휴대폰에서도 한 줄에 반씩. */}
            <div className="flex min-w-0 flex-1 gap-2 sm:flex-none">
            <MultiFilter
              className="min-w-0 flex-1 sm:min-w-[180px] sm:flex-none"
              placeholder="기수 전체"
              value={cohortFilter}
              onChange={(next) => {
                setCohortFilter(next);
                setSelectedIds([]);
              }}
              groups={[{ options: cohortOptions }]}
            />
            <MultiFilter
              className="min-w-0 flex-1 sm:min-w-[200px] sm:flex-none"
              placeholder="운영팀 전체"
              value={opsFilter}
              onChange={(next) => {
                setOpsFilter(next);
                setSelectedIds([]);
              }}
              groups={opsFilterOptions}
            />
            </div>
          </div>


          {selectedIds.length > 0 && (
            <div
              className="actions"
              style={{
                marginTop: 0,
                paddingTop: 0,
                borderTop: "none",
                marginBottom: 16,
              }}
            >
              <span>{selectedIds.length}명 선택됨</span>
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={busy || hasAdminSelected}
                  onClick={openOpsRoleModal}
                >
                  {allSelectedActing ? "운영팀 직책 변경" : "acting으로 변경"}
                </Button>
                <Button
                  disabled={busy || hasAdminSelected}
                  onClick={confirmToAlumni}
                >
                  alumni로 변경
                </Button>
                {selectedIds.length > 0 && (
                  <Button
                    danger
                    disabled={busy || hasAdminSelected}
                    onClick={confirmDeactivate}
                   icon={<Trash2 size={14} aria-hidden />} aria-label="삭제" title="삭제" />
                )}
              </div>
            </div>
          )}

          {/* 처음 불러올 때만 스켈레톤. 저장 후 다시 불러올 땐 표를 그대로 두고 로딩만 표시한다 —
              표를 빼면 정렬·스크롤이 처음으로 돌아간다. */}
          {!members ? (
            <LoadingScreen inline />
          ) : (
            <div aria-busy={loading || undefined} className={loading ? "pointer-events-none opacity-60" : undefined}>
              {/* 좁은 화면에선 표를 가로로 밀어서 본다(승인 큐와 같은 방식). */}
              <WorkspaceTable
                caption="회원 명단"
                columns={columns}
                empty={visibleMembers.length === 0}
              >
                {visibleMembers.map(memberRow)}
              </WorkspaceTable>
            </div>
          )}
        </div>

        {dialog}
        {token && <MemberActivityDialog token={token} member={activityOf} onClose={() => setActivityOf(null)} />}

        <Dialog open={alumniCohort !== undefined} onOpenChange={(open) => !open && setAlumniCohort(undefined)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>기수 졸업</DialogTitle>
            </DialogHeader>
            <div className="flex w-full flex-col gap-2">
              <Select
                value={alumniCohort === undefined ? undefined : String(alumniCohort)}
                onValueChange={(value) => setAlumniCohort(Number(value))}
              >
                <SelectTrigger className="w-40" aria-label="기수">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {actingCohorts.map((cohort) => (
                    <SelectItem key={cohort} value={String(cohort)}>
                      {`${cohort}기 (${actingOf(cohort).length}명)`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {onlyActingCohort ? (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle className="line-clamp-none">
                    {`${alumniCohort}기가 지금 유일한 acting 기수라 통째로 alumni로 내릴 수 없어요.`}
                  </AlertTitle>
                  <AlertDescription>다음 기수를 먼저 등록하거나 acting으로 올리세요.</AlertDescription>
                </Alert>
              ) : (
                <>
                  <span>
                    {alumniCohort}기 acting {alumniTargets.length}명을 alumni로
                    변경해요. {alumniCohort}기 NUT 환급 계좌도 함께 지워져요.
                  </span>
                  <ul className="alumni-targets">
                    {alumniTargets.map((m) => (
                      <li key={m.id}>
                        <PersonLink
                          avatar
                          name={m.displayName}
                          cohort={m.cohort}
                          personId={m.personId}
                          photo={m.photo}
                        />
                        <span className="meta">
                          {[
                            ...m.opsRoles.map((r) => OPS_ROLE_LABEL[r.opsRole]),
                            m.active ? null : "비활성",
                          ]
                            .filter(Boolean)
                            .join(" · ") || m.email}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <Alert variant="warning">
                    <TriangleAlertIcon />
                    <AlertTitle className="line-clamp-none">운영팀 직책·팀원은 모두 지워져요(노션 이력은 그대로).</AlertTitle>
                    <AlertDescription>
                      Slack 팀 그룹에서도 빠지고, 홈페이지 회장단·직책이 다음 기수로 바뀌어요.
                    </AlertDescription>
                  </Alert>
                </>
              )}
            </div>
            <DialogFooter>
              <Button onClick={() => setAlumniCohort(undefined)}>취소</Button>
              <Button
                type="primary"
                danger
                loading={busy}
                disabled={alumniTargets.length === 0 || onlyActingCohort}
                onClick={async () => {
                  const cohort = alumniCohort!;
                  await withBusyReload(
                    () => cohortToAlumni(token!, cohort),
                    `${cohort}기 acting을 alumni로 변경했어요.`,
                  );
                  setAlumniCohort(undefined);
                }}
              >
                {`${alumniTargets.length}명 alumni로 변경`}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={opsRoleModalOpen} onOpenChange={setOpsRoleModalOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{allSelectedActing ? "운영팀 직책 변경" : "acting으로 변경"}</DialogTitle>
            </DialogHeader>
            <div className="flex w-full flex-col gap-4">
              {!singleSelected && (
                <span className="text-muted-foreground">
                  {selectedIds.length}명을 골랐어요. 직책(임원·팀장)은 한 명씩
                  지정해요. 여기서 체크하거나 해제한 팀만 모두에게 넣고 빼며,
                  각자 지금 직책과 다른 팀은 그대로 둬요.
                </span>
              )}
              <OpsRoleFields
                draft={opsRoleDraft}
                onChange={setOpsRoleDraft}
                showOffice={singleSelected !== undefined}
              />
              {draftLeavesSomeoneEmpty && (
                <span className="text-[var(--ds-warning-foreground)]">
                  acting 회원에게는 직책이나 팀이 하나 이상 있어야 해요.
                  운영팀에서 빠지는 거라면 권한을 alumni로 바꾸세요.
                </span>
              )}
            </div>
            <DialogFooter>
              <Button onClick={() => setOpsRoleModalOpen(false)}>취소</Button>
              <Button type="primary" disabled={draftInvalid || busy} onClick={submitOpsRole}>
                저장
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </main>
    </AppShell>
  );
}
