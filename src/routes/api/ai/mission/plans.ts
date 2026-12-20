import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ai/mission/plans")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.missionPlans(request);
      },
    },
  },
});
