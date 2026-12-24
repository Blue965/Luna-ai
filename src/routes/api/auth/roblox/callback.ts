import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/auth/roblox/callback")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        void params;
        const h = await import("@/server/roblox-auth");
        return h.robloxOAuthCallback(request);
      },
    },
  },
});
