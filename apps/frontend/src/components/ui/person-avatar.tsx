import { UserOutlined } from "@ant-design/icons";
import { useState } from "react";
import "./person-avatar.css";

// 노션 people 속성처럼 동그란 사진. 사진이 없거나 못 불러오면 실루엣.
// 사진은 그핵드인 프로필 사진(Profile Image URL)이다.
// 그핵드인 사진은 정사각에 사람이 앉은 전신이 들어 있어, 그대로 줄이면 얼굴이 작고 아래로 처진다.
// 동그라미 안에서 확대하고 위쪽(얼굴)을 기준으로 잘라 어느 화면에서든 얼굴이 가운데 비슷한 크기로 보이게 한다.
export const AVATAR_SIZE = 24;

export function RoundAvatar({ src, size = AVATAR_SIZE }: { src?: string | null; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  const style = { width: size, height: size };
  return src && failed !== src ? (
    <span className="person-avatar" style={style}>
      <img className="person-avatar__img" src={src} alt="" loading="lazy" onError={() => setFailed(src)} />
    </span>
  ) : (
    <span className="person-avatar person-avatar--blank" style={style} aria-hidden>
      <UserOutlined style={{ fontSize: Math.round(size * 0.55) }} />
    </span>
  );
}
