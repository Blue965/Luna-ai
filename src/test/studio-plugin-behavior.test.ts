// Tests run in Node; these imports never enter the app/server graph.
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { STUDIO_EXTRA_SOURCE } from "@/server/studio-extra-source";

it("simulates insertion batches, exact edits, rollback, and playtest guards", () => {
  const dir = mkdtempSync(join(tmpdir(), "luna-plugin-"));
  try {
    const harness = readFileSync("src/test/studio-extra.behavior.lua", "utf8");
    // The only Luau-only syntax in these commands is compound addition.
    const source = STUDIO_EXTRA_SOURCE.replace(/(\w+) \+= ([^\n]+)/g, "$1 = $1 + $2");
    const testSource = "string.split = function(text, separator) local parts = {} for part in (text .. separator):gmatch('(.-)' .. separator) do table.insert(parts, part) end return parts end\n" + harness.replace("-- LUNA_TOOLS", source + "\nlocal tools = {read=readScript,selection=readSelection,multi=multiEdit,execute=executeLuau,insertBatch=insertScripts}");
    const path = join(dir, "behavior.lua");
    writeFileSync(path, testSource);
    expect(execFileSync("lua", [path], { encoding: "utf8" })).toContain("no unapproved execution passed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});