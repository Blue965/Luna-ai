import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/user/learning")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.learningPost(request);
      },
    },
  },
});
