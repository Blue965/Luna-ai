import { createFileRoute } from "@tanstack/react-router";
import { LandingPage } from "@/components/luna/landing/landing-page";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Luna Desktop — Ton studio Roblox & Blender augmenté par l'IA" },
      {
        name: "description",
        content:
          "Luna Desktop : l'application Windows pour Roblox Studio et Blender. Agent IA, ponts MCP locaux, plans vérifiés, créations visuelles et export .rbxlx.",
      },
      { property: "og:title", content: "Luna Desktop — Ton studio Roblox & Blender augmenté par l'IA." },
      {
        property: "og:description",
        content:
          "Agent IA pour Roblox Studio et Blender : scripts Luau, ponts MCP locaux, plans vérifiés, miniatures, items UGC et export .rbxlx.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LandingPage,
});
