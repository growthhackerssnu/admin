import { useEffect, useMemo, useState } from "react";
import { App as AntApp, Input, Modal, Select, Switch } from "antd";
import { createProject, updateProject, type ProjectDetail } from "../api";
import { parseQuarterLabel, quarterChoices } from "../lib/quarters";
import { ProjectCreateForm } from "./ProjectCreateForm";
import { forgetProjectOptions, PeoplePicker, TagPicker, usePeople, useProjectOptions } from "./ChipPicker";

// 프로젝트 만들기 창(목록). 고치기는 상세 화면에서 칸마다 그 자리에서 한다(useProjectInlineItems). 서버에서 Notion 백서 페이지에 바로 쓰고(역반영)
// 대협 프로젝트 행·백서 캐시까지 맞춘다. 만들기 폼은 기업 관리 "협업 추가"와 같은 ProjectCreateForm이다.

export function ProjectCreateModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (notionPageId: string) => void;
}) {
  const { message } = AntApp.useApp();
  const [saving, setSaving] = useState(false);
  return (
    <Modal open title="프로젝트 만들기" footer={null} onCancel={saving ? undefined : onClose} width={640} destroyOnHidden>
      <ProjectCreateForm
        submitting={saving}
        onCancel={onClose}
        onSubmit={async (payload) => {
          setSaving(true);
          try {
            const result = await createProject(payload);
            if (result.templateCopied) message.success("프로젝트를 만들었습니다. Notion 백서 페이지도 생겼어요.");
            else message.warning("프로젝트를 만들었지만 백서 템플릿 본문은 복사하지 못했습니다. Notion에서 채워 주세요.");
            onCreated(result.notionPageId);
          } catch (e) {
            message.error(e instanceof Error ? e.message : "프로젝트를 만들지 못했습니다.");
          } finally {
            setSaving(false);
          }
        }}
      />
    </Modal>
  );
}

// 프로젝트 상세의 개요 칸을 그 자리에서 고친다(편집 버튼·창 없이). 칸마다 바꾸는 즉시 저장하고 Notion에도 반영한다.
// 값이 없는 칸(산업·기술 분류 등)도 빈 칸으로 보여 채울 수 있다. Descriptions의 items로 쓴다.
export function useProjectInlineItems({
  project,
  userId,
  onSaved,
}: {
  project: ProjectDetail;
  userId: string;
  /** 저장 뒤 서버 값으로 다시 읽는다(참여인원·분기는 서버가 정리한다). */
  onSaved: () => void;
}) {
  const { message } = AntApp.useApp();
  const people = usePeople();
  const options = useProjectOptions();
  const quarters = useMemo(() => quarterChoices(), []);
  const initial = useMemo(
    () => ({
      quarter: parseQuarterLabel(project.quarter)?.value,
      side: /-S\)\s*$/.test(project.title),
      oneLiner: project.oneLiner ?? "",
      industry: project.industry,
      technology: project.technology,
      pmIds: project.members.filter((m) => m.isPm).map((m) => m.notionPageId),
      memberIds: project.members.filter((m) => !m.isPm).map((m) => m.notionPageId),
    }),
    [project],
  );
  const [form, setForm] = useState(initial);
  useEffect(() => setForm(initial), [initial]);

  async function save(patch: Parameters<typeof updateProject>[2]) {
    try {
      await updateProject(project.notionPageId, userId, patch);
      if (patch.industry || patch.technology) forgetProjectOptions();
      message.success("저장했습니다. Notion에도 반영됐어요.");
      onSaved();
    } catch (e) {
      message.error(e instanceof Error ? e.message : "저장하지 못했습니다.");
      setForm(initial);
    }
  }
  const saveQuarter = (quarter: string | undefined, side: boolean) => {
    setForm((prev) => ({ ...prev, quarter, side }));
    const chosen = quarters.find((q) => q.value === quarter);
    if (chosen) void save({ year: chosen.year, quarter: chosen.quarter, side });
  };

  return [
    {
      key: "quarter",
      label: "분기",
      children: (
        <span className="project-inline-quarter">
          <Select
            size="small"
            value={form.quarter}
            placeholder="분기"
            onChange={(value) => saveQuarter(value, form.side)}
            options={quarters}
            style={{ width: 140 }}
          />
          <Switch size="small" checked={form.side} onChange={(side) => saveQuarter(form.quarter, side)} /> Side
        </span>
      ),
    },
    {
      key: "oneLiner",
      label: "한줄설명",
      children: (
        <Input
          variant="borderless"
          placeholder="한줄설명을 적으세요"
          value={form.oneLiner}
          maxLength={300}
          onChange={(e) => setForm((prev) => ({ ...prev, oneLiner: e.target.value }))}
          onBlur={() => {
            const text = form.oneLiner.trim();
            if (text && text !== initial.oneLiner) void save({ oneLiner: text });
          }}
          onPressEnter={(e) => (e.target as HTMLInputElement).blur()}
        />
      ),
    },
    {
      key: "industry",
      label: "산업 분류",
      children: (
        <TagPicker
          options={options.industry}
          value={form.industry}
          onChange={(industry) => {
            setForm((prev) => ({ ...prev, industry }));
            void save({ industry });
          }}
        />
      ),
    },
    {
      key: "technology",
      label: "기술분류",
      children: (
        <TagPicker
          options={options.technology}
          value={form.technology}
          onChange={(technology) => {
            setForm((prev) => ({ ...prev, technology }));
            void save({ technology });
          }}
        />
      ),
    },
    {
      key: "pm",
      label: "PM",
      children: (
        <PeoplePicker
          people={people}
          known={project.members}
          value={form.pmIds}
          onChange={(pmIds) => {
            setForm((prev) => ({ ...prev, pmIds }));
            void save({ pmIds, memberIds: form.memberIds });
          }}
        />
      ),
    },
    {
      key: "members",
      label: "참여인원",
      children: (
        <PeoplePicker
          people={people}
          known={project.members}
          value={form.memberIds}
          onChange={(memberIds) => {
            setForm((prev) => ({ ...prev, memberIds }));
            void save({ pmIds: form.pmIds, memberIds });
          }}
        />
      ),
    },
  ];
}
