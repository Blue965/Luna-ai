import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Download, Menu, Sparkles, X } from "lucide-react";
import { LunaLogo } from "@/components/luna/logo";
import { DESKTOP_DOWNLOAD_URL, DESKTOP_RELEASE_URL, DESKTOP_VERSION } from "@/lib/desktop-download";

const NAV_LINKS = [
  { href: "#fonctionnalites", label: "Fonctionnalités" },
  { href: "#demo", label: "Aperçu" },
  { href: "#studio", label: "Studio MCP" },
  { href: "#blender", label: "Blender MCP" },
  { href: "#faq", label: "FAQ" },
];

export function SiteHeader() {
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
          aria-label="Luna Desktop — retour en haut de page"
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
          <Link to="/desktop" className="btn-ghost">
            Ouvrir Luna Desktop
          </Link>
          <a
            href={DESKTOP_DOWNLOAD_URL}
            target="_blank"
            rel="noreferrer noopener"
            className="btn-primary"
          >
            <Download size={15} />
            Télécharger .exe
          </a>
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
              <a
                href={DESKTOP_DOWNLOAD_URL}
                target="_blank"
                rel="noreferrer noopener"
                className="btn-primary w-full"
                onClick={closeMenu}
              >
                <Download size={15} /> Télécharger pour Windows
              </a>
              <Link
                to="/desktop"
                className="btn-outline w-full"
                onClick={closeMenu}
              >
                <Sparkles size={15} /> Ouvrir Luna Desktop
              </Link>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}

const FOOTER_COLUMNS: Array<{
  title: string;
  links: Array<{ label: string; href: string; external?: boolean }>;
}> = [
  {
    title: "Luna Desktop",
    links: [
      { label: "Fonctionnalités", href: "#fonctionnalites" },
      { label: "Aperçu de l’app", href: "#demo" },
      { label: "Pont Studio MCP", href: "#studio" },
      { label: "Pont Blender MCP", href: "#blender" },
      { label: "Questions fréquentes", href: "#faq" },
    ],
  },
  {
    title: "Télécharger",
    links: [
      {
        label: `Luna Desktop ${DESKTOP_VERSION} (Windows .exe)`,
        href: DESKTOP_DOWNLOAD_URL,
        external: true,
      },
      { label: "Notes de version", href: DESKTOP_RELEASE_URL, external: true },
      { label: "Ouvrir l’app dans le navigateur", href: "/desktop" },
    ],
  },
  {
    title: "Ressources",
    links: [
      { label: "Confidentialité", href: "/privacy" },
      { label: "Conditions d’utilisation", href: "/terms" },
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
              Luna Desktop : l’agent IA pour Roblox Studio et Blender, avec ponts
              MCP locaux, plans vérifiés et export .rbxlx.
            </p>
            <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-white/8 bg-white/[0.03] px-3 py-1.5 text-[11.5px] text-zinc-400">
              <span className="pulse-dot" />
              Version {DESKTOP_VERSION} · Windows x64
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
                    <a
                      href={link.href}
                      className="site-footer-link"
                      {...(link.external
                        ? { target: "_blank", rel: "noreferrer noopener" }
                        : {})}
                    >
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
            Luna AI est un produit indépendant, non affilié à Roblox Corporation ni
            à la Blender Foundation. « Roblox », le logo Roblox et « Robux » sont
            des marques de Roblox Corporation.
          </p>
        </div>
      </div>
    </footer>
  );
}
