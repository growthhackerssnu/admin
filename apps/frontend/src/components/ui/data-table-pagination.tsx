import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "./button";
import { Pagination, PaginationContent, PaginationItem } from "./pagination";
import "./workspace-data.css";

/** No page numbers: compatible with both offset pages and server cursors. */
export function DataTablePagination({
  summary,
  canPrevious,
  canNext,
  pending = false,
  onPrevious,
  onNext,
  compact = false,
}: {
  summary: string;
  canPrevious: boolean;
  canNext: boolean;
  pending?: boolean;
  onPrevious: () => void;
  onNext: () => void;
  /** 표 위 검색줄 오른쪽 끝에 두는 작은 꼴: "1–15 ‹ ›"(Gmail처럼). */
  compact?: boolean;
}) {
  if (compact)
    return (
      <nav className="ds-data-pagination ds-data-pagination--compact" aria-label="목록 페이지 이동">
        <span aria-live="polite">{summary}</span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="이전 페이지" disabled={pending || !canPrevious} onClick={onPrevious}>
          <ChevronLeftIcon aria-hidden />
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="다음 페이지" disabled={pending || !canNext} onClick={onNext}>
          <ChevronRightIcon aria-hidden />
        </Button>
      </nav>
    );
  return (
    <footer className="ds-data-pagination">
      <span aria-live="polite">{summary}</span>
      <Pagination aria-label="목록 페이지 이동">
        <PaginationContent>
          <PaginationItem>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending || !canPrevious}
              onClick={onPrevious}
            >
              이전
            </Button>
          </PaginationItem>
          <PaginationItem>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending || !canNext}
              onClick={onNext}
            >
              다음
            </Button>
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </footer>
  );
}
