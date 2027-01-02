import { AppButton as Button } from "@/components/ui/app-button";

/** 바꾼 것이 있을 때만 아래에 뜬다. */
export function SaveBar({ dirty, onSave, onReset, saving, disabled }: { dirty: boolean; onSave: () => void; onReset: () => void; saving: boolean; disabled: boolean }) {
  if (!dirty) return null;
  return (
    <div className="recruit-settings__head">
      <Button type="text" onClick={onReset} disabled={saving}>취소</Button>
      <Button type="primary" onClick={onSave} disabled={saving || disabled}>
        저장
      </Button>
    </div>
  );
}
