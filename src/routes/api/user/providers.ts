import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/user/providers")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.providersGet(request);
      },
      POST: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.providersSave(request);
      },
      DELETE: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.providersDelete(request);
      },
    },
  },
});
