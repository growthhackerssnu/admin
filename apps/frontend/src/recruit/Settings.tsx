import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Trash2Icon } from "lucide-react";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { useConfirmation } from "@/components/ui/confirmation-dialog";
import { Input } from "@/components/ui/input";
import { LiveNumber } from "@/components/ui/live-number";
import { PageHeader } from "@/components/ui/page-header";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LoadingScreen } from "../lib/LoadingScreen";
import { useSession } from "../lib/useSession";
import { ApiClientError, getRecruitBoard, purgeRecruit, saveRecruitSetting, type RecruitBoard, type RecruitCriterion, type RecruitSetting } from "../hr/lib/api";
import { CriteriaEditor, type CriterionDraft } from "./CriteriaEditor";
import { DriveLinks } from "./DriveLinks";
import { InterviewDocs, QuestData } from "./InterviewDocs";
import { InviteMailEditor } from "./InviteMailEditor";
import "./recruit.css";

// /hr/settings — HR 설정(관리자·HR 팀장, roleNav TEAM_APPS.hrSettings). 탭은 주소의 ?section=에 남는다.
// 설정은 늘 지금 모집하는 기수(운영 기수 + 1)에 저장된다. 기수를 고르는 것은 기록 삭제뿐이다.

export const SECTIONS = [
  { value: "recruiting", label: "모집 설정" },
  { value: "document", label: "서류 평가 항목" },
  { value: "interview", label: "면접 평가 항목" },
  { value: "script", label: "면접 대본·자료" },
  { value: "quest", label: "퀘스트 데이터" },
  { value: "drive", label: "드라이브 연결" },
  { value: "invite", label: "Slack 초대 메일" },
  { value: "purge", label: "기록 삭제" },
] as const;
type Section = (typeof SECTIONS)[number]["value"];
export const sectionOf = (value: string | null): Section => SECTIONS.find((s) => s.value === value)?.value ?? "recruiting";

const errorText = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);

export default function HrSettings() {
  const role = useAppRole();
  const token = useSession()?.access_token;
  const [params, setParams] = useSearchParams();
  const [board, setBoard] = useState<RecruitBoard>();
  const [error, setError] = useState<string>();
  const load = () => {
    if (token) getRecruitBoard(token).then(setBoard, (e) => setError(errorText(e, "설정을 불러오지 못했어요.")));
  };
  useEffect(load, [token]);

  if (!error && (!board || !token)) return <LoadingScreen />;
  return (
    <AppShell role={role} current="hrSettings">
      <main className="recruit-page">
        <PageHeader eyebrow="HR" title="HR 설정" />
        {error && <p className="recruit-error">{error}</p>}
        {board && token && (
          <Tabs className="hr-settings" value={sectionOf(params.get("section"))} onValueChange={(section) => setParams({ section }, { replace: true })}>
            <TabsList aria-label="설정 구역">
              {SECTIONS.map((s) => (
                <TabsTrigger key={s.value} value={s.value}>
                  {s.label}
                </TabsTrigger>
              ))}
            </TabsList>
            {/* 탭을 옮겨도 쓰던 내용이 남도록 모두 마운트해 두고 숨기기만 한다(recruit.css .hr-settings). */}
            {SECTIONS.map(({ value }) => (
              <TabsContent key={value} value={value} forceMount>
                {value === "recruiting" ? (
                  <RecruitingPane token={token} setting={board.setting} onSaved={load} />
                ) : value === "document" || value === "interview" ? (
                  <CriteriaPane token={token} setting={board.setting} stage={value} onSaved={load} />
                ) : value === "script" ? (
                  <InterviewDocs key={board.setting.interviewScript.length} board={board} token={token} canEdit={board.canEditSettings} onSaved={load} />
                ) : value === "quest" ? (
                  <QuestData board={board} token={token} canEdit={board.canEditSettings} onSaved={load} />
                ) : value === "drive" ? (
                  <DriveLinks board={board} token={token} canEdit={board.canEditSettings} onSaved={load} />
                ) : value === "invite" ? (
                  <InviteMailEditor token={token} />
                ) : (
                  <PurgePane token={token} current={board} onPurged={load} />
                )}
              </TabsContent>
            ))}
          </Tabs>
        )}
      </main>
    </AppShell>
  );
}

