import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ai/generate")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        void params;
        const h = await import("@/server/handlers");
        return h.generate(request);
      },
    },
  },
});
