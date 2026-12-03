import { useState } from "react";
import { toast } from "sonner";
import { LinkIcon, RefreshCwIcon, XIcon } from "lucide-react";
import { AppButton as Button } from "@/components/ui/app-button";
import { Input } from "@/components/ui/input";
import { ApiClientError, saveRecruitDriveLink, syncRecruitDriveLink, type RecruitBoard, type RecruitDriveKey } from "../hr/lib/api";

// 설정 > 드라이브 연결. 면접 대본 문서와 구글폼 응답 시트를 붙여 두고 "지금 가져오기"로 읽는다.
// 서비스 계정이 파일을 볼 수 있어야 한다(그룹 드라이브 HR 폴더에 두거나 보기 권한 공유).

const ROWS: { key: RecruitDriveKey; label: string; hint: string }[] = [
  { key: "script", label: "면접 대본", hint: "구글 문서·docx → 면접 대본으로 덮어씀" },
  { key: "memberUnavailable", label: "학회원 면접 불가 시간", hint: "폼 응답 시트(“9월 5일 … 면접 '불가능' 시간 [10시]” 같은 열) → 면접관 불가 시간" },
  { key: "acquaintance", label: "지원자 지인 체크", hint: "폼 응답 시트(학회원 이름 + 아는 지원자들) → 지원자별 아는 면접관" },
  { key: "applicantAvailability", label: "지원자 면접 가능 시간", hint: "폼 응답 시트(이름·이메일 + 날짜·시각 열) → 지원자 가능 시간" },
];
const errorText = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);

export function DriveLinks({ board, token, canEdit, onSaved }: { board: RecruitBoard; token: string; canEdit: boolean; onSaved: () => void }) {
  const links = board.setting.driveLinks;
  const [urls, setUrls] = useState<Partial<Record<RecruitDriveKey, string>>>({});
  const [busy, setBusy] = useState<RecruitDriveKey>();

  async function run(key: RecruitDriveKey, job: () => Promise<unknown>, done: (r: unknown) => string) {
    setBusy(key);
    try {
      toast.success(done(await job()));
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "드라이브에서 처리하지 못했습니다."));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <section className="idocs">
      <div className="idocs__head">
        <h3>드라이브 연결</h3>
      </div>
      <p className="recruit-sub">구글 문서·시트 링크를 붙이고 “지금 가져오기”를 누르면 읽어 넣습니다. 서비스 계정이 볼 수 있는 파일이어야 합니다(그룹 드라이브 HR 폴더).</p>
      <ul className="dl">
        {ROWS.map((r) => {
          const link = links[r.key];
          return (
            <li key={r.key} className="dl__row">
              <div className="dl__label">
                <strong>{r.label}</strong>
                <span className="recruit-sub">{r.hint}</span>
              </div>
              {link ? (
                <div className="dl__linked">
                  <a href={`https://drive.google.com/open?id=${link.id}`} target="_blank" rel="noreferrer">
                    <LinkIcon className="size-3.5" aria-hidden /> {link.name}
                  </a>
                  <span className="recruit-sub">{link.syncedAt ? `${new Date(link.syncedAt).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} 가져옴` : "아직 안 가져옴"}</span>
                  {canEdit && (
                    <>
                      <Button
                        type="primary"
                        disabled={busy === r.key}
                        onClick={() =>
                          void run(r.key, () => syncRecruitDriveLink(r.key, token), (res) => {
                            const { updated, unmatched } = res as { updated: number; unmatched: string[] };
                            return `${updated}건 넣었습니다.${unmatched.length ? ` 못 찾은 이름: ${unmatched.slice(0, 5).join(", ")}${unmatched.length > 5 ? " …" : ""}` : ""}`;
                          })
                        }
                      >
                        <RefreshCwIcon className="size-4" aria-hidden /> 지금 가져오기
                      </Button>
                      <Button type="text" aria-label="연결 끊기" onClick={() => void run(r.key, () => saveRecruitDriveLink(r.key, null, token), () => "연결을 끊었습니다.")}>
                        <XIcon className="size-4" aria-hidden />
                      </Button>
                    </>
                  )}
                </div>
              ) : canEdit ? (
                <div className="dl__linked">
                  <Input placeholder="드라이브 링크 붙여 넣기" value={urls[r.key] ?? ""} onChange={(e) => setUrls({ ...urls, [r.key]: e.target.value })} />
                  <Button
                    disabled={!urls[r.key]?.trim() || busy === r.key}
                    onClick={() => void run(r.key, () => saveRecruitDriveLink(r.key, urls[r.key]!.trim(), token), () => `${r.label} 파일을 연결했습니다.`)}
                  >
                    연결
                  </Button>
                </div>
              ) : (
                <span className="recruit-sub">연결 안 됨</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
