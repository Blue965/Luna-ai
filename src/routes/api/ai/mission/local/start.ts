import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ai/mission/local/start")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.missionLocalStart(request);
      },
    },
  },
});
