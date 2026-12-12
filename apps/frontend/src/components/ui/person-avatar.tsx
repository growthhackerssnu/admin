import { UserIcon } from "lucide-react";
import { useState } from "react";
import { BirthdayHat } from "./birthday-hat";
import "./person-avatar.css";

// 노션 people 속성처럼 동그란 사진. 사진이 없거나 못 불러오면 실루엣.
// 사진은 그핵드인 프로필 사진(Profile Image URL)이다. name을 주면 실루엣 대신 이름 첫 글자.
export const AVATAR_SIZE = 24;

// square: 그핵드인 명단·프로필의 큰 사진은 둥근 사각형.
export function RoundAvatar({ src, size = AVATAR_SIZE, name, square }: { src?: string | null; size?: number; name?: string; square?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  const shape = square ? " person-avatar--square" : "";
  const style = { width: size, height: size };
  return src && failed !== src ? (
    <BirthdayHat src={src} size={size}>
      <span className={`person-avatar${shape}`} style={style}>
        <img className="person-avatar__img" src={src} alt="" loading="lazy" onError={() => setFailed(src)} />
      </span>
    </BirthdayHat>
  ) : (
    <span className={`person-avatar person-avatar--${name ? "initial" : "blank"}${shape}`} style={style} aria-hidden>
      {name ? (
        <span style={{ fontSize: Math.max(10, Math.round(size * 0.5)) }}>{name.slice(0, 1)}</span>
      ) : (
        <UserIcon size="1em" style={{ fontSize: Math.round(size * 0.55) }} />
      )}
    </span>
  );
}

/** 동그란 사진 + 이름. 사진이 없으면 이름 첫 글자. */
export function PersonName({ name, photo, size = 20 }: { name: string; photo?: string | null; size?: number }) {
  return (
    <span className="person-name">
      <RoundAvatar src={photo} size={size} name={name} />
      {name}
    </span>
  );
}
