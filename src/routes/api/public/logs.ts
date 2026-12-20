import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/logs")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.studioLogs(request);
      },
    },
  },
});
