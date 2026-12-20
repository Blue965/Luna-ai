import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/openrouter/models")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.openrouterModels(request);
      },
    },
  },
});
