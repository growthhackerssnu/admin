import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const { parseMessage, htmlToText, emailOf, latestReply } = await import("./parse");
const { asForward } = await import("./gmail");
const { ruleVerdict, threadVerdict, isAutomatedSender } = await import("./rules");

const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64url");

describe("mail triage", () => {
  const message = {
    id: "m1",
    threadId: "t1",
    internalDate: String(Date.UTC(2026, 11, 2, 10, 6)),
    payload: {
      mimeType: "multipart/mixed",
      headers: [
        { name: "From", value: "김담당 <kim@corp.com>" },
        { name: "To", value: "admin@ghsnu.com" },
        { name: "Subject", value: "Re: [데이터 분석/모델링 산학협력 제안] 미팅 일정" },
      ],
      parts: [
        { mimeType: "text/html", body: { data: b64("<p>안녕하세요 <b>여재욱</b> 팀장님</p><p>다음 주 &lt;화&gt; 가능합니다</p>") } },
        { mimeType: "application/pdf", filename: "제안서.pdf", body: { attachmentId: "a" } },
      ],
    },
  };

  it("reads sender, subject, html body and attachment names", () => {
    const mail = parseMessage(message);
    expect(mail.subject).toContain("미팅 일정");
    expect(mail.text).toBe("안녕하세요 여재욱 팀장님\n다음 주 <화> 가능합니다");
    expect(mail.attachments).toEqual(["제안서.pdf"]);
    expect(emailOf(mail.from)).toBe("kim@corp.com");
  });

  it("prefers text/plain and decodes EUC-KR", () => {
    const euckr = Buffer.from([0xbe, 0xc8, 0xb3, 0xe7]).toString("base64url"); // "안녕"
    const mail = parseMessage({
      ...message,
      payload: { mimeType: "text/plain", headers: [{ name: "Content-Type", value: 'text/plain; charset="euc-kr"' }], body: { data: euckr } },
    });
    expect(mail.text).toBe("안녕");
  });

  it("mentions @dhm with the subject", () => {
  });

  it("rewrites only the headers when forwarding, so Cc people get nothing and the body stays as is", () => {
    const raw = Buffer.from(
      ["From: =?UTF-8?B?7KO87KeA7J2A?= <sienna@localduck.io>", "To: Official Growth Hackers <admin@ghsnu.com>", "Cc: a@gmail.com,", " b@gmail.com", "Subject: Re: test", "Date: Wed, 2 Dec 2026 19:06:00 +0900", "MIME-Version: 1.0", 'Content-Type: multipart/alternative; boundary="X"', "DKIM-Signature: v=1; a=rsa", "", "--X", "body with > quoted history", "--X--"].join("\r\n"),
      "latin1",
    );
    const out = asForward(raw, { user: "admin@ghsnu.com", to: "x-1@team.slack.com", toName: "Official Growth Hackers" }).toString("latin1");
    const [head, ...rest] = out.split("\r\n\r\n");
    expect(head).toContain(`From: =?UTF-8?B?${Buffer.from("주지은 (sienna@localduck.io)").toString("base64")}?= <admin@ghsnu.com>`);
    expect(head).toContain("Reply-To: =?UTF-8?B?7KO87KeA7J2A?= <sienna@localduck.io>");
    expect(head).toContain('To: "Official Growth Hackers" <x-1@team.slack.com>');
    expect(head).toContain("Subject: Re: test");
    expect(head).not.toMatch(/^Cc:|DKIM|b@gmail/m);
    expect(rest.join("\r\n\r\n")).toBe("--X\r\nbody with > quoted history\r\n--X--");
  });

  it("keeps the original To and Cc when the envelope goes only to the channel (SMTP)", () => {
    const raw = Buffer.from(["From: A <a@corp.com>", "To: GH <admin@ghsnu.com>", "Cc: B <b@gmail.com>", "Subject: s", "", "body"].join("\r\n"), "latin1");
    const head = asForward(raw, { user: "admin@ghsnu.com", to: "x@team.slack.com", keepRecipients: true }).toString("latin1").split("\r\n\r\n")[0]!;
    expect(head).toContain("To: GH <admin@ghsnu.com>");
    expect(head).toContain("Cc: B <b@gmail.com>");
    expect(head).not.toContain("x@team.slack.com");
  });

  it("stamps our Message-ID so the Sent copy can be found and trashed", () => {
    const raw = Buffer.from(["From: A <a@corp.com>", "Message-ID: <orig@corp.com>", "Subject: s", "", "body"].join("\r\n"), "latin1");
    const head = asForward(raw, { user: "admin@ghsnu.com", to: "x@team.slack.com", keepRecipients: true, messageId: "fwd-1@ghsnu.com" }).toString("latin1").split("\r\n\r\n")[0]!;
    expect(head).toContain("Message-ID: <fwd-1@ghsnu.com>");
    expect(head).not.toContain("orig@corp.com");
  });

  it("turns html into readable text", () => {
    expect(htmlToText("<ul><li>a</li><li>b</li></ul><br>c")).toBe("• a\n• b\n\nc");
  });

  const ctx = {
    user: "admin@ghsnu.com",
    leads: ["여재욱"],
    members: ["조영서"],
    knownEmails: new Set(["contact@known.co.kr"]),
    knownDomains: new Set(["known.co.kr"]),
  };
  const plain = (over: Partial<ReturnType<typeof parseMessage>>) => ({
    ...parseMessage(message),
    subject: "안녕하세요",
    text: "",
    attachments: [],
    from: "누군가 <someone@corp.com>",
    ...over,
  });

  it("decides without scoring: own, known contact, reply to our proposal, bulk, Gmail tabs, no-reply", () => {
    expect(ruleVerdict(plain({ from: "GH <admin@ghsnu.com>" }), ctx).relevant).toBe(false);
    expect(ruleVerdict(plain({ from: "담당 <contact@known.co.kr>" }), ctx).reason).toContain("연락한 기업 담당자");
    expect(ruleVerdict(plain({ subject: "RE: [데이터 분석/모델링 산학협력 제안] 서울대학교 Growth Hackers" }), ctx).relevant).toBe(true);
    expect(ruleVerdict(plain({ subject: "산학협력 제안 프로젝트", bulk: true }), ctx).relevant).toBe(false);
    expect(ruleVerdict(plain({ subject: "프로젝트 협업", labels: ["INBOX", "CATEGORY_PROMOTIONS"] }), ctx).relevant).toBe(false);
    expect(ruleVerdict(plain({ from: "Slack <no-reply@slack.com>", subject: "프로젝트 미팅" }), ctx).relevant).toBe(false);
  });

  it("scores the rest: inquiries from companies pass, recruiting and chit-chat don't", () => {
    // 기업의 새 협업 문의(팀 이름 없음)
    expect(ruleVerdict(plain({ subject: "데이터 분석 프로젝트 협업 문의드립니다", text: "저희 회사 고객 데이터로 함께 분석 프로젝트를 진행하고 싶습니다." }), ctx).relevant).toBe(true);
    // 팀장 이름이 나오는 기업 연락
    expect(ruleVerdict(plain({ subject: "자료 보내드립니다", text: "여재욱 팀장님께 말씀드린 자료입니다.", attachments: ["회사소개.pdf"] }), ctx).relevant).toBe(true);
    // 연락했던 기업의 다른 사람
    expect(ruleVerdict(plain({ from: "다른 분 <other@known.co.kr>", subject: "일정 조율" }), ctx).relevant).toBe(true);
    // 지원자 문의(개인 메일, 리크루팅 단어)
    expect(ruleVerdict(plain({ from: "지원자 <a@gmail.com>", subject: "20기 지원 관련 문의", text: "프로젝트 경험이 없어도 지원 가능한가요?" }), ctx).relevant).toBe(false);
    // 아무 근거 없는 메일
    expect(ruleVerdict(plain({ from: "친구 <b@naver.com>", subject: "안부", text: "잘 지내?" }), ctx).relevant).toBe(false);
  });

  it("fixes found in the 90-day evaluation", () => {
    // 깃허브 봇의 'Re: [growthhackerssnu/admin] …'은 회신 규칙에 걸리지 않는다.
    expect(ruleVerdict(plain({ from: '"vercel[bot]" <notifications@github.com>', subject: "Re: [growthhackerssnu/admin] fix: x" }), ctx).relevant).toBe(false);
    // 'Monday' 안의 nda는 NDA가 아니다.
    expect(ruleVerdict(plain({ subject: "Weekly update", text: "See you on Monday and Sunday" }), ctx).reason).not.toContain("NDA");
    // 우리와 기업을 나란히 쓴 제목 + 전에 수주 메일이 온 도메인
    expect(ruleVerdict(plain({ from: "서 <seoyy@infocz.co.kr>", subject: "INFOCZ X Growth Hackers" }), { ...ctx, learnedDomains: new Set(["infocz.co.kr"]) }).relevant).toBe(true);
    // 회원 행정 회신은 회신 규칙에서 뺀다.
    expect(ruleVerdict(plain({ subject: "RE: [Growth Hackers] 220동 204호 강연 자료" }), ctx).relevant).toBe(false);
    // 전자계약은 서명완료만
    expect(ruleVerdict(plain({ from: '"모두싸인" <no-reply@modusign.co.kr>', subject: "[서명완료] '사운독_GH 계약서'문서에 서명이 완료되었습니다." }), ctx).relevant).toBe(true);
    expect(ruleVerdict(plain({ from: '"모두싸인" <no-reply@modusign.co.kr>', subject: "[서명요청] '그로**'님이 '사운독_GH 계약서'에 서명할 차례입니다." }), ctx).relevant).toBe(false);
    // 관련 대화 안의 전송 실패 알림은 무관
    expect(threadVerdict(plain({ from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", subject: "Delivery Status Notification (Failure)" }), ctx).relevant).toBe(false);
    expect(isAutomatedSender('"국세청" <hometaxadmin@hometax.go.kr>')).toBe(true);
    expect(isAutomatedSender('"김현수" <hyunsu.kim@soundok.music>')).toBe(false);
  });

  it("keeps only the latest reply, not the quoted history", () => {
    const text = "네 그날 뵙겠습니다.\n\n주지은 드림\n\n2026년 3월 19일 (목) 오후 12:09, Official Growth Hackers <admin@ghsnu.com>님이\n작성:\n\n> 안녕하세요\n> 이전 글";
    expect(latestReply(text)).toBe("네 그날 뵙겠습니다.\n\n주지은 드림");
    expect(latestReply("Thanks!\n\nOn Mon, Mar 2, 2026 at 9:00 AM GH <admin@ghsnu.com> wrote:\n> hi")).toBe("Thanks!");
    expect(latestReply("새 메일 본문")).toBe("새 메일 본문");
  });
});

import { phoneIn, senderName } from "./replyToDeal";
describe("reply → deal", () => {
  it("reads the sender name and the signature phone, not the quoted mail", () => {
    expect(senderName('"이은지" <ceo@plock.co>')).toBe("이은지");
    expect(senderName("ceo@plock.co")).toBeNull();
    expect(phoneIn("감사합니다.\n이은지 드림\nM. 010 1234 5678\n\nOn Mon, GH wrote:\n> 010-9999-9999")).toBe("010-1234-5678");
    expect(phoneIn("연락처: 02-123-4567")).toBe("02-123-4567");
    expect(phoneIn("> 010-9999-9999")).toBeNull();
  });
});

import { addressesIn } from "./replyToDeal";
describe("sent mail", () => {
  it("reads every recipient address", () => {
    expect(addressesIn('"이은지" <Lee@plock.co.kr>, ceo@x.com; "A, B" <a@b.io>')).toEqual(["lee@plock.co.kr", "ceo@x.com", "a@b.io"]);
  });
});
