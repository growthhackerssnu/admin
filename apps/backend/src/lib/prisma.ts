import { PrismaClient } from "@/generated/prisma";

// master 계정(core.members.master)은 어느 화면에도 드러나지 않는다:
//   - 회원을 여럿 읽는 조회(목록·고르기·이름 찾기)는 늘 master를 뺀다. 로그인·세션은 findUnique/findFirst라 그대로.
//   - 어디서 읽든 master의 이름(displayName)은 빈 글자로 나온다(작성자·담당자로 붙어 나와도).
// (기록 쪽은 portal/lib/actor.ts — master가 한 일은 이름을 남기지 않는다.)
const withoutMaster = <T extends { where?: object }>(args: T): T => ({
  ...args,
  where: args.where ? { AND: [args.where, { master: false }] } : { master: false },
});

// ponytail: 확장 클라이언트를 PrismaClient 타입으로 둔다(tx를 Prisma.TransactionClient로 받는 함수가 많아서).
// 확장은 query 훅과 기존 필드(displayName) 덮어쓰기뿐이라 모양이 같다. 새 필드를 더하면 이 캐스트를 다시 봐야 한다.
function createClient(): PrismaClient {
  const client = new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  }).$extends({
    // 다른 기록에 붙어 나오는 사람(작성자·담당자 등 include/select)도 master면 이름을 비운다.
    result: {
      member: {
        displayName: { needs: { displayName: true, master: true }, compute: (m) => (m.master ? "" : m.displayName) },
      },
    },
    query: {
      member: {
        findMany: ({ args, query }) => query(withoutMaster(args)),
        count: ({ args, query }) => query(withoutMaster(args)),
        groupBy: ({ args, query }) => query(withoutMaster(args) as typeof args),
      },
    },
  });
  return client as unknown as PrismaClient;
}

// Next.js dev-mode hot reload would otherwise create a new PrismaClient (and a
// new connection pool) on every file change. Cache it on `globalThis` in dev.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
