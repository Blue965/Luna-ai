import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/auth/roblox/desktop-handoff")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        void params;
        const h = await import("@/server/roblox-auth");
        return h.robloxDesktopHandoff(request);
      },
    },
  },
});
