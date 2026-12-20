import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/user/preferences")({
  server: {
    handlers: {
      PATCH: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.preferencesPatch(request);
      },
    },
  },
});
