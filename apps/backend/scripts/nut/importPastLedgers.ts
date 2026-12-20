// 과거 반기 '내부운영' 시트의 '회계' 탭 → NUT 회계 내역(nut.ledger_entries)과 반기(nut.finance_periods).
// Drive 폴더: 30-39 NUT/31 예산 (Deprecated)/31.11 내부운영시트 (읽기만 한다).
//
// 기본은 미리보기(dry-run): 아무것도 쓰지 않고 반기별 행 수·합계·시트 잔액 비교·경고를 출력한다.
//   DRIVE_ACCESS_TOKEN=$(gcloud auth print-access-token \
//     --impersonate-service-account=admin-backend-run@gh-adminpage.iam.gserviceaccount.com \
//     --scopes=https://www.googleapis.com/auth/drive.readonly) \
//     npm run nut:import-past -w apps/backend -- [--no-db] [--only=2025-2h,2025-1h] [--verbose] [--write]
//
//   --no-db    DB 없이 시트만 읽어 파싱 결과를 출력(DATABASE_URL 불필요)
//   --verbose  경고를 전부 출력(기본은 반기마다 앞의 몇 개만)
//   --write    실제로 쓴다. 반기가 없으면 만들고, 행은 결정적 id로 upsert, 이 가져오기로 만든 행 중
//              시트에서 사라진 것만 지운다. 다른 source(엑셀·청구서·직접 입력) 행이 있는 반기는 건드리지 않는다.
//
// 지금 NUT에서 직접 관리하는 반기(SKIP_PERIODS)는 가져오지 않는다.
import { prisma } from "@/lib/prisma";
import {
  IMPORT_ID_PREFIX,
  IMPORT_SOURCE,
  parseLedgerSheet,
  periodFromSheetName,
  readXlsx,
  toLedgerRecord,
} from "@/nut/lib/pastLedgerImport";
import { findPersonId } from "@/nut/lib/people";
import { TAX_START } from "@/nut/lib/taxRepository";

const FOLDER_ID = "1zOZNGtNKafRm5IOPxSpvn7MeUXrKYMge"; // 31.11 내부운영시트
// 2026-2h는 26-2H 엑셀을 가져온 뒤 NUT 화면·청구서로 계속 쓰는 반기다.
const SKIP_PERIODS = new Set(["2026-2h"]);
const LEDGER_TAB = "회계";

const args = process.argv.slice(2);
const write = args.includes("--write");
const noDb = args.includes("--no-db");
const verbose = args.includes("--verbose");
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",");
if (write && noDb) throw new Error("--write와 --no-db는 같이 쓸 수 없습니다.");

const token = process.env.DRIVE_ACCESS_TOKEN;
if (!token) throw new Error("DRIVE_ACCESS_TOKEN이 필요합니다(파일 머리 주석의 gcloud 명령 참고).");

async function drive(path: string) {
  const res = await fetch(`https://www.googleapis.com/drive/v3/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Drive ${res.status}: ${await res.text()}`);
  return res;
}

const won = (n: number) => n.toLocaleString("ko-KR");

