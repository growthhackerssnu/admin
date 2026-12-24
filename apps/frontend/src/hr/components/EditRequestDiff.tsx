import { TriangleAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { EditRequest } from "../lib/api";
import { RoundAvatar } from "@/components/ui/person-avatar";
import { formatDiffValue, PHOTO_FIELD, sectionLabel } from "../lib/editRequestDisplay";
import "./EditRequestDiff.css";

// 수정 요청 하나의 before/after를 보여주는 읽기 전용 뷰. 내 수정 요청(§12.5)과
// 승인 큐(§12.4) 둘 다 이걸 그대로 쓴다 — 승인 큐 쪽은 여기에 승인/반려
// 버튼만 얹으면 됨(§12.4: "값을 직접 편집하는 인터랙션은 안 가져옴").
//
// newOptions(승인 큐 전용): 이 요청을 승인하면 Notion에 새로 만들어질 옵션 값.
// 오타·중복 옵션이 그대로 생기지 않도록 admin이 눈여겨보게 경고로 보여준다.
export function EditRequestDiff({
  diff,
  status,
  newOptions,
}: {
  diff: EditRequest["diff"];
  status: EditRequest["status"];
  newOptions?: Record<string, string[]>;
}) {
  const newOptionEntries = Object.entries(newOptions ?? {});
  const photo = diff.structuredFields[PHOTO_FIELD];
  const structuredEntries = Object.entries(diff.structuredFields).filter(([key]) => key !== PHOTO_FIELD);
  const freeTextEntries = Object.entries(diff.freeTextSections);

  return (
    <div className="stack">
      {newOptionEntries.length > 0 && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>승인하면 Notion에 새 옵션이 만들어져요</AlertTitle>
          <AlertDescription>
            {newOptionEntries.map(([label, values]) => `${label}: ${values.join(", ")}`).join(" / ")}
          </AlertDescription>
        </Alert>
      )}
      {photo && (
        <div>
          <strong>{PHOTO_FIELD}</strong>
          <div className="diff-photos">
            {/* 프로필 사진은 같은 주소에 덮어쓰므로, 처리된 요청에서는 예전 사진을 보여줄 수 없다. */}
            {status === "pending" && (
              <div>
                <span className="text-muted-foreground">변경 전</span>
                <RoundAvatar square src={photo.before as string | null} size={120} />
              </div>
            )}
            <div>
              <span className="text-muted-foreground">변경 후</span>
              <RoundAvatar square src={photo.after as string | null} size={120} />
            </div>
          </div>
        </div>
      )}
      {structuredEntries.length > 0 && (
        <div>
          <strong>구조화 필드</strong>
          <ul className="diff-field-list">
            {structuredEntries.map(([key, entry]) => (
              <li key={key}>
                <strong>{key}</strong>: <span className="diff-before">{formatDiffValue(entry.before)}</span>
                {" → "}
                <span className="diff-after">{formatDiffValue(entry.after)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {freeTextEntries.map(([key, entry]) => (
        <div key={key}>
          <strong>{sectionLabel(key)}</strong>
          <div className="diff-freetext">
            <div>
              <span className="text-muted-foreground">변경 전</span>
              <pre className="diff-freetext-text">{formatDiffValue(entry.before)}</pre>
            </div>
            <div>
              <span className="text-muted-foreground">변경 후</span>
              <pre className="diff-freetext-text">{formatDiffValue(entry.after)}</pre>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
