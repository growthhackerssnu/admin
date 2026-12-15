import { useState } from "react";
import "./company-logo.css";

/** 기업 로고: 도메인 파비콘(구글 공개 파비콘 주소). 없거나 못 불러오면 이름 첫 글자. */
export function CompanyLogo({ name, domain, size = 32 }: { name: string; domain?: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  const host = domain?.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return (
    <span className="company-logo" style={{ width: size, height: size }} aria-hidden>
      {host && !failed ? (
        <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`} alt="" loading="lazy" onError={() => setFailed(true)} />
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