(async () => {
  const q = encodeURIComponent(
    `'${FOLDER_ID}' in parents and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`,
  );
  const { files } = (await (
    await drive(`files?q=${q}&supportsAllDrives=true&includeItemsFromAllDrives=true&pageSize=100&fields=files(id,name)`)
  ).json()) as { files: { id: string; name: string }[] };
  const sheets = files
    .map((f) => ({ ...f, period: periodFromSheetName(f.name) }))
    .filter((f) => f.period)
    .sort((a, b) => a.period!.start.localeCompare(b.period!.start));
  console.log(`${write ? "쓰기" : noDb ? "미리보기(DB 없음)" : "미리보기"} — 시트 ${sheets.length}개\n`);

  const totals = { periods: 0, rows: 0, income: 0, expense: 0 };
  for (const { id: sheetId, name, period: p } of sheets) {
    const period = p!;
    if (only && !only.includes(period.id)) continue;
    if (SKIP_PERIODS.has(period.id)) {
      console.log(`■ ${period.id} (${name}) — 건너뜀: NUT에서 직접 관리하는 반기\n`);
      continue;
    }
    const xlsx = Buffer.from(
      await (await drive(`files/${sheetId}/export?mimeType=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`)).arrayBuffer(),
    );
    const tab = readXlsx(xlsx).get(LEDGER_TAB);
    if (!tab) {
      console.log(`■ ${period.id} (${name}) — '${LEDGER_TAB}' 탭 없음, 건너뜀\n`);
      continue;
    }
    const parsed = parseLedgerSheet(tab, period);
    const warnings = [...parsed.warnings];
    const splitRows = new Set(
      parsed.rows.filter((r, i, all) => all.findIndex((x) => x.row === r.row) !== i).map((r) => r.row),
    );
    const records = parsed.rows
      .map((row) => toLedgerRecord(sheetId, period.id, row, splitRows.has(row.row)))
      .filter((rec) => {
        // 세금 계산 시작일 이후 날짜는 지금 반기 자료라 넣지 않는다(세금 탭이 바뀌면 안 된다).
        const date = rec.transactionDate.toISOString().slice(0, 10);
        if (date < TAX_START) return true;
        warnings.push(`${rec.id}: ${date}는 세금 계산 시작일(${TAX_START}) 이후라 건너뜀`);
        return false;
      });
    const income = records.reduce((s, r) => s + Number(r.income), 0);
    const expense = records.reduce((s, r) => s + Number(r.expense), 0);
    const net = income - expense;
    const balanceCheck =
      parsed.sheetBalance === null
        ? "시트 잔액 칸 없음"
        : parsed.sheetBalance === net
          ? `시트 마지막 잔액 ${won(parsed.sheetBalance)} 일치`
          : `시트 마지막 잔액 ${won(parsed.sheetBalance)} ≠ 계산 ${won(net)} (차이 ${won(net - parsed.sheetBalance)})`;
    const dates = records.map((r) => r.transactionDate.toISOString().slice(0, 10)).sort();
    console.log(`■ ${period.id} ${period.label} · ${period.operatingCohort}기 (${name})`);
    console.log(`  행 ${records.length} · ${dates[0] ?? "-"} ~ ${dates.at(-1) ?? "-"} · 수입 ${won(income)} · 지출 ${won(expense)} · 잔액 ${won(net)}`);
    console.log(`  ${balanceCheck}`);
    const buckets = new Map<string, number>();
    records.forEach((r) => buckets.set(r.bucket, (buckets.get(r.bucket) ?? 0) + 1));
    console.log(`  분류 ${buckets.size}개: ${[...buckets].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([b, n]) => `${b}(${n})`).join(", ")}`);
    if (warnings.length) {
      console.log(`  경고 ${warnings.length}건`);
      for (const w of verbose ? warnings : warnings.slice(0, 5)) console.log(`    - ${w}`);
      if (!verbose && warnings.length > 5) console.log(`    … (--verbose로 전부 보기)`);
    }

    if (!noDb) {
      const existing = await prisma.nutFinancePeriod.findUnique({ where: { id: period.id } });
      const foreign = await prisma.nutLedgerEntry.count({
        where: { periodId: period.id, NOT: { source: IMPORT_SOURCE, id: { startsWith: IMPORT_ID_PREFIX } } },
      });
      const mine = await prisma.nutLedgerEntry.findMany({
        where: { periodId: period.id, source: IMPORT_SOURCE, id: { startsWith: IMPORT_ID_PREFIX } },
        select: { id: true },
      });
      const keep = new Set(records.map((r) => r.id));
      const stale = mine.filter((m) => !keep.has(m.id)).map((m) => m.id);
      console.log(
        `  DB: 반기 ${existing ? "있음" : "새로 만듦"} · 가져온 행 ${mine.length}개 있음 → upsert ${records.length}, 삭제 ${stale.length}` +
          (foreign ? ` · 다른 source 행 ${foreign}개 있음 → 건너뜀` : ""),
      );
      if (foreign) {
        console.log("");
        continue;
      }
      if (write) {
        await prisma.$transaction(async (tx) => {
          if (!existing) {
            await tx.nutFinancePeriod.create({
              data: {
                id: period.id,
                label: period.label,
                operatingCohort: period.operatingCohort,
                periodStart: new Date(`${period.start}T00:00:00Z`),
                periodEnd: new Date(`${period.end}T00:00:00Z`),
                asOf: new Date(`${period.end}T00:00:00Z`),
                fiscalYearLabel: period.fiscalYearLabel,
                fiscalYearStart: new Date(`${period.fiscalYearStart}T00:00:00Z`),
                fiscalYearEnd: new Date(`${period.fiscalYearEnd}T00:00:00Z`),
                // 기초 잔액 0: 지난 반기 잔금은 시트에 '잔금' 수입 행으로 들어 있다(새 반기 규칙과 같다).
                openingCash: 0n,
                currentCash: BigInt(net),
                incomeActual: BigInt(income),
                expenseActual: BigInt(expense),
              },
            });
          }
          if (stale.length) await tx.nutLedgerEntry.deleteMany({ where: { id: { in: stale }, source: IMPORT_SOURCE } });
          for (const { id, ...record } of records) {
            const claimantId = record.claimantName ? await findPersonId(record.claimantName, record.transactionDate, tx) : null;
            const data = { ...record, claimantId, claimantName: claimantId ? null : record.claimantName };
            await tx.nutLedgerEntry.upsert({ where: { id }, create: { id, ...data }, update: data });
          }
        }, { timeout: 120_000 });
        console.log("  ✓ 썼음");
      }
    }
    console.log("");
    totals.periods++;
    totals.rows += records.length;
    totals.income += income;
    totals.expense += expense;
  }
  console.log(`합계: 반기 ${totals.periods}개 · 행 ${totals.rows} · 수입 ${won(totals.income)} · 지출 ${won(totals.expense)}`);
  if (!write) console.log("쓰려면 --write를 붙여 다시 실행하세요.");
})()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => (noDb ? undefined : prisma.$disconnect()));
