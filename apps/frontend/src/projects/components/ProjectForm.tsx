import { useMemo, useState } from "react";
import { App as AntApp, Form, Input, Modal, Select, Switch } from "antd";
import { createProject, updateProject, type ProjectDetail } from "../api";
import { parseQuarterLabel, quarterChoices } from "../lib/quarters";
import { ProjectCreateForm } from "./ProjectCreateForm";
import { forgetProjectOptions, PeoplePicker, TagPicker, usePeople, useProjectOptions } from "./ChipPicker";

// 프로젝트 만들기(목록)·고치기(상세) 창. 서버에서 Notion 백서 페이지에 바로 쓰고(역반영)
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

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((v) => b.includes(v));

export function ProjectEditModal({
  project,
  userId,
  onClose,
  onSaved,
}: {
  project: ProjectDetail;
  userId: string;
  onClose: () => void;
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
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  async function submit() {
    const chosen = quarters.find((q) => q.value === form.quarter) ?? parseQuarterLabel(project.quarter);
    const peopleChanged = !sameSet(form.pmIds, initial.pmIds) || !sameSet(form.memberIds, initial.memberIds);
    const quarterChanged = form.quarter !== initial.quarter || form.side !== initial.side;
    const patch = {
      ...(peopleChanged ? { pmIds: form.pmIds, memberIds: form.memberIds } : {}),
      ...(form.oneLiner.trim() && form.oneLiner !== initial.oneLiner ? { oneLiner: form.oneLiner.trim() } : {}),
      ...(!sameSet(form.industry, initial.industry) ? { industry: form.industry } : {}),
      ...(!sameSet(form.technology, initial.technology) ? { technology: form.technology } : {}),
      ...(quarterChanged && chosen ? { year: chosen.year, quarter: chosen.quarter, side: form.side } : {}),
    };
    if (!Object.keys(patch).length) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      await updateProject(project.notionPageId, userId, patch);
      if (patch.industry || patch.technology) forgetProjectOptions();
      message.success("저장했습니다. Notion에도 반영됐어요.");
      onSaved();
    } catch (e) {
      message.error(e instanceof Error ? e.message : "저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  }

  // 칸 순서는 만들기 폼(ProjectCreateForm)과 같다.
  return (
    <Modal
      open
      title="프로젝트 정보·사람 연결"
      okText="저장"
      cancelText="취소"
      confirmLoading={saving}
      onOk={() => void submit()}
      onCancel={onClose}
      width={640}
      destroyOnHidden
    >
      <Form layout="vertical">
        <Form.Item label="분기" extra="바꾸면 Notion 제목의 '(분기)'도 함께 바뀝니다.">
          <Select value={form.quarter} onChange={(v) => set("quarter", v)} options={quarters} style={{ width: 160 }} />{" "}
          <Switch checked={form.side} onChange={(v) => set("side", v)} /> Side 프로젝트
        </Form.Item>
        <Form.Item label="한줄설명">
          <Input value={form.oneLiner} onChange={(e) => set("oneLiner", e.target.value)} maxLength={300} />
        </Form.Item>
        <Form.Item label="산업 분류" extra="노션 기업 페이지의 산업 분류를 이 값으로 바꿉니다(같은 기업의 다른 프로젝트에도 보입니다).">
          <TagPicker options={options.industry} value={form.industry} onChange={(v) => set("industry", v)} />
        </Form.Item>
        <Form.Item label="기술 분류">
          <TagPicker options={options.technology} value={form.technology} onChange={(v) => set("technology", v)} />
        </Form.Item>
        <Form.Item label="PM">
          <PeoplePicker people={people} known={project.members} value={form.pmIds} onChange={(v) => set("pmIds", v)} />
        </Form.Item>
        <Form.Item label="참여인원" extra="PM은 참여인원에 자동으로 들어갑니다.">
          <PeoplePicker people={people} known={project.members} value={form.memberIds} onChange={(v) => set("memberIds", v)} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
