import { SignUp } from "@clerk/tanstack-react-start";
import { createFileRoute } from "@tanstack/react-router";
import { RobloxAuthButton } from "@/components/luna/roblox-auth-button";

export const Route = createFileRoute("/sign-up/$")({
  component: Page,
});

function Page() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 py-10">
      <div className="w-full max-w-[400px]">
        <RobloxAuthButton divider />
        <SignUp />
      </div>
    </div>
  );
}
