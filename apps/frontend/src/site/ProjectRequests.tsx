import { toast } from "sonner";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { AppButton as Button } from "@/components/ui/app-button";
import { Input } from "@/components/ui/input";
import { useMemo, useState } from "react";
import { SearchIcon } from "lucide-react";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { EditRequestStatusTag } from "../hr/components/EditRequestStatusTag";
import { PersonLink } from "../lib/PersonLink";
import { PublicBlocks } from "../projects/components/PublicBlocks";
import {
  editProjectRequest,
  introImageUploader,
  requestVersion,
  reviewProjectRequest,
  type ProjectRequest,
} from "./api";
import { stamp, type PublicProject } from "./content";
import { IntroPreview } from "./IntroPreview";
import { PublicProjectFields, publicProjectProblems } from "./ProjectsEditor";
import { withFixedPm } from "./publicIntro";

// 프로젝트 앱에서 참여자가 올린 공개 소개 작성·수정 요청. 프로필 변경 탭(AdminQueue)처럼 상태별로 거르고
// 요청자 이름으로 찾는다. 승인·반려는 대기 중인 것만. 승인하면 서버가 바로
// 공개 소개 목록에 넣고, onApproved로 이 화면의 편집 중인 목록에도 같은 레코드를 넣는다
// (안 그러면 다음 '저장'이 옛 목록으로 승인한 내용을 덮는다). 승인·반려 버튼은 canReview(관리자·PR 팀장)에게만.
// 대기 중인 요청의 내용은 이 화면을 보는 PR팀 누구나 고칠 수 있다(편집).
export function ProjectRequests({
  requests,
  canReview,
  onChanged,
  onApproved,
}: {
  requests: ProjectRequest[];
  canReview: boolean;
  onChanged: (request: ProjectRequest) => void;
  onApproved: (record: PublicProject) => void;
}) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string>();
  const [statusFilter, setStatusFilter] = useState<
    "all" | ProjectRequest["status"]
  >("pending");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<string>();
  const counts = useMemo(() => {
    const base = { all: requests.length, pending: 0, approved: 0, rejected: 0 };
    for (const r of requests) base[r.status]++;
    return base;
  }, [requests]);
  const shown = requests.filter(
    (r) =>
      (statusFilter === "all" || r.status === statusFilter) &&
      (!search.trim() || r.requestedBy.includes(search.trim())),
  );

  async function review(request: ProjectRequest, action: "approve" | "reject") {
    setBusy(request.id);
    try {
      const done = await reviewProjectRequest(
        request.id,
        action,
        notes[request.id]?.trim() || undefined,
        action === "approve" ? requestVersion(request) : undefined,
      );
      onChanged(done);
      if (action === "approve") onApproved(done.record);
      toast.success(
        action === "approve"
          ? "승인했어요. 홈페이지와 프로젝트 앱에 바로 보여요."
          : "반려했어요.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "처리하지 못했어요.");
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <>
      <div className="filters">
        <ToggleGroup
          type="single"
          variant="outline"
          value={statusFilter}
          onValueChange={(v) => v && setStatusFilter(v as typeof statusFilter)}
        >
          <ToggleGroupItem value="all">전체 ({counts.all})</ToggleGroupItem>
          <ToggleGroupItem value="pending">
            대기중 ({counts.pending})
          </ToggleGroupItem>
          <ToggleGroupItem value="approved">
            승인됨 ({counts.approved})
          </ToggleGroupItem>
          <ToggleGroupItem value="rejected">
            반려됨 ({counts.rejected})
          </ToggleGroupItem>
        </ToggleGroup>
        <InputGroup>
          <InputGroupInput
            type="search"
            placeholder="요청자 이름 검색"
            aria-label="요청자 이름 검색"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
        </InputGroup>
      </div>
      {shown.length === 0 ? (
        <Empty style={{ marginTop: 48 }}>
          <EmptyHeader>
            <EmptyTitle>조건에 맞는 요청이 없어요</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <Accordion type="multiple" className="pr-projects">
          {shown.map((request) => (
            <AccordionItem key={request.id} value={request.id}>
              <AccordionTrigger className="py-2">
                <span className="pr-request-head">
                  {/* 기업 로고(공개 소개 썸네일) — 어느 프로젝트인지 한눈에. 없으면 자리 없이 이름만. */}
                  {request.record.thumbnailUrl && (
                    <img
                      className="pr-request-logo"
                      src={request.record.thumbnailUrl}
                      alt=""
                    />
                  )}
                  <EditRequestStatusTag status={request.status} />
                  {request.record.label || "(이름 없음)"}{" "}
                  <small className="pr-hint">
                    <PersonLink
                      avatar
                      name={request.requestedBy}
                      personId={request.requestedByPersonId}
                      photo={request.requestedByPhoto}
                    />{" "}
                    · {stamp(request.requestedAt)}
                  </small>
                </span>
              </AccordionTrigger>
              <AccordionContent>
                {editing === request.id && request.status === "pending" ? (
                  <RequestEditor
                    request={request}
                    onClose={() => setEditing(undefined)}
                    onSaved={onChanged}
                  />
                ) : (
                  <div className="pr-group">
                    <div className="notion-body">
                      {request.record.headline.join(" ") && (
                        <strong>{request.record.headline.join(" ")}</strong>
                      )}
                      {request.record.thumbnailUrl && (
                        <img
                          className="pr-image-preview"
                          src={request.record.thumbnailUrl}
                          alt=""
                        />
                      )}
                      <PublicBlocks blocks={request.record.blocks} />
                    </div>
                    {request.status !== "pending" && (
                      <p className="pr-hint">
                        {request.status === "approved" ? "승인" : "반려"}
                        {request.reviewedBy && ` · ${request.reviewedBy}`}
                        {request.reviewedAt &&
                          ` · ${stamp(request.reviewedAt)}`}
                        {request.note && ` · ${request.note}`}
                      </p>
                    )}
                    {request.editedBy && (
                      <p className="pr-hint">
                        {request.editedBy} 수정
                        {request.editedAt && ` · ${stamp(request.editedAt)}`}
                      </p>
                    )}
                    {request.status === "pending" && (
                      <>
                        {canReview && (
                          <Input
                            className="h-8"
                            placeholder="반려 사유 (선택)"
                            value={notes[request.id] ?? ""}
                            onChange={(e) =>
                              setNotes({
                                ...notes,
                                [request.id]: e.target.value,
                              })
                            }
                          />
                        )}
                        <div className="pr-list__tools">
                          <span />
                          <Button
                            size="small"
                            disabled={!!busy}
                            onClick={() => setEditing(request.id)}
                          >
                            편집
                          </Button>
                          {canReview && (
                            <>
                              <Button
                                size="small"
                                danger
                                disabled={!!busy}
                                loading={busy === request.id}
                                onClick={() => void review(request, "reject")}
                              >
                                반려
                              </Button>
                              <Button
                                size="small"
                                type="primary"
                                disabled={!!busy}
                                loading={busy === request.id}
                                onClick={() => void review(request, "approve")}
                              >
                                승인
                              </Button>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      )}
    </>
  );
}

// 대기 중인 요청의 내용 편집. 프로젝트 상세의 공개 소개 탭과 같은 양식과 미리보기를 쓴다.
function RequestEditor({
  request,
  onClose,
  onSaved,
}: {
  request: ProjectRequest;
  onClose: () => void;
  onSaved: (request: ProjectRequest) => void;
}) {
  const [draft, setDraft] = useState<PublicProject>(request.record);
  const [saving, setSaving] = useState(false);
  const [uploader] = useState(() => introImageUploader(request.notionPageId));
  const preview = useMemo(() => withFixedPm(draft), [draft]);

  async function save() {
    const [problem] = publicProjectProblems(draft);
    if (problem) return void toast.warning(problem);
    setSaving(true);
    try {
      onSaved(await editProjectRequest(request.id, draft, requestVersion(request)));
      toast.success("저장했어요.");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "저장하지 못했어요.");
      setSaving(false);
    }
  }

  return (
    <div className="pr-group">
      <div className="pr-list__tools">
        <span />
        <Button size="small" disabled={saving} onClick={onClose}>
          취소
        </Button>
        <Button
          size="small"
          type="primary"
          loading={saving}
          onClick={() => void save()}
        >
          저장
        </Button>
      </div>
      <div className="project-intro-split">
        <div className="project-intro-split__write">
          <PublicProjectFields
            record={draft}
            onChange={setDraft}
            upload={uploader}
          />
        </div>
        <IntroPreview record={preview} />
      </div>
    </div>
  );
}
