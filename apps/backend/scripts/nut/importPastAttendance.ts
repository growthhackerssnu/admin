// 과거 반기 '내부운영' 시트의 출석 탭(출석·출결·출석체크) → 출석체크 기록(nut.attendance_records).
// Drive 폴더: 30-39 NUT/31 예산 (Deprecated)/31.11 내부운영시트 (읽기만 한다). 탭 모양은 src/nut/lib/pastAttendanceImport.ts.
//
// 기본은 미리보기(dry-run): 아무것도 쓰지 않고 시트·탭·쿼터별 기록 수와 경고를 출력한다.
//   DRIVE_ACCESS_TOKEN=$(gcloud auth print-access-token \
//     --impersonate-service-account=admin-backend-run@gh-adminpage.iam.gserviceaccount.com \
//     --scopes=https://www.googleapis.com/auth/drive.readonly) \
//     npm run nut:import-attendance -w apps/backend -- [--no-db] [--only=25-2H,26-1H] [--verbose] [--write]
//
//   --no-db    DB 없이 시트만 읽어 파싱 결과를 출력(DATABASE_URL 불필요)
//   --verbose  경고를 전부 출력(기본은 탭마다 앞의 몇 개만)
//   --write    실제로 쓴다. 결정적 id로 없는 행만 넣는다(이미 있는 행은 화면에서 고쳤을 수 있어서 덮어쓰지 않는다).
//              다른 source(Slack·직접 입력) 행은 읽지도 고치지도 않는다. 시트에서 사라진 가져온 행은 개수만 알린다.
//
// 건너뛰는 것: APP_OWNED_FROM(26-4Q 시작) 이후 날짜. 그 쿼터부터는 앱(Slack 출석핑·화면)이 직접 기록한다.
// 26-2H 시트의 '출석체크(여름+에듀)' 탭은 26-3Q 기록만 들어오고, 같은 탭의 9월 이후 줄은 건너뛴다.
import { prisma } from "@/lib/prisma";
import { findPersonId } from "@/nut/lib/people";
import { DEFAULT_RULES, penalty, quarterOfDate } from "@/nut/lib/attendance";
import { periodFromSheetName, readXlsx } from "@/nut/lib/pastLedgerImport";
import {
  APP_OWNED_FROM,
  ATTENDANCE_ID_PREFIX,
  ATTENDANCE_IMPORT_SOURCE,
  isAttendanceTab,
  isListTab,
  parseListTab,
  parseMatrixTab,
  toAttendanceRow,
} from "@/nut/lib/pastAttendanceImport";

const FOLDER_ID = "1zOZNGtNKafRm5IOPxSpvn7MeUXrKYMge"; // 31.11 내부운영시트

const args = process.argv.slice(2);
const write = args.includes("--write");
const noDb = args.includes("--no-db");
const verbose = args.includes("--verbose");
const only = args.find((a) => a.startsWith("--only="))?.slice(7).toUpperCase().split(",");
if (write && noDb) throw new Error("--write와 --no-db는 같이 쓸 수 없습니다.");

const token = process.env.DRIVE_ACCESS_TOKEN;
if (!token) throw new Error("DRIVE_ACCESS_TOKEN이 필요합니다(파일 머리 주석의 gcloud 명령 참고).");

async function drive(path: string) {
  const res = await fetch(`https://www.googleapis.com/drive/v3/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Drive ${res.status}: ${await res.text()}`);
  return res;
}

const won = (n: number) => n.toLocaleString("ko-KR");

// 시트 '벌점벌금' 탭의 벌금 합계(참고용). '총 벌금'·'벌금' 머리 열에서 이름이 있는 줄의 숫자만 더한다.
function sheetFineTotal(tabs: Map<string, string[][]>) {
  let total = 0;
  let found = false;
  for (const [name, rows] of tabs) {
    if (!name.includes("벌금")) continue;
    let fineCol = -1;
    for (const cells of rows) {
      const col = cells.findIndex((c) => /^(총\s*)?벌금$/.test((c ?? "").trim()));
      if (col >= 0) {
        fineCol = col;
        found = true;
        continue;
      }
      if (fineCol < 0 || !cells.slice(0, fineCol).some((c) => /^[가-힣]{2,4}$/.test((c ?? "").trim()))) continue;
      total += Number((cells[fineCol] ?? "").replace(/[^\d.]/g, "")) || 0;
    }
  }
  return found ? total : null;
}

