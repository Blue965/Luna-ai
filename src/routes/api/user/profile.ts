import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/user/profile")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.profileGet(request);
      },
      PATCH: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.profilePatch(request);
      },
    },
  },
});
