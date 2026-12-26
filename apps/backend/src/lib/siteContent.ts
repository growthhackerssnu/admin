import type { PrSiteContent, PrismaClient } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { versioned } from "@/lib/versionedCache";

// pr.site_content 한 줄 읽기. "home"은 100KB, "projects"는 300KB가 넘어 읽을 때마다 통째로 받으면 egress가 한 달에
// 몇 GB씩 나간다. 고친 시각만 먼저 보고, 바뀌었을 때만 내용을 받는다(versionedCache.ts) — 늘 지금 저장된 내용이다.
// SQL로 직접 고칠 때는 updated_at도 같이 바꿔야 한다.
export function readSiteContent(key: string, db: Pick<PrismaClient, "prSiteContent"> = prisma): Promise<PrSiteContent | null> {
  return versioned(
    `site-content:${key}`,
    async () => (await db.prSiteContent.findUnique({ where: { key }, select: { updatedAt: true } }))?.updatedAt.toISOString() ?? "",
    () => db.prSiteContent.findUnique({ where: { key } }),
  );
}
