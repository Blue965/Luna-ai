// @vitest-environment node
// Tests run in Node; these imports never enter the app/server graph.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { expect, it } from "vitest";
import { LuaFactory } from "wasmoon";
import { STUDIO_EXTRA_SOURCE } from "@/server/studio-extra-source";

const require = createRequire(import.meta.url);

it("simulates insertion batches, exact edits, rollback, and playtest guards", async () => {
  const harness = readFileSync("src/test/studio-extra.behavior.lua", "utf8");
  // The only Luau-only syntax in these commands is compound addition.
  const source = STUDIO_EXTRA_SOURCE.replace(
    /(\w+) \+= ([^\n]+)/g,
    "$1 = $1 + $2",
  );
  const testSource = `
string.split = function(text, separator)
  local parts = {}
  for part in (text .. separator):gmatch("(.-)" .. separator) do
    table.insert(parts, part)
  end
  return parts
end
${harness.replace(
  "-- LUNA_TOOLS",
  `${source}
local tools = {read=readScript,selection=readSelection,multi=multiEdit,execute=executeLuau,insertBatch=insertScripts}`,
)}`;
  const output: string[] = [];
  const wasmPath = path.join(
    path.dirname(require.resolve("wasmoon")),
    "glue.wasm",
  );
  const lua = await new LuaFactory(wasmPath).createEngine();
  try {
    lua.global.set("print", (...values: unknown[]) => {
      output.push(values.map(String).join("\t"));
    });
    await lua.doString(testSource);
  } finally {
    lua.global.close();
  }
  expect(output.join("\n")).toContain("no unapproved execution passed");
});
