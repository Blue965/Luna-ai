import { SignIn } from "@clerk/tanstack-react-start";
import { createFileRoute } from "@tanstack/react-router";
import { RobloxAuthButton } from "@/components/luna/roblox-auth-button";

export const Route = createFileRoute("/sign-in/$")({
  component: Page,
});

function Page() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 py-10">
      <div className="w-full max-w-[400px]">
        <RobloxAuthButton divider />
        <SignIn />
      </div>
    </div>
  );
}
