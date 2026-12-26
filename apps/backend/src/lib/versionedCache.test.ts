import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearVersionedCache, versioned } from "./versionedCache";

describe("versioned", () => {
  beforeEach(clearVersionedCache);

  it("버전이 같으면 다시 받지 않고, 바뀌면 다시 받는다", async () => {
    let version = "a";
    const load = vi.fn(async () => `data-${version}`);
    const read = () => versioned("k", async () => version, load);
    expect(await read()).toBe("data-a");
    expect(await read()).toBe("data-a");
    expect(load).toHaveBeenCalledTimes(1);
    version = "b";
    expect(await read()).toBe("data-b");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("받는 사이에 바뀌면 다음 읽기에서 새로 받는다", async () => {
    let version = "a";
    const load = vi.fn(async () => {
      const seen = version;
      version = "b";
      return seen;
    });
    const read = () => versioned("k", async () => version, load);
    await read();
    expect(await read()).toBe("b");
  });

  it("실패한 읽기는 기억하지 않는다", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("db")).mockResolvedValue("ok");
    const read = () => versioned("k", async () => "a", load);
    await expect(read()).rejects.toThrow("db");
    expect(await read()).toBe("ok");
  });
});
