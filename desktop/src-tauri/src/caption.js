// Bundled in the Windows executable so the caption also works with older hosted pages.
(() => {
  if (window !== window.top || location.origin !== "https://luna-studio-ai.vercel.app") return;
  if (document.getElementById("luna-native-caption")) return;
  const win = window.__TAURI__.window.getCurrentWindow();
  const host = document.createElement("header");
  host.id = "luna-native-caption";
  host.setAttribute("aria-label", "Fenêtre Luna Desktop");
  const style = document.createElement("style");
  style.textContent = `
    #luna-native-caption {
      position: fixed; inset: 0 0 auto; z-index: 2147483647; height: 38px;
      display: flex; align-items: stretch; user-select: none; background: var(--caption-color, #202339);
      color: white; border-bottom: 1px solid #ffffff24; font: 12px/1 "Segoe UI", sans-serif;
    }
    #luna-native-caption .caption-drag { display: flex; align-items: center; gap: 12px; flex: 1; min-width: 0; padding-inline: 14px; }
    #luna-native-caption .caption-drag * { pointer-events: none; }
    #luna-native-caption strong { white-space: nowrap; }
    #luna-native-caption .caption-project { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: .82; }
    #luna-native-caption button, #luna-native-caption select {
      cursor: pointer; border: 0; color: inherit; background: transparent; font: inherit;
    }
    #luna-native-caption select { padding: 0 6px; max-width: 115px; }
    #luna-native-caption option { background: #212535; color: white; }
    #luna-native-caption button { width: 46px; font-size: 17px; }
    #luna-native-caption button:hover { background: #ffffff24; }
    #luna-native-caption .close:hover { background: #b82a43; }
    #luna-native-caption :focus-visible { outline: 2px solid white; outline-offset: -3px; }
    html:has(#luna-native-caption) :is(.dt,.dt-splash,.dt-auth) { top: 38px; }
    html:has(#luna-native-caption) .dt-titlebar { display: none; }
    html:has(#luna-native-caption) body { padding-top: 38px; }
  `;
  // Static markup only. Project names are rendered using textContent.
  host.innerHTML = `
    <div class="caption-drag" data-tauri-drag-region>
      <span aria-hidden="true">☾</span><strong>Luna Desktop</strong><span class="caption-project"></span>
    </div>
    <select aria-label="Couleur de la barre" title="Couleur de la barre"></select>
    <button type="button" aria-label="Réduire" title="Réduire">−</button>
    <button type="button" aria-label="Agrandir" title="Agrandir">□</button>
    <button type="button" class="close" aria-label="Fermer Luna" title="Fermer Luna">×</button>
  `;
  const palette = { Nuit: "#202339", Prune: "#4b2949", Océan: "#174154", Graphite: "#27292e" };
  const picker = host.querySelector("select");
  for (const name of Object.keys(palette)) picker.add(new Option(name, name));
  const key = "luna.desktop.caption.color";
  try {
    const saved = localStorage.getItem(key);
    if (Object.hasOwn(palette, saved)) picker.value = saved;
  } catch {}
  const applyColor = () => host.style.setProperty("--caption-color", palette[picker.value]);
  applyColor();
  picker.onchange = () => {
    applyColor();
    try { localStorage.setItem(key, picker.value); } catch {}
  };
  const [min, max, close] = host.querySelectorAll("button");
  min.onclick = () => win.minimize();
  max.onclick = () => win.toggleMaximize();
  close.onclick = () => win.close();
  async function syncSize() {
    const restored = await win.isMaximized();
    max.title = restored ? "Restaurer" : "Agrandir";
    max.setAttribute("aria-label", max.title);
    max.textContent = restored ? "❐" : "□";
  }
  window.addEventListener("resize", syncSize);
  const syncProject = () => {
    host.querySelector(".caption-project").textContent = document.documentElement.dataset.lunaProject || "Roblox Studio";
  };
  new MutationObserver(syncProject).observe(document.documentElement, { attributes: true, attributeFilter: ["data-luna-project"] });
  syncProject();
  document.head.append(style);
  document.body.append(host);
  void syncSize();
})();
