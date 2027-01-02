import { Resend } from "resend";
import { sendMail } from "@/dh/lib/mailTriage/gmail";

// 지원자에게 보내는 메일(인증 코드·접수 확인). Resend로 보내고, 안 되면(하루 한도 등) 학회 Gmail로 한 번 더 보낸다.
// Gmail을 먼저 쓰지 않는 이유: 보낸편지함을 수주 메일함 분류(mailTriage logSentMail)가 30통씩 읽어서, 지원 메일이 몰리면 밀린다.

export type ApplicantMail = { to: string; subject: string; text: string };

async function viaResend(mail: ApplicantMail) {
  const key = process.env.RESEND_API_KEY;
  // 도메인 인증 전 기본 주소(resend.dev)는 지원자에게 보낼 수 없다.
  const from = process.env.RESEND_FROM_ADDRESS;
  if (!key || !from) throw new Error("Resend 발신 설정 없음");
  const { error } = await new Resend(key).emails.send({ from: `Growth Hackers <${from}>`, ...mail });
  if (error) throw new Error(`Resend: ${error.message}`);
}

async function viaGmail(mail: ApplicantMail) {
  const address = process.env.DH_SEND_USER?.trim() || process.env.MAIL_TRIAGE_USER?.trim();
  if (!address) throw new Error("Gmail 발신 설정 없음");
  await sendMail(address, { from: { name: "Growth Hackers", address }, to: { address: mail.to }, subject: mail.subject, text: mail.text });
}

/** 둘 다 실패하면 throw. 로그에 받는 사람·본문은 남기지 않는다. */
export async function sendApplicantMail(mail: ApplicantMail) {
  try {
    await viaResend(mail);
  } catch (first) {
    console.error("[apply] resend failed", first instanceof Error ? first.message : first);
    await viaGmail(mail);
  }
}
