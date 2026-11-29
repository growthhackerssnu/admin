import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, uploadProblem } from "./siteImages";

describe("uploadProblem", () => {
  it("accepts raster images up to 10MB", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp", "image/gif"]) expect(uploadProblem({ type, size: 1000 })).toBeNull();
    expect(uploadProblem({ type: "image/png", size: MAX_UPLOAD_BYTES })).toBeNull();
  });
  it("rejects svg, non-images, empty and oversized files", () => {
    expect(uploadProblem({ type: "image/svg+xml", size: 1000 })).toMatch(/PNG/);
    expect(uploadProblem({ type: "text/html", size: 1000 })).toMatch(/PNG/);
    expect(uploadProblem({ type: "", size: 1000 })).toMatch(/PNG/);
    expect(uploadProblem({ type: "image/png", size: 0 })).toMatch(/빈/);
    expect(uploadProblem({ type: "image/png", size: MAX_UPLOAD_BYTES + 1 })).toMatch(/10MB/);
  });
});
