// 크리에이터링크 게시판(ANNOUNCEMENT 공지·FAQ)을 홈페이지 초안(pr.site_content "home:draft"의 content.boards)으로 옮긴다.
// 입력: 크리에이터링크 목록 API 응답을 저장한 JSON 두 개(<dir>/ann_all.json, <dir>/faq_all.json).
//   POST https://growthhackers.creatorlink.net/fm/lists/pid/<4173296|16922594>/sid/growthhackers/page/<ANNOUNCEMENT|FAQ>/view/50/page_num/1
//   (본문 sfl=all&stx=&scate=)
// 본문·썸네일 이미지는 site-assets로 옮기고(mirrorImages.ts) 저장할 때와 같은 검사(sanitizeBoards)를 거친다.
// 기본은 미리 보기만(dry-run). --apply면 이미지를 올리고 초안에 쓴다 — 공개는 /pr/publish에서.
//
//   npm run site:import-boards -w apps/backend -- <dir>            (dry-run)
//   npm run site:import-boards -w apps/backend -- <dir> --apply
import { readFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { sanitizeBoards } from "@/pr/sanitize";
import { mirrorImages, replaceUrls, URL_PATTERN } from "./mirrorImages";

type ForumItem = { id: string; title: string; content: string; datetime_his: string; thumb?: string };

// 설명회 자료 버튼(PROCESS)의 처음 값. 이후엔 /pr에서 파일을 바꾼다.
const DEFAULT_FILES = {
  briefing: {
    label: "20기 리크루팅 설명회 자료",
    url: "https://ugqvukgzyokugpdssmlu.supabase.co/storage/v1/object/public/site-files/gh20-recruiting-briefing.pdf",
  },
};

const unescape = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[e]!);

async function main() {
  const dir = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const apply = process.argv.includes("--apply");
  if (!dir) throw new Error("JSON 폴더를 주세요: npm run site:import-boards -w apps/backend -- <dir> [--apply]");
  const list = (file: string) => (JSON.parse(readFileSync(path.resolve(dir, file), "utf8")) as { list: ForumItem[] }).list;
  const announcements = list("ann_all.json");
  const faq = list("faq_all.json");

  const urls = new Set<string>();
  for (const item of [...announcements, ...faq]) {
    for (const m of item.content.matchAll(URL_PATTERN)) urls.add(m[0]);
    if (item.thumb) urls.add(item.thumb);
  }
  const { replaced, skipped } = await mirrorImages(urls, { dryRun: !apply });
  const move = (text: string) => replaceUrls(text, replaced);

  const boards = sanitizeBoards({
    announcements: [...announcements]
      .sort((a, b) => b.datetime_his.localeCompare(a.datetime_his))
      .map((a) => ({
        id: a.id,
        title: unescape(a.title),
        date: a.datetime_his.slice(0, 10),
        thumbnail: a.thumb ? move(a.thumb) : null,
        html: move(a.content),
      })),
    faq: faq.map((f) => ({ id: f.id, question: unescape(f.title), html: move(f.content) })),
  });
  console.log(
    `\n공지 ${boards.announcements.length}개, FAQ ${boards.faq.length}개, 이미지 ${urls.size}개 중 ${replaced.size}개 옮김` +
      `${apply ? "" : "(dry-run: 이미 올라간 것만)"} · 못 옮김 ${skipped}개`,
  );
  if (!apply) return console.log("--apply로 다시 돌리면 이미지를 올리고 초안(home:draft)에 씁니다.");

  // 초안이 있으면 거기에, 없으면 지금 공개된 내용에서 시작한다(다른 고친 내용은 그대로).
  const [draft, live] = await Promise.all([
    prisma.prSiteContent.findUnique({ where: { key: "home:draft" } }),
    prisma.prSiteContent.findUnique({ where: { key: "home" } }),
  ]);
  const base = ((draft ?? live)?.data ?? {}) as Record<string, unknown>;
  const data = { ...base, boards, files: { ...DEFAULT_FILES, ...(base.files as object | undefined) } };
  await prisma.prSiteContent.upsert({
    where: { key: "home:draft" },
    update: { data, updatedBy: "importBoards" },
    create: { key: "home:draft", data, updatedBy: "importBoards" },
  });
  console.log("초안에 썼습니다. /pr/publish에서 확인하고 공개하세요.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
