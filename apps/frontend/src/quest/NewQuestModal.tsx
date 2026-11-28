import { useMemo, useState } from "react";
import { Checkbox, Form, Input, Modal, Radio, Select, message } from "antd";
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
      message.warning("제목을 입력하세요.");
      return;
    }
    if (mode === "import" && !source) {
      message.warning("가져올 퀘스트를 고르거나 빈 문서로 시작하세요.");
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
      message.error(e instanceof ApiClientError ? e.message : "퀘스트를 만들지 못했습니다.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      title={`${slot.cohort}기 새 퀘스트`}
      okText={mode === "import" ? "가져와서 만들기" : "만들기"}
      cancelText="취소"
      confirmLoading={saving}
      onOk={() => void submit()}
      onCancel={onClose}
      width={640}
      destroyOnHidden
    >
      <Form layout="vertical" className="quest-new-form">
        <div className="quest-new-slot">
          <Form.Item label="단계">
            <Select value={stage} onChange={setStage} options={STAGES.map((s) => ({ value: s, label: s }))} />
          </Form.Item>
          <Form.Item label="트랙">
            <Select value={track} onChange={setTrack} options={TRACKS.map((t) => ({ value: t, label: t }))} />
          </Form.Item>
          <Form.Item label="유형">
            <Select value={type} onChange={setType} options={TYPE_ORDER.map((t) => ({ value: t, label: t }))} />
          </Form.Item>
        </div>
        <Form.Item label="시작">
          <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)}>
            <Radio value="import">이전 기수에서 가져오기</Radio>
            <Radio value="blank">빈 문서</Radio>
          </Radio.Group>
        </Form.Item>
        {mode === "import" && (
          <Form.Item
            label="가져올 퀘스트"
            extra="문서·docx·노트북은 내용을 마크다운으로 옮겨 옵니다. PDF·hwp는 원본 링크만 두고 빈 본문으로 시작합니다."
          >
            <Select
              showSearch
              placeholder={shown.length ? "이전 기수 최종본에서 고르기" : "같은 칸의 이전 기수 자료가 없습니다"}
              value={sourceId}
              onChange={setSourceId}
              optionFilterProp="label"
              options={shown.map((c) => ({
                value: c.id,
                label: `${c.cohort}기 · ${c.track} · ${c.type} · ${c.title}${c.draft ? " (앱에서 작성)" : ""}`,
              }))}
              notFoundContent="자료 없음"
            />
            <Checkbox className="quest-new-filter" checked={sameSlotOnly} onChange={(e) => setSameSlotOnly(e.target.checked)}>
              같은 트랙·유형만 보기
            </Checkbox>
          </Form.Item>
        )}
        <Form.Item label="제목">
          <Input value={title} placeholder={source?.title ?? `예: ${track} ${type}`} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
