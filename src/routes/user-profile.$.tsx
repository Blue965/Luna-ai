import { UserProfile } from "@clerk/tanstack-react-start";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/user-profile/$")({
  component: UserProfilePage,
});

function UserProfilePage() {
  return (
    <div className="min-h-dvh bg-zinc-950 px-4 py-10">
      <div className="mx-auto max-w-5xl">
        <UserProfile
          routing="hash"
          appearance={{
            variables: {
              colorPrimary: "#8b5cf6",
              colorBackground: "#18181b",
              colorText: "#fafafa",
              colorTextSecondary: "#a1a1aa",
              colorInputBackground: "#09090b",
              colorInputText: "#fafafa",
              colorDanger: "#fb7185",
              borderRadius: "0.75rem",
            },
          }}
        />
      </div>
    </div>
  );
}