/** 모집 설정은 한 번에 저장하는 API라, 이 탭에서 바꾼 것만 지금 값에 얹어 보낸다. */
function useSaveSetting(token: string, setting: RecruitSetting, onSaved: () => void) {
  const [saving, setSaving] = useState(false);
  async function save(patch: Partial<RecruitSetting>) {
    const { documentWeight, interviewCount, scorePassCount, totalSelect, documentCriteria, interviewCriteria } = { ...setting, ...patch };
    setSaving(true);
    try {
      await saveRecruitSetting({ documentWeight, interviewCount, scorePassCount, totalSelect, documentCriteria, interviewCriteria }, token);
      toast.success("저장했어요.");
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "설정을 저장하지 못했어요."));
    } finally {
      setSaving(false);
    }
  }
  return { saving, save };
}

// 저장된 값이 바뀔 때만 다시 채운다(다른 탭에서 저장해도 쓰던 내용이 남게).
function useDraft<T>(stored: T) {
  const [draft, setDraft] = useState(stored);
  const key = JSON.stringify(stored);
  useEffect(() => setDraft(stored), [key]);
  return [draft, setDraft, JSON.stringify(draft) !== key] as const;
}

const text = (value: number | null) => (value === null ? "" : String(value));
const count = (value: string) => (value.trim() === "" ? null : Math.round(Number(value)));
const isInt = (value: string, min: number, max: number) => /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max;

function NumberField({ label, value, onChange, suffix }: { label: string; value: string; onChange: (v: string) => void; suffix: string }) {
  return (
    <label>
      {label}
      <span className="recruit-settings__number">
        <Input type="text" inputMode="numeric" value={value} onChange={(event) => onChange(event.target.value.replace(/[^0-9]/g, ""))} />
        <span className="recruit-sub">{suffix}</span>
      </span>
    </label>
  );
}

function SaveBar({ onSave, saving, disabled }: { onSave: () => void; saving: boolean; disabled: boolean }) {
  return (
    <div className="recruit-settings__head">
      <Button type="primary" onClick={onSave} disabled={saving || disabled}>
        저장
      </Button>
    </div>
  );
}

function RecruitingPane({ token, setting, onSaved }: { token: string; setting: RecruitSetting; onSaved: () => void }) {
  const { saving, save } = useSaveSetting(token, setting, onSaved);
  // 숫자 칸은 글자로 들고 있는다(Number로 바로 바꾸면 지운 칸이 0이 돼 "60"을 치면 "060"이 된다).
  const [draft, setDraft, dirty] = useDraft({
    documentWeight: String(setting.documentWeight),
    interviewCount: text(setting.interviewCount),
    scorePassCount: text(setting.scorePassCount),
    totalSelect: text(setting.totalSelect),
  });
  const weightOk = isInt(draft.documentWeight, 0, 100);
  const field = (key: keyof typeof draft) => ({ value: draft[key], onChange: (v: string) => setDraft({ ...draft, [key]: v }) });
  return (
    <div className="recruit-settings">
      <SaveBar
        saving={saving}
        disabled={!dirty || !weightOk}
        onSave={() =>
          void save({
            documentWeight: Number(draft.documentWeight),
            interviewCount: count(draft.interviewCount),
            scorePassCount: count(draft.scorePassCount),
            totalSelect: count(draft.totalSelect),
          })
        }
      />
      <div className="recruit-settings__row">
        <NumberField label="서류 비중" suffix="%" {...field("documentWeight")} />
        <label>
          면접 비중
          <span className="recruit-settings__number recruit-settings__auto">{weightOk ? `${100 - Number(draft.documentWeight)}%` : "–"}</span>
        </label>
      </div>
      <div className="recruit-settings__row recruit-settings__row--3">
        <NumberField label="면접 볼 인원 (전형별)" suffix="명" {...field("interviewCount")} />
        <NumberField label="점수로 합격 (전형별 상위)" suffix="명" {...field("scorePassCount")} />
        <NumberField label="총 선발 (전형별)" suffix="명" {...field("totalSelect")} />
      </div>
    </div>
  );
}

