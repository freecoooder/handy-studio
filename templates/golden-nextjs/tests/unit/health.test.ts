import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";

describe("golden baseline utilities", () => {
  it("merges tailwind class names cleanly", () => {
    expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4");
  });
});
