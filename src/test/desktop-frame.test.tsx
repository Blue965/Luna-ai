import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DesktopFrame } from "@/components/luna/desktop/desktop-frame";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("keeps the browser layout free of native window controls", () => {
  render(<DesktopFrame project="">Chat</DesktopFrame>);
  expect(screen.getByText("Chat")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Fermer Luna" })).toBeNull();
});

it("connects the caption to the native window and restores decorations on exit", async () => {
  const native = {
    setDecorations: vi.fn().mockResolvedValue(undefined),
    minimize: vi.fn().mockResolvedValue(undefined),
    toggleMaximize: vi.fn().mockResolvedValue(undefined),
    isMaximized: vi.fn().mockResolvedValue(true),
    close: vi.fn().mockResolvedValue(undefined),
  };
  vi.stubGlobal("__TAURI__", { window: { getCurrentWindow: () => native } });
  const view = render(<DesktopFrame project="Mon obby">Chat</DesktopFrame>);
  fireEvent.click(await screen.findByRole("button", { name: "Restaurer" }));
  fireEvent.click(screen.getByRole("button", { name: "Réduire" }));
  fireEvent.click(screen.getByRole("button", { name: "Fermer Luna" }));
  expect(screen.getByText("Mon obby")).toBeVisible();
  expect(native.toggleMaximize).toHaveBeenCalledOnce();
  expect(native.minimize).toHaveBeenCalledOnce();
  expect(native.close).toHaveBeenCalledOnce();
  expect(native.setDecorations).toHaveBeenCalledWith(false);
  view.unmount();
  expect(native.setDecorations).toHaveBeenLastCalledWith(true);
});
