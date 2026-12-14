// 화면의 기업 로고(CompanyLogo)가 쓸 웹 주소. 사람 사진처럼 기업도 어디서나 로고와 함께 보이게,
// 기업을 내려보내는 API는 이 값을 `domain`으로 같이 보낸다. Company.domain은 업종(웹 주소 아님)이라 쓰지 않는다.
export const companyLogoSelect = { canonicalDomain: true, websiteUrl: true, emailDomains: true } as const;

export function logoDomain(company: {
  canonicalDomain?: string | null;
  websiteUrl?: string | null;
  emailDomains?: string[] | null;
}): string | null {
  return company.canonicalDomain || company.websiteUrl || company.emailDomains?.[0] || null;
}
