import { SignIn } from "@clerk/tanstack-react-start";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useLunaStore } from "@/hooks/use-luna-store";
import { RobloxAuthButton } from "@/components/luna/roblox-auth-button";

const CLERK_APPEARANCE = {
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
  elements: {
    cardBox: "shadow-none",
    card: "border border-zinc-800 bg-zinc-900",
    headerTitle: "text-zinc-100",
    headerSubtitle: "text-zinc-400",
    socialButtonsBlockButton: "border-zinc-700 bg-zinc-950 text-zinc-200 hover:bg-zinc-800",
    formFieldLabel: "text-zinc-300",
    formFieldInput: "border-zinc-700 bg-zinc-950 text-zinc-100",
    footerActionLink: "text-violet-400 hover:text-violet-300",
  },
} as const;

export function AuthDialog() {
  const authDialogOpen = useLunaStore((s) => s.authDialogOpen);
  const setAuthDialogOpen = useLunaStore((s) => s.setAuthDialogOpen);

  return (
    <Dialog open={authDialogOpen} onOpenChange={setAuthDialogOpen}>
      <DialogContent className="max-w-[520px] border-zinc-800 bg-zinc-900 p-0 text-zinc-100 sm:rounded-xl">
        <DialogTitle className="sr-only">Connexion à Luna AI</DialogTitle>
        <DialogDescription className="sr-only">
          Connecte-toi ou crée ton compte Luna AI avec Roblox ou Clerk.
        </DialogDescription>
        <div className="max-h-[88dvh] overflow-y-auto">
          <RobloxAuthButton className="px-6 pt-6" divider />
          <SignIn
            routing="hash"
            signUpUrl="/sign-up"
            fallbackRedirectUrl="/"
            appearance={CLERK_APPEARANCE}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
