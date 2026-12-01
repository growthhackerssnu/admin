import { SearchIcon, XIcon } from "lucide-react";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag } from "@/components/ui/app-tag";
import { DataTablePagination } from "@/components/ui/data-table-pagination";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TableCell, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WorkspaceTable } from "@/components/ui/workspace-table";
import { useState } from "react";
import type { Company, Cycle } from "../models/outreach";
import { routes } from "../models/outreach";
import { inactiveStages } from "../models/policy";
import { Status } from "../components/Shared";
// Radix Select는 빈 값 항목을 못 둔다. "전체"는 이 값으로 고른다.
const ALL = "__all";
const PAGE_SIZE = 20;
/** 비우기 항목이 있는 필터 선택. 비운 상태는 undefined. */
function FilterSelect({
  label,
  placeholder,
  value,
  options,
  onChange,
}: {
  label: string;
  placeholder: string;
  value?: string;
  options: readonly string[];
  onChange: (value?: string) => void;
}) {
  return (
    <Select
      value={value ?? ALL}
      onValueChange={(v) => onChange(v === ALL ? undefined : v)}
    >
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{placeholder}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
export function CompanyList({
  companies,
  cycle,
  onOpen,
  onSearch,
}: {
  companies: Company[];
  cycle: Cycle;
  onOpen: (c: Company) => void;
  onSearch: (fresh: boolean) => void;
}) {
  const [lane, setLane] = useState("all"),
    [stage, setStage] = useState("all"),
    [query, setQuery] = useState(""),
    [route, setRoute] = useState<string>(),
    [owner, setOwner] = useState<string>();
  const [page, setPage] = useState(1);
  const visible = companies.filter(
    (c) =>
      c.stage !== "논의 중" &&
      (lane === "all" ||
        (lane === "list"
          ? ["기업 검토", "관계자 선택"].includes(c.stage)
          : lane === "message"
            ? ["초안 검토", "발송 준비"].includes(c.stage)
            : ["응답 확인", ...inactiveStages].includes(c.stage))) &&
      (stage === "inactive"
        ? inactiveStages.includes(c.stage)
        : stage !== "all"
          ? c.stage === stage
          : lane === "status" || !inactiveStages.includes(c.stage)) &&
      (!query || (c.name + c.product).includes(query)) &&
      (!route || c.route === route) &&
      (!owner || c.owner === owner),
  );
  // 필터로 목록이 줄어도 마지막 페이지를 넘지 않는다(antd Table과 같다).
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const rows = visible.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  return (
    <>
      <div className="row section-gap">
        <div>
          <h1>기업 관리</h1>
          <span className="muted">
            수집 → 리스트업 → 메시지 초안·확정 → 상태 관리
          </span>
        </div>
        <div className="row">
          <AppTag>{cycle.name}</AppTag>
          <Button onClick={() => onSearch(true)}>새 수주 차수 시작</Button>
          <Button type="primary" onClick={() => onSearch(false)}>
            + 새 기업 탐색
          </Button>
        </div>
      </div>
      <section className="surface">
        <Tabs
          value={lane}
          onValueChange={(v) => {
            setLane(v);
            setStage("all");
            setPage(1);
          }}
        >
          <TabsList>
            {[
              ["all", "전체"],
              ["list", "리스트업"],
              ["message", "메시지 초안·확정"],
              ["status", "상태 관리"],
            ].map(([key, label]) => (
              <TabsTrigger key={key} value={key}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Tabs
          value={stage}
          onValueChange={(v) => {
            setStage(v);
            setPage(1);
          }}
        >
          <TabsList>
            {[
              ["all", "전체"],
              ["기업 검토", "검토 필요"],
              ["관계자 선택", "관계자 선택"],
              ["초안 검토", "초안 검토"],
              ["발송 준비", "발송 준비"],
              ["응답 확인", "응답 확인"],
              ["inactive", "건너뛰기·제외"],
            ].map(([key, label]) => (
              <TabsTrigger key={key} value={key}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="filters">
          <InputGroup>
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              aria-label="기업 검색"
              placeholder="기업명·서비스명 검색"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
            {query && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label="검색어 지우기"
                  onClick={() => {
                    setQuery("");
                    setPage(1);
                  }}
                >
                  <XIcon />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <FilterSelect
            label="컨택 경로"
            placeholder="컨택 경로 전체"
            value={route}
            options={routes}
            onChange={(v) => {
              setRoute(v);
              setPage(1);
            }}
          />
          <FilterSelect
            label="담당자"
            placeholder="담당자"
            value={owner}
            options={["재욱", "민준"]}
            onChange={(v) => {
              setOwner(v);
              setPage(1);
            }}
          />
          <Button
            onClick={() => {
              setQuery("");
              setRoute(undefined);
              setOwner(undefined);
              setStage("all");
              setLane("all");
              setPage(1);
            }}
          >
            초기화
          </Button>
        </div>
        <WorkspaceTable
          caption="기업 목록"
          className="min-w-[850px]"
          empty={!visible.length}
          emptyTitle="조건에 맞는 기업이 없습니다."
          columns={[
            { key: "company", label: "기업" },
            { key: "route", label: "컨택 경로" },
            { key: "next", label: "다음 할 일" },
            { key: "last", label: "최근 발송" },
            { key: "owner", label: "담당자" },
            { key: "action", label: "" },
          ]}
        >
          {rows.map((c) => (
            <TableRow key={c.id}>
              <TableCell>
                <Button type="link" onClick={() => onOpen(c)}>
                  {c.name}
                </Button>
                <div className="meta">
                  {c.domain} · {c.product}
                </div>
              </TableCell>
              <TableCell>{c.route}</TableCell>
              <TableCell>
                <Status company={c} cycleId={cycle.id} />
                {c.lastSentCycleId === cycle.id && (
                  <div className="meta">이번 차수 추가 컨택 불가</div>
                )}
              </TableCell>
              <TableCell>{c.lastLabel || "—"}</TableCell>
              <TableCell>{c.owner}</TableCell>
              <TableCell>
                <Button onClick={() => onOpen(c)}>요약 보기</Button>
              </TableCell>
            </TableRow>
          ))}
        </WorkspaceTable>
        <DataTablePagination
          summary={`총 ${visible.length}개`}
          canPrevious={current > 1}
          canNext={current < pages}
          onPrevious={() => setPage(current - 1)}
          onNext={() => setPage(current + 1)}
        />
      </section>
      <p className="meta">
        가상 데이터 · 실제 발송 없음 · 이 브라우저에만 저장됩니다.
      </p>
    </>
  );
}
