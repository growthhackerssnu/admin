import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

const TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const MAX_BYTES = 10 * 1024 * 1024;

/** 이미지 한 장 고르는 칸. 끌어 놓기·붙여넣기는 폼 전체가 받고(ProjectCreateForm), 올리는 건 폼을 보낼 때 한다. */
export function ThumbnailField({
  id,
  file,
  dragging,
  onPick,
  onRemove,
}: {
  id: string;
  file: File | null;
  dragging: boolean;
  onPick: (file: File | undefined) => void;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <div className="project-thumb-field">
      <button
        id={id}
        type="button"
        aria-label={file ? "썸네일 바꾸기" : "썸네일 고르기"}
        className={`project-thumb-field__box${dragging ? " is-over" : ""}`}
        onClick={() => input.current?.click()}
      >
        {preview ? <img src={preview} alt="" /> : <span>이미지 넣기</span>}
      </button>
      {file && (
        <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
          빼기
        </Button>
      )}
      <input
        ref={input}
        type="file"
        accept={TYPES.join(",")}
        hidden
        onChange={(e) => {
          onPick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

/** 올릴 수 있는 이미지면 그대로, 아니면 이유를 알리고 null. */
export function pickImage(file: File | undefined): File | null {
  if (!file) return null;
  if (!TYPES.includes(file.type)) toast.error("PNG·JPG·WEBP·GIF 이미지만 올릴 수 있어요.");
  else if (file.size > MAX_BYTES) toast.error("이미지는 10MB까지 올릴 수 있어요.");
  else return file;
  return null;
}
