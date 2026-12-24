import { SignIn } from "@clerk/tanstack-react-start";
import {
  BrainCircuit,
  Gamepad2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { LunaMark } from "@/components/luna/logo";
import { RobloxAuthButton } from "@/components/luna/roblox-auth-button";

const DESKTOP_CLERK_APPEARANCE = {
  variables: {
    colorPrimary: "#8b5cf6",
    colorBackground: "#101019",
    colorText: "#fafafa",
    colorTextSecondary: "#a1a1aa",
    colorInputBackground: "#08080d",
    colorInputText: "#fafafa",
    colorDanger: "#fb7185",
    borderRadius: "0.75rem",
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif",
  },
  elements: {
    rootBox: "w-full",
    cardBox: "w-full shadow-none",
    card: "w-full border-0 bg-transparent p-0 shadow-none",
    header: "hidden",
    headerTitle: "hidden",
    headerSubtitle: "hidden",
    main: "w-full",
    socialButtonsBlockButton:
      "border border-white/10 bg-white/[0.04] text-zinc-100 hover:bg-white/[0.08]",
    socialButtonsBlockButtonText: "text-zinc-100 font-medium",
    socialButtonsProviderIcon: "brightness-110",
    dividerLine: "bg-white/10",
    dividerText: "text-zinc-500 text-[11px]",
    formFieldLabel: "text-zinc-300",
    formFieldInput: "border-white/10 bg-[#08080d] text-zinc-100",
    formButtonPrimary:
      "bg-violet-600 text-white shadow-none hover:bg-violet-500",
    footerActionText: "text-zinc-500",
    footerActionLink: "text-violet-400 hover:text-violet-300",
    identityPreviewText: "text-zinc-200",
    identityPreviewEditButton: "text-violet-400",
    formResendCodeLink: "text-violet-400",
    otpCodeFieldInput: "border-white/10 bg-[#08080d] text-zinc-100",
    alertText: "text-rose-300",
    formFieldErrorText: "text-rose-400",
    formFieldWarningText: "text-amber-300",
  },
} as const;

const FEATURES: Array<{
  icon: React.ComponentType<{ className?: string; size?: number }>;
  title: string;
  detail: string;
}> = [
  {
    icon: Sparkles,
    title: "Chat & plans vérifiés",
    detail:
      "Décris ton idée : Luna prépare un plan clair et ne touche à Studio qu'avec ton accord.",
  },
  {
    icon: Gamepad2,
    title: "Pont Roblox Studio local",
    detail:
      "Connecte ton lieu ouvert en un clic via le pont MCP local, sans ouvrir de port réseau.",
  },
  {
    icon: BrainCircuit,
    title: "Ton Luna, ton historique",
    detail:
      "Retrouve tes conversations, tes préférences et l'apprentissage personnalisé de Luna.",
  },
];

export function DesktopAuth() {
  return (
    <main className="dt-auth">
      <div className="dt-auth-shell">
        <section className="dt-auth-hero" aria-label="Présentation de Luna Desktop">
          <div className="dt-auth-orb" aria-hidden="true">
            <span />
            <LunaMark className="dt-auth-orb-mark" />
          </div>
          <span className="dt-auth-pill">
            <Gamepad2 size={12} />
            Application Windows pour Roblox Studio
          </span>
          <h1>
            Ton studio Roblox,
            <br />
            <em>augmenté par Luna.</em>
          </h1>
          <p className="dt-auth-sub">
            Luna Desktop réunit ton agent, tes conversations et ton pont Roblox
            Studio dans une fenêtre dédiée, avec le même compte Luna que sur le
            web.
          </p>
          <ul className="dt-auth-features">
            {FEATURES.map((feature) => (
              <li key={feature.title}>
                <span className="dt-auth-feature-icon">
                  <feature.icon size={16} />
                </span>
                <div>
                  <strong>{feature.title}</strong>
                  <span>{feature.detail}</span>
                </div>
              </li>
            ))}
          </ul>
          <p className="dt-auth-hero-foot">
            <ShieldCheck size={13} />
            Aucune clé API dans l&apos;application · IA et secrets côté serveur
            Luna
          </p>
        </section>

        <section className="dt-auth-card" aria-label="Connexion à Luna Desktop">
          <div className="dt-auth-card-head">
            <span className="dt-auth-card-mark">
              <LunaMark className="size-6" />
            </span>
            <div>
              <span className="dt-auth-eyebrow">Luna Desktop</span>
              <h2>Connexion</h2>
            </div>
          </div>
          <p className="dt-auth-lede">
            Connecte-toi avec Roblox, ou avec ton compte Luna (Google, Discord
            ou email).
          </p>

          <RobloxAuthButton
            className="dt-auth-roblox"
            divider
            dividerLabel="ou avec ton compte Luna"
            returnTo="/desktop"
          />

          <div className="dt-auth-clerk">
            <SignIn
              routing="hash"
              signUpUrl="/sign-up"
              fallbackRedirectUrl="/desktop"
              appearance={DESKTOP_CLERK_APPEARANCE}
            />
          </div>

          <div className="dt-auth-help">
            <ShieldCheck size={13} />
            <span>
              Connexion sécurisée par Clerk. Ton mot de passe n&apos;est jamais
              stocké par Luna.
            </span>
          </div>
          <div className="dt-auth-foot">
            <button type="button" onClick={() => window.location.reload()}>
              <RefreshCw size={11} />
              Recharger la page
            </button>
            <span aria-hidden="true">·</span>
            <a href="/">Ouvrir le site Luna</a>
          </div>
        </section>
      </div>
    </main>
  );
}
