import { UserOutlined } from "@ant-design/icons";
import { useState } from "react";
import "./person-avatar.css";

// 노션 people 속성처럼 동그란 사진. 사진이 없거나 못 불러오면 실루엣.
// 사진은 그핵드인 프로필 사진(Profile Image URL)이다.
export function RoundAvatar({ src, size = 22 }: { src?: string | null; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  const style = { width: size, height: size };
  return src && failed !== src ? (
    <img className="person-avatar" style={style} src={src} alt="" loading="lazy" onError={() => setFailed(src)} />
  ) : (
    <span className="person-avatar person-avatar--blank" style={style} aria-hidden>
      <UserOutlined style={{ fontSize: Math.round(size * 0.55) }} />
    </span>
  );
}
