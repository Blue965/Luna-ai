import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ai/mission/")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.missionGet(request);
      },
      POST: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.missionPost(request);
      },
    },
  },
});
