import { useEffect, useState } from "react";
import {
  ArrowRight,
  LayoutDashboard,
  Menu,
  Sparkles,
  X,
} from "lucide-react";
import { LunaLogo } from "@/components/luna/logo";
import { UserAvatar } from "@/components/luna/user-avatar";
import { useLunaStore } from "@/hooks/use-luna-store";
import { DESKTOP_DOWNLOAD_URL } from "@/lib/desktop-download";
import { useOpenAuth, useStartLuna } from "./use-start-luna";

const NAV_LINKS = [
  { href: "#fonctionnalites", label: "Fonctionnalités" },
  { href: "#demo", label: "Démo" },
  { href: "#creations", label: "Créations" },
  { href: "#tarifs", label: "Tarifs" },
  { href: "#faq", label: "FAQ" },
];

export function SiteHeader() {
  const user = useLunaStore((s) => s.user);
  const setView = useLunaStore((s) => s.setView);
  const openAuth = useOpenAuth();
  const { start } = useStartLuna();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  const closeMenu = () => setMenuOpen(false);

  return (
    <header className="site-nav" data-scrolled={scrolled}>
      <div className="site-shell flex h-[68px] items-center gap-4">
        <a
          href="#top"
          className="shrink-0"
          aria-label="Luna AI — retour en haut de page"
          onClick={closeMenu}
        >
          <LunaLogo className="text-[18px]" markClassName="size-7" />
        </a>

        <nav
          className="ml-4 hidden items-center gap-0.5 lg:flex"
          aria-label="Navigation du site"
        >
          {NAV_LINKS.map((link) => (
            <a key={link.href} href={link.href} className="site-nav-link">
              {link.label}
            </a>
          ))}
        </nav>

        <div className="ml-auto hidden items-center gap-2 sm:flex">
          {user ? (
            <>
              <button
                className="btn-ghost"
                onClick={() => setView("dashboard")}
              >
                <LayoutDashboard size={15} />
                Espace de travail
              </button>
              <button
                className="btn-primary"
                onClick={() => setView("mission")}
              >
                <Sparkles size={15} />
                Ouvrir Luna
              </button>
              <UserAvatar
                username={user.username}
                avatarUrl={user.avatarUrl}
                avatarColor={user.avatarColor}
                size={34}
                className="ml-1"
              />
            </>
          ) : (
            <>
              <button className="btn-ghost" onClick={openAuth}>
                Connexion
              </button>
              <button className="btn-primary" onClick={() => start("mission")}>
                Essayer gratuitement
                <ArrowRight size={15} />
              </button>
            </>
          )}
        </div>

        <button
          className="btn-outline ml-auto h-10 w-10 !p-0 sm:hidden"
          aria-label={menuOpen ? "Fermer le menu" : "Ouvrir le menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((v) => !v)}
        >
          {menuOpen ? <X size={18} /> : <Menu size={18} />}
        </button>
      </div>

      {menuOpen && (
        <div className="border-t border-white/8 bg-[#0a0a11]/95 backdrop-blur-xl sm:hidden">
          <div className="site-shell flex flex-col gap-1 py-4">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded-xl px-3 py-3 text-[15px] text-zinc-200 hover:bg-white/5"
                onClick={closeMenu}
              >
                {link.label}
              </a>
            ))}
            <div className="mt-3 flex flex-col gap-2 border-t border-white/8 pt-4">
              {user ? (
                <>
                  <button
                    className="btn-primary w-full"
                    onClick={() => {
                      closeMenu();
                      setView("mission");
                    }}
                  >
                    <Sparkles size={15} /> Ouvrir Luna
                  </button>
                  <button
                    className="btn-outline w-full"
                    onClick={() => {
                      closeMenu();
                      setView("dashboard");
                    }}
                  >
                    Espace de travail
                  </button>
                </>
              ) : (
                <>
                  <button
                    className="btn-primary w-full"
                    onClick={() => {
                      closeMenu();
                      start("mission");
                    }}
                  >
                    Essayer gratuitement <ArrowRight size={15} />
                  </button>
                  <button
                    className="btn-outline w-full"
                    onClick={() => {
                      closeMenu();
                      openAuth();
                    }}
                  >
                    Connexion
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}

const FOOTER_COLUMNS: Array<{
  title: string;
  links: Array<{ label: string; href: string }>;
}> = [
  {
    title: "Produit",
    links: [
      { label: "Fonctionnalités", href: "#fonctionnalites" },
      { label: "Démo interactive", href: "#demo" },
      { label: "Créations UGC & miniatures", href: "#creations" },
      { label: "Plugin Roblox Studio", href: "#studio" },
      { label: "Tarifs", href: "#tarifs" },
    ],
  },
  {
    title: "Outils",
    links: [
      { label: "Agent Luna", href: "#demo" },
      { label: "Atelier Luau", href: "#fonctionnalites" },
      { label: "Clinique du code", href: "#fonctionnalites" },
      { label: "Gameplay & économie", href: "#fonctionnalites" },
      { label: "Export .rbxlx", href: "#fonctionnalites" },
    ],
  },
  {
    title: "Ressources",
    links: [
      { label: "Questions fréquentes", href: "#faq" },
      { label: "Télécharger le plugin", href: "/api/public/plugin" },
      { label: "Luna Desktop (Windows .exe)", href: DESKTOP_DOWNLOAD_URL },
      { label: "Confidentialité", href: "/privacy" },
      { label: "Conditions d'utilisation", href: "/terms" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="relative border-t border-white/8 bg-[#07070c]">
      <div className="site-shell py-14">
        <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)]">
          <div>
            <LunaLogo className="text-[19px]" markClassName="size-8" />
            <p className="mt-4 max-w-xs text-[13.5px] leading-relaxed text-zinc-500">
              L'IA de création pour Roblox Studio : scripts Luau, mondes,
              miniatures de jeux et items UGC — pensés pour les créateurs.
            </p>
            <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-white/8 bg-white/[0.03] px-3 py-1.5 text-[11.5px] text-zinc-400">
              <span className="pulse-dot" />
              Bêta ouverte · Gratuit pendant le lancement
            </div>
          </div>

          {FOOTER_COLUMNS.map((column) => (
            <div key={column.title}>
              <h3 className="text-[12px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                {column.title}
              </h3>
              <ul className="mt-4 space-y-2.5">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <a href={link.href} className="site-footer-link">
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-white/8 pt-6 text-[12px] leading-relaxed text-zinc-600 md:flex-row md:items-center md:justify-between">
          <p>© {new Date().getFullYear()} Luna AI. Tous droits réservés.</p>
          <p className="max-w-xl md:text-right">
            Luna AI est un produit indépendant, non affilié à Roblox
            Corporation. « Roblox », le logo Roblox et « Robux » sont des
            marques de Roblox Corporation.
          </p>
        </div>
      </div>
    </footer>
  );
}
