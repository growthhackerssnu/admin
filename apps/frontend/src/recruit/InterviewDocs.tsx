import { TrackTag } from "@/components/ui/track-tag";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { FileTextIcon, Trash2Icon, UploadIcon } from "lucide-react";
import { AppButton as Button } from "@/components/ui/app-button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ApiClientError,
  removeRecruitMaterial,
  removeRecruitQuestData,
  saveRecruitInterviewScript,
  uploadRecruitInterviewDoc,
  uploadRecruitQuestData,
  type RecruitBoard,
} from "../hr/lib/api";

// 설정 > 면접 대본·자료. 대본 .docx를 올리면 마크다운으로 바꿔 넣고(직접 고칠 수도 있다), 면접문제 PDF 같은 자료는 목록에 더한다.
// 면접관은 면접 채점 화면("열어서 채점")의 왼쪽 탭에서 대본·자료를 채점표와 나란히 본다.

const errorText = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);

export function InterviewDocs({ board, token, canEdit, onSaved }: { board: RecruitBoard; token: string; canEdit: boolean; onSaved: () => void }) {
  const [script, setScript] = useState(board.setting.interviewScript);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) {
        const r = await uploadRecruitInterviewDoc(f, token);
        toast.success(r.kind === "script" ? `${r.name}을(를) 면접 대본으로 넣었습니다.` : `${r.name}을(를) 면접 자료로 더했습니다.`);
      }
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "올리지 못했습니다."));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <section className="idocs">
      <div className="idocs__head">
        <h3>면접 대본·자료</h3>
        {canEdit && (
          <>
            <input ref={input} type="file" accept=".docx,.pdf,.png,.jpg,.jpeg" multiple hidden onChange={(e) => void upload(e.target.files)} />
            <Button onClick={() => input.current?.click()} disabled={busy}>
              <UploadIcon className="size-4" aria-hidden /> {busy ? "올리는 중…" : "파일 올리기"}
            </Button>
          </>
        )}
      </div>
      <ul className="idocs__list">
        <li>
          <FileTextIcon className="size-4" aria-hidden /> 면접 대본{" "}
          <span className="recruit-sub">{board.setting.interviewScript.trim() ? `${board.setting.interviewScript.length.toLocaleString()}자` : "없음"}</span>
          {canEdit && (
            <Button type="text" onClick={() => (setScript(board.setting.interviewScript), setEditing(!editing))}>
              {editing ? "닫기" : "직접 고치기"}
            </Button>
          )}
        </li>
        {board.materials.map((m) => (
          <li key={m.path}>
            <FileTextIcon className="size-4" aria-hidden />
            {m.url ? (
              <a href={m.url} target="_blank" rel="noreferrer">
                {m.name}
              </a>
            ) : (
              m.name
            )}
            {canEdit && (
              <Button
                type="text"
                aria-label={`${m.name} 지우기`}
                onClick={async () => {
                  try {
                    await removeRecruitMaterial(m.path, token);
                    onSaved();
                  } catch (e) {
                    toast.error(errorText(e, "지우지 못했습니다."));
                  }
                }}
              >
                <Trash2Icon className="size-4" aria-hidden />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {editing && (
        <div className="idocs__edit">
          <Textarea value={script} onChange={(e) => setScript(e.target.value)} rows={16} className="idocs__textarea" />
          <Button
            type="primary"
            disabled={script === board.setting.interviewScript}
            onClick={async () => {
              try {
                await saveRecruitInterviewScript(script, token);
                toast.success("면접 대본을 저장했습니다.");
                setEditing(false);
                onSaved();
              } catch (e) {
                toast.error(errorText(e, "저장하지 못했습니다."));
              }
            }}
          >
            대본 저장
          </Button>
        </div>
      )}
    </section>
  );
}

/** 설정 > 퀘스트 데이터: 지원자 노트북을 화면에서 돌려 볼 때 쓰는 CSV 등(배포한 그대로). 공통/DA/DS. */
export function QuestData({ board, token, canEdit, onSaved }: { board: RecruitBoard; token: string; canEdit: boolean; onSaved: () => void }) {
  const [track, setTrack] = useState<"" | "DA" | "DS">("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) await uploadRecruitQuestData(f, track || null, token);
      toast.success(`${files.length}개 파일을 올렸습니다.`);
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "올리지 못했습니다."));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <section className="idocs">
      <div className="idocs__head">
        <h3>퀘스트 데이터</h3>
        {canEdit && (
          <span className="idocs__actions">
            <Select value={track || "common"} onValueChange={(v) => setTrack(v === "common" ? "" : (v as "DA" | "DS"))}>
              <SelectTrigger aria-label="전형">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="common">공통</SelectItem>
                <SelectItem value="DA">DA</SelectItem>
                <SelectItem value="DS">DS</SelectItem>
              </SelectContent>
            </Select>
            <input ref={input} type="file" multiple hidden onChange={(e) => void upload(e.target.files)} />
            <Button onClick={() => input.current?.click()} disabled={busy}>
              <UploadIcon className="size-4" aria-hidden /> {busy ? "올리는 중…" : "파일 올리기"}
            </Button>
          </span>
        )}
      </div>
      <ul className="idocs__list">
        {board.questData.map((d) => (
          <li key={d.path}>
            <FileTextIcon className="size-4" aria-hidden />
            <TrackTag className="ml-2">{d.track ?? "공통"}</TrackTag>
            {d.name}
            <span className="recruit-sub">{d.size > 1024 * 1024 ? `${(d.size / 1024 / 1024).toFixed(1)}MB` : `${Math.ceil(d.size / 1024)}KB`}</span>
            {canEdit && (
              <Button
                type="text"
                aria-label={`${d.name} 지우기`}
                onClick={async () => {
                  try {
                    await removeRecruitQuestData(d.path, token);
                    onSaved();
                  } catch (e) {
                    toast.error(errorText(e, "지우지 못했습니다."));
                  }
                }}
              >
                <Trash2Icon className="size-4" aria-hidden />
              </Button>
            )}
          </li>
        ))}
        {!board.questData.length && <li className="recruit-sub">아직 없어요.</li>}
      </ul>
    </section>
  );
}
