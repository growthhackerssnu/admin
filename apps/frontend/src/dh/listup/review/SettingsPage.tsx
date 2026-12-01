import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { PageHeader } from "@/components/ui/page-header";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { AutoExcludedPanel, type AutoExcludedRepository } from "./AutoExcludedPage";
import "@/design-system/globals.css";
import "@/design-system/workspace.css";
import { AcquisitionQuarterSettings } from "./AcquisitionQuarterSettings";
import type { AssignmentMember, OperationsSummary } from "./liveRepository";
import { MessageTemplateSettings } from "./MessageTemplateSettings";
import type { MessageTemplateData } from "./messageTemplates";
import { QueueAssignmentSettings } from "./QueueAssignmentSettings";
import type { SettingsRepository } from "./settingsRepository";
import "./operations.css";
import { SalesSettingsForm } from "../../sales/SalesSettingsForm";

export const settingsSections = [
  { value: "quarter", label: "수주 분기" },
  { value: "sales", label: "수주 관리" },
  { value: "queue", label: "검토 큐와 배정" },
  { value: "templates", label: "메일 양식" },
  { value: "excluded", label: "자동 제외된 기업" },
] as const;
type SectionValue = (typeof settingsSections)[number]["value"];
export const settingsSection = (value: string | null): SectionValue =>
  settingsSections.find((item) => item.value === value)?.value ?? "quarter";

const message = (failure: unknown, fallback: string) =>
  failure instanceof Error && failure.message ? failure.message : fallback;



/** 대외협력 설정. 관리자와 대외협력 팀장만 내용을 본다(서버의 canManage 기준). */
export function SettingsPage({
  repository,
  excluded,
}: {
  repository: SettingsRepository;
  /** 자동 제외된 기업 탭(대협 팀원 누구나). 샘플 화면은 없을 수 있다. */
  excluded?: AutoExcludedRepository;
}) {
  const role = useAppRole();
  const [params, setParams] = useSearchParams();
  const section = settingsSection(params.get("section"));
  const [operations, setOperations] = useState<{
    summary: OperationsSummary;
    members: AssignmentMember[];
  } | null>(null);
  const [error, setError] = useState("");
  const [templateData, setTemplateData] = useState<MessageTemplateData | null>(
    null,
  );
  const [templateError, setTemplateError] = useState("");
  const reloadOperations = useCallback(async () => {
    setOperations(await repository.loadOperations());
  }, [repository]);
  const reloadTemplates = useCallback(async () => {
    setTemplateData(await repository.messageTemplates.load());
  }, [repository]);
  const loadTemplates = useCallback(() => {
    setTemplateError("");
    void reloadTemplates().catch((failure) =>
      setTemplateError(message(failure, "메일 양식을 불러오지 못했습니다.")),
    );
  }, [reloadTemplates]);
  useEffect(() => {
    void reloadOperations().catch((failure) =>
      setError(message(failure, "설정을 불러오지 못했습니다.")),
    );
  }, [reloadOperations]);
  const canManage = operations?.summary.canManage === true;
  useEffect(() => {
    if (canManage) loadTemplates();
  }, [canManage, loadTemplates]);

  const templateFallback = templateError ? (
    <WorkspaceError message={templateError} onRetry={loadTemplates} />
  ) : (
    <p className="uw-ops-loading" role="status">
      <Spinner /> 메일 양식을 불러오는 중…
    </p>
  );
  return (
    <AppShell role={role} current="dhSettings">
    <main className="uw-ops uw-settings">
        <PageHeader
          eyebrow="대외협력"
          title="대협 설정"
          subtitle="수주 분기, 수주 관리 목표·킥오프, 검토 큐와 배정, 메일 양식, 자동 제외된 기업을 관리합니다."
        />
        {error && (
          <WorkspaceError
            message={error}
            onRetry={() => {
              setError("");
              void reloadOperations().catch((failure) =>
                setError(message(failure, "설정을 불러오지 못했습니다.")),
              );
            }}
          />
        )}
        {!operations ? (
          !error && (
            <p className="uw-ops-loading" role="status">
              <Spinner /> 설정을 불러오는 중…
            </p>
          )
        ) : !canManage ? (
          // 팀원: 설정은 팀장·관리자 몫이라 자동 제외된 기업만 본다.
          excluded ? (
            <AutoExcludedPanel repository={excluded} />
          ) : (
            <p className="hw-muted">수주 분기·배정·메일 양식 설정은 대외협력 팀장과 관리자가 관리합니다.</p>
          )
        ) : (
          <Tabs
            className="uw-settings-tabs"
            value={section}
            onValueChange={(value) => {
              const next = new URLSearchParams(params);
              next.set("section", value);
              setParams(next, { replace: true });
            }}
          >
            <TabsList aria-label="설정 구역">
              {settingsSections.map((item) => (
                <TabsTrigger key={item.value} value={item.value}>
                  {item.label}
                </TabsTrigger>
              ))}
            </TabsList>
            {/* 구역을 옮겨도 입력 중인 내용이 남도록 모두 마운트해 두고 숨기기만 한다. */}
            <TabsContent value="quarter" forceMount>
              <div className="uw-settings-panel">
                <AcquisitionQuarterSettings api={repository.acquisitionQuarters} />
              </div>
            </TabsContent>
            <TabsContent value="sales" forceMount>
              <div className="uw-settings-panel">
                {repository.sales ? (
                  <SalesSettingsForm api={repository.sales} />
                ) : (
                  <p className="hw-muted">샘플 화면에서는 수주 관리 설정을 불러오지 않습니다.</p>
                )}
              </div>
            </TabsContent>
            <TabsContent value="queue" forceMount>
              <QueueAssignmentSettings
                repository={repository}
                summary={operations.summary}
                members={operations.members}
                reload={reloadOperations}
              />
            </TabsContent>
            <TabsContent value="templates" forceMount>
              {templateData ? (
                <MessageTemplateSettings
                  store={repository.messageTemplates}
                  data={templateData}
                  onChange={setTemplateData}
                  reload={reloadTemplates}
                />
              ) : (
                templateFallback
              )}
            </TabsContent>
            <TabsContent value="excluded">
              {excluded ? (
                <AutoExcludedPanel repository={excluded} />
              ) : (
                <p className="hw-muted">샘플 화면에서는 자동 제외 목록을 불러오지 않습니다.</p>
              )}
            </TabsContent>
          </Tabs>
        )}
    </main>
    </AppShell>
  );
}
