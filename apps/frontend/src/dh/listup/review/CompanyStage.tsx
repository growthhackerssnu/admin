import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Spinner } from "@/components/ui/spinner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { pipelineStageLabel, pipelineStages, type HistoryRepository, type PipelineCard, type PipelineStage } from "./historyContracts";

const AUTO = "__auto";

/**
 * 기업 상세의 "기업 단계": 연락·결과·프로젝트·컨택 기록으로 계산한 단계와, 사람이 직접 옮긴 단계.
 * 예전 기업 단계 보드(전체 기업 보드)에서 카드를 끌어 하던 일을 여기서 한다. 새 기록이 생기면 기록 기준으로 돌아간다.
 */
export function CompanyStage({
  repository,
  companyId,
  refreshKey,
  onMoved,
}: {
  repository: HistoryRepository;
  companyId: string;
  refreshKey: number;
  onMoved: () => void;
}) {
  const [card, setCard] = useState<PipelineCard | null>();
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!repository.loadPipeline) return setCard(null);
    let active = true;
    setCard(undefined);
    void repository
      .loadPipeline({ query: "", owner: "all", industry: "all", focus: null, companyId })
      .then((b) => active && setCard(b.stages.flatMap((c) => c.cards).find((c) => c.id === companyId) ?? null))
      .catch(() => active && setCard(null));
    return () => {
      active = false;
    };
  }, [repository, companyId, refreshKey]);
  if (card === undefined) return <Spinner aria-label="불러오는 중" />;
  if (!card || !repository.movePipelineStage) return <span className="hw-muted">기록 없음</span>;
  const move = async (value: string) => {
    const stage = value === AUTO || value === card.autoStage ? null : (value as PipelineStage);
    const before = card;
    setCard({ ...card, stage: stage ?? card.autoStage, override: stage ? { setAt: new Date().toISOString(), setBy: null } : null });
    setPending(true);
    try {
      await repository.movePipelineStage!(companyId, stage);
      toast.success(`기업 단계를 ${pipelineStageLabel(stage ?? card.autoStage)}(으)로 ${stage ? "옮겼어요" : "되돌렸어요"}.`);
      onMoved();
    } catch (e) {
      setCard(before);
      toast.error(e instanceof Error ? e.message : "단계를 옮기지 못했습니다.");
    } finally {
      setPending(false);
    }
  };
  return (
    <span className="hw-stage">
      <Select value={card.stage} disabled={pending} onValueChange={(v) => void move(v)}>
        <SelectTrigger size="sm" aria-label="기업 단계" className="hw-stage-trigger">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="dw-select-content">
          {pipelineStages.map((s) => (
            <SelectItem key={s.value} value={s.value}>
              {s.label}
              {s.value === card.autoStage ? " (기록 기준)" : ""}
            </SelectItem>
          ))}
          {card.override && <SelectItem value={AUTO}>기록 기준으로 되돌리기</SelectItem>}
        </SelectContent>
      </Select>
      {card.override && (
        <span className="hw-muted" title="새 연락·결과 기록이나 프로젝트가 생기면 기록 기준 단계로 돌아가요.">
          직접 옮김 · 기록 기준 {pipelineStageLabel(card.autoStage)}
        </span>
      )}
    </span>
  );
}
