import { describe, expect, it } from "vitest";
import { buildStudioPluginSource } from "@/server/studio-plugin-source";

describe("Studio plugin routes", () => {
  it("uses the deployed public polling and result endpoints", () => {
    const source = buildStudioPluginSource("https://luna-studio-ai.vercel.app");
    expect(source).toContain('postJson("/api/public/poll"');
    expect(source).toContain('postJson("/api/public/result"');
    expect(source).not.toContain("/api/public/studio/poll");
    expect(source).not.toContain("/api/public/studio/result");
  });
});
