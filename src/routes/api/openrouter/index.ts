import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/openrouter/")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.openrouterGet(request);
      },
      POST: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.openrouterPost(request);
      },
      PATCH: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.openrouterPatch(request);
      },
      DELETE: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.openrouterDelete(request);
      },
    },
  },
});
