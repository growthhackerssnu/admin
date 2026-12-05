import { toast } from "sonner";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { AppButton as Button } from "@/components/ui/app-button";
import { Input } from "@/components/ui/input";
import { useState } from "react";
import { PersonLink } from "../lib/PersonLink";
import { PublicBlocks } from "../projects/components/PublicBlocks";
import { reviewProjectRequest, type ProjectRequest } from "./api";
import { stamp, type PublicProject } from "./content";

// 프로젝트 앱에서 참여자가 올린 공개 소개 작성·수정 요청(대기 중인 것만). 승인하면 서버가 바로
// 공개 소개 목록에 넣고, onApproved로 이 화면의 편집 중인 목록에도 같은 레코드를 넣는다
// (안 그러면 다음 '저장'이 옛 목록으로 승인한 내용을 덮는다).
export function ProjectRequests({
  requests,
  onReviewed,
  onApproved,
}: {
  requests: ProjectRequest[];
  onReviewed: (request: ProjectRequest) => void;
  onApproved: (record: PublicProject) => void;
}) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string>();
  const pending = requests.filter((r) => r.status === "pending");

  async function review(request: ProjectRequest, action: "approve" | "reject") {
    setBusy(request.id);
    try {
      const done = await reviewProjectRequest(request.id, action, notes[request.id]?.trim() || undefined);
      onReviewed(done);
      if (action === "approve") onApproved(done.record);
      toast.success(action === "approve" ? "승인했습니다. 초안에 들어갔고, 공개하면 홈페이지와 프로젝트 앱에 보입니다." : "반려했습니다.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "처리하지 못했습니다.");
    } finally {
      setBusy(undefined);
    }
  }

  if (pending.length === 0) return <p className="pr-hint">대기 중인 요청이 없어요.</p>;
  return (
    <Accordion type="multiple" className="pr-projects">
      {pending.map((request) => (
        <AccordionItem key={request.id} value={request.id}>
          <AccordionTrigger className="py-2">
            <span className="pr-request-head">
              {/* 기업 로고(공개 소개 썸네일) — 어느 프로젝트인지 한눈에. 없으면 자리 없이 이름만. */}
              {request.record.thumbnailUrl && <img className="pr-request-logo" src={request.record.thumbnailUrl} alt="" />}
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
            <div className="pr-group">
              <div className="notion-body">
                {request.record.headline.join(" ") && <strong>{request.record.headline.join(" ")}</strong>}
                {request.record.thumbnailUrl && <img className="pr-image-preview" src={request.record.thumbnailUrl} alt="" />}
                <PublicBlocks blocks={request.record.blocks} />
              </div>
              <Input
                className="h-8"
                placeholder="반려 사유 (선택)"
                value={notes[request.id] ?? ""}
                onChange={(e) => setNotes({ ...notes, [request.id]: e.target.value })}
              />
              <div className="pr-list__tools">
                <span />
                <Button size="small" danger disabled={!!busy} loading={busy === request.id} onClick={() => void review(request, "reject")}>
                  반려
                </Button>
                <Button size="small" type="primary" disabled={!!busy} loading={busy === request.id} onClick={() => void review(request, "approve")}>
                  승인
                </Button>
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
