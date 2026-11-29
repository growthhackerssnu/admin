import type { AcquisitionQuarterApi } from "./acquisitionQuarter";
import type {
  AssignmentInput,
  AssignmentMember,
  AssignmentPreview,
  OperationsSummary,
} from "./liveRepository";
import type { MessageTemplateStore } from "./messageTemplates";
import type { NotionPipelineStatus } from "./crm";

/** 설정 페이지가 쓰는 호출만 모은 것. 실서버 저장소와 샘플 저장소가 같이 맞춘다. */
export interface SettingsRepository {
  readonly acquisitionQuarters: AcquisitionQuarterApi;
  readonly messageTemplates: MessageTemplateStore;
  /** 노션 "프로젝트 수주 현황" DB 연결 상태. 샘플 저장소는 비워 둔다. */
  notionPipelineStatus?(fresh?: boolean): Promise<NotionPipelineStatus>;
  loadOperations(): Promise<{
    summary: OperationsSummary;
    members: AssignmentMember[];
  }>;
  setIntake(
    paused: boolean,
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
