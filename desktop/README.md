# Luna Desktop (v0.4.0 — expérience dédiée + pont MCP Studio)

Application Windows **Rust + Tauri 2** qui ouvre l'expérience dédiée
**Luna Desktop** (`https://luna-studio-ai.vercel.app/desktop`) dans une fenêtre
native et la relie au serveur **MCP local de Roblox Studio**.

## Ce que fait l'application

- la fenêtre Tauri charge l'expérience dédiée `https://luna-studio-ai.vercel.app/desktop` :
  sidebar type Claude Desktop (nouvelle conversation, historique groupé par
  date, suppression), chat Luna, créations, atelier, clinique et paramètres,
  dans le thème Luna sombre violet/cyan ;
- comme la page reste servie par le site Luna, elle partage le même compte
  Clerk et la même session que le web : connexion Clerk (Google, Discord,
  e-mail) ou bouton officiel **Continuer avec Roblox** (OAuth + PKCE) ;
- un widget **Luna Desktop** en bas à droite lance le pont `StudioMCP` local de
  Roblox Studio et le connecte à la session Luna de l'utilisateur ;
- le pont desktop joue le rôle d'un transport plugin : il envoie le heartbeat
  (`/api/public/poll`), reçoit les commandes du chat Luna, les exécute dans
  Studio via les outils MCP locaux (`search_game_tree`, `script_read`,
  `multi_edit`, `execute_luau`, `start_stop_play`, etc.) et renvoie les
  résultats + la console (`/api/public/result`, logs) ;
- les commandes Studio du chat restent protégées par les plans acceptés côté
  serveur ; `execute_luau` affiche toujours le **code exact** dans le widget
  avec **Autoriser et exécuter / Refuser**, et enregistre un reçu persistant
  anti-rejeu avant toute exécution ;
- si l'ancien plugin Lua `LunaStudio.lua` sonde le même code de jumelage,
  Luna Desktop a priorité et le serveur refuse le plugin pour éviter toute
  double exécution ;
- aucune clé API ni secret n'est embarqué dans l'application ; l'IA et les
  modèles restent côté serveur Luna ;
- l'origine distante autorisée par l'ACL Tauri est uniquement
  `https://luna-studio-ai.vercel.app/*`, avec les commandes locales
  `app_info`, `studio_probe` et `studio_call_tool`.

La connexion au compte se fait directement dans l'écran d'accueil de Luna
Desktop : bouton Roblox ou formulaire Clerk intégré. La session est ensuite
conservée par WebView2.

## Prérequis

- Windows 10/11 avec **WebView2** (déjà présent sur Windows 11) ;
- la dernière version de **Roblox Studio** ;
- Roblox Studio ouvert avec un lieu chargé ;
- dans Studio : **Assistant → … → Manage MCP Servers → Enable Studio as MCP server**.

Roblox Studio n'est pas officiellement disponible sur Linux ; le pont cible
Windows (macOS est prévu dans le code de résolution du lanceur).

## Télécharger / lancer

Version compilée Windows (GitHub Releases) :

<https://github.com/Blue965/Luna-ai/releases/download/desktop-v0.4.0/Luna-Desktop-0.4.0-windows-x64.exe>

Depuis la racine du dépôt :

```powershell
cargo run --manifest-path desktop/src-tauri/Cargo.toml
```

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

## Structure

```text
desktop/
├── ui/                     # écran HTML local de secours (Tauri frontendDist)
├── src-tauri/
│   ├── Cargo.toml
│   ├── build.rs            # manifeste ACL app_info / studio_probe / studio_call_tool
│   ├── tauri.conf.json     # fenêtre Tauri pointant vers /desktop
│   ├── capabilities/default.json # origine Luna distante + permissions
│   ├── examples/probe.rs   # test CLI du pont MCP
│   └── src/
│       ├── main.rs
│       ├── lib.rs          # commandes Tauri studio_probe / studio_call_tool / app_info
│       └── mcp.rs          # client MCP stdio persistant (JSON-RPC 2.0)

src/lib/desktop-bridge.ts               # détection Tauri + invoke côté site
src/lib/desktop-studio-bridge.ts        # pont polling/commandes/confirmation Luau
src/components/luna/desktop-studio-widget.tsx # widget Studio MCP (Tauri only)
```
