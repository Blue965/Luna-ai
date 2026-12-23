(() => {
  "use strict";

  const invoke =
    window.__TAURI__ && window.__TAURI__.core ? window.__TAURI__.core.invoke : null;

  const elements = {
    statusDot: document.getElementById("status-dot"),
    statusTitle: document.getElementById("status-title"),
    statusDetail: document.getElementById("status-detail"),
    refreshButton: document.getElementById("refresh-button"),
    refreshLabel: document.getElementById("refresh-label"),
    metaGrid: document.getElementById("meta-grid"),
    metaServer: document.getElementById("meta-server"),
    metaProtocol: document.getElementById("meta-protocol"),
    metaTools: document.getElementById("meta-tools"),
    metaTime: document.getElementById("meta-time"),
    metaLauncher: document.getElementById("meta-launcher"),
    errorCard: document.getElementById("error-card"),
    errorMessage: document.getElementById("error-message"),
    toolSearch: document.getElementById("tool-search"),
    filterChips: document.getElementById("filter-chips"),
    toolsGrid: document.getElementById("tools-grid"),
    toolsEmpty: document.getElementById("tools-empty"),
    toolsSummary: document.getElementById("tools-summary"),
    countAll: document.getElementById("count-all"),
    countReadonly: document.getElementById("count-readonly"),
    countWrite: document.getElementById("count-write"),
    countDestructive: document.getElementById("count-destructive"),
    footerVersion: document.getElementById("footer-version"),
  };

  const filterButtons = Array.from(
    elements.filterChips.querySelectorAll("button[data-filter]"),
  );

  const state = {
    loading: false,
    snapshot: null,
    error: null,
    query: "",
    filter: "all",
    checkedAt: null,
  };

  function normalizeError(error) {
    if (typeof error === "string") return error;
    if (error && typeof error.message === "string") return error.message;
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }

  function plural(count, singular, pluralForm) {
    return count > 1 ? pluralForm : singular;
  }

  function toolCategory(tool) {
    if (tool.readOnly) return "readonly";
    if (tool.destructive) return "destructive";
    return "write";
  }

  function countTools(tools) {
    const counts = { all: tools.length, readonly: 0, write: 0, destructive: 0 };
    for (const tool of tools) {
      counts[toolCategory(tool)] += 1;
    }
    return counts;
  }

  function filteredTools() {
    const tools = state.snapshot ? state.snapshot.tools : [];
    const query = state.query.trim().toLowerCase();
    const terms = query ? query.split(/\s+/) : [];

    return tools.filter((tool) => {
      if (state.filter !== "all" && toolCategory(tool) !== state.filter) {
        return false;
      }
      if (terms.length === 0) return true;

      const parameterNames = (tool.parameters || []).map((parameter) => parameter.name);
      const haystack = [tool.name, tool.title || "", tool.description || "", ...parameterNames]
        .join(" ")
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }

  function createBadge(text, className) {
    const badge = document.createElement("span");
    badge.className = `badge ${className}`;
    badge.textContent = text;
    return badge;
  }

  function createToolCard(tool) {
    const card = document.createElement("article");
    card.className = "tool-card";

    const head = document.createElement("div");
    head.className = "tool-card-head";

    const titles = document.createElement("div");
    titles.className = "tool-titles";

    const title = document.createElement("h3");
    title.className = "tool-title";
    title.textContent = tool.title || tool.name;

    const name = document.createElement("code");
    name.className = "tool-name";
    name.textContent = tool.name;
    titles.append(title, name);

    const badges = document.createElement("div");
    badges.className = "tool-badges";
    if (tool.readOnly) {
      badges.append(createBadge("Lecture seule", "badge-readonly"));
    }
    if (tool.destructive) {
      badges.append(createBadge("Destructif", "badge-destructive"));
    }
    if (!tool.readOnly && !tool.destructive) {
      badges.append(createBadge("Écriture", "badge-write"));
    }

    head.append(titles, badges);

    const description = document.createElement("p");
    description.className = "tool-description";
    const fullDescription = tool.description || "Aucune description fournie par Studio.";
    description.textContent = fullDescription;
    description.title = fullDescription;

    card.append(head, description);

    const parameters = Array.isArray(tool.parameters) ? tool.parameters : [];
    const parameterList = document.createElement("div");
    parameterList.className = "tool-params";

    if (parameters.length === 0) {
      const none = document.createElement("span");
      none.className = "param-chip param-none";
      none.textContent = "Aucun paramètre";
      parameterList.append(none);
    } else {
      for (const parameter of parameters.slice(0, 8)) {
        const chip = document.createElement("span");
        chip.className = parameter.required ? "param-chip param-required" : "param-chip";
        chip.textContent = parameter.name;
        if (parameter.required) chip.title = "Paramètre requis";
        parameterList.append(chip);
      }
      if (parameters.length > 8) {
        const more = document.createElement("span");
        more.className = "param-chip param-more";
        more.textContent = `+${parameters.length - 8}`;
        more.title = parameters
          .slice(8)
          .map((parameter) => parameter.name)
          .join(", ");
        parameterList.append(more);
      }
    }

    card.append(parameterList);
    return card;
  }

  function renderStatus() {
    const { loading, snapshot, error, checkedAt } = state;

    elements.statusDot.className = "status-dot";
    if (loading) {
      elements.statusDot.classList.add("is-loading");
    } else if (snapshot) {
      elements.statusDot.classList.add("is-connected");
    } else if (error) {
      elements.statusDot.classList.add("is-error");
    }

    if (loading && snapshot) {
      elements.statusTitle.textContent = "Nouvelle vérification en cours…";
      elements.statusDetail.textContent = "Le pont MCP se reconnecte à Robin Studio…";
    } else if (loading) {
      elements.statusTitle.textContent = "Connexion à Roblox Studio…";
      elements.statusDetail.textContent =
        "Lancement du pont MCP local et lecture de la liste des outils…";
    } else if (snapshot) {
      const count = snapshot.tools.length;
      elements.statusTitle.textContent = "Studio connecté";
      elements.statusDetail.textContent = `${count} ${plural(count, "outil détecté", "outils détectés")} via ${snapshot.serverName} — session de lecture seule vérifiée.`;
    } else if (error) {
      elements.statusTitle.textContent = "Studio non joignable";
      elements.statusDetail.textContent =
        "Active le serveur MCP dans Roblox Studio puis relance la vérification.";
    } else {
      elements.statusTitle.textContent = "Prêt à vérifier la connexion";
      elements.statusDetail.textContent =
        "Clique sur « Tester la connexion » pour lancer le pont MCP local.";
    }

    elements.refreshButton.disabled = loading;
    elements.refreshButton.classList.toggle("is-loading", loading);
    elements.refreshLabel.textContent = loading
      ? "Connexion…"
      : snapshot
        ? "Revérifier"
        : "Tester la connexion";

    elements.metaGrid.classList.toggle("hidden", !snapshot);
    if (snapshot) {
      const count = snapshot.tools.length;
      elements.metaServer.textContent = snapshot.serverVersion
        ? `${snapshot.serverName} ${snapshot.serverVersion}`
        : snapshot.serverName;
      elements.metaProtocol.textContent = snapshot.protocolVersion;
      elements.metaTools.textContent = `${count} ${plural(count, "outil", "outils")} · lecture seule`;
      elements.metaTime.textContent = checkedAt
        ? checkedAt.toLocaleTimeString("fr-FR", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })
        : "—";
      elements.metaLauncher.textContent = snapshot.launcherPath;
      elements.metaLauncher.title = snapshot.launcherPath;
    }

    elements.errorCard.classList.toggle("hidden", !error);
    elements.errorMessage.textContent = error || "";
  }

  function renderTools() {
    const snapshot = state.snapshot;
    const tools = snapshot ? snapshot.tools : [];
    const counts = countTools(tools);
    const hasSnapshot = Boolean(snapshot);

    elements.countAll.textContent = String(counts.all);
    elements.countReadonly.textContent = String(counts.readonly);
    elements.countWrite.textContent = String(counts.write);
    elements.countDestructive.textContent = String(counts.destructive);

    elements.toolSearch.disabled = !hasSnapshot;
    for (const button of filterButtons) {
      button.disabled = !hasSnapshot;
      button.classList.toggle("is-active", button.dataset.filter === state.filter);
    }

    if (!snapshot) {
      elements.toolsGrid.replaceChildren();
      elements.toolsEmpty.classList.add("hidden");
      elements.toolsSummary.textContent = state.loading
        ? "Chargement des outils exposés par Studio…"
        : "Lance une connexion pour découvrir les outils du serveur MCP de Studio.";
      return;
    }

    const mutationCount = counts.write + counts.destructive;
    elements.toolsSummary.textContent = `${counts.all} ${plural(counts.all, "outil", "outils")} · ${counts.readonly} en lecture seule · ${mutationCount} ${plural(mutationCount, "action", "actions")} Studio`;

    const visible = filteredTools();
    const fragment = document.createDocumentFragment();
    for (const tool of visible) {
      fragment.append(createToolCard(tool));
    }
    elements.toolsGrid.replaceChildren(fragment);

    const showEmpty = visible.length === 0;
    elements.toolsEmpty.classList.toggle("hidden", !showEmpty);
    if (showEmpty) {
      elements.toolsEmpty.textContent =
        tools.length === 0
          ? "Le serveur MCP de Studio n'expose aucun outil."
          : "Aucun outil ne correspond à ta recherche ou à ce filtre.";
    }
  }

  function render() {
    renderStatus();
    renderTools();
  }

  async function refresh() {
    if (state.loading) return;
    if (!invoke) {
      state.error =
        "L'API Tauri est introuvable. Ouvre cette interface dans l'application Luna Desktop compilée avec Tauri.";
      render();
      return;
    }

    state.loading = true;
    state.error = null;
    render();

    try {
      const snapshot = await invoke("studio_probe");
      if (!snapshot || !snapshot.connected) {
        throw new Error("Réponse inattendue du pont MCP de Studio.");
      }
      state.snapshot = snapshot;
      state.checkedAt = new Date();
    } catch (error) {
      state.snapshot = null;
      state.checkedAt = null;
      state.error = normalizeError(error);
    } finally {
      state.loading = false;
      render();
    }
  }

  async function loadAppInfo() {
    if (!invoke) return;
    try {
      const info = await invoke("app_info");
      if (info && info.version) {
        elements.footerVersion.textContent = `Luna Desktop v${info.version}`;
      }
    } catch {
      // Information non critique pour le POC.
    }
  }

  elements.refreshButton.addEventListener("click", refresh);

  elements.toolSearch.addEventListener("input", () => {
    state.query = elements.toolSearch.value;
    renderTools();
  });

  elements.filterChips.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest("button[data-filter]") : null;
    if (!target || target.disabled) return;
    state.filter = target.dataset.filter || "all";
    renderTools();
  });

  loadAppInfo();
  if (!invoke) {
    state.loading = false;
    state.error =
      "L'API Tauri est introuvable. Ouvre cette interface dans l'application Luna Desktop compilée avec Tauri.";
    render();
  } else {
    refresh();
  }
})();
