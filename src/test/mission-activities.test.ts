import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ insert: vi.fn(), update: vi.fn(), eq: vi.fn(), fail: false }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from: () => ({
    insert: (value: unknown) => {
      mocks.insert(value);
      if (mocks.fail) throw new Error("network failed");
      return { select: () => ({ single: async () => ({ data: { id: "stored-id" }, error: null }) }) };
    },
    update: (value: unknown) => {
      mocks.update(value);
      if (mocks.fail) throw new Error("network failed");
      return { eq: async (key: string, id: string) => { mocks.eq(key, id); } };
    },
  }),
} }));
import { finishMissionActivity, startMissionActivity } from "@/server/mission-activities";

beforeEach(() => { mocks.fail = false; vi.clearAllMocks(); });
it("persists running status under the owner before finishing the same activity", async () => {
  const id = await startMissionActivity({ userId: "owner", conversationId: "conversation" }, "studio_inserer_scripts", "pending");
  expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "owner", conversation_id: "conversation", status: "running" }));
  await finishMissionActivity(id, { id, tool: "studio_inserer_scripts", label: "finished", status: "ok" });
  expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ status: "ok" }));
  expect(mocks.eq).toHaveBeenCalledWith("id", "stored-id");
});
it("does not turn progress network errors into mutation failures", async () => {
  mocks.fail = true;
  const id = await startMissionActivity({ userId: "owner", conversationId: "conversation" }, "studio_inserer_scripts", "pending");
  expect(id.startsWith("act-")).toBe(true);
  await expect(finishMissionActivity("stored-id", { id: "stored-id", tool: "studio_inserer_scripts", label: "finished", status: "ok" })).resolves.toBeUndefined();
});