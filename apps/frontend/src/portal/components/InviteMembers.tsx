import { useState } from "react";
import { Alert, Input, Modal, Typography } from "antd";
import { Plus } from "lucide-react";
import { AppButton as Button } from "@/components/ui/app-button";
import { isEmail } from "@/lib/email";
import { useSession } from "../../lib/useSession";
import { ApiClientError, inviteMembers, type InviteResult, type Invitee } from "../lib/api";

// 회원 일괄 초대(관리자 회원 관리·HR 팀장 그핵드인 디렉토리). 한 줄에 "이메일, 이름, 기수"(쉼표나 탭).
// 서버가 사람마다 그핵드인 프로필과 회원을 만들고 초대 메일을 보낸다(backend portal/lib/registerMember.ts).

type Parsed = { people: Invitee[]; errors: string[] };

export function parseInvitees(text: string): Parsed {
  const people: Invitee[] = [];
  const errors: string[] = [];
  text.split("\n").forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const [email = "", name = "", cohort = ""] = line.split(/\s*[,\t]\s*/);
    const n = Number(cohort.replace(/기$/, ""));
    if (!isEmail(email) || !name || !Number.isInteger(n) || n < 1) errors.push(`${i + 1}번째 줄: ${line}`);
    else people.push({ email, name, cohort: n });
  });
  return { people, errors };
}

const STATUS_LABEL: Record<InviteResult["status"], string> = {
  invited: "초대 메일 보냄",
  registered: "등록됨(메일 안 보냄)",
  exists: "이미 회원",
  failed: "실패",
};

export function InviteMembersButton({ onDone }: { onDone?: () => void }) {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [results, setResults] = useState<InviteResult[]>();
  const { people, errors } = parseInvitees(text);

  const close = () => {
    setOpen(false);
    setText("");
    setResults(undefined);
    setError(undefined);
  };

  async function submit() {
    setBusy(true);
    setError(undefined);
    try {
      setResults((await inviteMembers(session!.access_token, people)).results);
      onDone?.();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "초대하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="primary" icon={<Plus size={14} aria-hidden />} onClick={() => setOpen(true)}>
        회원 초대
      </Button>
      <Modal
        title="회원 일괄 초대"
        open={open}
        onCancel={close}
        okText={results ? "닫기" : `${people.length}명 초대`}
        cancelButtonProps={{ style: results ? { display: "none" } : undefined }}
        okButtonProps={{ loading: busy, disabled: !results && (!people.length || errors.length > 0) }}
        onOk={() => (results ? close() : void submit())}
      >
        {results ? (
          <ul>
            {results.map((r) => (
              <li key={r.email}>
                {r.cohort}기 {r.name} ({r.email}) — {STATUS_LABEL[r.status]}
                {r.message && <Typography.Text type="secondary"> · {r.message}</Typography.Text>}
              </li>
            ))}
          </ul>
        ) : (
          <>
            <Typography.Paragraph type="secondary">
              한 줄에 한 명씩 <strong>이메일, 이름, 기수</strong>를 적으세요. 그핵드인 프로필과 회원을 만들고 초대 메일을
              보냅니다. 받은 사람은 메일 링크로 로그인해 프로필을 채우고, PR팀이 승인하면 그핵드인에 보입니다. 가장 최근 기수는
              acting, 그보다 옛 기수는 alumni로 들어갑니다.
            </Typography.Paragraph>
            <Input.TextArea
              rows={8}
              placeholder={"hong@gmail.com, 홍길동, 21\nkim@gmail.com, 김철수, 21"}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {errors.length > 0 && (
              <Alert type="warning" showIcon style={{ marginTop: 8 }} message="형식이 맞지 않는 줄" description={errors.join("\n")} />
            )}
            {error && <Alert type="error" showIcon style={{ marginTop: 8 }} message={error} />}
          </>
        )}
      </Modal>
    </>
  );
}
