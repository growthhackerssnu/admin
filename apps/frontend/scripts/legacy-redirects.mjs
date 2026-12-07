// 크리에이터링크 시절 상세 주소(/PROJECT/view/N, /MEMBERS/view/N, /forum/view/N)를 지금 주소로 옮기는 301 규칙을
// vercel.json "redirects"에 만든다. 2026년 12월 1일 사이트를 옮긴 뒤로 이 주소들이 404가 돼 검색 유입 절반이 끊겼다.
//   - 프로젝트: backend의 publicProjects.json(sourceUrl = 옛 주소, notionPageId = 새 id) → /project-view?id=…
//   - 멤버: scripts/legacy-members.json(옛 번호 → 이름) + 지금 명단(GET /api/v1/site의 people)에서 이름이 하나뿐인 사람 → /member-view?id=…
//     이름이 겹치거나 명단에 없으면 MEMBERS 목록으로.
//   - 공지: 게시판 글 id를 크리에이터링크 번호 그대로 옮겼다(scripts/pr/importBoards.ts) → /ANNOUNCEMENT?id=N
// 위에서 못 찾은 번호는 목록 페이지로 보낸다. 맨 앞의 www → ghsnu.com 규칙은 그대로 둔다.
//
//   node apps/frontend/scripts/legacy-redirects.mjs                 (멤버 명단은 운영 API에서 받는다)
//   node apps/frontend/scripts/legacy-redirects.mjs --people p.json (받아 둔 /api/v1/site 응답으로)
//   node apps/frontend/scripts/legacy-redirects.mjs --no-members    (명단 없이: 멤버 옛 주소는 모두 MEMBERS 목록으로)
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VERCEL = path.join(HERE, "../vercel.json");
const PROJECTS = path.join(HERE, "../../backend/src/hr/data/publicProjects.json");
const MEMBERS = path.join(HERE, "legacy-members.json");
const API = "https://admin-backend-ebyvikzkma-du.a.run.app/api/v1/site";

// --no-members: 명단을 못 받는 곳에서 프로젝트·공지만 만든다(멤버 옛 주소는 전부 MEMBERS 목록으로).
const noMembers = process.argv.includes("--no-members");
const peopleArg = process.argv.indexOf("--people");
const payload = noMembers
  ? { people: [] }
  : peopleArg !== -1
    ? JSON.parse(readFileSync(process.argv[peopleArg + 1], "utf8"))
    : await (await fetch(API)).json();
const people = payload?.data?.people ?? payload?.people;
if (!Array.isArray(people) || (!noMembers && !people.length)) throw new Error("멤버 명단을 못 받았습니다.");

const redirect = (source, destination) => ({ source, destination, statusCode: 301 });
const rules = [];

const projects = JSON.parse(readFileSync(PROJECTS, "utf8")).projects;
for (const p of projects) {
  const seq = p.sourceUrl?.match(/\/PROJECT\/view\/(\d+)/)?.[1];
  if (seq) rules.push(redirect(`/PROJECT/view/${seq}`, `/project-view?id=${p.notionPageId}`));
}

const byName = new Map();
for (const person of people) byName.set(person.name, [...(byName.get(person.name) ?? []), person]);
const missing = [];
for (const { seq, name, id } of JSON.parse(readFileSync(MEMBERS, "utf8"))) {
  // 동명이인처럼 이름으로 못 찾는 사람은 id를 직접 적는다.
  if (id) {
    rules.push(redirect(`/MEMBERS/view/${seq}`, `/member-view?id=${id}`));
    continue;
  }
  const matches = byName.get(name) ?? [];
  if (matches.length === 1) rules.push(redirect(`/MEMBERS/view/${seq}`, `/member-view?id=${matches[0].id}`));
  else missing.push(`${seq} ${name} (${matches.length ? "이름 겹침" : "명단에 없음"})`);
}

rules.push(
  redirect("/PROJECT/view/:seq", "/PROJECT"),
  redirect("/MEMBERS/view/:seq", "/MEMBERS"),
  // 크리에이터링크 공지 주소는 /forum/view/@1289368처럼 번호 앞에 @가 붙은 것도 있다.
  redirect("/forum/view/@:seq", "/ANNOUNCEMENT?id=:seq"),
  redirect("/forum/view/:seq", "/ANNOUNCEMENT?id=:seq"),
);

const config = JSON.parse(readFileSync(VERCEL, "utf8"));
const keep = (config.redirects ?? []).filter((r) => !/^\/(PROJECT|MEMBERS|forum)\/view\//.test(r.source));
config.redirects = [...keep, ...rules];
writeFileSync(VERCEL, JSON.stringify(config, null, 2) + "\n");
console.log(`프로젝트 ${projects.length}개, 멤버 ${rules.filter((r) => r.source.startsWith("/MEMBERS/view/") && !r.source.endsWith(":seq")).length}명 연결`);
if (missing.length) console.log(`목록으로 보냄(멤버 ${missing.length}명):\n  ${missing.join("\n  ")}`);
