import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AppButton as Button } from "@/components/ui/app-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { WorkspaceCombobox } from "@/components/ui/workspace-combobox";
import { ApiClientError, createQuestDraft, type QuestDraft, type QuestStage, type QuestTrack, type QuestType } from "../hr/lib/api";
import { STAGES, TRACKS, TYPE_ORDER, importCandidates, importSource, type BoardGroup, type QuestSlot } from "./drafts";

// "새 퀘스트" 창. 누른 칸(단계 × 트랙 × 유형)이 기본값이고, 빈 문서로 시작하거나 이전 기수 최종본을
// 골라 그 내용을 시작 본문으로 가져온다(변환은 서버가 한다 — questDrafts.ts contentToMarkdown).

type Props = {
  slot: QuestSlot;
  board: BoardGroup[];
  token: string;
  onClose: () => void;
  onCreated: (draft: QuestDraft) => void;
};

export function NewQuestModal({ slot, board, token, onClose, onCreated }: Props) {
  const [stage, setStage] = useState<QuestStage>(slot.stage);
  const [track, setTrack] = useState<QuestTrack>(slot.track);
  const [type, setType] = useState<QuestType>(slot.type);
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<"blank" | "import">("import");
  const [sameSlotOnly, setSameSlotOnly] = useState(true);
  const [sourceId, setSourceId] = useState<string>();
  const [saving, setSaving] = useState(false);

  const candidates = useMemo(() => importCandidates(board, { cohort: slot.cohort, stage, track, type }), [board, slot.cohort, stage, track, type]);
  const shown = sameSlotOnly ? candidates.filter((c) => c.track === track && c.type === type) : candidates;
  const source = candidates.find((c) => c.id === sourceId);

  async function submit() {
    const finalTitle = title.trim() || source?.title || "";
    if (!finalTitle) {
      toast.warning("제목을 입력하세요.");
      return;
    }
    if (mode === "import" && !source) {
      toast.warning("가져올 퀘스트를 고르거나 빈 문서로 시작하세요.");
      return;
    }
    setSaving(true);
    try {
      const draft = await createQuestDraft(
        { cohort: slot.cohort, stage, track, type, title: finalTitle, ...(mode === "import" && source ? importSource(source) : {}) },
        token,
      );
      onCreated(draft);
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "퀘스트를 만들지 못했습니다.");
    } finally {
      setSaving(false);
    }
  }

  const pick = <T extends string>(id: string, label: string, value: T, onChange: (v: T) => void, options: readonly T[]) => (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select value={value} onValueChange={(v) => onChange(v as T)}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>{`${slot.cohort}기 새 퀘스트`}</DialogTitle>
        </DialogHeader>
        <div className="quest-new-form flex flex-col gap-4">
          <div className="quest-new-slot">
            {pick("quest-new-stage", "단계", stage, setStage, STAGES)}
            {pick("quest-new-track", "트랙", track, setTrack, TRACKS)}
            {pick("quest-new-type", "유형", type, setType, TYPE_ORDER)}
          </div>
          <Field>
            <FieldLabel>시작</FieldLabel>
            <RadioGroup value={mode} onValueChange={(v) => setMode(v as "blank" | "import")} className="flex gap-4">
              <Label className="font-normal">
                <RadioGroupItem value="import" />
                이전 기수에서 가져오기
              </Label>
              <Label className="font-normal">
                <RadioGroupItem value="blank" />
                빈 문서
              </Label>
            </RadioGroup>
          </Field>
          {mode === "import" && (
            <Field>
              <FieldLabel htmlFor="quest-new-source">가져올 퀘스트</FieldLabel>
              <WorkspaceCombobox
                id="quest-new-source"
                placeholder={shown.length ? "이전 기수 최종본에서 고르기" : "같은 칸의 이전 기수 자료가 없습니다"}
                value={sourceId ?? ""}
                onChange={setSourceId}
                options={shown.map((c) => ({
                  value: c.id,
                  label: `${c.cohort}기 · ${c.track} · ${c.type} · ${c.title}${c.draft ? " (앱에서 작성)" : ""}`,
                }))}
              />
              <Label className="quest-new-filter font-normal">
                <Checkbox checked={sameSlotOnly} onCheckedChange={(checked) => setSameSlotOnly(checked === true)} />
                같은 트랙·유형만 보기
              </Label>
              <FieldDescription>
                문서·docx·노트북은 내용을 마크다운으로 옮겨 옵니다. PDF·hwp는 원본 링크만 두고 빈 본문으로 시작합니다.
              </FieldDescription>
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="quest-new-title">제목</FieldLabel>
            <Input
              id="quest-new-title"
              value={title}
              placeholder={source?.title ?? `예: ${track} ${type}`}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
            />
          </Field>
          <DialogFooter>
            <Button onClick={onClose}>취소</Button>
            <Button type="primary" loading={saving} onClick={() => void submit()}>
              {mode === "import" ? "가져와서 만들기" : "만들기"}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
