import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { LandingPage } from "@/components/luna/landing/landing-page";
import { StudioDesk } from "@/components/luna/studio-desk";
import { apiFetch } from "@/lib/api-client";
import { studioConnectionActionSchema } from "@/lib/validation";

vi.mock("@/lib/api-client", () => ({ apiFetch: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({ Link: "a" }));

describe("Studio Luna", () => {
  it("filters the sample hierarchy and reads a script without contacting Studio", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LandingPage />
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "driftservice" },
    });
    expect(screen.getByText("ServerScriptService")).toBeVisible();
    expect(screen.queryByText("TokyoCircuit")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "DriftService" }));
    expect(screen.getByText("ServerScriptService/DriftService")).toBeVisible();
    expect(screen.getByText(/Calcul du score/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Console" }));
    expect(screen.getByText("DriftCar initialisé")).toBeVisible();
    expect(apiFetch).not.toHaveBeenCalled();
  });
  it("opens the selected source and shows real activity and console messages", async () => {
    const onReference = vi.fn();
    vi.mocked(apiFetch).mockImplementation(async (url, init) => {
      if (url.endsWith("?view=logs"))
        return Response.json([
          {
            id: "l",
            level: "Error",
            message: "Erreur test",
            createdAt: "2026-01-01T00:00:00Z",
          },
        ]);
      const action = JSON.parse(String(init?.body)).action;
      return Response.json({
        content:
          action === "hierarchy"
            ? "Workspace [Workspace]\n  Test [Script]"
            : "print(123)",
      });
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <StudioDesk
          connected
          onReference={onReference}
          status={null}
          header={null}
          main={null}
          assistant={null}
          activity={[
            {
              id: "1",
              status: "ok",
              label: "Lecture terminée",
              tool: "read_script",
            },
          ]}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByText("Lecture terminée")).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: "Test" }));
    expect(
      await within(screen.getByRole("main")).findByText("123"),
    ).toBeVisible();
    expect(apiFetch).toHaveBeenCalledWith(
      "/api/studio/connection",
      expect.objectContaining({
        body: JSON.stringify({ action: "script", chemin: "Workspace/Test" }),
      }),
    );
    fireEvent.click(screen.getByTitle("Ajouter le chemin au message"));
    expect(onReference).toHaveBeenCalledWith("Workspace/Test");
    expect(screen.queryByText("123")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Console" }));
    expect(await screen.findByText("Erreur test")).toBeVisible();
  });
  it("only permits the supported read actions in addition to pairing", () => {
    expect(
      studioConnectionActionSchema.safeParse({
        action: "script",
        chemin: "Workspace/../Test",
      }).success,
    ).toBe(false);
    expect(
      studioConnectionActionSchema.safeParse({ action: "execute_luau" })
        .success,
    ).toBe(false);
    expect(
      studioConnectionActionSchema.safeParse({ action: "hierarchy" }).success,
    ).toBe(true);
  });
});
