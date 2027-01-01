import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { createProject, updateProject, type ProjectDetail } from "../api";
import { isEnglishName } from "../lib/projectForm";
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
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>프로젝트 만들기</DialogTitle>
        </DialogHeader>
        <ProjectCreateForm
          submitting={saving}
          onCancel={onClose}
          onSubmit={async (payload) => {
            setSaving(true);
            try {
              const result = await createProject(payload);
              if (result.templateCopied) toast.success("프로젝트를 만들었어요. Notion 백서 페이지도 생겼어요.");
              else toast.warning("프로젝트를 만들었지만 백서 템플릿 본문은 복사하지 못했어요. Notion에서 채워 주세요.");
              onCreated(result.notionPageId);
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "프로젝트를 만들지 못했어요.");
            } finally {
              setSaving(false);
            }
          }}
        />
      </DialogContent>
    </Dialog>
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
  const people = usePeople();
  const options = useProjectOptions();
  const quarters = useMemo(() => quarterChoices(), []);
  const initial = useMemo(
    () => ({
      quarter: parseQuarterLabel(project.quarter)?.value,
      side: /-S\)\s*$/.test(project.title),
      oneLiner: project.oneLiner ?? "",
      nameEn: project.companyNameEn ?? "",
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
      toast.success(patch.nameEn ? "저장했어요." : "저장했어요. Notion에도 반영됐어요.");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "저장하지 못했어요.");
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
          <Select value={form.quarter} onValueChange={(value) => saveQuarter(value, form.side)}>
            <SelectTrigger aria-label="분기" className="w-[140px]">
              <SelectValue placeholder="분기" />
            </SelectTrigger>
            <SelectContent>
              {quarters.map((q) => (
                <SelectItem key={q.value} value={q.value}>
                  {q.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* 정규/사이드(Notion 제목 끝 "-S")는 둘 중 하나라 스위치 대신 분기 옆 세그먼트로 고른다. */}
          <ToggleGroup
            type="single"
            size="sm"
            aria-label="프로젝트 구분"
            value={form.side ? "side" : "main"}
            onValueChange={(value) => value && saveQuarter(form.quarter, value === "side")}
          >
            <ToggleGroupItem value="main">정규</ToggleGroupItem>
            <ToggleGroupItem value="side">사이드</ToggleGroupItem>
          </ToggleGroup>
        </span>
      ),
    },
    {
      key: "oneLiner",
      label: "한줄설명",
      children: (
        <Input
          aria-label="한줄설명"
          placeholder="한줄설명을 적으세요"
          value={form.oneLiner}
          maxLength={300}
          onChange={(e) => setForm((prev) => ({ ...prev, oneLiner: e.target.value }))}
          onBlur={() => {
            const text = form.oneLiner.trim();
            if (text && text !== initial.oneLiner) void save({ oneLiner: text });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
          }}
        />
      ),
    },
    {
      key: "nameEn",
      label: "기업 영문명",
      children: (
        <Input
          aria-label="기업 영문명"
          placeholder="Theta One"
          value={form.nameEn}
          maxLength={80}
          onChange={(e) => setForm((prev) => ({ ...prev, nameEn: e.target.value }))}
          onBlur={() => {
            const nameEn = form.nameEn.trim();
            if (nameEn === initial.nameEn) return;
            if (isEnglishName(nameEn)) return void save({ nameEn });
            toast.warning("기업 영문명은 영문으로 적어 주세요.");
            setForm((prev) => ({ ...prev, nameEn: initial.nameEn }));
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
          }}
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
