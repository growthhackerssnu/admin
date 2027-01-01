import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { AppButton as Button } from "@/components/ui/app-button";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  FunnelIcon,
  SearchIcon,
} from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { AppShell } from "@/components/ui/app-shell";
import { LoadingScreen } from "../../lib/LoadingScreen";
import { HrNav } from "../components/HrNav";
import { RoundAvatar } from "@/components/ui/person-avatar";
import {
  COMPACT_QUERY,
  PHONE_QUERY,
  useMediaQuery,
} from "../lib/useMediaQuery";
import {
  actingCohorts,
  ApiClientError,
  getMe,
  getPeople,
  peekCached,
  type Me,
  type PersonSummary,
} from "../lib/api";
import {
  computeFacets,
  comparePeople,
  groupByCohort,
  matchesFilters,
  NONE_LABEL,
  type FacetOption,
} from "../lib/directory";
import { useSession } from "../../lib/useSession";
import { signOut } from "../../lib/supabase";
import "./Directory.css";
import "@/components/ui/group-collapse.css";
import { PageHeader } from "@/components/ui/page-header";
import { InviteMembersButton } from "../../portal/components/InviteMembers";
import { WorkspaceInviteButton } from "../../portal/components/WorkspaceInvite";

// 디렉토리(/hr) — 로그인 후 기본 화면. ARCHITECTURE.md §12.2 와이어프레임 그대로:
// 실시간 검색 + 체크박스 패싯 필터(기수/직무계열/학과/소속팀) + 4열 고정 그리드
// (데스크톱 전용) + "내 프로필" 카드 고정(그리드에선 본인 제외).
export function Directory() {
  const session = useSession();
  const navigate = useNavigate();
  const [me, setMe] = useState<Me>();
  const [people, setPeople] = useState<PersonSummary[]>();
  const [error, setError] = useState<string>();

  const [search, setSearch] = useState("");
  const [cohorts, setCohorts] = useState<Set<string>>(new Set());
  const [jobFields, setJobFields] = useState<Set<string>>(new Set());
  const [departments, setDepartments] = useState<Set<string>>(new Set());
  const [teams, setTeams] = useState<Set<string>>(new Set());
  // 접어둔 기수 목록. "펼친 기수"가 아니라 "접은 기수"를 기억해서, 필터로 새로
  // 나타나는 기수는 항상 기본(펼침)으로 보이게 한다. 표시 전용 상태라 필터와 무관.
  const [collapsedCohorts, setCollapsedCohorts] = useState<Set<number>>(
    new Set(),
  );
  // 태블릿 이하에선 왼쪽 레일(내 프로필+패싯)이 없어지고, 필터는 서랍으로 연다.
  const compact = useMediaQuery(COMPACT_QUERY);
  const phone = useMediaQuery(PHONE_QUERY);
  const [filterOpen, setFilterOpen] = useState(false);
  // 데스크톱 필터 버튼 중 지금 펼친 것(화살표 방향을 바꾸는 데 쓴다).
  const [openFacet, setOpenFacet] = useState<string | null>(null);

  useEffect(() => {
    if (session === undefined) return; // 아직 세션 확인 중
    if (session === null) {
      navigate("/login", { replace: true });
      return;
    }
    const userId = session.user.id;

    // 이전에 받아둔 응답이 있으면 즉시 보여주고(재방문·프로필 상세에서 돌아온 경우),
    // 아래에서 새로 받아 덮어쓴다.
    const cachedMe = peekCached<Me>(userId, "me");
    const cachedPeople = peekCached<PersonSummary[]>(userId, "people");
    if (cachedMe && cachedPeople) {
      setMe(cachedMe);
      setPeople(cachedPeople);
    }

    (async () => {
      try {
        const [meResult, peopleResult] = await Promise.all([
          getMe(session.access_token, userId),
          getPeople(session.access_token, userId),
        ]);
        setMe(meResult);
        setPeople(peopleResult);
      } catch (e) {
        // 캐시로 이미 화면이 떠 있으면 조용히 유지하고, 아무것도 없을 때만 오류를 보인다.
        if (!cachedPeople) {
          setError(
            e instanceof ApiClientError
              ? e.message
              : "디렉토리 정보를 불러오지 못했어요.",
          );
        }
      }
    })();
  }, [session]);

  const myProfile = useMemo(
    () => people?.find((p) => p.notionPageId === me?.notionPageId),
    [people, me],
  );

  const facets = useMemo(() => computeFacets(people ?? []), [people]);

  const filtered = useMemo(() => {
    return (people ?? [])
      .filter((p) =>
        matchesFilters(p, { search, cohorts, jobFields, departments, teams }),
      )
      .sort(comparePeople);
  }, [people, search, cohorts, jobFields, departments, teams]);

  // 화면 표시용으로만 기수별로 묶는다(필터·정렬 결과는 그대로).
  const cohortGroups = useMemo(() => groupByCohort(filtered), [filtered]);

  const activeFilterCount =
    cohorts.size + jobFields.size + departments.size + teams.size;

  function resetFilters() {
    setCohorts(new Set());
    setJobFields(new Set());
    setDepartments(new Set());
    setTeams(new Set());
  }

  // 패싯 섹션 묶음. 데스크톱 레일에서는 기본이 모두 접힘(defaultOpen=false)이고,
  // 모바일 서랍에서는 서랍 자체가 필터 전용 화면이라 모두 펼쳐서 보여준다.
  // 접혀 있어도 선택된 개수는 제목 옆에 보여준다.
  const facetPanel = (defaultOpen: boolean) => (
    <Accordion
      type="multiple"
      className="directory-facet-accordion"
      defaultValue={
        defaultOpen ? ["cohort", "jobField", "department", "team"] : []
      }
    >
      {[
        facetItem("cohort", "기수", facets.cohorts, cohorts, setCohorts),
        facetItem(
          "jobField",
          "직무 계열",
          facets.jobFields,
          jobFields,
          setJobFields,
        ),
        facetItem(
          "department",
          "학과",
          facets.departments,
          departments,
          setDepartments,
        ),
        facetItem("team", "소속팀", facets.teams, teams, setTeams),
      ]
        .filter((item) => item !== null)
        .map((item) => (
          <AccordionItem key={item.key} value={item.key} className="border-b-0">
            <AccordionTrigger className="facet-accordion-trigger">
              {item.label}
            </AccordionTrigger>
            <AccordionContent>{item.children}</AccordionContent>
          </AccordionItem>
        ))}
    </Accordion>
  );

  // 데스크톱: 검색창 옆에 패싯마다 버튼 하나, 누르면 체크박스 목록이 뜬다(필터를 위쪽 한 줄로).
  const facetButtons = [
    facetItem("cohort", "기수", facets.cohorts, cohorts, setCohorts),
    facetItem("jobField", "직무 계열", facets.jobFields, jobFields, setJobFields),
    facetItem("department", "학과", facets.departments, departments, setDepartments),
    facetItem("team", "소속팀", facets.teams, teams, setTeams),
  ]
    .filter((item) => item !== null)
    .map((item) => (
      <Popover
        key={item.key}
        open={openFacet === item.key}
        onOpenChange={(open) => setOpenFacet(open ? item.key : null)}
      >
        <PopoverTrigger asChild>
          <Button aria-expanded={openFacet === item.key}>
            {item.label}
            {openFacet === item.key ? <ChevronUpIcon size="1em" /> : <ChevronDownIcon size="1em" />}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto">
          <div className="directory-facet-popover">{item.children}</div>
        </PopoverContent>
      </Popover>
    ));

  // 화면 코드 로딩 단계(RouteFallback)와 같은 로딩 화면을 이어서 보여준다(lib/LoadingScreen.tsx).
  if (session === undefined || session === null || (!people && !error)) {
    return <LoadingScreen />;
  }

  if (error || !people || !me) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>{error ?? "디렉토리 정보를 불러오지 못했어요."}</AlertTitle>
            <AlertDescription>
              <Button onClick={() => void signOut()}>로그아웃</Button>
            </AlertDescription>
          </Alert>
        </div>
      </div>
    );
  }

  return (
    <AppShell role={me.role} current="hr">
      <main>
        <PageHeader
          eyebrow="HR"
          title="그핵드인"
          actions={
            // 회원 초대는 관리자와 HR 팀장(서버도 같은 규칙).
            (me.role === "admin" || me.opsRoles?.includes("HR 팀장")) && (
              <div className="flex flex-wrap gap-2">
                <InviteMembersButton />
                <WorkspaceInviteButton />
              </div>
            )
          }
        />

        <HrNav me={me} total={people.length} />

        <div className="directory-layout directory-layout-compact">
          <div className="directory-main">
            {/* 내 프로필은 목록 맨 위에 그리드 한 칸 폭으로 둔다. */}
            {myProfile && (
              <div className="person-grid directory-me-compact">
                <PersonCard person={myProfile} highlight />
              </div>
            )}

            <div className="directory-toolbar">
              <InputGroup className="directory-search">
                <InputGroupInput
                  type="search"
                  placeholder="이름·경력으로 검색"
                  aria-label="이름·경력으로 검색"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <InputGroupAddon>
                  <SearchIcon size="1em" style={{ color: "var(--ds-gray-600)" }} />
                </InputGroupAddon>
              </InputGroup>
              {!compact && facetButtons}
              {!compact && activeFilterCount > 0 && (
                <Button type="link" onClick={resetFilters}>
                  초기화
                </Button>
              )}
              {compact && (
                <Button
                  size="large"
                  icon={<FunnelIcon size="1em" />}
                  onClick={() => setFilterOpen(true)}
                >
                  필터
                  {activeFilterCount > 0 && (
                    <span className="ds-count-badge">{activeFilterCount}</span>
                  )}
                </Button>
              )}
            </div>

            {filtered.length === 0 ? (
              <Empty style={{ marginTop: 48 }}>
                <EmptyHeader>
                  <EmptyTitle>조건에 맞는 사람이 없어요</EmptyTitle>
                </EmptyHeader>
              </Empty>
            ) : (
              // 기수별로 접었다 펼 수 있다(기본은 전부 펼침). 사람이 하나도 없는 기수는
              // 그룹 자체가 안 생긴다.
              <Accordion
                type="multiple"
                className="cohort-collapse"
                value={cohortGroups
                  .filter((g) => !collapsedCohorts.has(g.cohort))
                  .map((g) => String(g.cohort))}
                onValueChange={(keys) => {
                  const open = new Set(keys.map(Number));
                  setCollapsedCohorts(
                    new Set(
                      cohortGroups
                        .filter((g) => !open.has(g.cohort))
                        .map((g) => g.cohort),
                    ),
                  );
                }}
              >
                {cohortGroups.map((group) => (
                  <AccordionItem
                    key={group.cohort}
                    value={String(group.cohort)}
                    className="border-b-0"
                  >
                    {/* 초록 점은 지금 활동 중인 기수만. 옆 숫자는 그 기수 인원(필터 결과, 내 프로필 포함). */}
                    <AccordionTrigger className="cohort-collapse-header">
                      <span className="cohort-heading">
                        {actingCohorts.includes(group.cohort) && <span className="cohort-dot" aria-hidden="true" />}
                        {group.cohort}기
                        <span className="cohort-count">{filtered.filter((p) => p.cohort === group.cohort).length}명</span>
                      </span>
                    </AccordionTrigger>
                    {/* 카드 최소 폭을 기준으로 열 수가 알아서 정해진다(데스크톱 4열 → 태블릿
                        2~3열 → 휴대폰 1열). 고정 4열이던 걸 반응형으로 바꾼 것. */}
                    <AccordionContent>
                      <div className="person-grid">
                        {group.people.map((person) => (
                          <PersonCard key={person.notionPageId} person={person} />
                        ))}
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            )}
          </div>
        </div>
      </main>

      {/* 모바일 필터 서랍(아래에서 올라오는 시트) */}
      <Sheet
        open={compact && filterOpen}
        onOpenChange={(open) => !open && setFilterOpen(false)}
      >
        <SheetContent
          side="bottom"
          className="hr-filter-drawer"
          style={{ height: phone ? "82%" : 520 }}
        >
          <SheetHeader>
            <SheetTitle>필터</SheetTitle>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-4">
            {facetPanel(true)}
          </div>
          <SheetFooter>
            <div className="filter-drawer-footer">
              <Button
                size="large"
                onClick={resetFilters}
                disabled={activeFilterCount === 0}
              >
                초기화
              </Button>
              <Button
                size="large"
                type="primary"
                onClick={() => setFilterOpen(false)}
              >
                {filtered.length}명 보기
              </Button>
            </div>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </AppShell>
  );
}

function PersonCard({
  person,
  highlight,
}: {
  person: PersonSummary;
  highlight?: boolean;
}) {
  const meta = [highlight && `${person.cohort}기`, person.jobField.join(", ")].filter(Boolean).join(" · ");
  return (
    <Link to={`/hr/people/${person.notionPageId}`} className="person-card-link">
      <Card
        className={
          highlight ? "person-card person-card-highlight" : "person-card"
        }
      >
        <div className="person-card-body">
          <RoundAvatar square src={person.profileImageUrl} size={64} />
          <div className="person-card-info">
            {/* 내 카드는 이름 옆에 작은 표시(카드 위에 따로 얹으면 사진과 붙어 어색했다). */}
            <div className="person-card-name">
              {person.name}
              {highlight && <WorkspaceStatus tone="info">내 프로필</WorkspaceStatus>}
            </div>
            {/* 학과는 카드에 안 보여준다(2026-09-28 결정) — 복수전공이 많아
                줄 길이가 들쭉날쭉해지고 카드 높이가 흔들려서 가독성이
                떨어졌다. 현재 직무 정도면 카드 용도(빠른 식별)엔 충분.
                기수는 묶음 제목에 있어 묶음 밖에 있는 내 카드에만 쓴다. */}
            {meta && <div className="person-card-meta">{meta}</div>}
            {/* "대학생" 아래 또 "대학생"이 붙지 않게, 직무 계열과 같은 한 줄 경력은 뺀다. */}
            {person.currentCareerOneLine && !person.jobField.includes(person.currentCareerOneLine) && (
              <div className="person-card-career">
                {person.currentCareerOneLine}
              </div>
            )}
          </div>
        </div>
      </Card>
    </Link>
  );
}

// 패싯 한 섹션을 Collapse 항목으로 만든다(옵션이 없으면 null → 섹션 자체를 숨김).
// 체크박스 동작(카테고리 내 OR)은 예전과 완전히 같고, 접었다 펼치는 껍데기만 추가했다.
function facetItem(
  key: string,
  title: string,
  options: FacetOption[],
  selected: Set<string>,
  onChange: (next: Set<string>) => void,
) {
  if (options.length === 0) return null;

  function toggle(optionKey: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(optionKey);
    else next.delete(optionKey);
    onChange(next);
  }

  return {
    key,
    label: (
      <strong>
        {title}
        {selected.size > 0 && (
          <span className="ds-count-badge ml-2">{selected.size}</span>
        )}
      </strong>
    ),
    children: (
      <div className="facet-options">
        {options.map((opt) => (
          <label key={opt.key} className="facet-option">
            <Checkbox
              checked={selected.has(opt.key)}
              onCheckedChange={(checked) => toggle(opt.key, checked === true)}
            />
            <span>
              {opt.label === NONE_LABEL ? (
                <span className="text-muted-foreground">{opt.label}</span>
              ) : (
                opt.label
              )}{" "}
              <span className="text-muted-foreground">({opt.count})</span>
            </span>
          </label>
        ))}
      </div>
    ),
  };
}