const toDraft = (c: RecruitCriterion): CriterionDraft => ({
  id: c.id,
  name: c.name,
  max: String(c.max),
  track: c.track ?? null,
  category: c.category ?? "",
  group: c.group ?? "",
  rule: c.rule ?? "",
});

function CriteriaPane({ token, setting, stage, onSaved }: { token: string; setting: RecruitSetting; stage: "document" | "interview"; onSaved: () => void }) {
  const { saving, save } = useSaveSetting(token, setting, onSaved);
  const field = stage === "document" ? "documentCriteria" : "interviewCriteria";
  const [draft, setDraft, dirty] = useDraft(setting[field].map(toDraft));
  const ok = draft.every((c) => c.name.trim() && Number(c.max) > 0 && Number(c.max) <= 1000);
  return (
    <div className="recruit-settings">
      <SaveBar
        saving={saving}
        disabled={!dirty || !ok}
        onSave={() => void save({ [field]: draft.map((c) => ({ ...c, name: c.name.trim(), max: Number(c.max), category: c.category.trim(), group: c.group.trim() })) })}
      />
      <CriteriaEditor
        label={stage === "document" ? "서류" : "면접"}
        value={draft}
        onChange={setDraft}
        ruleHint={stage === "document" ? "채점 규칙" : "채점 규칙 (예: ~까지 말하면 3점, 재질문으로 보충하면 -1)"}
      />
    </div>
  );
}

/** 기수를 골라 그 기수의 지원 기록을 모두 지운다. */
function PurgePane({ token, current, onPurged }: { token: string; current: RecruitBoard; onPurged: () => void }) {
  const { confirm, dialog } = useConfirmation();
  const [cohort, setCohort] = useState(current.setting.cohort);
  const [other, setOther] = useState<RecruitBoard>();
  const [busy, setBusy] = useState(false);
  const loadOther = (n: number) => getRecruitBoard(token, n).then(setOther, (e) => void toast.error(errorText(e, "지원자 목록을 불러오지 못했어요.")));
  useEffect(() => {
    if (cohort !== current.setting.cohort) void loadOther(cohort);
  }, [cohort]);
  const board = cohort === current.setting.cohort ? current : other?.setting.cohort === cohort ? other : undefined;
  const people = board?.applicants.length ?? 0;
  const cohorts = [...new Set([current.setting.cohort, ...current.cohorts])].sort((a, b) => b - a);

  async function purge() {
    const ok = await confirm({
      title: `${cohort}기 리크루팅 기록을 모두 삭제할까요?`,
      description: `지원자 ${people}명의 지원 메일, 첨부 파일, 서류·면접 점수, 면접 일정, 최종 결정을 모두 지워요. 되돌릴 수 없어요. 평가 항목·비중 설정은 남겨요.`,
      okText: "모두 삭제",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const result = await purgeRecruit(cohort, token);
      toast.success(`지원자 ${result.applicants}명, 파일 ${result.files}개를 삭제했어요.`);
      if (cohort === current.setting.cohort) onPurged();
      else await loadOther(cohort);
    } catch (e) {
      toast.error(errorText(e, "삭제하지 못했어요."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hr-settings__purge">
      <Select value={String(cohort)} onValueChange={(v) => setCohort(Number(v))} disabled={busy}>
        <SelectTrigger aria-label="기수">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {cohorts.map((c) => (
            <SelectItem key={c} value={String(c)}>
              {c}기
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span>지원자 {board ? <LiveNumber value={people} /> : "–"}명</span>
      <Button danger onClick={() => void purge()} disabled={busy || !people || !board?.canPurge}>
        <Trash2Icon className="size-4" aria-hidden /> 기록 모두 삭제
      </Button>
      {dialog}
    </div>
  );
}
