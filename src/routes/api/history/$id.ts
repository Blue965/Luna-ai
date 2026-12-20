import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/history/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.historyGet(request, params.id);
      },
      DELETE: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.historyDelete(request, params.id);
      },
    },
  },
});
