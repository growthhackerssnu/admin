import { useState } from "react";
import "./company-logo.css";

/** 우리 학회가 기업으로 등록된 경우(내부 프로젝트). 도메인 없이도 GH 로고를 쓴다. */
const isOurs = (name: string) => /^(그로스\s?해커스|growth\s?hackers)(\s?\(?snu\)?)?$/i.test(name.trim());

/** 기업 로고: 도메인 파비콘(구글 공개 파비콘 주소). 없거나 못 불러오면 이름 첫 글자. */
export function CompanyLogo({ name, domain, size = 32 }: { name: string; domain?: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  const host = domain?.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const ours = isOurs(name);
  const src = ours ? "/favicon.png" : host && `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
  return (
    <span className={ours ? "company-logo company-logo--fill" : "company-logo"} style={{ width: size, height: size }} aria-hidden>
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span>{name.trim().replace(/^\(주\)|^주식회사\s*/, "").charAt(0)}</span>
      )}
    </span>
  );
}

/** 기업 로고 + 이름. 사람의 PersonName과 같은 자리·같은 모양으로 쓴다. */
export function CompanyName({ name, domain, size = 20, className }: { name: string; domain?: string | null; size?: number; className?: string }) {
  return (
    <span className={className ? `company-name ${className}` : "company-name"}>
      <CompanyLogo name={name} domain={domain} size={size} />
      <span className="company-name__text">{name}</span>
    </span>
  );
}
