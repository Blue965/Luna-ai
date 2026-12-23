# Luna Desktop (étape 1 — POC Tauri + Roblox Studio MCP)

Application desktop **Rust + UI HTML intégrée** (Tauri 2) pour préparer le pont
local entre Luna AI et le serveur MCP intégré de Roblox Studio.

Cette première étape est volontairement **en lecture seule** :

- l'app lance le pont `StudioMCP` local de Roblox Studio ;
- elle fait le handshake MCP (`initialize` → `notifications/initialized`) ;
- elle récupère les outils avec `tools/list` ;
- elle affiche l'état de connexion, les informations serveur et les 50 outils
  exposés par Studio (recherche + filtres lecture / écriture / destructif) ;
- **elle n'appelle jamais `tools/call`** : aucun outil n'est exécuté dans Studio.

La connexion au compte Luna, la conservation d'une session MCP longue durée et
l'exécution des actions Luna viendront dans les étapes suivantes.

## Prérequis

- Windows 10/11 avec **WebView2** (déjà présent sur Windows 11) ;
- **Rust** stable (`rustup`, cible `x86_64-pc-windows-msvc`) ;
- la dernière version de **Roblox Studio** ;
- Roblox Studio ouvert avec un lieu chargé ;
- dans Studio : **Assistant → … → Manage MCP Servers → Enable Studio as MCP server**.

Roblox Studio n'est pas officiellement disponible sur Linux ; le pont cible
Windows (macOS est prévu dans le code de résolution du lanceur).

## Lancer le POC

Depuis la racine du dépôt :

```powershell
cargo run --manifest-path desktop/src-tauri/Cargo.toml
```

Version compilée Windows (archive GitHub Releases) :

<https://github.com/Blue965/Luna-ai/releases/download/desktop-v0.1.0/Luna-Desktop-0.1.0-windows-x64.exe>

Pour reconstruire l'exécutable release :

```powershell
cargo build --release --manifest-path desktop/src-tauri/Cargo.toml
```

Le binaire est produit dans `desktop/src-tauri/target/release/luna-desktop.exe`.

Pour tester uniquement le pont MCP en ligne de commande (sans interface) :

```powershell
cargo run --manifest-path desktop/src-tauri/Cargo.toml --example probe
```

Pour vérifier le backend Rust :

```powershell
cargo test --manifest-path desktop/src-tauri/Cargo.toml
```

## Comment le lanceur MCP est trouvé

L'app résout directement `StudioMCP.exe` (sans passer par une fenêtre de
console `cmd.exe`) :

1. variable d'environnement `LUNA_STUDIO_MCP_PATH` si définie ;
2. sous Windows : valeur `ContentFolder` de
   `HKCU\Software\Roblox\RobloxStudio` → `StudioMCP.exe` du même dossier ;
3. secours : dossier `%LOCALAPPDATA%\Roblox\Versions\version-*\StudioMCP.exe`
   le plus récent ;
4. sous macOS : `/Applications/RobloxStudio.app/Contents/MacOS/StudioMCP`.

Le lanceur trouvé est affiché dans l'interface et dans la sortie de `probe`.

## Structure

```text
desktop/
├── ui/                     # interface HTML/CSS/JS intégrée par Tauri
│   ├── index.html
│   ├── styles.css
│   └── app.js
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/default.json
    ├── examples/probe.rs   # test CLI du pont MCP
    └── src/
        ├── main.rs
        ├── lib.rs          # commandes Tauri studio_probe / app_info
        └── mcp.rs          # client MCP stdio (JSON-RPC 2.0)
```

## Sécurité du POC

- transport **stdio local** uniquement : aucun port réseau n'est ouvert ;
- aucun secret, aucune clé API et aucune session Clerk dans cette étape ;
- la CSP Tauri limite le chargement aux fichiers embarqués (`'self'`) ;
- les métadonnées des outils sont affichées avec `textContent` (pas de HTML
  injecté) ;
- seule la liste des outils est lue ; aucune action n'est envoyée à Studio.

## Suite prévue

1. session MCP persistante + première commande Luna mappée vers `tools/call`
   (avec confirmation locale pour les actions sensibles) ;
2. authentification device/OAuth via le navigateur système + jeton dans le
   gestionnaire d'identifiants Windows (même compte Luna, pas de compte séparé) ;
3. pont serveur Luna ↔ desktop pour exécuter les plans acceptés via le MCP de
   Studio, tout en gardant l'ancien plugin pour le web seul.
