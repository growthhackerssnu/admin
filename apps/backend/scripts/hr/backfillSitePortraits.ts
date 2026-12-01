// 일회성: 이미 사진이 있는 전원에게 ghsnu.com용 세로 사진(site/<id>.jpg)을 만든다.
// 이후 신규·교체분은 uploadProfileImage가 같이 만든다. Notion 속성은 건드리지 않는다.
// 사용법: npx dotenv -e .env.local -- tsx scripts/hr/backfillSitePortraits.ts
import { getPeopleList } from "@/hr/lib/peopleCache";
import {
  fetchFirstImageUrl,
  getStorageAdminClient,
  PROFILE_IMAGE_BUCKET,
  uploadSitePortrait,
} from "@/hr/lib/profileImage";

async function main() {
  const storage = getStorageAdminClient();
  if (!storage) throw new Error("SUPABASE_SERVICE_ROLE_KEY가 없습니다.");
  const people = (await getPeopleList()).filter((p) => p.profileImageUrl);
  let done = 0;
  let skipped = 0;
  for (const person of people) {
    try {
      const existing = storage.storage.from(PROFILE_IMAGE_BUCKET).getPublicUrl(`site/${person.notionPageId}.jpg`).data.publicUrl;
      if ((await fetch(existing, { method: "HEAD" })).ok) { done++; continue; }
      const url = await fetchFirstImageUrl(person.notionPageId);
      if (!url) { skipped++; continue; }
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await uploadSitePortrait(storage, person.notionPageId, Buffer.from(await res.arrayBuffer()));
      done++;
    } catch (err) {
      skipped++;
      console.error(person.name, err);
    }
  }
  console.log(`세로 사진 ${done}명, 건너뜀 ${skipped}명 / 대상 ${people.length}명`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
