import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/studio/connection")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.studioConnectionGet(request);
      },
      POST: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.studioConnectionPost(request);
      },
    },
  },
});
