import { Link } from "react-router-dom";
import { RoundAvatar } from "../../components/ui/person-avatar";
import type { ProjectMember } from "../api";
import "./MemberAvatars.css";

/** 상세: 사람마다 동그란 사진 · 이름 · 기수 알약. 누르면 그핵드인 프로필로. */
export function MemberChips({ members }: { members: ProjectMember[] }) {
  return (
    <span className="member-chips">
      {members.map((m) => (
        <Link key={m.notionPageId} to={`/hr/people/${m.notionPageId}`} className="member-chip">
          <RoundAvatar src={m.photo} size={22} />
          <span>{m.name}</span>
          <small>{m.cohort}기</small>
        </Link>
      ))}
    </span>
  );
}

/** 목록 카드: 겹쳐 쌓은 사진(최대 max명) + 나머지 수. 카드 전체가 링크라 사진은 링크가 아니다. */
export function MemberStack({ members, max = 5 }: { members: ProjectMember[]; max?: number }) {
  const shown = members.slice(0, max);
  return (
    <span className="member-stack" title={members.map((m) => m.name).join(", ")}>
      {shown.map((m) => (
        <RoundAvatar key={m.notionPageId} src={m.photo} size={24} />
      ))}
      {members.length > max && <span className="member-stack__more">+{members.length - max}</span>}
    </span>
  );
}
