import { createFileRoute } from "@tanstack/react-router";
import { DesktopPage } from "@/components/luna/desktop/desktop-page";

export const Route = createFileRoute("/desktop")({
  head: () => ({
    meta: [
      { title: "Luna Desktop — Luna AI × Roblox Studio" },
      {
        name: "description",
        content:
          "Luna Desktop : chat Luna, plans vérifiés et pont local vers Roblox Studio dans une application dédiée au thème Luna.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: DesktopPage,
});