(async () => {
  const q = encodeURIComponent(`'${FOLDER_ID}' in parents and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`);
  const { files } = (await (
    await drive(`files?q=${q}&supportsAllDrives=true&includeItemsFromAllDrives=true&pageSize=100&fields=files(id,name)`)
  ).json()) as { files: { id: string; name: string }[] };
  const sheets = files
    .map((f) => ({ ...f, period: periodFromSheetName(f.name), short: f.name.split(" ")[0]! }))
    .filter((f) => f.period && (!only || only.includes(f.short)))
    .sort((a, b) => a.period!.start.localeCompare(b.period!.start));
  console.log(`${write ? "쓰기" : noDb ? "미리보기(DB 없음)" : "미리보기"} — 시트 ${sheets.length}개, ${APP_OWNED_FROM}(26-4Q) 이후 날짜는 건너뜀\n`);

  const rows: ReturnType<typeof toAttendanceRow>[] = [];
  const byQuarter = new Map<string, number>();
  let skippedLive = 0;
  for (const { id: sheetId, name, period, short } of sheets) {
    const xlsx = Buffer.from(
      await (await drive(`files/${sheetId}/export?mimeType=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`)).arrayBuffer(),
    );
    const tabs = readXlsx(xlsx);
    const attendanceTabs = [...tabs].filter(([tab]) => isAttendanceTab(tab));
    console.log(`■ ${short} (${name}) — 출석 탭 ${attendanceTabs.length}개`);
    let sheetFine = 0;
    for (const [tab, cells] of attendanceTabs) {
      const parsed = isListTab(cells) ? parseListTab(cells, period!) : parseMatrixTab(cells, period!);
      const kept = parsed.records.filter((r) => r.date < APP_OWNED_FROM);
      const live = parsed.records.length - kept.length;
      skippedLive += live;
      const types = { late: 0, absent: 0, quest: 0 };
      const quarters = new Map<string, number>();
      for (const record of kept) {
        types[record.type]++;
        const key = quarterOfDate(record.date).key;
        quarters.set(key, (quarters.get(key) ?? 0) + 1);
        byQuarter.set(key, (byQuarter.get(key) ?? 0) + 1);
        sheetFine += penalty(record, DEFAULT_RULES).fine;
        rows.push(toAttendanceRow(short, tab, record));
      }
      const dates = kept.map((r) => r.date).sort();
      console.log(
        `  · ${tab}: ${kept.length}건 (지각 ${types.late} · 결석 ${types.absent} · 퀘스트 ${types.quest})` +
          ` · ${dates[0] ?? "-"} ~ ${dates.at(-1) ?? "-"} · 쿼터 ${[...quarters].map(([k, n]) => `${k} ${n}`).join(", ") || "-"}` +
          (live ? ` · 26-4Q 이후 ${live}건 건너뜀` : ""),
      );
      for (const w of verbose ? parsed.warnings : parsed.warnings.slice(0, 3)) console.log(`      - ${w}`);
      if (!verbose && parsed.warnings.length > 3) console.log(`      … 경고 ${parsed.warnings.length - 3}개 더 (--verbose)`);
    }
    const fine = sheetFineTotal(tabs);
    console.log(`  벌금(지금 기본 기준으로 계산) ${won(sheetFine)}원 · 시트 벌점벌금 탭 합계 ${fine === null ? "-" : `${won(fine)}원`}\n`);
  }

  console.log(`합계: ${rows.length}건 · 26-4Q 이후 건너뜀 ${skippedLive}건`);
  console.log(`쿼터별: ${[...byQuarter].sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `${k} ${n}`).join(", ")}`);

  if (noDb) return;
  const ids = new Set(rows.map((r) => r.id));
  if (ids.size !== rows.length) throw new Error("id가 겹칩니다. 파싱을 확인하세요.");
  const mine = await prisma.nutAttendanceRecord.findMany({
    where: { source: ATTENDANCE_IMPORT_SOURCE, id: { startsWith: ATTENDANCE_ID_PREFIX } },
    select: { id: true },
  });
  const existing = new Set(mine.map((m) => m.id));
  const fresh = rows.filter((r) => !existing.has(r.id));
  const gone = mine.filter((m) => !ids.has(m.id)).length;
  console.log(`DB: 가져온 행 ${mine.length}개 있음 → 새로 넣음 ${fresh.length} · 그대로 ${rows.length - fresh.length}` + (gone ? ` · 시트에 없는 가져온 행 ${gone}개(지우지 않음)` : ""));
  if (write) {
    // 사람은 명단 ID로 남긴다(동명이인은 그날 반기의 기수). 명단에 없는 사람만 이름으로.
    const data = await Promise.all(
      fresh.map(async (row) => {
        const personId = await findPersonId(row.name, row.date);
        return { ...row, personId, name: personId ? null : row.name };
      }),
    );
    const { count } = await prisma.nutAttendanceRecord.createMany({ data, skipDuplicates: true });
    console.log(`✓ ${count}건 썼음`);
  } else console.log("쓰려면 --write를 붙여 다시 실행하세요.");
})()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => (noDb ? undefined : prisma.$disconnect()));
