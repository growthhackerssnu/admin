import type { AcquisitionQuarterApi } from "./acquisitionQuarter";
import type {
  AssignmentInput,
  AssignmentMember,
  AssignmentPreview,
  OperationsSummary,
  PipelinePatch,
  QueueItem,
  QueueItemKind,
} from "./liveRepository";
import type { Candidate } from "./contracts";
import type { MessageTemplateStore } from "./messageTemplates";
import type { NotionPipelineStatus } from "./crm";
import type { SalesSettings } from "../../sales/salesApi";

/** 설정 페이지가 쓰는 호출만 모은 것. 실서버 저장소와 샘플 저장소가 같이 맞춘다. */
export interface SettingsRepository {
  readonly acquisitionQuarters: AcquisitionQuarterApi;
  readonly messageTemplates: MessageTemplateStore;
  /** 노션 "프로젝트 수주 현황" DB 연결 상태. 샘플 저장소는 비워 둔다. */
  notionPipelineStatus?(fresh?: boolean): Promise<NotionPipelineStatus>;
  /** 수주 관리 설정(팔로업 간격·시즌 목표·킥오프). 샘플 저장소는 비워 둔다. */
  readonly sales?: { settings(): Promise<SalesSettings>; saveSettings(value: SalesSettings): Promise<SalesSettings> };
  /** 검토 큐 숫자 뒤의 목록과 한 기업의 상세(사전조사). 샘플 저장소는 비워 둔다 — 그땐 숫자를 누를 수 없다. */
  loadQueueItems?(kind: QueueItemKind): Promise<QueueItem[]>;
  loadCandidate?(id: string): Promise<Candidate>;
  retryResearchErrors?(): Promise<{ requeued: number; skipped: number }>;
  loadOperations(): Promise<{
    summary: OperationsSummary;
    members: AssignmentMember[];
  }>;
  setPipeline(
    patch: PipelinePatch,
    expectedVersion: number,
    key: string,
  ): Promise<unknown>;
  previewAssignment(input: AssignmentInput): Promise<AssignmentPreview>;
  confirmAssignment(
    preview: AssignmentPreview,
    memberIds: string[],
    key: string,
  ): Promise<unknown>;
}
