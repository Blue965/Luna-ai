import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const state = {
    phase: "online" as const,
    error: null as string | null,
    pairingCode: "ABC123",
    placeName: "Blender (blender-mcp)",
    placeId: null as number | null,
    studioId: null as string | null,
    studioMode: null as string | null,
    studioConnected: false,
    blenderConnected: true,
    blenderServerName: "blender-mcp",
    blenderServerVersion: "1.30.0",
    blenderToolCount: 2,
    blenderError: null as string | null,
    lastHeartbeatAt: null as number | null,
    lastCommandAt: null as number | null,
    executedCount: 0,
    logsSent: 0,
    review: null as null | {
      commandId: string;
      code: string;
      description: string;
      language: "luau" | "python";
      expiresAt: number;
      deadline: number;
    },
  };
  const listeners = new Set<(next: typeof state) => void>();
  return {
    state,
    listeners,
    approveReview: vi.fn(),
    refuseReview: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
});

const bridge = {
  getState: () => mocks.state,
  subscribe: (listener: (next: typeof mocks.state) => void) => {
    mocks.listeners.add(listener);
    listener(mocks.state as never);
    return () => mocks.listeners.delete(listener);
  },
  start: mocks.start,
  stop: mocks.stop,
  approveReview: mocks.approveReview,
  refuseReview: mocks.refuseReview,
};

vi.mock("@/lib/desktop-studio-bridge", () => ({
  getDesktopStudioBridge: () => bridge,
}));

vi.mock("@/lib/desktop-bridge", () => ({
  isLunaDesktop: () => true,
  normalizeDesktopError: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  probeStudio: vi.fn(async () => ({
    connected: true,
    readOnly: true,
    serverName: "StudioMCP",
    serverVersion: "1.0.0",
    protocolVersion: "2025-06-18",
    launcherPath: "StudioMCP.exe",
    tools: [],
  })),
  probeBlender: vi.fn(async () => ({
    connected: true,
    readOnly: true,
    serverName: "blender-mcp",
    serverVersion: "1.30.0",
    protocolVersion: "2025-06-18",
    launcherPath: "uvx blender-mcp",
    tools: [
      {
        name: "execute_blender_code",
        title: null,
        description: null,
        readOnly: false,
        destructive: true,
        parameters: [{ name: "code", required: true }],
      },
      {
        name: "get_scene_info",
        title: null,
        description: null,
        readOnly: true,
        destructive: false,
        parameters: [],
      },
    ],
  })),
}));

import { DesktopStudioWidget } from "@/components/luna/desktop-studio-widget";

describe("Luna Desktop widget — Blender", () => {
  beforeEach(() => {
    mocks.state.review = null;
    mocks.state.phase = "online";
    mocks.state.error = null;
    mocks.approveReview.mockReset();
    mocks.refuseReview.mockReset();
    mocks.start.mockReset();
    mocks.stop.mockReset();
  });

  it("shows both MCP engines and the Blender tool list", async () => {
    render(<DesktopStudioWidget signedIn />);
    await waitFor(() => {
      expect(screen.getByText("Studio + Blender connectés · pont actif")).toBeVisible();
    });
    fireEvent.click(screen.getByRole("button", { name: /Studio \+ Blender connectés/i }));
    expect(screen.getByText("Outils exposés par Blender")).toBeVisible();
    expect(screen.getAllByText("get_scene_info").length).toBeGreaterThan(0);
    expect(screen.getByText("Blender MCP · port 9876")).toBeVisible();
  });

  it("asks for local confirmation of the exact Python before running it in Blender", async () => {
    const deadline = Date.now() + 60_000;
    mocks.state.review = {
      commandId: "blender-python-1",
      code: "import bpy\nresult = {'scene': bpy.context.scene.name}",
      description: "Lire le nom de la scène",
      language: "python",
      expiresAt: deadline,
      deadline,
    };
    render(<DesktopStudioWidget signedIn />);
    expect(
      await screen.findByRole("alertdialog", { name: "Confirmation d'exécution Python dans Blender" }),
    ).toBeVisible();
    expect(screen.getByText("Exécution Python (Blender) — confirmation locale")).toBeVisible();
    expect(screen.getByText(/import bpy/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Autoriser et exécuter/i }));
    expect(mocks.approveReview).toHaveBeenCalledWith("blender-python-1");
  });
});
