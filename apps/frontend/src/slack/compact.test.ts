import { describe, expect, it } from "vitest";
import { compactFolder } from "./exporter";
import { memoryFolder, readJson } from "./folder";
import { savedFilePaths } from "./files";
import type { Manifest } from "./types";

describe("무손실 압축", () => {
  it("예전 평문 메시지·글 첨부를 .gz로 바꾸고 그대로 읽힌다", async () => {
    const msgs = [{ ts: "1.0", text: "안녕", files: [{ id: "F1", name: "a.csv", mimetype: "text/csv" }] }];
    const folder = memoryFolder(new Map<string, string | Blob>([
      ["messages/C1/2026-07.json", JSON.stringify(msgs)],
      ["files/F1/a.csv", "x,y\n1,2\n".repeat(200)],
    ]));
    const manifest = { conversations: { C1: { done: true, months: ["2026-07"] } } } as unknown as Manifest;
    await compactFolder(folder, manifest);
    expect([...folder.files.keys()].sort()).toEqual(["files/F1/a.csv.gz", "messages/C1/2026-07.json.gz"]);
    expect(await readJson(folder, "messages/C1/2026-07.json")).toEqual(msgs);
    expect(savedFilePaths({ id: "F1", name: "a.csv", mimetype: "text/csv" } as never)[0]).toBe("files/F1/a.csv.gz");
    expect((folder.files.get("files/F1/a.csv.gz") as Blob).size).toBeLessThan(200);
  });
});
