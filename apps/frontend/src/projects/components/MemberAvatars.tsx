import { UserOutlined } from "@ant-design/icons";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { ProjectMember } from "../api";
import "./MemberAvatars.css";

// 노션 people 속성처럼 동그란 사진 + 이름. 사진이 없거나 못 불러오면 실루엣.
function Avatar({ member, size }: { member: ProjectMember; size: number }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size };
  return member.photo && !failed ? (
    <img className="member-avatar" style={style} src={member.photo} alt="" loading="lazy" onError={() => setFailed(true)} />
  ) : (
    <span className="member-avatar member-avatar--blank" style={style} aria-hidden>
      <UserOutlined style={{ fontSize: Math.round(size * 0.55) }} />
    </span>
  );
}

/** 상세: 사람마다 동그란 사진 · 이름 · 기수 알약. 누르면 그핵드인 프로필로. */
export function MemberChips({ members }: { members: ProjectMember[] }) {
  return (
    <span className="member-chips">
      {members.map((m) => (
        <Link key={m.notionPageId} to={`/hr/people/${m.notionPageId}`} className="member-chip">
          <Avatar member={m} size={22} />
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
        <Avatar key={m.notionPageId} member={m} size={24} />
      ))}
      {members.length > max && <span className="member-stack__more">+{members.length - max}</span>}
    </span>
  );
}
